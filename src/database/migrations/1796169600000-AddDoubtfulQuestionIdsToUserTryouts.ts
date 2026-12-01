import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDoubtfulQuestionIdsToUserTryouts1796169600000
  implements MigrationInterface
{
  name = 'AddDoubtfulQuestionIdsToUserTryouts1796169600000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_tryouts" ADD "doubtful_question_ids" jsonb NOT NULL DEFAULT '[]'`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_tryouts" DROP COLUMN "doubtful_question_ids"`,
    );
  }
}
