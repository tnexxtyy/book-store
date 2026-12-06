# Book Store API

REST API для книжного магазина на **NestJS**, **TypeScript**, **PostgreSQL** и **TypeORM**. Проект включает управление книгами, авторами и заказами, JWT-аутентификацию, систему пользовательских кошельков и кеширование.

## Возможности

### Books
- CRUD книг.
- Поиск по названию.
- Фильтрация по автору.
- Сортировка и пагинация.
- Cursor pagination.

### Authors
- CRUD авторов.
- Получение связанных книг.
- Пагинация списка авторов.
- Очистка кеша после изменений.

### Users
- CRUD пользователей.
- Проверка уникальности email.
- Получение заказов пользователя.
- Хранение паролей в виде bcrypt-хешей.

### Authentication
- Регистрация пользователей.
- Авторизация по email и паролю.
- Хеширование паролей с помощью bcrypt.
- JWT-аутентификация.
- Защита маршрутов с помощью JWT Guard.
- Получение ID текущего пользователя из JWT, а не из URL.

### Orders
- Создание и просмотр заказов.
- Изменение статуса.
- Отмена заказов.
- Получение заказов пользователя.

### Stock management
- Проверка наличия книг.
- Списание остатков при создании заказа.
- Возврат остатков при отмене заказа.

### Wallet
- Создание кошелька пользователя.
- Получение баланса.
- История транзакций.
- Пополнение баланса.
- Переводы между пользователями.
- Запрет отрицательного баланса.
- Защита от повторного выполнения запросов с помощью `Idempotency-Key`.
- Использование транзакций PostgreSQL и блокировок записей.

### Infrastructure
- Redis-кеширование.
- Инвалидация кеша после изменения данных.
- TypeORM migrations.
- DTO и проверка входящих данных.
- Обработка HTTP-ошибок.

## Технологии

| Технология | Назначение |
|---|---|
| Node.js | Среда выполнения, версия 24.20.0 |
| TypeScript | Типизация |
| NestJS | Backend-фреймворк |
| PostgreSQL | Реляционная база данных |
| TypeORM | Работа с базой данных |
| Redis | Кеширование |
| Docker | Запуск контейнеров |
| JWT | Аутентификация |
| Passport | Проверка JWT |
| bcrypt | Хеширование паролей |
| class-validator | Валидация DTO |
| class-transformer | Преобразование данных |
| Jest | Тестирование |

## Установка

```bash
git clone https://github.com/tnexxtyy/book-store.git
cd book-store
npm install
```

## Настройка окружения

Создай файл `.env` в корне проекта.

Пример настроек:

```env
DB_HOST=localhost
DB_PORT=5432
DB_USERNAME=postgres
DB_PASSWORD=your_password
DB_NAME=book_store

JWT_SECRET=your_long_random_secret
JWT_EXPIRES_IN=15m
```

Укажи собственные значения для подключения к PostgreSQL и JWT.

**Не загружай `.env` на GitHub.** Не публикуй секреты и пароли.

## База данных

Создай базу данных PostgreSQL с именем `book_store`.

Проверь настройки подключения:
- `data-source.ts` — для миграций.
- `src/app.module.ts` — для приложения.

Выполни миграции:

```bash
npm run migration:run
```

Новые миграции создавай через CLI, например:

```bash
npm run migration:generate -- src/migrations/AddBookDetails
```

## Запуск

Режим разработки:

```bash
npm run start:dev
```

Сборка:

```bash
npm run build
```

Запуск собранного приложения:

```bash
npm run start:prod
```

По умолчанию API доступен по адресу:

`http://localhost:3000`

## Основные маршруты

### Books

| Метод | Маршрут | Описание |
|---|---|---|
| GET | `/books` | Список книг |
| GET | `/books/:id` | Книга по ID |
| POST | `/books` | Создать книгу |
| PATCH | `/books/:id` | Обновить книгу |
| DELETE | `/books/:id` | Удалить книгу |

### Authors

| Метод | Маршрут | Описание |
|---|---|---|
| GET | `/authors` | Список авторов |
| POST | `/authors` | Создать автора |
| GET | `/authors/:id` | Автор с книгами |
| PATCH | `/authors/:id` | Обновить автора |
| DELETE | `/authors/:id` | Удалить автора без книг |

### Users

| Метод | Маршрут | Описание |
|---|---|---|
| GET | `/users` | Список пользователей |
| POST | `/users` | Создать пользователя |
| GET | `/users/:id` | Пользователь с заказами |
| PATCH | `/users/:id` | Обновить пользователя |
| DELETE | `/users/:id` | Удалить пользователя без заказов |
| GET | `/users/:id/orders` | Заказы пользователя |

### Authentication

| Метод | Маршрут | Описание |
|---|---|---|
| POST | `/auth/register` | Регистрация |
| POST | `/auth/login` | Авторизация и получение JWT |

### Orders

| Метод | Маршрут | Описание |
|---|---|---|
| GET | `/orders` | Список заказов |
| GET | `/orders/:id` | Заказ с позициями |
| POST | `/orders` | Создать заказ |
| PATCH | `/orders/:id` | Изменить статус |
| DELETE | `/orders/:id` | Удалить отменённый заказ |

### Wallet

Все маршруты кошелька требуют JWT-токен в заголовке `Authorization: Bearer <token>`.

| Метод | Маршрут | Описание |
|---|---|---|
| POST | `/wallets/me` | Создать свой кошелёк |
| GET | `/wallets/me/balance` | Получить баланс |
| GET | `/wallets/me/transactions` | История транзакций |
| POST | `/wallets/me/deposit` | Пополнить баланс |
| POST | `/wallets/me/transfer` | Перевести деньги пользователю |

ID владельца кошелька определяется по JWT-токену. Передать чужой `userId` через URL нельзя.

Для операций пополнения и перевода используется заголовок:

```http
Idempotency-Key: unique-operation-id
```

Он позволяет защититься от повторного выполнения одной операции при повторной отправке запроса.

## Примеры запросов

### Регистрация

`POST /auth/register`

```json
{
  "name": "Ivan",
  "email": "ivan@example.com",
  "age": 20,
  "password": "StrongPassword123!"
}
```

### Авторизация

`POST /auth/login`

```json
{
  "email": "ivan@example.com",
  "password": "StrongPassword123!"
}
```

В ответе возвращается `accessToken`.

Для защищённых маршрутов используй:

```http
Authorization: Bearer YOUR_ACCESS_TOKEN
```

### Создание книги

```json
{
  "title": "1984",
  "description": "A dystopian novel",
  "price": 500,
  "publishedYear": 1949,
  "stock": 10,
  "authorId": 1
}
```

### Создание заказа

```json
{
  "userId": 1,
  "items": [
    {
      "bookId": 1,
      "quantity": 2
    }
  ]
}
```

### Пополнение кошелька

`POST /wallets/me/deposit`

Заголовок:

```http
Idempotency-Key: deposit-001
```

Тело:

```json
{
  "amount": 100
}
```

### Перевод между пользователями

`POST /wallets/me/transfer`

Заголовок:

```http
Idempotency-Key: transfer-001
```

Тело:

```json
{
  "toUserId": 2,
  "amount": 30
}
```

Отправитель определяется автоматически по JWT-токену.

## Параметры GET /books

- `page` — номер страницы, от 1.
- `limit` — количество книг на странице, от 1 до 100.
- `search` — поиск по названию без учёта регистра.
- `authorId` — фильтрация по автору.
- `sortBy` — поле сортировки: `id`, `title`, `price`, `publishedYear`, `stock`, `createdAt`.
- `order` — направление сортировки: `ASC` или `DESC`.
- `cursor` — курсор для постраничной выборки.

Неверные параметры возвращают HTTP 400.

Ответ обычной пагинации:

```json
{
  "data": [],
  "total": 0,
  "page": 1,
  "limit": 20,
  "totalPages": 0
}
```

## Тестирование

Unit-тесты:

```bash
npm test -- --runInBand
```

Создание тестовой базы:

```bash
createdb book_store_test
```

Запуск миграций для тестовой базы:

```bash
DB_NAME=book_store_test npm run migration:run
```

E2E-тесты:

```bash
DB_NAME=book_store_test npm run test:e2e -- --runInBand
```

Тесты заказов и кошельков используют настоящий PostgreSQL для проверки транзакций и блокировок.

`--runInBand` запускает тесты последовательно, чтобы избежать конфликтов при работе с одной тестовой базой.

## Проверка API

Для ручной проверки используй `requests.http` или Postman.

Перед тестированием:
1. Убедись, что PostgreSQL запущен.
2. Убедись, что Redis доступен, если включено кеширование.
3. Выполни миграции.
4. Зарегистрируй пользователя и получи JWT.
5. Для защищённых маршрутов добавь Bearer Token.
6. Перед созданием заказов проверь наличие книг и остатки.

## Статус проекта

Учебный backend-проект для практики разработки REST API на NestJS.

В проекте реализованы CRUD-операции, работа с PostgreSQL, миграции, JWT-аутентификация, Redis-кеширование, транзакции, блокировки записей и идемпотентность финансовых операций.