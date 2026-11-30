import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { I18nContext } from 'nestjs-i18n';
import { MailData } from './interfaces/mail-data.interface';

import { MaybeType } from '../../utils/types/maybe.type';
import { MailerService } from '../mailer/mailer.service';
import path from 'path';
import { AllConfigType } from '../../config/config.type';

@Injectable()
export class MailService {
  constructor(
    private readonly mailerService: MailerService,
    private readonly configService: ConfigService<AllConfigType>,
  ) {}

  async sendOtp(
    mailData: MailData<{
      code: string;
      expiresAt: Date;
      expiresInMinutes: number;
      isAdmin: boolean;
    }>,
  ): Promise<void> {
    const appName = this.configService.get('app.name', { infer: true });
    const { code, expiresAt, expiresInMinutes, isAdmin } = mailData.data;
    const expiresAtTime = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Jakarta',
    }).format(expiresAt);

    await this.mailerService.sendMail({
      to: mailData.to,
      subject: `${code} adalah kode masuk ${appName}`,
      text: [
        `Kode verifikasi ${appName} kamu: ${code}`,
        `Berlaku ${expiresInMinutes} menit, sampai pukul ${expiresAtTime} WIB.`,
        '',
        'Jangan bagikan kode ini ke siapa pun. Kalau kamu tidak sedang masuk, abaikan email ini.',
      ].join('\n'),
      templatePath: path.join(
        this.configService.getOrThrow('app.workingDirectory', {
          infer: true,
        }),
        'src',
        'modules',
        'mail',
        'mail-templates',
        'otp.hbs',
      ),
      context: {
        app_name: appName,
        year: new Date().getFullYear(),
        code,
        expiresInMinutes,
        expiresAtTime,
        isAdmin,
      },
    });
  }

  async confirmNewEmail(mailData: MailData<{ hash: string }>): Promise<void> {
    const i18n = I18nContext.current();
    let emailConfirmTitle: MaybeType<string>;
    let text1: MaybeType<string>;
    let text2: MaybeType<string>;
    let text3: MaybeType<string>;

    if (i18n) {
      [emailConfirmTitle, text1, text2, text3] = await Promise.all([
        i18n.t('common.confirmEmail'),
        i18n.t('confirm-new-email.text1'),
        i18n.t('confirm-new-email.text2'),
        i18n.t('confirm-new-email.text3'),
      ]);
    }

    const url = new URL(
      this.configService.getOrThrow('app.frontendDomain', {
        infer: true,
      }) + '/confirm-new-email',
    );
    url.searchParams.set('hash', mailData.data.hash);

    await this.mailerService.sendMail({
      to: mailData.to,
      subject: emailConfirmTitle,
      text: `${url.toString()} ${emailConfirmTitle}`,
      templatePath: path.join(
        this.configService.getOrThrow('app.workingDirectory', {
          infer: true,
        }),
        'src',
        'modules',
        'mail',
        'mail-templates',
        'confirm-new-email.hbs',
      ),
      context: {
        title: emailConfirmTitle,
        url: url.toString(),
        actionTitle: emailConfirmTitle,
        app_name: this.configService.get('app.name', { infer: true }),
        year: new Date().getFullYear(),
        text1,
        text2,
        text3,
      },
    });
  }

  async sendNotification(
    to: string,
    data: { title: string; message: string },
  ): Promise<void> {
    await this.mailerService.sendMail({
      to,
      subject: data.title,
      templatePath: path.join(
        this.configService.getOrThrow('app.workingDirectory', {
          infer: true,
        }),
        'src',
        'modules',
        'mail',
        'mail-templates',
        'notification.hbs',
      ),
      context: {
        title: data.title,
        message: data.message,
        app_name: this.configService.get('app.name', { infer: true }),
        year: new Date().getFullYear(),
      },
    });
  }
}
