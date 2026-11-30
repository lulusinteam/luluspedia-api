import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export const IMPORT_USERS_MAX_ROWS = 1000;

export class ImportUserRowDto {
  @ApiProperty({ example: 2, description: 'Nomor baris di file (header = 1)' })
  @IsInt()
  @Min(1)
  row: number;

  // Format email divalidasi per baris di service supaya baris salah
  // dilaporkan, bukan menggagalkan seluruh request.
  @ApiProperty({ example: 'siti.rahma@example.com', type: String })
  @IsOptional()
  @IsString()
  email: string | null;
}

export class ImportUsersDto {
  @ApiProperty({ example: true })
  @IsBoolean()
  dryRun: boolean;

  @ApiProperty({ type: () => [ImportUserRowDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(IMPORT_USERS_MAX_ROWS)
  @ValidateNested({ each: true })
  @Type(() => ImportUserRowDto)
  rows: ImportUserRowDto[];
}
