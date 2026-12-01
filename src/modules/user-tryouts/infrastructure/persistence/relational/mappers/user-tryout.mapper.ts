import {
  UserTryoutResponseDto,
  UserTryoutQuestionResponseDto,
  UserTryoutOptionResponseDto,
} from '../../../../dto/user-tryout-response.dto';
import {
  UserTryoutResultResponseDto,
  UserTryoutResultQuestionDto,
  UserTryoutResultGroupDto,
} from '../../../../dto/user-tryout-result-response.dto';
import { UserTryout } from '../../../../domain/user-tryout';
import {
  computeGroupScores,
  computeIsPassed,
} from '../../../../domain/tryout-scoring';
import { UserTryoutEntity } from '../entities/user-tryout.entity';
import { UserMapper } from '../../../../../users/infrastructure/persistence/relational/mappers/user.mapper';
import { TryoutMapper } from '../../../../../tryouts/infrastructure/persistence/relational/mappers/tryout.mapper';

import { UserAnswerMapper } from './user-answer.mapper';
import { getFileUrl } from '../../../../../../utils/file-utils';

export class UserTryoutMapper {
  static toDomain(raw: UserTryoutEntity): UserTryout {
    const domain = new UserTryout();
    domain.id = raw.id;
    if (raw.user) {
      domain.user = UserMapper.toDomain(raw.user);
    }
    if (raw.tryout) {
      domain.tryout = TryoutMapper.toDomain(raw.tryout);
    }
    domain.startTime = raw.startTime;
    domain.endTime = raw.endTime;
    domain.totalScore = raw.totalScore;
    domain.status = raw.status;
    domain.isPassed = raw.isPassed ?? undefined;
    domain.createdAt = raw.createdAt;
    domain.updatedAt = raw.updatedAt;
    domain.deletedAt = raw.deletedAt;
    domain.questionOrder = raw.questionOrder;
    domain.doubtfulQuestionIds = raw.doubtfulQuestionIds ?? [];
    domain.groupSnapshot = raw.groupSnapshot;

    if (raw.userAnswers) {
      domain.answers = raw.userAnswers.map(ans =>
        UserAnswerMapper.toDomain(ans),
      );
    }

    // Derived fields/Status Lulus
    if (raw.tryout) {
      const groupSnapshot =
        domain.groupSnapshot ??
        (raw.tryout.groups && raw.tryout.groups.length > 0
          ? raw.tryout.groups
              .slice()
              .sort((a, b) => (a.orderNumber || 0) - (b.orderNumber || 0))
              .map(group => ({
                id: group.id,
                label: group.label,
                orderNumber: group.orderNumber,
                passingGrade: group.passingGrade,
              }))
          : null);

      domain.groupSnapshot = groupSnapshot;
      // Stored at finish time; only compute for attempts not yet finished.
      domain.isPassed ??= computeIsPassed({
        answers: domain.answers ?? [],
        groupSnapshot,
        totalScore: raw.totalScore,
        passScore: raw.tryout.passScore,
      });
    }

    return domain;
  }

  static toPersistence(domain: UserTryout): UserTryoutEntity {
    const entity = new UserTryoutEntity();
    if (domain.id) {
      entity.id = domain.id;
    }
    if (domain.user) {
      entity.user = UserMapper.toPersistence(domain.user);
    }
    if (domain.tryout) {
      entity.tryout = TryoutMapper.toPersistence(domain.tryout);
    }
    entity.startTime = domain.startTime;
    entity.endTime = domain.endTime;
    entity.totalScore = domain.totalScore;
    entity.status = domain.status;
    entity.isPassed = domain.isPassed ?? null;
    entity.createdAt = domain.createdAt;
    entity.updatedAt = domain.updatedAt;
    entity.deletedAt = domain.deletedAt;
    entity.questionOrder = domain.questionOrder || null;
    if (domain.doubtfulQuestionIds) {
      entity.doubtfulQuestionIds = domain.doubtfulQuestionIds;
    }
    entity.groupSnapshot = domain.groupSnapshot || null;

    return entity;
  }

  static toResponseDto(domain: UserTryout): UserTryoutResponseDto {
    const dto = new UserTryoutResponseDto();
    dto.id = domain.id;
    dto.startTime = domain.startTime;
    dto.totalScore = domain.totalScore;
    dto.isPassed = domain.isPassed ?? false;
    dto.tryoutDuration = domain.tryout?.duration ?? 0;
    dto.totalDurationInSeconds = (domain.tryout?.duration ?? 0) * 60;
    dto.tryoutId = domain.tryout?.id ?? '';
    dto.tryoutTitle = domain.tryout?.title ?? '';
    dto.status = domain.status;

    dto.groups = (domain.groupSnapshot ?? []).map(group => ({
      id: group.id,
      label: group.label,
      orderNumber: group.orderNumber,
      passingGrade: group.passingGrade,
    }));

    // Calculate actual elapsed time in seconds
    if (domain.startTime) {
      const end = domain.endTime || new Date();
      dto.elapsedTimeInSeconds = Math.floor(
        (end.getTime() - domain.startTime.getTime()) / 1000,
      );
    } else {
      dto.elapsedTimeInSeconds = 0;
    }

    if (domain.tryout?.questions) {
      // Create a map for quick lookup of answers
      const answerMap = new Map<string, string>();
      if (domain.answers) {
        domain.answers.forEach(ans => {
          const qId = ans.question?.id?.toString().toLowerCase().trim();
          const optId = ans.option?.id?.toString();
          if (qId && optId) {
            answerMap.set(qId, optId);
          }
        });
      }

      const doubtfulIds = new Set(
        (domain.doubtfulQuestionIds ?? []).map(id => id.toLowerCase()),
      );

      // Sort questions based on questionOrder if available
      let sortedQuestions = domain.tryout.questions;
      if (domain.questionOrder && domain.questionOrder.length > 0) {
        const orderMap = new Map(
          domain.questionOrder.map((id, index) => [id.toLowerCase(), index]),
        );
        sortedQuestions = [...domain.tryout.questions].sort((a, b) => {
          const indexA = orderMap.get(a.id.toLowerCase());
          const indexB = orderMap.get(b.id.toLowerCase());
          if (indexA !== undefined && indexB !== undefined)
            return indexA - indexB;
          return (a.orderNumber ?? 0) - (b.orderNumber ?? 0);
        });
      }

      dto.questions = sortedQuestions.map((q, index) => {
        const questionDto = new UserTryoutQuestionResponseDto();
        const qId = q.id?.toString().toLowerCase().trim();

        questionDto.id = q.id;
        questionDto.orderNumber = index + 1;
        questionDto.content = q.content;
        questionDto.image = getFileUrl(q.image?.path);
        questionDto.scoringType = q.scoringType || 'point';
        questionDto.selectedOptionId = qId ? answerMap.get(qId) || null : null;
        questionDto.isDoubtful = qId ? doubtfulIds.has(qId) : false;

        const group = q.group ?? null;
        questionDto.groupId = q.groupId ?? group?.id ?? null;
        questionDto.groupLabel = group?.label ?? null;
        questionDto.groupOrderNumber = group?.orderNumber ?? null;

        if (q.options) {
          questionDto.options = q.options.map((opt: any) => {
            const optDto = new UserTryoutOptionResponseDto();
            optDto.id = opt.id;
            optDto.content = opt.content;
            optDto.image = getFileUrl(opt.image?.path);
            return optDto;
          });
        }

        return questionDto;
      });
    }

    return dto;
  }

  static toResultResponseDto(domain: UserTryout): UserTryoutResultResponseDto {
    const dto = new UserTryoutResultResponseDto();
    dto.id = domain.id;
    dto.totalScore = domain.totalScore;
    dto.isPassed = domain.isPassed ?? false;
    dto.startTime = domain.startTime;
    dto.endTime = domain.endTime;
    dto.status = domain.status;
    dto.tryoutTitle = domain.tryout?.title ?? '';

    dto.groups = computeGroupScores({
      answers: domain.answers ?? [],
      groupSnapshot: domain.groupSnapshot,
    }).map(group => {
      const groupDto = new UserTryoutResultGroupDto();
      groupDto.id = group.id;
      groupDto.label = group.label;
      groupDto.orderNumber = group.orderNumber;
      groupDto.passingGrade = group.passingGrade;
      groupDto.score = group.score;
      groupDto.isPassed = group.isPassed;
      return groupDto;
    });

    // Calculate elapsed time in seconds
    if (domain.endTime && domain.startTime) {
      dto.elapsedTimeInSeconds = Math.floor(
        (domain.endTime.getTime() - domain.startTime.getTime()) / 1000,
      );
    } else {
      dto.elapsedTimeInSeconds = 0;
    }

    if (domain.tryout?.questions) {
      // Index answers by question ID
      const answerMap = new Map<string, any>();
      if (domain.answers) {
        domain.answers.forEach(ans => {
          const qId = ans.question?.id?.toString().toLowerCase().trim();
          if (qId) {
            answerMap.set(qId, ans);
          }
        });
      }

      const doubtfulIds = new Set(
        (domain.doubtfulQuestionIds ?? []).map(id => id.toLowerCase()),
      );

      // Sort by questionOrder if available, otherwise by orderNumber
      let sortedQuestions = domain.tryout.questions;
      if (domain.questionOrder && domain.questionOrder.length > 0) {
        const orderMap = new Map(
          domain.questionOrder.map((id, index) => [id.toLowerCase(), index]),
        );
        sortedQuestions = [...domain.tryout.questions].sort((a, b) => {
          const indexA = orderMap.get(a.id.toLowerCase());
          const indexB = orderMap.get(b.id.toLowerCase());
          if (indexA !== undefined && indexB !== undefined)
            return indexA - indexB;
          return (a.orderNumber ?? 0) - (b.orderNumber ?? 0);
        });
      } else {
        sortedQuestions = [...domain.tryout.questions].sort(
          (a, b) => (a.orderNumber ?? 0) - (b.orderNumber ?? 0),
        );
      }

      const currentQuestionIds = new Set(
        sortedQuestions.map(q => q.id?.toString().toLowerCase().trim()),
      );

      const questionDtos: UserTryoutResultQuestionDto[] = sortedQuestions.map(
        (q, index) => {
          const qId = q.id?.toString().toLowerCase().trim();
          const userAns = qId ? answerMap.get(qId) : undefined;
          const qDto = new UserTryoutResultQuestionDto();

          // Use snapshot if available for robustness against tryout edits
          const qSnapshot = userAns?.questionSnapshot;
          const optSnapshot = userAns?.optionSnapshot;

          qDto.id = q.id;
          qDto.orderNumber = index + 1;
          qDto.content = qSnapshot?.content || q.content;
          qDto.image = qSnapshot
            ? getFileUrl(qSnapshot.image?.path)
            : getFileUrl(q.image?.path);
          qDto.explanation = qSnapshot?.explanation || q.explanation;
          qDto.explanationImage = qSnapshot
            ? getFileUrl(qSnapshot.explanationImage?.path)
            : getFileUrl(q.explanationImage?.path);
          qDto.scoringType = qSnapshot?.scoringType || q.scoringType;
          qDto.groupId = qSnapshot?.groupId ?? q.groupId ?? q.group?.id ?? null;
          qDto.groupLabel = qSnapshot?.groupLabel ?? q.group?.label ?? null;

          qDto.selectedOptionId =
            optSnapshot?.id || userAns?.option?.id || null;
          qDto.isDoubtful = qId ? doubtfulIds.has(qId) : false;

          const optionsToUse = qSnapshot?.options || q.options;
          qDto.correctOptionId =
            optionsToUse?.find(opt => opt.isCorrect)?.id || null;

          const isCorrect =
            userAns?.isCorrectSnapshot !== undefined
              ? userAns.isCorrectSnapshot
              : userAns?.option?.isCorrect;
          const weight =
            userAns?.weightSnapshot !== undefined
              ? userAns.weightSnapshot
              : userAns?.option?.weight;

          if (!userAns || (!userAns.option && !optSnapshot)) {
            qDto.status = 'unanswered';
          } else if (isCorrect || (weight !== undefined && weight > 0)) {
            qDto.status = 'correct';
          } else {
            qDto.status = 'incorrect';
          }

          if (optionsToUse) {
            qDto.options = optionsToUse.map(opt => ({
              id: opt.id,
              content: opt.content,
              image: getFileUrl(opt.image?.path),
              isCorrect: opt.isCorrect,
              weight: opt.weight || 0,
            }));
          }

          return qDto;
        },
      );

      // Add orphaned answers (questions that were deleted from the tryout)
      if (domain.answers) {
        domain.answers.forEach(ans => {
          const qId = (
            ans.question?.id || ans.questionSnapshot?.id
          )?.toLowerCase();
          if (qId && !currentQuestionIds.has(qId) && ans.questionSnapshot) {
            const qSnap = ans.questionSnapshot;
            const optSnap = ans.optionSnapshot;
            const qDto = new UserTryoutResultQuestionDto();

            qDto.id = qSnap.id;
            qDto.orderNumber = questionDtos.length + 1;
            qDto.content = qSnap.content;
            qDto.image = getFileUrl(qSnap.image?.path);
            qDto.explanation = qSnap.explanation;
            qDto.explanationImage = getFileUrl(qSnap.explanationImage?.path);
            qDto.scoringType = qSnap.scoringType;
            qDto.groupId = qSnap.groupId ?? null;
            qDto.groupLabel = qSnap.groupLabel ?? null;
            qDto.selectedOptionId = optSnap?.id || null;
            qDto.isDoubtful = doubtfulIds.has(qId);

            const isCorrect = ans.isCorrectSnapshot;
            const weight = ans.weightSnapshot;

            if (!optSnap) {
              qDto.status = 'unanswered';
            } else if (isCorrect || (weight !== undefined && weight > 0)) {
              qDto.status = 'correct';
            } else {
              qDto.status = 'incorrect';
            }

            if (qSnap.options) {
              qDto.options = qSnap.options.map(opt => ({
                id: opt.id,
                content: opt.content,
                image: getFileUrl(opt.image?.path),
                isCorrect: opt.isCorrect,
                weight: opt.weight || 0,
              }));
              qDto.correctOptionId =
                qSnap.options.find(opt => opt.isCorrect)?.id || null;
            }

            questionDtos.push(qDto);
          }
        });
      }

      dto.questions = questionDtos;
    }

    return dto;
  }
}
