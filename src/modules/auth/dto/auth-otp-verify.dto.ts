import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';
import { Transform } from 'class-transformer';
import { AuthOtpRequestDto } from './auth-otp-request.dto';

export class AuthOtpVerifyDto extends AuthOtpRequestDto {
  @ApiProperty({ example: '482915', type: String })
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/\D/g, '') : value,
  )
  @Matches(/^\d{6}$/, { message: 'otpInvalid' })
  code: string;
}
