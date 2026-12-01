import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { AllConfigType } from '../../config/config.type';
import { ApiException } from '../../utils/exceptions/api.exception';
import { AuthProvidersEnum } from '../auth/auth-providers.enum';
import { MailService } from '../mail/mail.service';
import { RoleEnum } from '../roles/roles.enum';
import { UsersService } from '../users/users.service';
import {
  GoogleFormSubmissionDto,
  GoogleFormSubmissionResultDto,
} from './dto/google-form-submission.dto';

@Injectable()
export class GoogleFormService {
  private readonly logger = new Logger(GoogleFormService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService<AllConfigType>,
  ) {}

  assertSecret(received: string | undefined): void {
    const expected = this.configService.get('googleForm.webhookSecret', {
      infer: true,
    });
    if (!expected) {
      throw ApiException.unavailable('googleFormWebhookDisabled');
    }
    // Hash dulu supaya panjang sama; timingSafeEqual wajib panjang sama.
    const digest = (value: string) =>
      createHash('sha256').update(value).digest();
    if (!received || !timingSafeEqual(digest(received), digest(expected))) {
      throw ApiException.unauthorized();
    }
  }

  /**
   * Daftarkan responden Google Form sebagai user (role User).
   * Email sudah terdaftar tidak diubah, kecuali nama masih kosong
   * (mis. hasil import CSV). Kepemilikan email dibuktikan saat login OTP.
   * Email pendaftaran berhasil dikirim saat user baru dibuat atau data
   * CSV dilengkapi, tidak untuk submit ulang.
   */
  async register(
    dto: GoogleFormSubmissionDto,
  ): Promise<GoogleFormSubmissionResultDto> {
    const [firstName, ...rest] = dto.name.split(/\s+/);
    const lastName = rest.join(' ') || null;

    const existing = await this.usersService.findByEmail(dto.email);
    if (existing) {
      if (!existing.firstName) {
        await this.usersService.update(existing.id, { firstName, lastName });
        await this.sendRegistrationMail(dto);
      }
      return { result: 'existing' };
    }

    try {
      await this.usersService.create({
        email: dto.email,
        firstName,
        lastName,
        provider: AuthProvidersEnum.email,
        role: { id: RoleEnum.user },
      });
    } catch (error) {
      // Submit ganda bersamaan: email sudah dibuat request lain.
      if (error?.code === '23505') {
        return { result: 'existing' };
      }
      throw error;
    }

    await this.sendRegistrationMail(dto);
    return { result: 'created' };
  }

  // Gagal kirim tidak menggagalkan webhook: user sudah tersimpan dan
  // Apps Script tidak perlu retry.
  private async sendRegistrationMail(
    dto: GoogleFormSubmissionDto,
  ): Promise<void> {
    try {
      await this.mailService.sendRegistrationSuccess({
        to: dto.email,
        data: {
          name: dto.name,
          programName: this.configService.getOrThrow('googleForm.programName', {
            infer: true,
          }),
          period: this.configService.getOrThrow('googleForm.period', {
            infer: true,
          }),
        },
      });
    } catch (error) {
      this.logger.error(
        `Failed to send registration mail to ${dto.email}`,
        error,
      );
    }
  }
}
