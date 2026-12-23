import { jest } from '@jest/globals';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';

import { BooksService } from './books.service';
import { Book } from './entities/book.entity';
import { Author } from '../authors/entities/author.entity';

describe('BooksService', () => {
  // Экземпляр сервиса, который будем тестировать
  let service: BooksService;

  // Mock репозитории книг
  let repository: any;

  // Mock репозитория авторов
  let authorRepository: any;

  // Mock построителя SQL-запросов
  let queryBuilder: any;

  // Mock менеджера кэша
  let cacheManager: any;

  // Выполняется перед каждым тестом
  // Создаёт новые Mock-функции и тестовый модуль
  beforeEach(async () => {
    // Имитируем QueryBuilder TypeORM
    queryBuilder = {
      leftJoinAndSelect: jest.fn(),
      andWhere: jest.fn(),
      orderBy: jest.fn(),
      skip: jest.fn(),
      take: jest.fn(),
      getManyAndCount: jest.fn(),
      getMany: jest.fn(),
    };

    // Методы QueryBuilder возвращают сам QueryBuilder,
    // чтобы работала цепочка вызовов
    queryBuilder.leftJoinAndSelect.mockReturnValue(queryBuilder);
    queryBuilder.andWhere.mockReturnValue(queryBuilder);
    queryBuilder.orderBy.mockReturnValue(queryBuilder);
    queryBuilder.skip.mockReturnValue(queryBuilder);
    queryBuilder.take.mockReturnValue(queryBuilder);

    // По умолчанию БД возвращает пустой список
    queryBuilder.getManyAndCount.mockResolvedValue([[], 0]);
    queryBuilder.getMany.mockResolvedValue([]);

    // Имитируем репозиторий книг
    repository = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
      remove: jest.fn(),
      delete: jest.fn(),

      // При создании QueryBuilder возвращаем наш Mock
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
    };

    // Имитируем репозиторий авторов
    authorRepository = {
      find: jest.fn(),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      create: jest.fn(),
      save: jest.fn(),
    };

    // Имитируем Cache Manager
    cacheManager = {
      get: jest.fn(),
      set: jest.fn(),
      del: jest.fn(),
      mdel: jest.fn(),

      // Имитируем хранилище кэша
      stores: [
        {
          // Асинхронный генератор, который перебирает ключи кэша
          iterator: async function* () {},
        },
      ],
    };

    // Создаём тестовый модуль NestJS
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BooksService,

        // Подменяем репозиторий книг
        {
          provide: getRepositoryToken(Book),
          useValue: repository,
        },

        // Подменяем репозиторий авторов
        {
          provide: getRepositoryToken(Author),
          useValue: authorRepository,
        },

        // Подменяем Cache Manager
        {
          provide: CACHE_MANAGER,
          useValue: cacheManager,
        },
      ],
    }).compile();

    // Получаем экземпляр BooksService из тестового модуля
    service = module.get<BooksService>(BooksService);
  });

  // Очищаем историю вызовов Mock-функций после каждого теста
  afterEach(() => {
    jest.clearAllMocks();
  });

  // =========================
  // CACHE MISS
  // =========================

  it('загружает книги из БД при Cache Miss', async () => {
    // Кэш пустой: get() по умолчанию возвращает undefined

    // Имитируем ответ базы данных
    queryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

    // Вызываем настоящий метод сервиса
    const result = await service.findAll({
      page: 1,
      limit: 10,
    });

    // Проверяем результат
    expect(result).toEqual({
      data: [],
      meta: {
        pagination: {
          mode: 'offset',
          total: 0,
          page: 1,
          limit: 10,
          totalPages: 0,
        },
      },
    });

    // Проверяем обращение к QueryBuilder
    expect(repository.createQueryBuilder).toHaveBeenCalled();

    // Проверяем сохранение результата в кэш
    expect(cacheManager.set).toHaveBeenCalled();
  });

  // =========================
  // CACHE HIT
  // =========================

  it('возвращает книги из кэша при Cache Hit', async () => {
    // Данные, которые якобы уже находятся в кэше
    const cachedBooks = {
      data: [{ id: 1, title: 'Test Book' }],
      meta: {
        pagination: {
          mode: 'offset',
          total: 1,
          page: 1,
          limit: 10,
          totalPages: 1,
        },
      },
    };

    // Настраиваем Mock: get() возвращает готовые данные
    cacheManager.get.mockResolvedValue(cachedBooks);

    // Вызываем сервис
    const result = await service.findAll({
      page: 1,
      limit: 10,
    });

    // Проверяем, что получили данные из кэша
    expect(result).toEqual(cachedBooks);

    // База данных не должна вызываться
    expect(repository.createQueryBuilder).not.toHaveBeenCalled();

    // Повторно сохранять данные в кэш не нужно
    expect(cacheManager.set).not.toHaveBeenCalled();
  });

  // =========================
  // CACHE INVALIDATION
  // =========================

  it('очищает кэш после создания книги', async () => {
    const author = {
      id: 1,
      name: 'Test Author',
    };

    const bookData = {
      title: 'Test Book',
      price: 100,
      publishedYear: 2020,
      authorId: 1,
    };

    const savedBook = {
      id: 1,
      title: 'Test Book',
      price: 100,
      publishedYear: 2020,
      author,
    };

    // Имитируем поиск автора
    authorRepository.findOneBy.mockResolvedValue(author);

    // Имитируем создание и сохранение книги
    repository.create.mockReturnValue(savedBook);
    repository.save.mockResolvedValue(savedBook);

    // Имитируем наличие старого ключа в кэше
    cacheManager.stores[0].iterator = async function* () {
      yield ['books:{"page":1,"limit":10}'];
    };

    // Вызываем создание книги
    await service.create(bookData as any);

    // Проверяем удаление старого ключа из кэша
    expect(cacheManager.mdel).toHaveBeenCalledWith([
      'books:{"page":1,"limit":10}',
    ]);
  });

  // =========================
  // CRUD TESTS
  // =========================

  // Проверяем получение списка книг
  it('возвращает список книг', async () => {
    queryBuilder.getManyAndCount.mockResolvedValue([[], 0]);

    await expect(service.findAll({ page: 1, limit: 10 })).resolves.toEqual({
      data: [],
      meta: {
        pagination: {
          mode: 'offset',
          total: 0,
          page: 1,
          limit: 10,
          totalPages: 0,
        },
      },
    });
  });
  // =========================
  // CURSOR PAGINATION TESTS
  // =========================

  // Проверяем первую страницу при cursor=0
  it('возвращает первую страницу при cursor=0', async () => {
    const books = [
      { id: 1, title: 'Book 1' },
      { id: 2, title: 'Book 2' },
      { id: 3, title: 'Book 3' },
    ];

    queryBuilder.getMany.mockResolvedValue(books);

    const result = await service.findAll({
      page: 1,
      limit: 2,
      cursor: 0,
    });

    expect(result).toEqual({
      data: books.slice(0, 2),
      meta: {
        pagination: {
          mode: 'cursor',
          limit: 2,
          nextCursor: 2,
        },
      },
    });

    expect(result.data[0].id).toBe(1);

    expect(queryBuilder.andWhere).toHaveBeenCalledWith('book.id > :cursor', {
      cursor: 0,
    });

    expect(queryBuilder.orderBy).toHaveBeenCalledWith('book.id', 'ASC');

    expect(queryBuilder.take).toHaveBeenCalledWith(3);
  });

  // Проверяем последнюю страницу
  it('возвращает nextCursor null на последней странице', async () => {
    const books = [{ id: 3, title: 'Book 3' }];

    queryBuilder.getMany.mockResolvedValue(books);

    const result = await service.findAll({
      page: 1,
      limit: 2,
      cursor: 2,
    });

    expect(result).toEqual({
      data: books,
      meta: {
        pagination: {
          mode: 'cursor',
          limit: 2,
          nextCursor: null,
        },
      },
    });
  });

  // Проверяем несовместимость курсора и сортировки
  it('выбрасывает 400 при использовании cursor и sortBy', async () => {
    await expect(
      service.findAll({
        page: 1,
        limit: 10,
        cursor: 0,
        sortBy: 'title',
      }),
    ).rejects.toThrow(BadRequestException);

    expect(repository.createQueryBuilder).not.toHaveBeenCalled();
  });
  // Проверяем поиск книги по ID
  it('находит книгу по ID', async () => {
    const book = {
      id: 1,
      title: 'Test Book',
    };

    repository.findOne.mockResolvedValue(book);

    await expect(service.findOne(1)).resolves.toEqual(book);

    expect(repository.findOne).toHaveBeenCalledWith({
      where: { id: 1 },
      relations: { author: true },
    });
  });

  // Проверяем создание книги
  it('создаёт книгу', async () => {
    const author = {
      id: 1,
      name: 'Test Author',
    };

    const bookData = {
      title: 'Test Book',
      price: 100,
      publishedYear: 2020,
      authorId: 1,
    };

    const book = {
      id: 1,
      title: 'Test Book',
      price: 100,
      publishedYear: 2020,
      author,
    };

    authorRepository.findOneBy.mockResolvedValue(author);
    repository.create.mockReturnValue(book);
    repository.save.mockResolvedValue(book);

    await expect(service.create(bookData as any)).resolves.toEqual(book);

    expect(authorRepository.findOneBy).toHaveBeenCalledWith({
      id: 1,
    });

    expect(repository.save).toHaveBeenCalledWith(book);
  });

  // Проверяем обновление книги
  it('обновляет книгу', async () => {
    const book = {
      id: 1,
      title: 'Test Book',
    };

    const updatedBook = {
      id: 1,
      title: 'Updated Book',
    };

    // findOne() должен найти существующую книгу
    repository.findOne.mockResolvedValue(book);

    // save() возвращает переданный объект
    repository.save.mockImplementation(async (value: any) => value);

    await expect(
      service.update(1, { title: 'Updated Book' } as any),
    ).resolves.toEqual(updatedBook);

    expect(repository.save).toHaveBeenCalledWith(updatedBook);
  });

  // Проверяем удаление существующей книги
  it('удаляет существующую книгу', async () => {
    const book = {
      id: 1,
      title: 'Test Book',
    };

    repository.findOne.mockResolvedValue(book);
    repository.delete.mockResolvedValue({ affected: 1 });

    await expect(service.remove(1)).resolves.toBeUndefined();

    expect(repository.delete).toHaveBeenCalledWith(1);
  });

  // Проверяем ошибку 404 при отсутствии книги
  it('выбрасывает 404 при удалении отсутствующей книги', async () => {
    repository.findOne.mockResolvedValue(null);

    await expect(service.remove(999)).rejects.toThrow(NotFoundException);
  });
});
