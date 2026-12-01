import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsUUID } from 'class-validator';

export class ToggleDoubtDto {
  @ApiProperty({ example: 'uuid-attempt' })
  @IsNotEmpty()
  @IsUUID()
  userTryoutId: string;

  @ApiProperty({ example: 'uuid-question' })
  @IsNotEmpty()
  @IsUUID()
  questionId: string;

  @ApiProperty({ example: true })
  @IsBoolean()
  isDoubtful: boolean;
}
