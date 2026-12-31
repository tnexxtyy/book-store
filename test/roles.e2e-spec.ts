import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { User } from '../src/users/entities/user.entity';
import { createAdmin } from '../scripts/seed-admin-core';
describe('Roles (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let userToken: string;
  let adminToken: string;
  let userId: number;

  const api = () => request(app.getHttpServer());

  const userEmail = `user-${Date.now()}@example.com`;
  const adminEmail = `admin-${Date.now()}@example.com`;
  const deletionTestEmails: string[] = [];
  const password = 'TestPassword123';

  const userAuth = () => `Bearer ${userToken}`;
  const adminAuth = () => `Bearer ${adminToken}`;

  // Получение баланса тестового пользователя
  const getUserBalance = async (): Promise<number> => {
    const response = await api()
      .get('/wallets/me/balance')
      .set('Authorization', userAuth())
      .expect(200);

    const balance = Number(response.text);

    expect(Number.isFinite(balance)).toBe(true);

    return balance;
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();

    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);

    // Создаём обычного пользователя
    await api()
      .post('/auth/register')
      .send({
        name: 'Test',
        email: userEmail,
        age: 20,
        password,
      })
      .expect(201);

    // Создаём администратора через seed
    await createAdmin(dataSource, adminEmail, password);

    // Авторизация обычного пользователя
    const userLogin = await api()
      .post('/auth/login')
      .send({ email: userEmail, password })
      .expect(200);

    userToken = userLogin.body.accessToken;

    // Авторизация администратора
    const adminLogin = await api()
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);

    adminToken = adminLogin.body.accessToken;

    expect(userToken).toBeTruthy();
    expect(adminToken).toBeTruthy();

    // Получаем ID обычного пользователя
    const user = await dataSource
      .getRepository(User)
      .findOneByOrFail({ email: userEmail });

    userId = user.id;

    // Создаём кошелёк обычному пользователю
    await api()
      .post('/wallets/me')
      .set('Authorization', userAuth())
      .expect(201);
  });

  // ==========================================
  // ПРОВЕРКИ ПОЛЬЗОВАТЕЛЕЙ
  // ==========================================

  it('Обычный пользователь может получить свой профиль', async () => {
    const response = await api()
      .get('/users/me')
      .set('Authorization', userAuth())
      .expect(200);

    expect(response.body.id).toBe(userId);
    expect(response.body.email).toBe(userEmail);
  });

  it('Обычный пользователь может обновить свой профиль', async () => {
    const response = await api()
      .patch('/users/me')
      .set('Authorization', userAuth())
      .send({ name: 'Updated Test' })
      .expect(200);

    expect(response.body.name).toBe('Updated Test');
  });

  it('Без токена — 401 на административных маршрутах', async () => {
    await api().get('/users').expect(401);

    await api().get(`/users/${userId}`).expect(401);

    await api().get(`/users/${userId}/orders`).expect(401);

    await api()
      .patch(`/users/${userId}`)
      .send({ name: 'Hacked Name' })
      .expect(401);

    await api().delete(`/users/${userId}`).expect(401);
  });

  it('Обычный пользователь — 403 на административных маршрутах', async () => {
    await api().get('/users').set('Authorization', userAuth()).expect(403);

    await api()
      .get(`/users/${userId}`)
      .set('Authorization', userAuth())
      .expect(403);

    // Просмотр собственных заказов разрешён
    await api()
      .get(`/users/${userId}/orders`)
      .set('Authorization', userAuth())
      .expect(200);

    await api()
      .patch(`/users/${userId}`)
      .set('Authorization', userAuth())
      .send({ name: 'Hacked Name' })
      .expect(403);

    await api()
      .delete(`/users/${userId}`)
      .set('Authorization', userAuth())
      .expect(403);
  });

  it('Администратор — 200', async () => {
    await api().get('/users').set('Authorization', adminAuth()).expect(200);
  });

  it('не создаёт дубликат администратора при повторном seed', async () => {
    await createAdmin(dataSource, adminEmail, 'AnotherPassword123!');

    const count = await dataSource
      .getRepository(User)
      .countBy({ email: adminEmail });

    expect(count).toBe(1);

    await api()
      .post('/auth/login')
      .send({ email: adminEmail, password })
      .expect(200);
  });
  it('не повышает права обычного пользователя через seed', async () => {
    await expect(createAdmin(dataSource, userEmail, password)).rejects.toThrow(
      'Email уже занят обычным пользователем',
    );

    const user = await dataSource
      .getRepository(User)
      .findOneBy({ email: userEmail });

    expect(user?.role).toBe('user');
  });
  it('отзывает права администратора при изменении роли', async () => {
    await dataSource
      .getRepository(User)
      .update({ email: adminEmail }, { role: 'user' });

    try {
      await api().get('/users').set('Authorization', adminAuth()).expect(403);

      await api()
        .get('/users/me')
        .set('Authorization', adminAuth())
        .expect(200);
    } finally {
      await dataSource
        .getRepository(User)
        .update({ email: adminEmail }, { role: 'admin' });
    }
  });

  it('POST /users удалён', async () => {
    await api()
      .post('/users')
      .send({
        name: 'Another User',
        email: `another-${Date.now()}@example.com`,
        age: 20,
      })
      .expect(404);
  });

  // ==========================================
  // ПРОВЕРКИ КОШЕЛЬКОВ
  // ==========================================

  it('Обычный пользователь — 403 при самостоятельном пополнении', async () => {
    const balanceBefore = await getUserBalance();

    await api()
      .post('/wallets/me/deposit')
      .set('Authorization', userAuth())
      .send({ amount: 1_000_000 })
      .expect(403);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore);
  });

  it('Обычный пользователь — 403 на admin deposit', async () => {
    const balanceBefore = await getUserBalance();

    await api()
      .post(`/admin/wallets/${userId}/deposit`)
      .set('Authorization', userAuth())
      .set('idempotency-key', `user-denied-${Date.now()}`)
      .send({ amount: 100 })
      .expect(403);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore);
  });

  it('Администратор — успешное пополнение чужого кошелька', async () => {
    const balanceBefore = await getUserBalance();

    await api()
      .post(`/admin/wallets/${userId}/deposit`)
      .set('Authorization', adminAuth())
      .set('idempotency-key', `admin-deposit-${Date.now()}`)
      .send({ amount: 100 })
      .expect(201);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore + 100);
  });
  it('возвращает 409 при наличии транзакции', async () => {
    await api()
      .post(`/admin/wallets/${userId}/deposit`)
      .set('Authorization', adminAuth())
      .set('Idempotency-Key', 'deposit-before-user-deletion')
      .send({ amount: 100 })
      .expect(201);

    await api()
      .delete(`/users/${userId}`)
      .set('Authorization', adminAuth())
      .expect(409);
    await api()
      .get(`/users/${userId}`)
      .set('Authorization', adminAuth())
      .expect(200);

    const history = await api()
      .get('/wallets/me/transactions')
      .set('Authorization', userAuth())
      .expect(200);

    expect(history.body).toContainEqual(
      expect.objectContaining({
        type: 'DEPOSIT',
        amount: 100,
        idempotencyKey: 'deposit-before-user-deletion',
      }),
    );
  });
  it.each([
    { scenario: 'без кошелька', hasWallet: false },
    { scenario: 'с пустым кошельком', hasWallet: true },
  ])('удаляет пользователя $scenario', async ({ hasWallet }) => {
    const email = `delete-${hasWallet}-${Date.now()}@example.com`;
    deletionTestEmails.push(email);

    const registration = await api()
      .post('/auth/register')
      .send({ name: 'Delete Test', age: 20, email, password })
      .expect(201);

    const id = registration.body.id;

    const login = await api()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    const refreshToken = login.body.refreshToken;

    if (hasWallet) {
      await api()
        .post('/wallets/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(201);
    }

    await api()
      .delete(`/users/${id}`)
      .set('Authorization', adminAuth())
      .expect(204);

    await api()
      .get(`/users/${id}`)
      .set('Authorization', adminAuth())
      .expect(404);

    await api().post('/auth/refresh').send({ refreshToken }).expect(401);

    await api()
      .get('/users/me')
      .set('Authorization', `Bearer ${login.body.accessToken}`)
      .expect(401);
  });

  // ==========================================
  // НОВЫЕ ТЕСТЫ КНИГ И АВТОРОВ
  // ==========================================

  describe('Books and authors access control', () => {
    let authorId = 0;
    let bookId = 0;

    const authorData = {
      name: 'Review Author',
      country: 'UK',
      birthYear: 1903,
    };

    const bookData = () => ({
      title: 'Review Book',
      description: 'Test book',
      price: 500,
      publishedYear: 1949,
      stock: 10,
      authorId,
    });

    // Администратор создаёт тестового автора и книгу
    beforeEach(async () => {
      authorId = 0;
      bookId = 0;

      const author = await api()
        .post('/authors')
        .set('Authorization', adminAuth())
        .send(authorData)
        .expect(201);

      authorId = author.body.id;

      const book = await api()
        .post('/books')
        .set('Authorization', adminAuth())
        .send(bookData())
        .expect(201);

      bookId = book.body.id;
    });

    // Очистка после каждого теста
    afterEach(async () => {
      if (bookId) {
        await api()
          .delete(`/books/${bookId}`)
          .set('Authorization', adminAuth())
          .expect(204);
      }

      if (authorId) {
        await api()
          .delete(`/authors/${authorId}`)
          .set('Authorization', adminAuth())
          .expect(204);
      }
    });

    // Проверка запрета записи
    async function checkWriteDenied(
      headers: Record<string, string>,
      status: 401 | 403,
    ) {
      await api().post('/books').set(headers).send(bookData()).expect(status);

      await api()
        .patch(`/books/${bookId}`)
        .set(headers)
        .send({ title: 'Forbidden title' })
        .expect(status);

      await api().delete(`/books/${bookId}`).set(headers).expect(status);

      await api().post('/authors').set(headers).send(authorData).expect(status);

      await api()
        .patch(`/authors/${authorId}`)
        .set(headers)
        .send({ name: 'Forbidden name' })
        .expect(status);

      await api().delete(`/authors/${authorId}`).set(headers).expect(status);

      // Проверяем сохранность данных
      const book = await api().get(`/books/${bookId}`).expect(200);

      expect(book.body.title).toBe(bookData().title);

      const author = await api().get(`/authors/${authorId}`).expect(200);

      expect(author.body.name).toBe(authorData.name);
    }

    // НОВЫЙ ТЕСТ 1
    it('POST /books и остальные операции записи без токена — 401', async () => {
      await checkWriteDenied({}, 401);
    });

    // НОВЫЙ ТЕСТ 2
    it('POST /books и остальные операции записи с токеном пользователя — 403', async () => {
      await checkWriteDenied({ Authorization: userAuth() }, 403);
    });

    // НОВЫЙ ТЕСТ 3
    it('Чтение книг и авторов доступно всем', async () => {
      const headers: Record<string, string>[] = [
        {},
        { Authorization: userAuth() },
        { Authorization: adminAuth() },
      ];

      for (const header of headers) {
        await api().get('/books').set(header).expect(200);

        await api().get(`/books/${bookId}`).set(header).expect(200);

        await api().get('/authors').set(header).expect(200);

        await api().get(`/authors/${authorId}`).set(header).expect(200);
      }
    });

    // НОВЫЙ ТЕСТ 4
    it('Администратор может создавать, изменять и удалять книги и авторов', async () => {
      const book = await api()
        .patch(`/books/${bookId}`)
        .set('Authorization', adminAuth())
        .send({ title: 'Updated Book' })
        .expect(200);

      expect(book.body.title).toBe('Updated Book');

      const author = await api()
        .patch(`/authors/${authorId}`)
        .set('Authorization', adminAuth())
        .send({ name: 'Updated Author' })
        .expect(200);

      expect(author.body.name).toBe('Updated Author');

      await api()
        .delete(`/books/${bookId}`)
        .set('Authorization', adminAuth())
        .expect(204);

      bookId = 0;

      await api()
        .delete(`/authors/${authorId}`)
        .set('Authorization', adminAuth())
        .expect(204);

      authorId = 0;
    });
  });

  // ==========================================
  // ОЧИСТКА ТЕСТОВЫХ ДАННЫХ
  // ==========================================

  afterAll(async () => {
    try {
      if (dataSource?.isInitialized) {
        await dataSource.query(
          `
          WITH test_wallets AS (
            SELECT w.id
            FROM wallets w
            INNER JOIN users u ON u.id = w.user_id
            WHERE u.email IN ($1, $2)
          )
          DELETE FROM wallet_transactions
          WHERE "walletId" IN (
            SELECT id FROM test_wallets
          )
          OR "relatedWalletId" IN (
            SELECT id FROM test_wallets
          )
          `,
          [userEmail, adminEmail],
        );

        await dataSource.query(
          `
          DELETE FROM wallets
          WHERE user_id IN (
            SELECT id FROM users
            WHERE email IN ($1, $2)
          )
          `,
          [userEmail, adminEmail],
        );

        await dataSource
          .getRepository(User)
          .delete([
            { email: userEmail },
            { email: adminEmail },
            ...deletionTestEmails.map((email) => ({ email })),
          ]);
      }
    } finally {
      await app?.close();
    }
  });
});
