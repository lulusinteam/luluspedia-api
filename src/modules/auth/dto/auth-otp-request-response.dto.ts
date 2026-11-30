import { ApiProperty } from '@nestjs/swagger';

export class AuthOtpRequestResponseDto {
  @ApiProperty()
  message: string;

  @ApiProperty({ description: 'Masa berlaku kode, detik' })
  expiresIn: number;

  @ApiProperty({ description: 'Jeda sebelum boleh kirim ulang, detik' })
  resendAfter: number;
}
