import { MigrationInterface, QueryRunner } from 'typeorm';
export class CreateOrderItems1792847507717 implements MigrationInterface {
  name = 'CreateOrderItems1792847507717';
  // Применяем новую структуру таблицы заказов.
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Шаг 1. Создаём таблицу для хранения позиций заказов.
    await queryRunner.query(`
      CREATE TABLE "order_items" (
        "id" SERIAL PRIMARY KEY,
        "quantity" INTEGER NOT NULL,
        "unitPrice" INTEGER NOT NULL,
        "order_id" INTEGER NOT NULL,
        "book_id" INTEGER NOT NULL,

        -- Одна книга может встречаться в заказе только один раз.
        CONSTRAINT "UQ_order_items_order_book"
          UNIQUE ("order_id", "book_id"),

        -- Связываем позицию с заказом.
        -- При удалении заказа его позиции удаляются автоматически.
        CONSTRAINT "FK_order_items_order"
          FOREIGN KEY ("order_id")
          REFERENCES "orders"("id")
          ON DELETE CASCADE,
        -- Связываем позицию с книгой.
        -- Нельзя удалить книгу, если она используется в заказе.
        CONSTRAINT "FK_order_items_book"
          FOREIGN KEY ("book_id")
          REFERENCES "books"("id")
          ON DELETE RESTRICT
      );
    `);
    // Шаг 2. Переносим старые связи заказов и книг.
    // Количество устанавливаем равным 1.
    // Цену берём из текущей таблицы books.
    await queryRunner.query(`
      INSERT INTO "order_items"
        ("order_id", "book_id", "quantity", "unitPrice")
      SELECT
        ob."order_id",
        ob."book_id",
        1,
        b."price"
      FROM "orders_books" ob
      JOIN "books" b
        ON b."id" = ob."book_id";
    `);
    // Шаг 3. Сравниваем количество записей в старой и новой таблицах.
    const oldCount = await queryRunner.query(`
      SELECT COUNT(*) AS count
      FROM "orders_books";
    `);
    const newCount = await queryRunner.query(`
      SELECT COUNT(*) AS count
      FROM "order_items";
    `);
    // Если количество отличается, останавливаем миграцию.
    if (Number(oldCount[0].count) !== Number(newCount[0].count)) {
      throw new Error('Количество записей после переноса не совпадает');
    }
    // Шаг 4. Проверяем, что каждая старая пара заказа и книги перенесена.
    const missingItems = await queryRunner.query(`
      SELECT
        ob."order_id",
        ob."book_id"
      FROM "orders_books" ob
      LEFT JOIN "order_items" oi
        ON oi."order_id" = ob."order_id"
        AND oi."book_id" = ob."book_id"
      WHERE oi."id" IS NULL;
    `);
    // Если найдены отсутствующие позиции, прерываем миграцию.
    if (missingItems.length > 0) {
      throw new Error('Обнаружены неперенесённые позиции заказов');
    }
    // Шаг 5. Удаляем старую таблицу только после проверок.
    await queryRunner.query(`
      DROP TABLE "orders_books";
    `);
  }
  // Возвращаем предыдущую структуру таблиц.
  public async down(queryRunner: QueryRunner): Promise<void> {
    // Шаг 1. Восстанавливаем старую таблицу связей.
    await queryRunner.query(`
      CREATE TABLE "orders_books" (
        "order_id" INTEGER NOT NULL,
        "book_id" INTEGER NOT NULL,
        CONSTRAINT "PK_orders_books"
          PRIMARY KEY ("order_id", "book_id"),
        CONSTRAINT "FK_orders_books_order"
          FOREIGN KEY ("order_id")
          REFERENCES "orders"("id")
          ON DELETE CASCADE
          ON UPDATE CASCADE,
        CONSTRAINT "FK_orders_books_book"
          FOREIGN KEY ("book_id")
          REFERENCES "books"("id")
          ON DELETE CASCADE
          ON UPDATE CASCADE
      );
    `);
    // Шаг 2. Восстанавливаем индексы старой таблицы.
    await queryRunner.query(`
      CREATE INDEX "IDX_orders_books_order_id"
      ON "orders_books" ("order_id");
    `);
    await queryRunner.query(`
      CREATE INDEX "IDX_orders_books_book_id"
      ON "orders_books" ("book_id");
    `);
    // Шаг 3. Возвращаем связи заказов и книг.
    // quantity и unitPrice не переносятся:
    // старая таблица не содержит таких столбцов.
    await queryRunner.query(`
      INSERT INTO "orders_books" ("order_id", "book_id")
      SELECT "order_id", "book_id"
      FROM "order_items";
    `);
    // Шаг 4. Удаляем новую таблицу после восстановления старой.
    await queryRunner.query(`
      DROP TABLE "order_items";
    `);
  }
}
