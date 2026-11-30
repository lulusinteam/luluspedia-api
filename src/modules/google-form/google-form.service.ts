import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';
import { AllConfigType } from '../../config/config.type';
import { ApiException } from '../../utils/exceptions/api.exception';
import { AuthProvidersEnum } from '../auth/auth-providers.enum';
import { RoleEnum } from '../roles/roles.enum';
import { UsersService } from '../users/users.service';
import {
  GoogleFormSubmissionDto,
  GoogleFormSubmissionResultDto,
} from './dto/google-form-submission.dto';

@Injectable()
export class GoogleFormService {
  constructor(
    private readonly usersService: UsersService,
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

    return { result: 'created' };
  }
}
