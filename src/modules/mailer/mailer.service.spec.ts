import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { MailerService } from './mailer.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));

describe('MailerService', () => {
  const smtpSendMail = jest.fn();
  const fetchMock = jest.fn();

  const createService = (brevoApiKey?: string) => {
    const values: Record<string, unknown> = {
      'mail.brevoApiKey': brevoApiKey,
      'mail.defaultName': 'Luluspedia',
      'mail.defaultEmail': 'noreply@luluspedia.com',
    };
    const configService = {
      get: jest.fn((key: string) => values[key]),
    } as unknown as ConfigService;
    return new MailerService(configService as any);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock;
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: smtpSendMail,
    });
  });

  const mail = {
    to: 'user@example.com',
    subject: '123456 adalah kode masuk',
    text: 'Kode: 123456',
    html: '<p>123456</p>',
    templatePath: '',
    context: {},
  };

  it('should send through Brevo when BREVO_API_KEY is set', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 201 });

    await createService('xkeysib-test').sendMail(mail);

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.brevo.com/v3/smtp/email',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ 'api-key': 'xkeysib-test' }),
      }),
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      sender: { name: 'Luluspedia', email: 'noreply@luluspedia.com' },
      to: [{ email: 'user@example.com' }],
      subject: '123456 adalah kode masuk',
      htmlContent: '<p>123456</p>',
      textContent: 'Kode: 123456',
    });
    expect(smtpSendMail).not.toHaveBeenCalled();
  });

  it('should throw when Brevo returns an error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      json: () =>
        Promise.resolve({
          code: 'invalid_parameter',
          message: 'sender is not valid',
        }),
    });

    await expect(createService('xkeysib-test').sendMail(mail)).rejects.toThrow(
      'sender is not valid',
    );
  });

  it('should fall back to SMTP with timeouts when no Brevo key', async () => {
    await createService().sendMail(mail);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(smtpSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'user@example.com',
        from: '"Luluspedia" <noreply@luluspedia.com>',
      }),
    );
    expect(nodemailer.createTransport).toHaveBeenCalledWith(
      expect.objectContaining({ connectionTimeout: 8_000 }),
    );
  });
});
