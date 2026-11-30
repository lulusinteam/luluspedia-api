import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddIsPassedToUserTryouts1796083200000
  implements MigrationInterface
{
  name = 'AddIsPassedToUserTryouts1796083200000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_tryouts" ADD "is_passed" boolean`,
    );

    // Backfill finished attempts. Mirrors computeIsPassed() as of this
    // migration (kept inline on purpose so later logic changes don't alter it):
    // - attempts with groups (group_snapshot, else current tryout_groups) pass
    //   only when every group's score >= its passing grade
    // - attempts without groups pass when total_score >= tryouts.pass_score
    await queryRunner.query(`
      WITH attempt_groups AS (
        SELECT ut.id AS user_tryout_id, g.group_id, g.passing_grade
        FROM "user_tryouts" ut
        CROSS JOIN LATERAL (
          SELECT s->>'id' AS group_id,
                 COALESCE((s->>'passingGrade')::double precision, 0) AS passing_grade
          FROM jsonb_array_elements(
            CASE WHEN jsonb_typeof(ut."group_snapshot") = 'array'
                 THEN ut."group_snapshot" ELSE '[]'::jsonb END
          ) s
          UNION ALL
          SELECT tg."id"::text, tg."passing_grade"::double precision
          FROM "tryout_groups" tg
          WHERE tg."tryout_id" = ut."tryout_id"
            AND jsonb_typeof(ut."group_snapshot") IS DISTINCT FROM 'array'
        ) g
        WHERE ut."status" <> 'in_progress'
      ),
      group_scores AS (
        SELECT ua."user_tryout_id",
               COALESCE(ua."question_snapshot"->>'groupId', q."group_id"::text) AS group_id,
               SUM(
                 CASE
                   WHEN COALESCE(NULLIF(ua."question_snapshot"->>'scoringType', ''), q."scoringType"::text) = 'weight'
                     THEN COALESCE(ua."weight_snapshot", 0)
                   WHEN COALESCE(ua."is_correct_snapshot", false)
                     THEN COALESCE(ua."points_snapshot", 0)
                   ELSE 0
                 END
               ) AS score
        FROM "user_answers" ua
        LEFT JOIN "questions" q ON q."id" = ua."question_id"
        GROUP BY 1, 2
      ),
      group_results AS (
        SELECT ag.user_tryout_id,
               bool_and(COALESCE(gs.score, 0) >= ag.passing_grade) AS all_passed
        FROM attempt_groups ag
        LEFT JOIN group_scores gs
          ON gs."user_tryout_id" = ag.user_tryout_id AND gs.group_id = ag.group_id
        GROUP BY ag.user_tryout_id
      )
      UPDATE "user_tryouts" ut
      SET "is_passed" = COALESCE(
        (SELECT gr.all_passed FROM group_results gr WHERE gr.user_tryout_id = ut."id"),
        ut."total_score" >= COALESCE(
          (SELECT t."pass_score" FROM "tryouts" t WHERE t."id" = ut."tryout_id"),
          0
        )
      )
      WHERE ut."status" <> 'in_progress'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_tryouts" DROP COLUMN "is_passed"`,
    );
  }
}
