import { ApiProperty } from '@nestjs/swagger';

export class UserTryoutOptionResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  content: string;

  @ApiProperty({ nullable: true })
  image?: string | null;
}

export class UserTryoutQuestionResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty({ required: false, nullable: true })
  groupId?: string | null;

  @ApiProperty({ required: false, nullable: true })
  groupLabel?: string | null;

  @ApiProperty({ required: false, nullable: true })
  groupOrderNumber?: number | null;

  @ApiProperty()
  content: string;

  @ApiProperty({ nullable: true })
  image?: string | null;

  @ApiProperty({ enum: ['point', 'weight'] })
  scoringType: 'point' | 'weight';

  @ApiProperty({ nullable: true })
  selectedOptionId?: string | null;

  @ApiProperty({ description: 'Flagged as ragu-ragu by the user' })
  isDoubtful: boolean;

  @ApiProperty({ type: [UserTryoutOptionResponseDto] })
  options: UserTryoutOptionResponseDto[];
}

export class UserTryoutResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  startTime: Date;

  @ApiProperty()
  totalScore: number;

  @ApiProperty()
  isPassed: boolean;

  @ApiProperty({
    description: 'Total duration allowed for this tryout in minutes',
  })
  tryoutDuration: number;

  @ApiProperty({ description: 'Total duration allowed in seconds' })
  totalDurationInSeconds: number;

  @ApiProperty()
  tryoutId: string;

  @ApiProperty()
  tryoutTitle: string;

  @ApiProperty()
  status: string;

  @ApiProperty({ description: 'Actual time taken in seconds' })
  elapsedTimeInSeconds: number;

  @ApiProperty({
    type: Object,
    isArray: true,
    required: false,
    description: 'Snapshot of tryout groups taken when the attempt started',
  })
  groups?: {
    id: string;
    label: string;
    orderNumber: number;
    passingGrade: number;
  }[];

  @ApiProperty({ type: [UserTryoutQuestionResponseDto], required: false })
  questions?: UserTryoutQuestionResponseDto[];
}
