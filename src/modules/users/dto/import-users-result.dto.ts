import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export type ImportUserRowResult = 'created' | 'skipped' | 'failed';

export class ImportUserRowResultDto {
  @ApiProperty()
  row: number;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ enum: ['created', 'skipped', 'failed'] })
  result: ImportUserRowResult;

  @ApiPropertyOptional({ example: { email: 'emailInvalid' } })
  errors?: Record<string, string>;
}

export class ImportUsersSummaryDto {
  @ApiProperty()
  total: number;

  @ApiProperty()
  created: number;

  @ApiProperty()
  skipped: number;

  @ApiProperty()
  failed: number;
}

export class ImportUsersResultDto {
  @ApiProperty()
  dryRun: boolean;

  @ApiProperty({ type: () => ImportUsersSummaryDto })
  summary: ImportUsersSummaryDto;

  @ApiProperty({ type: () => [ImportUserRowResultDto] })
  rows: ImportUserRowResultDto[];
}
