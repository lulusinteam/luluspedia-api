import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTryoutGroups1777990000000 implements MigrationInterface {
  name = 'AddTryoutGroups1777990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "tryout_groups" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "tryout_id" uuid NOT NULL, "label" character varying NOT NULL, "order_number" integer NOT NULL DEFAULT 1, "passing_grade" integer NOT NULL DEFAULT 0, "created_at" TIMESTAMP NOT NULL DEFAULT now(), "updated_at" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_tryout_groups" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_tryout_groups_tryout_order" ON "tryout_groups" ("tryout_id", "order_number")`,
    );
    await queryRunner.query(
      `ALTER TABLE "tryout_groups" ADD CONSTRAINT "FK_tryout_groups_tryout" FOREIGN KEY ("tryout_id") REFERENCES "tryouts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );

    await queryRunner.query(`ALTER TABLE "questions" ADD "group_id" uuid`);
    await queryRunner.query(
      `ALTER TABLE "questions" ADD CONSTRAINT "FK_questions_group" FOREIGN KEY ("group_id") REFERENCES "tryout_groups"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    await queryRunner.query(
      `ALTER TABLE "user_tryouts" ADD "group_snapshot" jsonb`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "user_tryouts" DROP COLUMN "group_snapshot"`,
    );
    await queryRunner.query(
      `ALTER TABLE "questions" DROP CONSTRAINT "FK_questions_group"`,
    );
    await queryRunner.query(`ALTER TABLE "questions" DROP COLUMN "group_id"`);
    await queryRunner.query(
      `ALTER TABLE "tryout_groups" DROP CONSTRAINT "FK_tryout_groups_tryout"`,
    );
    await queryRunner.query(`DROP INDEX "IDX_tryout_groups_tryout_order"`);
    await queryRunner.query(`DROP TABLE "tryout_groups"`);
  }
}
