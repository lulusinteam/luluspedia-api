import { UserAnswer } from './user-answer';
import { GroupSnapshot } from './user-tryout';

export const UNGROUPED_LABEL = 'Tanpa Kategori';

/**
 * Points earned by a single answer. Uses snapshot data when available so the
 * result stays stable even if the question is edited later.
 */
export function getQuestionEarned(answer: UserAnswer): number {
  const scoringType =
    answer.questionSnapshot?.scoringType || answer.question?.scoringType;
  const isCorrect =
    answer.isCorrectSnapshot !== undefined
      ? answer.isCorrectSnapshot
      : answer.option?.isCorrect;
  const weight =
    answer.weightSnapshot !== undefined
      ? answer.weightSnapshot
      : answer.option?.weight || 0;
  const correctPoint =
    answer.pointsSnapshot !== undefined
      ? answer.pointsSnapshot
      : answer.question?.correctPoint || 0;

  if (scoringType === 'weight') {
    return weight;
  }

  return isCorrect ? correctPoint : 0;
}

export function getAnswerGroupId(answer: UserAnswer): string | null {
  return (
    answer.questionSnapshot?.groupId ??
    answer.question?.groupId ??
    answer.question?.group?.id ??
    null
  );
}

export interface GroupScore {
  id: string | null;
  label: string;
  orderNumber: number;
  passingGrade: number | null;
  score: number;
  isPassed: boolean;
}

/**
 * Aggregate earned points per group. A group that has questions assigned but
 * no snapshot entry (legacy attempts, deleted groups) falls back to the
 * "Tanpa Kategori" bucket so the total always reconciles.
 */
export function computeGroupScores({
  answers,
  groupSnapshot,
}: {
  answers: UserAnswer[];
  groupSnapshot?: GroupSnapshot[] | null;
}): GroupScore[] {
  const snapshot = groupSnapshot ?? [];
  const scoreByGroupId = new Map<string, number>();
  let ungroupedScore = 0;

  for (const answer of answers) {
    const earned = getQuestionEarned(answer);
    const groupId = getAnswerGroupId(answer);

    if (groupId && snapshot.some(group => group.id === groupId)) {
      scoreByGroupId.set(groupId, (scoreByGroupId.get(groupId) ?? 0) + earned);
    } else {
      ungroupedScore += earned;
    }
  }

  const result: GroupScore[] = [...snapshot]
    .sort((a, b) => (a.orderNumber || 0) - (b.orderNumber || 0))
    .map(group => {
      const score = scoreByGroupId.get(group.id) ?? 0;
      return {
        id: group.id,
        label: group.label,
        orderNumber: group.orderNumber,
        passingGrade: group.passingGrade,
        score,
        isPassed: score >= group.passingGrade,
      };
    });

  if (ungroupedScore > 0 || answers.some(a => !getAnswerGroupId(a))) {
    result.push({
      id: null,
      label: UNGROUPED_LABEL,
      orderNumber: result.length + 1,
      passingGrade: null,
      score: ungroupedScore,
      isPassed: true,
    });
  }

  return result;
}

export function computeIsPassed({
  answers,
  groupSnapshot,
  totalScore,
  passScore,
}: {
  answers: UserAnswer[];
  groupSnapshot?: GroupSnapshot[] | null;
  totalScore: number;
  passScore: number;
}): boolean {
  if (groupSnapshot && groupSnapshot.length > 0) {
    return computeGroupScores({ answers, groupSnapshot }).every(
      group => group.isPassed,
    );
  }

  return totalScore >= passScore;
}
