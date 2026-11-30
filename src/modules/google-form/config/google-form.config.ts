import { registerAs } from '@nestjs/config';

import { IsOptional, IsString, MinLength } from 'class-validator';
import validateConfig from '../../../utils/validate-config';
import { GoogleFormConfig } from './google-form-config.type';

class EnvironmentVariablesValidator {
  @IsString()
  @MinLength(32)
  @IsOptional()
  GOOGLE_FORM_WEBHOOK_SECRET: string;
}

export default registerAs<GoogleFormConfig>('googleForm', () => {
  validateConfig(process.env, EnvironmentVariablesValidator);

  return {
    webhookSecret: process.env.GOOGLE_FORM_WEBHOOK_SECRET?.trim() || undefined,
  };
});
