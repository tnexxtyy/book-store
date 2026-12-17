import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { User } from '../src/users/entities/user.entity';

describe('Roles (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  let userToken: string;
  let adminToken: string;
  let userId: number;

  const userEmail = `user-${Date.now()}@example.com`;
  const adminEmail = `admin-${Date.now()}@example.com`;
  const password = 'TestPassword123';

  // Получение баланса тестового пользователя
  const getUserBalance = async (): Promise<number> => {
    const response = await request(app.getHttpServer())
      .get('/wallets/me/balance')
      .set('Authorization', `Bearer ${userToken}`)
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

    // Создаём обычного пользователя и администратора
    for (const email of [userEmail, adminEmail]) {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({
          name: 'Test',
          email,
          age: 20,
          password,
        })
        .expect(201);
    }

    // Выдаём второму пользователю права администратора
    await dataSource
      .getRepository(User)
      .update({ email: adminEmail }, { role: 'admin' });

    // Авторизация обычного пользователя
    const userLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: userEmail, password })
      .expect(200);

    userToken = userLogin.body.accessToken;

    // Авторизация администратора
    const adminLogin = await request(app.getHttpServer())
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
    await request(app.getHttpServer())
      .post('/wallets/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(201);
  });

  // Проверка доступа к собственному профилю
  it('Обычный пользователь может получить свой профиль', async () => {
    const response = await request(app.getHttpServer())
      .get('/users/me')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(200);

    expect(response.body.id).toBe(userId);
    expect(response.body.email).toBe(userEmail);
  });

  it('Обычный пользователь может обновить свой профиль', async () => {
    const response = await request(app.getHttpServer())
      .patch('/users/me')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'Updated Test' })
      .expect(200);

    expect(response.body.name).toBe('Updated Test');
  });

  // Без токена административные маршруты должны возвращать 401
  it('Без токена — 401 на административных маршрутах', async () => {
    await request(app.getHttpServer()).get('/users').expect(401);

    await request(app.getHttpServer()).get(`/users/${userId}`).expect(401);

    await request(app.getHttpServer())
      .get(`/users/${userId}/orders`)
      .expect(401);

    await request(app.getHttpServer())
      .patch(`/users/${userId}`)
      .send({ name: 'Hacked Name' })
      .expect(401);

    await request(app.getHttpServer()).delete(`/users/${userId}`).expect(401);
  });

  // Обычный пользователь не должен иметь административных прав
  it('Обычный пользователь — 403 на административных маршрутах', async () => {
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/users/${userId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(`/users/${userId}/orders`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/users/${userId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .send({ name: 'Hacked Name' })
      .expect(403);

    await request(app.getHttpServer())
      .delete(`/users/${userId}`)
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });

  // Администратор имеет доступ к списку пользователей
  it('Администратор — 200', async () => {
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  // Старый маршрут создания пользователей должен отсутствовать
  it('POST /users удалён', async () => {
    await request(app.getHttpServer())
      .post('/users')
      .send({
        name: 'Another User',
        email: `another-${Date.now()}@example.com`,
        age: 20,
      })
      .expect(404);
  });

  // Обычный пользователь не может пополнить собственный кошелёк
  it('Обычный пользователь — 403 при самостоятельном пополнении', async () => {
    const balanceBefore = await getUserBalance();

    await request(app.getHttpServer())
      .post('/wallets/me/deposit')
      .set('Authorization', `Bearer ${userToken}`)
      .send({ amount: 1_000_000 })
      .expect(403);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore);
  });

  // Обычный пользователь не может использовать админское пополнение
  it('Обычный пользователь — 403 на admin deposit', async () => {
    const balanceBefore = await getUserBalance();

    await request(app.getHttpServer())
      .post(`/admin/wallets/${userId}/deposit`)
      .set('Authorization', `Bearer ${userToken}`)
      .set('idempotency-key', `user-denied-${Date.now()}`)
      .send({ amount: 100 })
      .expect(403);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore);
  });

  // Администратор может пополнить кошелёк обычного пользователя
  it('Администратор — успешное пополнение чужого кошелька', async () => {
    const balanceBefore = await getUserBalance();

    await request(app.getHttpServer())
      .post(`/admin/wallets/${userId}/deposit`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('idempotency-key', `admin-deposit-${Date.now()}`)
      .send({ amount: 100 })
      .expect(201);

    const balanceAfter = await getUserBalance();

    expect(balanceAfter).toBe(balanceBefore + 100);
  });

  // Очистка тестовых данных
  afterAll(async () => {
    try {
      if (dataSource?.isInitialized) {
        // Удаляем транзакции тестовых кошельков
        await dataSource.query(
          `
          WITH test_wallets AS (
            SELECT w.id
            FROM wallets w
            INNER JOIN users u ON u.id = w.user_id
            WHERE u.email IN ($1, $2)
          )
          DELETE FROM wallet_transactions
          WHERE "walletId" IN (SELECT id FROM test_wallets)
             OR "relatedWalletId" IN (SELECT id FROM test_wallets)
          `,
          [userEmail, adminEmail],
        );

        // Удаляем кошельки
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

        // Удаляем тестовых пользователей
        await dataSource
          .getRepository(User)
          .delete([{ email: userEmail }, { email: adminEmail }]);
      }
    } finally {
      await app?.close();
    }
  });
});
