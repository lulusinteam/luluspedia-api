import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { UsersModule } from '../users/users.module';
import { GoogleFormController } from './google-form.controller';
import { GoogleFormService } from './google-form.service';

@Module({
  imports: [UsersModule, MailModule],
  controllers: [GoogleFormController],
  providers: [GoogleFormService],
})
export class GoogleFormModule {}
