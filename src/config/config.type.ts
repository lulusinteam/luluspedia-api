import { AppConfig } from './app-config.type';
import { AppleConfig } from '../modules/auth-apple/config/apple-config.type';
import { AuthConfig } from '../modules/auth/config/auth-config.type';
import { DatabaseConfig } from '../database/config/database-config.type';
import { FacebookConfig } from '../modules/auth-facebook/config/facebook-config.type';
import { FileConfig } from '../modules/files/config/file-config.type';
import { GoogleConfig } from '../modules/auth-google/config/google-config.type';
import { GoogleFormConfig } from '../modules/google-form/config/google-form-config.type';
import { MailConfig } from '../modules/mail/config/mail-config.type';

export type AllConfigType = {
  app: AppConfig;
  apple: AppleConfig;
  auth: AuthConfig;
  database: DatabaseConfig;
  facebook: FacebookConfig;
  file: FileConfig;
  google: GoogleConfig;
  googleForm: GoogleFormConfig;
  mail: MailConfig;
};
