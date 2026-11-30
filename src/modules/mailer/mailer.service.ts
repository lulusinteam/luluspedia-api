import { Injectable } from '@nestjs/common';
import fs from 'node:fs/promises';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import Handlebars from 'handlebars';
import { Resend } from 'resend';
import { AllConfigType } from '../../config/config.type';

// Batas waktu SMTP supaya request tidak menggantung bila port SMTP diblokir
// (mis. Railway Hobby); default nodemailer bisa sampai 2 menit.
const SMTP_TIMEOUT_MS = 8_000;

@Injectable()
export class MailerService {
  private readonly transporter: nodemailer.Transporter;
  private readonly resend?: Resend;

  constructor(private readonly configService: ConfigService<AllConfigType>) {
    const resendApiKey = configService.get('mail.resendApiKey', {
      infer: true,
    });
    if (resendApiKey) {
      this.resend = new Resend(resendApiKey);
    }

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

    if (this.resend) {
      await this.sendWithResend(message);
      return;
    }

    await this.transporter.sendMail(message);
  }

  private async sendWithResend(message: nodemailer.SendMailOptions) {
    const { error } = await this.resend!.emails.send({
      from: String(message.from),
      to: toAddressList(message.to),
      subject: String(message.subject ?? ''),
      html: typeof message.html === 'string' ? message.html : undefined,
      text: typeof message.text === 'string' ? message.text : undefined,
    } as Parameters<Resend['emails']['send']>[0]);

    // Resend tidak melempar error; kegagalan dikembalikan di `error`.
    if (error) {
      throw new Error(`Resend: ${error.name} - ${error.message}`);
    }
  }
}

const toAddressList = (to: nodemailer.SendMailOptions['to']): string[] =>
  (Array.isArray(to) ? to : [to])
    .filter(Boolean)
    .map(item => (typeof item === 'string' ? item : item!.address));
