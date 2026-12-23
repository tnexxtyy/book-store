import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateWallets1795697615879 implements MigrationInterface {
  name = 'CreateWallets1795697615879';
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "wallets" (
        "id" SERIAL NOT NULL,
        "balance" integer NOT NULL DEFAULT '0',
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        "user_id" integer NOT NULL,
        CONSTRAINT "REL_92558c08091598f7a4439586cd" UNIQUE ("user_id"),
        CONSTRAINT "CHK_85653df8d42151cc73643e0534" CHECK ("balance" >= 0),
        CONSTRAINT "PK_8402e5df5a30a229380e83e4f7e" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TYPE "public"."wallet_transactions_type_enum"
      AS ENUM('DEPOSIT', 'TRANSFER_IN', 'TRANSFER_OUT')
    `);
    await queryRunner.query(`
      CREATE TABLE "wallet_transactions" (
        "id" SERIAL NOT NULL,
        "type" "public"."wallet_transactions_type_enum" NOT NULL,
        "amount" integer NOT NULL,
        "balanceAfter" integer NOT NULL,
        "idempotencyKey" character varying(100),
        "relatedWalletId" integer,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "walletId" integer NOT NULL,
        CONSTRAINT "PK_5120f131bde2cda940ec1a621db" PRIMARY KEY ("id")
      )
    `);
    // Создаём уникальный индекс для защиты от повторных операций.
    await queryRunner.query(`
      CREATE UNIQUE INDEX "IDX_b5f52eb1485232a14b489b164b"
      ON "wallet_transactions" ("walletId", "idempotencyKey")
    `);
    // Создаём индекс для получения истории транзакций по кошельку и дате.
    await queryRunner.query(`
      CREATE INDEX "IDX_5f90b0972a69334dfc7ff9c8ea"
      ON "wallet_transactions" ("walletId", "createdAt")
    `);
    await queryRunner.query(`
      ALTER TABLE "wallets"
      ADD CONSTRAINT "FK_92558c08091598f7a4439586cda"
      FOREIGN KEY ("user_id")
      REFERENCES "users"("id")
      ON DELETE CASCADE ON UPDATE NO ACTION
    `);
    await queryRunner.query(`
      ALTER TABLE "wallet_transactions"
      ADD CONSTRAINT "FK_8a94d9d61a2b05123710b325fbf"
      FOREIGN KEY ("walletId")
      REFERENCES "wallets"("id")
      ON DELETE RESTRICT ON UPDATE NO ACTION
    `);
  }
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "wallet_transactions"
      DROP CONSTRAINT "FK_8a94d9d61a2b05123710b325fbf"
    `);
    await queryRunner.query(`
      ALTER TABLE "wallets"
      DROP CONSTRAINT "FK_92558c08091598f7a4439586cda"
    `);
    await queryRunner.query(`
      DROP INDEX "public"."IDX_5f90b0972a69334dfc7ff9c8ea"
    `);
    await queryRunner.query(`
      DROP INDEX "public"."IDX_b5f52eb1485232a14b489b164b"
    `);
    await queryRunner.query(`
      DROP TABLE "wallet_transactions"
    `);
    await queryRunner.query(`
      DROP TYPE "public"."wallet_transactions_type_enum"
    `);
    await queryRunner.query(`
      DROP TABLE "wallets"
    `);
  }
}
