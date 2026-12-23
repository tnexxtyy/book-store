import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

describe('Wallets(e2e)', () => {
  let app: INestApplication;

  let dataSource: DataSource;

  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    await app.init();

    dataSource = app.get(DataSource);
  });

  // Изолируем тесты, чтобы предыдущие операции не влияли на результаты.
  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE wallet_transactions, wallets, users RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('5 параллельных переводов выполняются успешно', async () => {
    const senderResponse = await api().post('/auth/register').send({
      name: 'Sender',
      email: 'sender@example.com',
      age: 25,
      password: 'SenderTest123!',
    });

    const recipientResponse = await api().post('/auth/register').send({
      name: 'Recipient',
      email: 'recipient@example.com',
      age: 25,
      password: 'RecipientTest123!',
    });

    expect(senderResponse.status).toBe(201);
    expect(recipientResponse.status).toBe(201);

    const sender = senderResponse.body;
    const recipient = recipientResponse.body;
    const loginResponse = await api().post('/auth/login').send({
      email: 'sender@example.com',
      password: 'SenderTest123!',
    });

    expect(loginResponse.status).toBe(200);

    const accessToken = loginResponse.body.accessToken;

    await dataSource.query(
      `
    INSERT INTO wallets (user_id,balance)
    VALUES ($1,100),($2,0)`,
      [sender.id, recipient.id],
    );

    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        api()
          .post('/wallets/me/transfer')
          .set('Authorization', `Bearer ${accessToken}`)
          // Уникальные ключи обеспечивают независимость параллельных переводов.
          .set('Idempotency-Key', `parallel-transfer-${index}`)

          .send({
            toUserId: recipient.id,
            amount: 10,
          }),
      ),
    );

    const statuses = responses.map((response) => response.status);

    expect(statuses).toEqual([201, 201, 201, 201, 201]);

    const balances = (await dataSource.query(
      `SELECT user_id, balance
    FROM wallets
    WHERE user_id IN ($1, $2)`,
      [sender.id, recipient.id],
    )) as { user_id: number; balance: number }[];

    const senderBalance = balances.find(
      (wallet) => wallet.user_id === sender.id,
    );

    const recipientBalance = balances.find(
      (wallet) => wallet.user_id === recipient.id,
    );
    expect(Number(senderBalance?.balance)).toBe(50);

    expect(Number(recipientBalance?.balance)).toBe(50);
  });
});
