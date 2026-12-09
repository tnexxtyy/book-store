import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserRole1796822402225 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
    ALTER TABLE "users"
    ADD "role" character varying NOT NULL DEFAULT 'user'
    `);
  }
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
    ALTER TABLE "users"
    DROP COLUMN "role"
    `);
  }
}
