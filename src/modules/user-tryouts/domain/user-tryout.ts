import { ApiProperty } from '@nestjs/swagger';
import { Tryout } from '../../tryouts/domain/tryout';
import { User } from '../../users/domain/user';
import { UserAnswer } from './user-answer';

export enum UserTryoutStatusEnum {
  inProgress = 'in_progress',
  completed = 'completed',
  abandoned = 'abandoned',
}

export class GroupSnapshot {
  @ApiProperty()
  id: string;

  @ApiProperty()
  label: string;

  @ApiProperty()
  orderNumber: number;

  @ApiProperty()
  passingGrade: number;
}

export class UserTryout {
  @ApiProperty({
    type: String,
  })
  id: string;

  @ApiProperty({ type: () => User })
  user: User;

  @ApiProperty({ type: () => Tryout })
  tryout: Tryout;

  @ApiProperty()
  startTime: Date;

  @ApiProperty({ nullable: true })
  endTime: Date | null;

  @ApiProperty()
  totalScore: number;

  @ApiProperty({ enum: UserTryoutStatusEnum })
  status: UserTryoutStatusEnum;

  @ApiProperty()
  isPassed?: boolean;

  @ApiProperty()
  durationInSeconds?: number;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty()
  deletedAt: Date;

  // Answers associated with this tryout attempt
  @ApiProperty({ type: () => UserAnswer, isArray: true, required: false })
  answers?: UserAnswer[];

  @ApiProperty({ type: [String], nullable: true })
  questionOrder?: string[] | null;

  // Questions the user flagged as "ragu-ragu" during the attempt
  @ApiProperty({ type: [String], required: false })
  doubtfulQuestionIds?: string[];

  @ApiProperty({ type: () => GroupSnapshot, isArray: true, nullable: true })
  groupSnapshot?: GroupSnapshot[] | null;
}
