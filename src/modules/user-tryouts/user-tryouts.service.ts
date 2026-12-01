import {
  Injectable,
  UnprocessableEntityException,
  NotFoundException,
} from '@nestjs/common';
import { UserTryoutRepository } from './infrastructure/persistence/user-tryout.repository';
import { UserTryout } from './domain/user-tryout';
import { IPaginationOptions } from '../../utils/types/pagination-options';

import { ApiException } from '../../utils/exceptions/api.exception';
import { UserTryoutStatusEnum } from './domain/user-tryout';
import { User } from '../users/domain/user';
import { Tryout } from '../tryouts/domain/tryout';
import { TryoutsService } from '../tryouts/tryouts.service';
import { UserAnswer } from './domain/user-answer';
import { computeIsPassed, getQuestionEarned } from './domain/tryout-scoring';

import { NotificationsService } from '../notifications/services/notifications.service';

@Injectable()
export class UserTryoutsService {
  constructor(
    private readonly userTryoutRepository: UserTryoutRepository,
    private readonly tryoutsService: TryoutsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async startAttempt(userId: string, tryoutId: string): Promise<UserTryout> {
    // Check if user has any in-progress attempt
    const existingAttempt =
      await this.userTryoutRepository.findInProgressAttemptByUserId(userId);

    if (existingAttempt) {
      throw new ApiException('activeAttemptExists', 400, {
        error: 'You still have an in-progress tryout. Please finish it first.',
      });
    }

    // Create new attempt
    const tryout = await this.tryoutsService.findOne(tryoutId);
    if (!tryout) {
      throw new ApiException('tryoutNotFound', 404);
    }

    let questionOrder: string[] | null = null;
    const groups = [...(tryout.groups ?? [])].sort(
      (a, b) => (a.orderNumber || 0) - (b.orderNumber || 0),
    );

    if (tryout.shuffleOptions && tryout.questions) {
      if (groups.length > 0) {
        // Shuffle inside each group only, group blocks stay in order.
        questionOrder = groups.flatMap(group =>
          tryout
            .questions!.filter(q => q.groupId === group.id)
            .map(q => q.id)
            .sort(() => Math.random() - 0.5),
        );

        // Questions without a group go at the end.
        const grouped = new Set(questionOrder);
        questionOrder.push(
          ...tryout.questions.filter(q => !grouped.has(q.id)).map(q => q.id),
        );
      } else {
        questionOrder = tryout.questions
          .map(q => q.id)
          .sort(() => Math.random() - 0.5);
      }
    }

    const groupSnapshot =
      groups.length > 0
        ? groups.map(group => ({
            id: group.id,
            label: group.label,
            orderNumber: group.orderNumber,
            passingGrade: group.passingGrade,
          }))
        : null;

    return this.userTryoutRepository.create({
      user: { id: userId } as User,
      tryout: { id: tryoutId } as Tryout,
      startTime: new Date(),
      endTime: null,
      totalScore: 0,
      status: UserTryoutStatusEnum.inProgress,
      questionOrder,
      groupSnapshot,
    });
  }

  async findActiveAttempt(userId: string): Promise<UserTryout | null> {
    return this.userTryoutRepository.findInProgressAttemptByUserId(userId);
  }

  /**
   * Ensures the attempt belongs to the user, is still in progress, and contains
   * the question. Returns that question.
   */
  private async findQuestionInActiveAttempt(
    userId: string,
    userTryoutId: string,
    questionId: string,
  ) {
    const attempt = await this.userTryoutRepository.findById(userTryoutId);
    if (!attempt || attempt.user.id !== userId) {
      throw new ApiException('attemptNotFound', 404);
    }
    if (attempt.status !== UserTryoutStatusEnum.inProgress) {
      throw new ApiException('attemptAlreadyFinished', 400);
    }

    // STRICT VALIDATION: Ensure the question actually belongs to this tryout
    const questions = attempt.tryout?.questions || [];
    const question = questions.find(
      q => q.id.toLowerCase().trim() === questionId.toLowerCase().trim(),
    );

    if (!question) {
      throw new ApiException('questionNotInTryout', 400, {
        error: 'This question does not belong to the specified tryout attempt.',
      });
    }

    return question;
  }

  async syncAnswer(
    userId: string,
    data: { userTryoutId: string; questionId: string; optionId: string | null },
  ): Promise<void> {
    const question = await this.findQuestionInActiveAttempt(
      userId,
      data.userTryoutId,
      data.questionId,
    );

    // STRICT VALIDATION: Ensure the option actually belongs to this question (if provided)
    let selectedOption: any = null;
    if (data.optionId) {
      const targetOptionId = data.optionId;
      const options = question.options || [];
      selectedOption = options.find(
        opt =>
          opt.id.toLowerCase().trim() === targetOptionId.toLowerCase().trim(),
      );

      if (!selectedOption) {
        throw new ApiException('optionNotInQuestion', 400, {
          error:
            'The selected option does not belong to the specified question.',
        });
      }
    }

    // Capture Snapshots
    const isCorrectSnapshot = selectedOption?.isCorrect || false;
    const weightSnapshot = selectedOption?.weight || 0;
    const pointsSnapshot = question.correctPoint || 0;

    // Deep copy question and option to avoid circular refs and strip unnecessary fields
    const questionSnapshot = {
      id: question.id,
      content: question.content,
      image: question.image,
      scoringType: question.scoringType,
      correctPoint: question.correctPoint,
      explanation: question.explanation,
      explanationImage: question.explanationImage,
      groupId: question.groupId ?? question.group?.id ?? null,
      groupLabel: question.group?.label ?? null,
      options: question.options?.map(opt => ({
        id: opt.id,
        content: opt.content,
        image: opt.image, // Sertakan image dalam snapshot
        isCorrect: opt.isCorrect,
        weight: opt.weight,
      })),
    };

    const optionSnapshot = selectedOption
      ? {
          id: selectedOption.id,
          content: selectedOption.content,
          image: selectedOption.image, // Sertakan image dalam snapshot
          isCorrect: selectedOption.isCorrect,
          weight: selectedOption.weight,
        }
      : null;

    await this.userTryoutRepository.saveAnswer({
      ...data,
      isCorrectSnapshot,
      weightSnapshot,
      pointsSnapshot,
      questionSnapshot,
      optionSnapshot,
    });
  }

  async toggleDoubt(
    userId: string,
    data: { userTryoutId: string; questionId: string; isDoubtful: boolean },
  ): Promise<void> {
    const question = await this.findQuestionInActiveAttempt(
      userId,
      data.userTryoutId,
      data.questionId,
    );

    await this.userTryoutRepository.setQuestionDoubt({
      userTryoutId: data.userTryoutId,
      questionId: question.id,
      isDoubtful: data.isDoubtful,
    });
  }

  async finishAttempt(
    userId: string,
    userTryoutId: string,
  ): Promise<UserTryout> {
    const attempt = await this.userTryoutRepository.findById(userTryoutId);
    if (!attempt || attempt.user.id !== userId) {
      throw new ApiException('attemptNotFound', 404);
    }
    if (attempt.status !== UserTryoutStatusEnum.inProgress) {
      return attempt; // Already finished
    }

    // Calculate score
    const userTryout = await this.userTryoutRepository.findById(userTryoutId);
    if (!userTryout || !userTryout.tryout) {
      throw new UnprocessableEntityException({
        id: 'attemptNotFound',
      });
    }

    const answers =
      await this.userTryoutRepository.getAnswersByAttemptId(userTryoutId);

    const totalScore = this.calculateScore(answers);

    // Notify result
    this.notificationsService
      .notifyTryoutResult(
        userTryout.user!.id,
        userTryout.tryout.title || 'Untitled Tryout',
        `${userTryout.user?.firstName || 'User'} ${userTryout.user?.lastName || ''}`,
        totalScore,
      )
      .catch(e => console.error('Notification error:', e));

    const updated = await this.userTryoutRepository.update(userTryoutId, {
      status: UserTryoutStatusEnum.completed,
      endTime: new Date(),
      totalScore,
      isPassed: this.computeIsPassed(userTryout, answers, totalScore),
    });

    return updated!;
  }

  async autoFinishAttempt(userTryoutId: string): Promise<void> {
    const attempt = await this.userTryoutRepository.findById(userTryoutId);
    if (!attempt || attempt.status !== UserTryoutStatusEnum.inProgress) {
      return;
    }

    const userTryout = await this.userTryoutRepository.findById(userTryoutId);
    if (!userTryout || !userTryout.tryout) {
      return;
    }

    const answers =
      await this.userTryoutRepository.getAnswersByAttemptId(userTryoutId);

    const totalScore = this.calculateScore(answers);

    // Notify result
    this.notificationsService
      .notifyTryoutResult(
        userTryout.user!.id,
        userTryout.tryout.title || 'Untitled Tryout',
        `${userTryout.user?.firstName || 'User'} ${userTryout.user?.lastName || ''}`,
        totalScore,
      )
      .catch(e => console.error('Notification error:', e));

    await this.userTryoutRepository.update(userTryoutId, {
      status: UserTryoutStatusEnum.completed,
      endTime: new Date(),
      totalScore,
      isPassed: this.computeIsPassed(userTryout, answers, totalScore),
    });
  }

  /**
   * Pass status frozen at finish time. groupSnapshot already falls back to the
   * tryout's current groups in the mapper.
   */
  private computeIsPassed(
    userTryout: UserTryout,
    answers: UserAnswer[],
    totalScore: number,
  ): boolean {
    return computeIsPassed({
      answers,
      groupSnapshot: userTryout.groupSnapshot,
      totalScore,
      passScore: userTryout.tryout.passScore,
    });
  }

  /**
   * Calculate total earned points.
   */
  private calculateScore(answers: UserAnswer[]): number {
    return answers.reduce(
      (total, answer) => total + getQuestionEarned(answer),
      0,
    );
  }

  async findAllMyAttempts({
    paginationOptions,
    userId,
    tryoutId,
  }: {
    paginationOptions: IPaginationOptions;
    userId: string;
    tryoutId?: string;
  }): Promise<[UserTryout[], number]> {
    return this.userTryoutRepository.findAll({
      paginationOptions,
      userId,
      tryoutId,
    });
  }

  async getAttemptResult(id: string, userId: string): Promise<UserTryout> {
    const attempt = await this.userTryoutRepository.findById(id);

    if (!attempt || (attempt.user && attempt.user.id !== userId)) {
      throw new NotFoundException({
        id: 'attemptNotFound',
      });
    }

    // Explicitly set answers because TypeORM leftJoinAndSelect on QueryBuilder can be flaky with nested deep joins
    attempt.answers = await this.userTryoutRepository.getAnswersByAttemptId(id);

    return attempt;
  }
}
