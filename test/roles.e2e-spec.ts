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

  const userEmail = `user-${Date.now()}@example.com`;
  const adminEmail = `admin-${Date.now()}@example.com`;
  const password = 'TestPassword123';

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

    await dataSource
      .getRepository(User)
      .update({ email: adminEmail }, { role: 'admin' });

    const userLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: userEmail, password });

    userToken = userLogin.body.accessToken;

    const adminLogin = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: adminEmail, password });

    adminToken = adminLogin.body.accessToken;

    expect(userToken).toBeTruthy();
    expect(adminToken).toBeTruthy();
  });

  it('Без токена — 401', async () => {
    await request(app.getHttpServer()).get('/users').expect(401);
  });

  it('Обычный пользователь — 403', async () => {
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });

  it('Администратор — 200', async () => {
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  afterAll(async () => {
    try {
      if (dataSource?.isInitialized) {
        await dataSource
          .getRepository(User)
          .delete([{ email: userEmail }, { email: adminEmail }]);
      }
    } finally {
      await app?.close();
    }
  });
});
