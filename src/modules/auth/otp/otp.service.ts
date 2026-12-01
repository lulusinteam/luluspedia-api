import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Cron, CronExpression } from '@nestjs/schedule';
import { IsNull, LessThan, MoreThan, Repository } from 'typeorm';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import ms from 'ms';
import { AuthOtpEntity } from './auth-otp.entity';
import { AllConfigType } from '../../../config/config.type';
import { AuthConfig } from '../config/auth-config.type';
import { MailService } from '../../mail/mail.service';
import { ApiException } from '../../../utils/exceptions/api.exception';

const DAY_MS = 24 * 60 * 60 * 1000;

export type OtpRequestResult = {
  message: string;
  expiresIn: number;
  resendAfter: number;
};

@Injectable()
export class OtpService {
  private readonly logger = new Logger(OtpService.name);

  constructor(
    @InjectRepository(AuthOtpEntity)
    private readonly otpRepository: Repository<AuthOtpEntity>,
    private readonly mailService: MailService,
    private readonly configService: ConfigService<AllConfigType>,
  ) {}

  async request(
    email: string,
    options: { isAdmin: boolean; name?: string | null },
  ): Promise<OtpRequestResult> {
    const now = Date.now();
    const expiresInMs = ms(this.config('otpExpires'));
    const cooldownMs = ms(this.config('otpResendCooldown'));
    const windowMs = ms(this.config('otpWindow'));

    await this.assertNotLocked(email);

    const latest = await this.otpRepository.findOne({
      where: { email },
      order: { createdAt: 'DESC' },
    });

    if (latest && now - latest.lastSentAt.getTime() < cooldownMs) {
      const retryAfter = Math.ceil(
        (cooldownMs - (now - latest.lastSentAt.getTime())) / 1000,
      );
      throw ApiException.tooManyRequests('otpCooldown', {
        email: 'otpCooldown',
        retryAfter,
      });
    }

    const sentInWindow = await this.otpRepository.count({
      where: { email, createdAt: MoreThan(new Date(now - windowMs)) },
    });

    if (sentInWindow >= this.config('otpWindowMax')) {
      throw ApiException.tooManyRequests('otpQuotaExceeded', {
        email: 'otpQuotaExceeded',
      });
    }

    // Hanya satu OTP aktif per email.
    await this.otpRepository.update(
      { email, consumedAt: IsNull() },
      { consumedAt: new Date(now) },
    );

    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiresAt = new Date(now + expiresInMs);

    const otp = await this.otpRepository.save(
      this.otpRepository.create({
        email,
        codeHash: await bcrypt.hash(code, 10),
        purpose: 'login',
        expiresAt,
        consumedAt: null,
        attempts: 0,
        lastSentAt: new Date(now),
      }),
    );

    try {
      await this.mailService.sendOtp({
        to: email,
        data: {
          code,
          expiresAt,
          expiresInMinutes: Math.round(expiresInMs / 60000),
          isAdmin: options.isAdmin,
          name: options.name ?? null,
        },
      });
    } catch (error) {
      // Tanpa ini user kena cooldown untuk email yang tidak pernah terkirim.
      await this.otpRepository.delete({ id: otp.id });
      this.logger.error(`Failed to send OTP mail to ${email}`, error);
      throw ApiException.unavailable('mailSendFailed', {
        email: 'mailSendFailed',
      });
    }

    return {
      message: 'Kode verifikasi telah dikirim ke email Anda',
      expiresIn: Math.round(expiresInMs / 1000),
      resendAfter: Math.round(cooldownMs / 1000),
    };
  }

  /**
   * Melempar ApiException jika kode tidak valid. Sukses berarti OTP sudah
   * di-consume secara atomik dan tidak bisa dipakai lagi.
   */
  async verify(email: string, code: string): Promise<void> {
    await this.assertNotLocked(email);

    const maxAttempts = this.config('otpMaxAttempts');

    const otp = await this.otpRepository.findOne({
      where: { email, consumedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });

    if (!otp) {
      throw ApiException.validation({ code: 'otpInvalid' });
    }

    if (otp.expiresAt.getTime() <= Date.now()) {
      throw ApiException.validation({ code: 'otpExpired' });
    }

    const isValid = await bcrypt.compare(code, otp.codeHash);

    if (!isValid) {
      const attempts = await this.incrementAttempts(otp.id);

      if (attempts >= maxAttempts) {
        await this.otpRepository.update(
          { id: otp.id, consumedAt: IsNull() },
          { consumedAt: new Date() },
        );
        throw ApiException.validation({ code: 'otpAttemptsExceeded' });
      }

      throw ApiException.validation({
        code: 'otpInvalid',
        remainingAttempts: maxAttempts - attempts,
      });
    }

    // Consume atomik: dua verify paralel dengan kode benar hanya satu yang lolos.
    const consumed = await this.otpRepository
      .createQueryBuilder()
      .update(AuthOtpEntity)
      .set({ consumedAt: () => 'now()' })
      .where('id = :id AND consumed_at IS NULL', { id: otp.id })
      .execute();

    if (!consumed.affected) {
      throw ApiException.validation({ code: 'otpInvalid' });
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  async cleanupExpired(): Promise<void> {
    try {
      const result = await this.otpRepository.delete({
        expiresAt: LessThan(new Date(Date.now() - DAY_MS)),
      });
      if (result.affected) {
        this.logger.log(`Deleted ${result.affected} expired OTP rows`);
      }
    } catch (error) {
      this.logger.error('Failed to clean up expired OTP rows', error);
    }
  }

  private async assertNotLocked(email: string): Promise<void> {
    const row = await this.otpRepository
      .createQueryBuilder('otp')
      .select('COALESCE(SUM(otp.attempts), 0)', 'failed')
      .where('otp.email = :email', { email })
      .andWhere('otp.created_at > :since', {
        since: new Date(Date.now() - DAY_MS),
      })
      .getRawOne<{ failed: string }>();

    if (Number(row?.failed ?? 0) >= this.config('otpDailyFailMax')) {
      throw ApiException.tooManyRequests('otpLocked', { email: 'otpLocked' });
    }
  }

  private async incrementAttempts(id: string): Promise<number> {
    const result = await this.otpRepository
      .createQueryBuilder()
      .update(AuthOtpEntity)
      .set({ attempts: () => 'attempts + 1' })
      .where('id = :id', { id })
      .returning('attempts')
      .execute();

    return Number(result.raw?.[0]?.attempts ?? 0);
  }

  private config<K extends keyof AuthConfig>(key: K): AuthConfig[K] {
    return this.configService.getOrThrow('auth', { infer: true })[key];
  }
}
