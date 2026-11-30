import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { GoogleFormController } from './google-form.controller';
import { GoogleFormService } from './google-form.service';

@Module({
  imports: [UsersModule],
  controllers: [GoogleFormController],
  providers: [GoogleFormService],
})
export class GoogleFormModule {}
