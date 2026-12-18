import { jest } from '@jest/globals';
import { OrdersService } from './orders.service';
import { Order, OrderStatus } from './entities/order.entity';
import { OrderItem } from './entities/order-item.entity';
import { Book } from '../books/entities/book.entity';
import { User } from '../users/entities/user.entity';

describe('OrdersService Cache Invalidation', () => {
  const createHarness = () => {
    const booksService = {
      clearBooksCache: jest
        .fn<() => Promise<void>>()
        .mockResolvedValue(undefined),
    };

    const userRepository = {
      findOneBy: jest
        .fn<(...args: any[]) => Promise<any>>()
        .mockResolvedValue({ id: 1 }),
    };

    const bookRepository = {
      find: jest.fn<(...args: any[]) => Promise<any>>(),
      save: jest.fn<(...args: any[]) => Promise<any>>(),
    };

    const orderItemRepository = {
      create: jest.fn<(...args: any[]) => any>((data) => data),
      find: jest.fn<(...args: any[]) => Promise<any>>(),
    };

    const orderRepository = {
      create: jest.fn<(...args: any[]) => any>((data) => data),
      save: jest.fn<(...args: any[]) => Promise<any>>(),
      createQueryBuilder: jest.fn<(...args: any[]) => any>(),
      findOneOrFail: jest.fn<(...args: any[]) => Promise<any>>(),
    };

    const manager = {
      getRepository: jest.fn((entity: any) => {
        if (entity === User) return userRepository;
        if (entity === Book) return bookRepository;
        if (entity === OrderItem) return orderItemRepository;
        if (entity === Order) return orderRepository;

        throw new Error('Unknown repository');
      }),
    };

    const dataSource = {
      transaction: jest.fn(async (callback: any) => callback(manager)),
    };

    const service = new OrdersService(
      orderRepository as any,
      dataSource as any,
      booksService as any,
    );

    return {
      service,
      booksService,
      userRepository,
      bookRepository,
      orderItemRepository,
      orderRepository,
    };
  };

  it('очищает кэш после создания заказа', async () => {
    const { service, booksService, bookRepository, orderRepository } =
      createHarness();

    const book = {
      id: 1,
      title: 'Test Book',
      price: 100,
      stock: 10,
    };

    bookRepository.find.mockResolvedValue([book]);
    bookRepository.save.mockResolvedValue([book]);

    orderRepository.save.mockImplementation(async (order: any) => ({
      id: 1,
      ...order,
    }));

    await service.create(
      {
        items: [{ bookId: 1, quantity: 2 }],
      },
      1,
    );

    expect(book.stock).toBe(8);
    expect(booksService.clearBooksCache).toHaveBeenCalledTimes(1);
  });

  it('очищает кэш после отмены заказа', async () => {
    const {
      service,
      booksService,
      bookRepository,
      orderItemRepository,
      orderRepository,
    } = createHarness();

    const order = {
      id: 1,
      status: OrderStatus.NEW,
      user: { id: 1 },
    };

    const book = {
      id: 1,
      stock: 5,
    };

    orderItemRepository.find.mockResolvedValue([
      {
        book: { id: 1 },
        quantity: 3,
      },
    ]);

    bookRepository.find.mockResolvedValue([book]);
    bookRepository.save.mockResolvedValue([book]);

    orderRepository.createQueryBuilder.mockReturnValue({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn<() => Promise<any>>().mockResolvedValue(order),
    });

    orderRepository.save.mockResolvedValue(order);
    orderRepository.findOneOrFail.mockResolvedValue(order);

    await service.update(1, { status: OrderStatus.CANCELLED }, 1, 'user');

    expect(book.stock).toBe(8);
    expect(booksService.clearBooksCache).toHaveBeenCalledTimes(1);
  });

  it('не очищает кэш при оплате заказа', async () => {
    const { service, booksService, orderRepository } = createHarness();

    const order = {
      id: 1,
      status: OrderStatus.NEW,
      user: { id: 1 },
    };

    orderRepository.createQueryBuilder.mockReturnValue({
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn<() => Promise<any>>().mockResolvedValue(order),
    });

    orderRepository.save.mockResolvedValue(order);
    orderRepository.findOneOrFail.mockResolvedValue(order);

    await service.update(1, { status: OrderStatus.PAID }, 1, 'admin');

    expect(booksService.clearBooksCache).not.toHaveBeenCalled();
  });
});
