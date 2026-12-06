import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

// Группируем Е2Е- тесты кошельков
describe('Wallets(e2e)', () => {
  //Экземпляр NestJs приложения
  let app: INestApplication;

  //Подключение к PostgreSQL для выполнения SQL-запросов
  let dataSource: DataSource;

  //Создаем короткую функцию для отправки HTTP-запросов
  const api = () => request(app.getHttpServer());

  //Запускаем приложение один раз перед всеми тестами
  beforeAll(async () => {
    //Создаем тестовый модуль на основе главного модуля приложения
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    //Создаем экзепляр NestJS-приложения
    app = moduleRef.createNestApplication();

    //Подключаем глобальную валидацию,как в основном приложении
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );

    //Инициализируем приложение
    await app.init();

    //Получаем подключение к PostgreSQL из NestJS DI-контейнера
    dataSource = app.get(DataSource);
  });

  // Очищаем тестовые данные перед каждым тестом
  beforeEach(async () => {
    await dataSource.query(
      'TRUNCATE wallet_transactions, wallets, users RESTART IDENTITY CASCADE',
    );
  });

  //Закрываем приложение после завершения всех тестов
  afterAll(async () => {
    await app.close();
  });

  //Проверяем,что пять параллельных переводов выполняются успешно
  it('5 параллельных переводов выполняются успешно', async () => {
    //Создаем пользователя-отправителя в PostgreSQl и получаем его ID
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

    //Создаем два кошелька:
    // у отправителя 100,у получателя 0
    await dataSource.query(
      `
    INSERT INTO wallets (user_id,balance)
    VALUES ($1,100),($2,0)`,
      [sender.id, recipient.id],
    );

    // Отправляем пять HTTP-запросов одновременно
    const responses = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        api()
          //Вызываем endpoint перевода денег
          .post('/wallets/me/transfer')
          .set('Authorization', `Bearer ${accessToken}`)
          //Передаем уникальный ключ идемпотентности для каждого перевода
          .set('Idempotency-Key', `parallel-transfer-${index}`)

          //Предаем id получателя и сумму перевода
          .send({
            toUserId: recipient.id,
            amount: 10,
          }),
      ),
    );

    //Получаем HTTP-статусы всех пяти ответов
    const statuses = responses.map((response) => response.status);

    //Проверяем что все 5 запросов завершились статусом 201
    expect(statuses).toEqual([201, 201, 201, 201, 201]);

    //Получаем реальные балансы обоих кошельков из PostgreSQL
    const balances = (await dataSource.query(
      `SELECT user_id, balance
    FROM wallets
    WHERE user_id IN ($1, $2)`,
      [sender.id, recipient.id],
    )) as { user_id: number; balance: number }[];

    //Находим кошелек отправителя в полученном массиве
    const senderBalance = balances.find(
      (wallet) => wallet.user_id === sender.id,
    );

    //Находм кошелек в полученном массиве
    const recipientBalance = balances.find(
      (wallet) => wallet.user_id === recipient.id,
    );
    //Проверяем что у отправителя осталось 50
    expect(Number(senderBalance?.balance)).toBe(50);

    //Проверяем что у получателя осталось 50
    expect(Number(recipientBalance?.balance)).toBe(50);
  });
});
