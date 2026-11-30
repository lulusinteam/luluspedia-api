import { Injectable } from '@nestjs/common';
import fs from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import Handlebars from 'handlebars';
import { AllConfigType } from '../../config/config.type';

// Batas waktu SMTP supaya request tidak menggantung bila port SMTP diblokir
// (mis. Railway Hobby); default nodemailer bisa sampai 2 menit.
const SMTP_TIMEOUT_MS = 8_000;

const BREVO_SEND_URL = 'https://api.brevo.com/v3/smtp/email';

@Injectable()
export class MailerService {
  private readonly transporter: nodemailer.Transporter;
  private readonly brevoApiKey?: string;

  constructor(private readonly configService: ConfigService<AllConfigType>) {
    this.brevoApiKey = configService.get('mail.brevoApiKey', { infer: true });

    this.transporter = nodemailer.createTransport({
      host: configService.get('mail.host', { infer: true }),
      port: configService.get('mail.port', { infer: true }),
      ignoreTLS: configService.get('mail.ignoreTLS', { infer: true }),
      secure: configService.get('mail.secure', { infer: true }),
      requireTLS: configService.get('mail.requireTLS', { infer: true }),
      auth: {
        user: configService.get('mail.user', { infer: true }),
        pass: configService.get('mail.password', { infer: true }),
      },
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
    });
  }

  async sendMail({
    templatePath,
    context,
    ...mailOptions
  }: nodemailer.SendMailOptions & {
    templatePath: string;
    context: Record<string, unknown>;
  }): Promise<void> {
    let html: string | undefined;
    if (templatePath) {
      const template = await fs.readFile(templatePath, 'utf-8');
      html = Handlebars.compile(template, {
        strict: true,
      })(context);
    }

    const message = {
      ...mailOptions,
      from: mailOptions.from
        ? mailOptions.from
        : `"${this.configService.get('mail.defaultName', {
            infer: true,
          })}" <${this.configService.get('mail.defaultEmail', {
            infer: true,
          })}>`,
      html: mailOptions.html ? mailOptions.html : html,
    };

    if (this.brevoApiKey) {
      await this.sendWithBrevo(message);
      return;
    }

    await this.transporter.sendMail(message);
  }

  private async sendWithBrevo(message: nodemailer.SendMailOptions) {
    const response = await fetch(BREVO_SEND_URL, {
      method: 'POST',
      headers: {
        'api-key': this.brevoApiKey!,
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: parseAddress(String(message.from)),
        to: toAddressList(message.to).map(email => ({ email })),
        subject: String(message.subject ?? ''),
        htmlContent:
          typeof message.html === 'string' ? message.html : undefined,
        textContent:
          typeof message.text === 'string' ? message.text : undefined,
      }),
      signal: AbortSignal.timeout(SMTP_TIMEOUT_MS),
    });

    // Brevo membalas non-2xx dengan body { code, message } saat gagal.
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
      };
      throw new Error(
        `Brevo: ${body.code ?? response.status} - ${body.message ?? response.statusText}`,
      );
    }
  }
}

const toAddressList = (to: nodemailer.SendMailOptions['to']): string[] =>
  (Array.isArray(to) ? to : [to])
    .filter(Boolean)
    .map(item => (typeof item === 'string' ? item : item!.address));

// `"Nama" <email@domain>` atau `email@domain` -> { name, email } untuk Brevo.
const parseAddress = (address: string): { name?: string; email: string } => {
  const match = address.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (!match) return { email: address.trim() };
  return { name: match[1] || undefined, email: match[2].trim() };
};
