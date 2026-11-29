import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class TryoutGroupDto {
  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  id?: string;

  @ApiProperty({ type: String, required: false })
  @IsOptional()
  @IsString()
  key?: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  label: string;

  @ApiProperty({ default: 1 })
  @IsInt()
  @Min(1)
  orderNumber: number;

  @ApiProperty({ default: 0 })
  @IsInt()
  @Min(0)
  passingGrade: number;
}
