import { registerAs } from '@nestjs/config';

import {
  IsEmail,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateIf,
} from 'class-validator';
import validateConfig from '../../../utils/validate-config';
import { AuthConfig } from './auth-config.type';
import ms from 'ms';

class EnvironmentVariablesValidator {
  @IsString()
  AUTH_JWT_SECRET: string;

  @IsString()
  AUTH_JWT_TOKEN_EXPIRES_IN: string;

  @IsString()
  AUTH_REFRESH_SECRET: string;

  @IsString()
  AUTH_REFRESH_TOKEN_EXPIRES_IN: string;

  @IsString()
  AUTH_FORGOT_SECRET: string;

  @IsString()
  AUTH_FORGOT_TOKEN_EXPIRES_IN: string;

  @IsString()
  AUTH_CONFIRM_EMAIL_SECRET: string;

  @IsString()
  AUTH_CONFIRM_EMAIL_TOKEN_EXPIRES_IN: string;

  @IsString()
  @IsOptional()
  AUTH_OTP_TOKEN_EXPIRES_IN: string;

  @IsString()
  @IsOptional()
  AUTH_OTP_RESEND_COOLDOWN: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  AUTH_OTP_MAX_ATTEMPTS: number;

  @IsString()
  @IsOptional()
  AUTH_OTP_WINDOW: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  AUTH_OTP_WINDOW_MAX: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  AUTH_OTP_DAILY_FAIL_MAX: number;

  // Boleh kosong (`EMAIL_OWNER=`) di .env.
  @ValidateIf((env: EnvironmentVariablesValidator) => !!env.EMAIL_OWNER)
  @IsEmail()
  EMAIL_OWNER: string;
}

export default registerAs<AuthConfig>('auth', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    secret: process.env.AUTH_JWT_SECRET,
    expires: process.env.AUTH_JWT_TOKEN_EXPIRES_IN as ms.StringValue,
    refreshSecret: process.env.AUTH_REFRESH_SECRET,
    refreshExpires: process.env.AUTH_REFRESH_TOKEN_EXPIRES_IN as ms.StringValue,
    forgotSecret: process.env.AUTH_FORGOT_SECRET,
    forgotExpires: process.env.AUTH_FORGOT_TOKEN_EXPIRES_IN as ms.StringValue,
    confirmEmailSecret: process.env.AUTH_CONFIRM_EMAIL_SECRET,
    confirmEmailExpires: process.env
      .AUTH_CONFIRM_EMAIL_TOKEN_EXPIRES_IN as ms.StringValue,
    otpExpires: (process.env.AUTH_OTP_TOKEN_EXPIRES_IN ||
      '5m') as ms.StringValue,
    otpResendCooldown: (process.env.AUTH_OTP_RESEND_COOLDOWN ||
      '60s') as ms.StringValue,
    otpMaxAttempts: process.env.AUTH_OTP_MAX_ATTEMPTS
      ? parseInt(process.env.AUTH_OTP_MAX_ATTEMPTS, 10)
      : 5,
    otpWindow: (process.env.AUTH_OTP_WINDOW || '15m') as ms.StringValue,
    otpWindowMax: process.env.AUTH_OTP_WINDOW_MAX
      ? parseInt(process.env.AUTH_OTP_WINDOW_MAX, 10)
      : 5,
    otpDailyFailMax: process.env.AUTH_OTP_DAILY_FAIL_MAX
      ? parseInt(process.env.AUTH_OTP_DAILY_FAIL_MAX, 10)
      : 20,
    ownerEmail: process.env.EMAIL_OWNER?.trim().toLowerCase() || undefined,
  };
});
