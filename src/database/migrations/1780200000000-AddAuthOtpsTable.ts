import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddAuthOtpsTable1780200000000 implements MigrationInterface {
  name = 'AddAuthOtpsTable1780200000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "auth_otps" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying(255) NOT NULL, "code_hash" character varying(255) NOT NULL, "purpose" character varying(32) NOT NULL DEFAULT 'login', "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "consumed_at" TIMESTAMP WITH TIME ZONE, "attempts" integer NOT NULL DEFAULT '0', "last_sent_at" TIMESTAMP WITH TIME ZONE NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_auth_otps_id" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_auth_otps_email_created_at" ON "auth_otps" ("email", "created_at") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX "public"."IDX_auth_otps_email_created_at"`,
    );
    await queryRunner.query(`DROP TABLE "auth_otps"`);
  }
}
