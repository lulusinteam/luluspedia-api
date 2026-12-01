import { ApiProperty } from '@nestjs/swagger';
import { UserTryoutStatusEnum } from '../domain/user-tryout';

export class UserTryoutResultQuestionDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty({ required: false, nullable: true })
  groupId?: string | null;

  @ApiProperty({ required: false, nullable: true })
  groupLabel?: string | null;

  @ApiProperty()
  content: string;

  @ApiProperty({ required: false, nullable: true })
  image?: string | null;

  @ApiProperty({ required: false, nullable: true })
  explanation?: string | null;

  @ApiProperty({ required: false, nullable: true })
  explanationImage?: string | null;

  @ApiProperty({ required: false, nullable: true })
  selectedOptionId?: string | null;

  @ApiProperty({ description: 'Flagged as ragu-ragu by the user' })
  isDoubtful: boolean;

  @ApiProperty({ required: false, nullable: true })
  correctOptionId?: string | null;

  @ApiProperty({ enum: ['point', 'weight'] })
  scoringType: 'point' | 'weight';

  @ApiProperty({ enum: ['correct', 'incorrect', 'unanswered'] })
  status: 'correct' | 'incorrect' | 'unanswered';

  @ApiProperty({ isArray: true })
  options: {
    id: string;
    content: string;
    image: string | null;
    isCorrect: boolean;
    weight: number;
  }[];
}

export class UserTryoutResultGroupDto {
  @ApiProperty({ required: false, nullable: true })
  id?: string | null;

  @ApiProperty()
  label: string;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty({ required: false, nullable: true })
  passingGrade: number | null;

  @ApiProperty()
  score: number;

  @ApiProperty()
  isPassed: boolean;
}

export class UserTryoutResultResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  totalScore: number;

  @ApiProperty()
  isPassed: boolean;

  @ApiProperty()
  elapsedTimeInSeconds: number;

  @ApiProperty()
  startTime: Date;

  @ApiProperty({ required: false, nullable: true })
  endTime?: Date | null;

  @ApiProperty()
  tryoutTitle: string;

  @ApiProperty({ enum: UserTryoutStatusEnum })
  status: UserTryoutStatusEnum;

  @ApiProperty({ type: () => UserTryoutResultGroupDto, isArray: true })
  groups: UserTryoutResultGroupDto[];

  @ApiProperty({ type: () => UserTryoutResultQuestionDto, isArray: true })
  questions: UserTryoutResultQuestionDto[];
}
