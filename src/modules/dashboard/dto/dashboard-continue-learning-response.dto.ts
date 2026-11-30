import { ApiProperty } from '@nestjs/swagger';
import { FileType } from '../../files/domain/file';

export class DashboardContinueLearningResponseDto {
  @ApiProperty()
  userTryoutId: string;

  @ApiProperty()
  tryoutId: string;

  @ApiProperty()
  title: string;

  @ApiProperty({ required: false, nullable: true })
  currentSubtest?: string | null;

  @ApiProperty({ example: 45 })
  progressPercentage: number;

  @ApiProperty({ example: 3600 })
  remainingSeconds: number;

  // FileType agar path ditransform jadi URL (S3 presigned/local) saat serialisasi.
  @ApiProperty({ type: () => FileType, required: false, nullable: true })
  cover?: FileType | null;
}
