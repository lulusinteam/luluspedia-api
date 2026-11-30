import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthOtpEntity } from './auth-otp.entity';
import { OtpService } from './otp.service';
import { MailModule } from '../../mail/mail.module';

@Module({
  imports: [
    ConfigModule,
    MailModule,
    TypeOrmModule.forFeature([AuthOtpEntity]),
  ],
  providers: [OtpService],
  exports: [OtpService],
})
export class AuthOtpModule {}
