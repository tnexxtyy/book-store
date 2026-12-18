import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';

describe('Orders (e2e)', () => {
  let app: INestApplication;
  let userToken: string;
  let adminToken: string;

  const api = () => request(app.getHttpServer());

  const userAuth = () => `Bearer ${userToken}`;
  const adminAuth = () => `Bearer ${adminToken}`;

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
  });

  afterAll(() => app.close());

  beforeEach(async () => {
    await app
      .get(DataSource)
      .query(
        'TRUNCATE order_items, orders, books, authors, users RESTART IDENTITY CASCADE',
      );
  });

  // Создание тестового пользователя и получение JWT.
  async function createUser(email: string, role = 'user') {
    const password = 'TestPassword123';

    const user = await api()
      .post('/auth/register')
      .send({
        name: 'Test User',
        email,
        age: 20,
        password,
      })
      .expect(201);

    // Администратор создаётся только в тестовой БД.
    if (role === 'admin') {
      await app
        .get(DataSource)
        .query('UPDATE users SET role = $1 WHERE id = $2', [
          'admin',
          user.body.id,
        ]);
    }

    const login = await api()
      .post('/auth/login')
      .send({ email, password })
      .expect(200);

    expect(login.body.accessToken).toBeTruthy();

    return {
      userId: user.body.id as number,
      token: login.body.accessToken as string,
    };
  }

  // Подготовка книги и пользователей.
  async function seed(stock: number, price = 500) {
    // Сначала создаём пользователей и получаем токены
    const user = await createUser('ivan@example.com');

    const admin = await createUser('admin@example.com', 'admin');

    userToken = user.token;
    adminToken = admin.token;

    // Создание автора от имени администратора
    const author = await api()
      .post('/authors')
      .set('Authorization', adminAuth())
      .send({
        name: 'George Orwell',
        country: 'UK',
        birthYear: 1903,
      })
      .expect(201);

    // Создание книги от имени администратора
    const book = await api()
      .post('/books')
      .set('Authorization', adminAuth())
      .send({
        title: '1984',
        description: 'Novel',
        price,
        publishedYear: 1949,
        stock,
        authorId: author.body.id,
      })
      .expect(201);

    return {
      bookId: book.body.id as number,
      userId: user.userId,
    };
  }

  it('не продаёт последний экземпляр дважды', async () => {
    const { bookId } = await seed(1);

    const statuses = await Promise.all(
      [1, 2].map(() =>
        api()
          .post('/orders')
          .set('Authorization', userAuth())
          .send({
            items: [{ bookId, quantity: 1 }],
          })
          .then((res) => res.status),
      ),
    );

    expect(statuses.sort((a, b) => a - b)).toEqual([201, 409]);

    const book = await api().get(`/books/${bookId}`).expect(200);

    expect(book.body.stock).toBe(0);
  });

  it('отмена возвращает остаток один раз', async () => {
    const { bookId } = await seed(2);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .send({ status: 'cancelled' })
      .expect(200);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .send({ status: 'cancelled' })
      .expect(200);

    const book = await api().get(`/books/${bookId}`).expect(200);

    expect(book.body.stock).toBe(2);
  });

  it('заказ с количеством списывает нужное число экземпляров и считает сумму', async () => {
    const { bookId } = await seed(10, 300);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 3 }],
      })
      .expect(201);

    expect(order.body.totalPrice).toBe(900);
    expect(order.body.items[0].quantity).toBe(3);
    expect(order.body.items[0].unitPrice).toBe(300);

    const book = await api().get(`/books/${bookId}`).expect(200);

    expect(book.body.stock).toBe(7);
  });

  it('если одной из книг не хватает — 409 и остатки других книг не меняются', async () => {
    const { bookId: enough } = await seed(5);

    const author = await api().get('/authors').expect(200);

    const scarce = await api()
      .post('/books')
      .set('Authorization', adminAuth())
      .send({
        title: 'Rare',
        description: 'Single copy',
        price: 100,
        publishedYear: 2000,
        stock: 0,
        authorId: author.body[0].id,
      })
      .expect(201);

    await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [
          { bookId: enough, quantity: 1 },
          { bookId: scarce.body.id, quantity: 1 },
        ],
      })
      .expect(409);

    const book = await api().get(`/books/${enough}`).expect(200);

    expect(book.body.stock).toBe(5);
  });

  it('несуществующая книга — 404 и остатки не меняются', async () => {
    const { bookId } = await seed(3);

    await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [
          { bookId, quantity: 1 },
          { bookId: 999999, quantity: 1 },
        ],
      })
      .expect(404);

    const book = await api().get(`/books/${bookId}`).expect(200);

    expect(book.body.stock).toBe(3);
  });

  it('повтор id книги в заказе — 400', async () => {
    const { bookId } = await seed(3);

    await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [
          { bookId, quantity: 1 },
          { bookId, quantity: 1 },
        ],
      })
      .expect(400);
  });

  it('из cancelled нельзя выйти, paid → new — 400', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .send({ status: 'paid' })
      .expect(200);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .send({ status: 'new' })
      .expect(400);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .send({ status: 'cancelled' })
      .expect(200);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .send({ status: 'paid' })
      .expect(400);
  });

  it('удалить можно только отменённый заказ', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .delete(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .expect(400);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .send({ status: 'cancelled' })
      .expect(200);

    await api()
      .delete(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .expect(204);
  });

  it('встречные заказы [1,2] и [2,1] не дают 500', async () => {
    const { bookId: first } = await seed(20);

    const author = await api().get('/authors').expect(200);

    const second = await api()
      .post('/books')
      .set('Authorization', adminAuth())
      .send({
        title: 'Animal Farm',
        description: 'Fable',
        price: 200,
        publishedYear: 1945,
        stock: 20,
        authorId: author.body[0].id,
      })
      .expect(201);

    const statuses = await Promise.all(
      Array.from({ length: 10 }).flatMap(() => [
        api()
          .post('/orders')
          .set('Authorization', userAuth())
          .send({
            items: [
              { bookId: first, quantity: 1 },
              { bookId: second.body.id, quantity: 1 },
            ],
          })
          .then((res) => res.status),

        api()
          .post('/orders')
          .set('Authorization', userAuth())
          .send({
            items: [
              { bookId: second.body.id, quantity: 1 },
              { bookId: first, quantity: 1 },
            ],
          })
          .then((res) => res.status),
      ]),
    );

    for (const status of statuses) {
      expect([201, 409]).toContain(status);
    }
  });

  it('книгу из заказа нельзя удалить — 409', async () => {
    const { bookId } = await seed(3);

    await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .delete(`/books/${bookId}`)
      .set('Authorization', adminAuth())
      .expect(409);

    await api().get(`/books/${bookId}`).expect(200);
  });

  // ==========================================
  // ПРОВЕРКИ БЕЗОПАСНОСТИ ИЗ CODE REVIEW
  // ==========================================

  it('запросы к заказам без токена — 401', async () => {
    await api()
      .post('/orders')
      .send({ items: [{ bookId: 1, quantity: 1 }] })
      .expect(401);

    await api().get('/orders').expect(401);

    await api().get('/orders/1').expect(401);

    await api().get('/users/1/orders').expect(401);

    await api().patch('/orders/1').send({ status: 'cancelled' }).expect(401);

    await api().delete('/orders/1').expect(401);
  });

  it('пользователь не может передать userId в теле заказа — 400', async () => {
    const { bookId, userId } = await seed(3);

    await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        userId,
        items: [{ bookId, quantity: 1 }],
      })
      .expect(400);
  });

  it('заказ создаётся от имени пользователя из токена', async () => {
    const { bookId, userId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    expect(order.body.user.id).toBe(userId);
  });

  it('пользователь может посмотреть собственный заказ', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .get(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .expect(200);
  });

  it('чужой заказ нельзя посмотреть, изменить или удалить — 403', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    const stranger = await createUser('stranger@example.com');

    const strangerAuth = `Bearer ${stranger.token}`;

    await api()
      .get(`/orders/${order.body.id}`)
      .set('Authorization', strangerAuth)
      .expect(403);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', strangerAuth)
      .send({ status: 'cancelled' })
      .expect(403);

    await api()
      .delete(`/orders/${order.body.id}`)
      .set('Authorization', strangerAuth)
      .expect(403);

    const unchanged = await api()
      .get(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .expect(200);

    expect(unchanged.body.status).toBe('new');
  });

  it('пользователь видит только список своих заказов', async () => {
    const { bookId, userId } = await seed(3);

    const stranger = await createUser('stranger@example.com');

    const ownOrder = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .post('/orders')
      .set('Authorization', `Bearer ${stranger.token}`)
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    const orders = await api()
      .get(`/users/${userId}/orders`)
      .set('Authorization', userAuth())
      .expect(200);

    expect(orders.body).toHaveLength(1);
    expect(orders.body[0].id).toBe(ownOrder.body.id);

    await api()
      .get(`/users/${stranger.userId}/orders`)
      .set('Authorization', userAuth())
      .expect(403);
  });

  it('обычный пользователь не может установить paid — 403', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .send({ status: 'paid' })
      .expect(403);

    const unchanged = await api()
      .get(`/orders/${order.body.id}`)
      .set('Authorization', userAuth())
      .expect(200);

    expect(unchanged.body.status).toBe('new');
  });

  it('администратор может установить paid', async () => {
    const { bookId } = await seed(3);

    const order = await api()
      .post('/orders')
      .set('Authorization', userAuth())
      .send({
        items: [{ bookId, quantity: 1 }],
      })
      .expect(201);

    const paid = await api()
      .patch(`/orders/${order.body.id}`)
      .set('Authorization', adminAuth())
      .send({ status: 'paid' })
      .expect(200);

    expect(paid.body.status).toBe('paid');
  });

  it('список всех заказов доступен только администратору', async () => {
    await seed(3);

    await api().get('/orders').set('Authorization', userAuth()).expect(403);

    await api().get('/orders').set('Authorization', adminAuth()).expect(200);
  });
});
