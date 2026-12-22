import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRefreshTokenHash1797622727464 implements MigrationInterface {
  name = 'AddRefreshTokenHash1797622727464';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD "refresh_token_hash" character varying
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      DROP COLUMN "refresh_token_hash"
    `);
  }
}
