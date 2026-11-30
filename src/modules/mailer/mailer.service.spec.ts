import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { Resend } from 'resend';
import { MailerService } from './mailer.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: { createTransport: jest.fn() },
}));
jest.mock('resend', () => ({ Resend: jest.fn() }));

describe('MailerService', () => {
  const smtpSendMail = jest.fn();
  const resendSend = jest.fn();

  const createService = (resendApiKey?: string) => {
    const values: Record<string, unknown> = {
      'mail.resendApiKey': resendApiKey,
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
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: smtpSendMail,
    });
    (Resend as unknown as jest.Mock).mockImplementation(() => ({
      emails: { send: resendSend },
    }));
  });

  const mail = {
    to: 'user@example.com',
    subject: '123456 adalah kode masuk',
    text: 'Kode: 123456',
    html: '<p>123456</p>',
    templatePath: '',
    context: {},
  };

  it('should send through Resend when RESEND_API_KEY is set', async () => {
    resendSend.mockResolvedValue({ data: { id: 'abc' }, error: null });

    await createService('re_test').sendMail(mail);

    expect(resendSend).toHaveBeenCalledWith({
      from: '"Luluspedia" <noreply@luluspedia.com>',
      to: ['user@example.com'],
      subject: '123456 adalah kode masuk',
      html: '<p>123456</p>',
      text: 'Kode: 123456',
    });
    expect(smtpSendMail).not.toHaveBeenCalled();
  });

  it('should throw when Resend returns an error', async () => {
    resendSend.mockResolvedValue({
      data: null,
      error: { name: 'validation_error', message: 'Domain not verified' },
    });

    await expect(createService('re_test').sendMail(mail)).rejects.toThrow(
      'Domain not verified',
    );
  });

  it('should fall back to SMTP with timeouts when no Resend key', async () => {
    await createService().sendMail(mail);

    expect(Resend).not.toHaveBeenCalled();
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
