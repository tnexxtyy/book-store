// Исключения и декоратор для создания провайдера NestJS
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

// Декоратор для внедрения Repository через DI
import { InjectRepository } from '@nestjs/typeorm';

// Инструменты TypeORM для работы с базой данных
import { DataSource, Repository } from 'typeorm';

// Сущность кошелька
import { Wallet } from './entities/wallet.entity';

// Сущность транзакции и типы операций с кошельком
import {
  WalletTransaction,
  WalletTransactionType,
} from './entities/wallet-transaction.entity';

// Сущность пользователя
import { User } from '../users/entities/user.entity';

// DTO с данными для перевода
import { TransferDto } from './dto/transfer.dto';

// Помечаем класс как провайдер NestJS, доступный через DI
@Injectable()
export class WalletsService {
  // Получаем зависимости, необходимые сервису
  constructor(
    // Repository для работы с таблицей wallets
    @InjectRepository(Wallet)
    private readonly walletsRepository: Repository<Wallet>,

    // Объект TypeORM для управления транзакциями БД
    private readonly dataSource: DataSource,
  ) {}

  // Создаём кошелёк для указанного пользователя
  async createWallet(userId: number): Promise<Wallet> {
    // Получаем Repository для работы с таблицей пользователей
    const userRepository = this.dataSource.getRepository(User);

    // Ищем пользователя в базе данных по его ID
    const user = await userRepository.findOneBy({
      id: userId,
    });

    // Проверяем, существует ли пользователь
    if (user === null) {
      throw new NotFoundException('User not found');
    }

    // Проверяем, есть ли уже кошелёк у этого пользователя
    const existingWallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    // Если кошелёк уже существует, прекращаем выполнение
    if (existingWallet) {
      throw new ConflictException('Wallet already exists');
    }

    // Создаём объект кошелька с начальным балансом 0
    const wallet = this.walletsRepository.create({
      user,
      balance: 0,
    });

    // Сохраняем новый кошелёк в базе данных
    return this.walletsRepository.save(wallet);
  }

  // Получаем баланс кошелька пользователя
  async getBalance(userId: number): Promise<number> {
    // Ищем кошелёк по ID связанного пользователя
    const wallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    // Если кошелёк не найден, возвращаем ошибку 404
    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    // Возвращаем текущий баланс
    return wallet.balance;
  }

  // Получаем историю транзакций пользователя
  async getTransactions(userId: number): Promise<WalletTransaction[]> {
    // Находим кошелёк пользователя
    const wallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    // Проверяем, существует ли кошелёк
    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    // Получаем транзакции кошелька, начиная с последних
    const transactionsRepository =
      this.dataSource.getRepository(WalletTransaction);
    return transactionsRepository.find({
      where: {
        wallet: {
          id: wallet.id,
        },
      },
      order: {
        id: 'DESC',
      },
    });
  }

  // Пополняем баланс кошелька
  async deposit(
    userId: number,
    amount: number,
    idempotencyKey: string,
  ): Promise<number> {
    // Проверяем корректность суммы и ключа запроса
    this.validateRequest(amount, idempotencyKey);

    // Выполняем изменение баланса в одной транзакции БД
    return this.dataSource.transaction(async (manager) => {
      // Получаем Repository внутри текущей транзакции
      const walletsRepository = manager.getRepository(Wallet);
      const transactionsRepository = manager.getRepository(WalletTransaction);

      // Находим кошелёк и блокируем его строку на время операции
      const wallet = await walletsRepository
        .createQueryBuilder('wallet')
        .innerJoin('wallet.user', 'user')
        .where('user.id = :userId', { userId })
        .setLock('pessimistic_write')
        .getOne();

      // Если кошелёк не найден, прекращаем операцию
      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      // Проверяем, выполнялся ли запрос с таким ключом ранее
      const previousTransaction = await transactionsRepository.findOne({
        where: {
          wallet: {
            id: wallet.id,
          },
          idempotencyKey,
        },
      });
      // Если запрос уже выполнялся, проверяем его параметры
      if (previousTransaction) {
        if (
          previousTransaction.type !== WalletTransactionType.DEPOSIT ||
          previousTransaction.amount !== amount
        ) {
          throw new ConflictException(
            'Idempotency key was used for another operation',
          );
        }
        // Возвращаем текущий баланс, не выполняя повторное пополнение
        return wallet.balance;
      }
      // Увеличиваем баланс кошелька
      wallet.balance += amount;
      // Сохраняем обновлённый баланс
      await walletsRepository.save(wallet);
      // Создаём запись о пополнении
      const transaction = transactionsRepository.create({
        wallet,
        type: WalletTransactionType.DEPOSIT,
        amount,
        balanceAfter: wallet.balance,
        idempotencyKey,
        relatedWalletId: null,
      });
      // Сохраняем запись в истории транзакций
      await transactionsRepository.save(transaction);
      // Возвращаем новый баланс
      return wallet.balance;
    });
  }
  // Переводим деньги между двумя пользователями
  async transfer(
    fromUserId: number,
    dto: TransferDto,
    idempotencyKey: string,
  ): Promise<{ senderBalance: number; recipientBalance: number }> {
    // Извлекаем ID получателя и сумму из DTO
    const { toUserId, amount } = dto;

    // Проверяем сумму и ключ идемпотентности
    this.validateRequest(amount, idempotencyKey);

    // Проверяем корректность ID получателя
    if (!Number.isSafeInteger(toUserId) || toUserId <= 0) {
      throw new BadRequestException('Invalid recipient ID');
    }

    // Запрещаем перевод самому себе
    if (fromUserId === toUserId) {
      throw new BadRequestException('Cannot transfer to yourself');
    }

    // Сортируем ID пользователей для единого порядка блокировки кошельков
    const sortedUserIds = [fromUserId, toUserId].sort((a, b) => a - b);

    // Выполняем перевод в одной транзакции базы данных
    return this.dataSource.transaction(async (manager) => {
      // Получаем Repository внутри текущей транзакции
      const walletsRepository = manager.getRepository(Wallet);
      const transactionsRepository = manager.getRepository(WalletTransaction);

      // Находим оба кошелька и блокируем их строки в одинаковом порядке
      const lockedWallets = await walletsRepository
        .createQueryBuilder('wallet')
        .innerJoinAndSelect('wallet.user', 'user')
        .where('user.id IN (:...userIds)', {
          userIds: sortedUserIds,
        })
        .orderBy('user.id', 'ASC')
        .setLock('pessimistic_write', undefined, ['wallet'])
        .getMany();

      // Получаем кошелёк отправителя
      const senderWallet = lockedWallets.find(
        (wallet) => wallet.user.id === fromUserId,
      );

      // Получаем кошелёк получателя
      const recipientWallet = lockedWallets.find(
        (wallet) => wallet.user.id === toUserId,
      );

      // Проверяем наличие обоих кошельков
      if (!senderWallet || !recipientWallet) {
        throw new NotFoundException('Sender or recipient wallet not found');
      }

      // Ищем предыдущую исходящую транзакцию с таким ключом
      const previousTransaction = await transactionsRepository.findOne({
        where: {
          wallet: {
            id: senderWallet.id,
          },
          idempotencyKey,
        },
      });

      // Если такой перевод уже выполнялся, проверяем его параметры
      if (previousTransaction) {
        if (
          previousTransaction.type !== WalletTransactionType.TRANSFER_OUT ||
          previousTransaction.amount !== amount ||
          previousTransaction.relatedWalletId !== recipientWallet.id
        ) {
          throw new ConflictException(
            'Idempotency key was used for another operation',
          );
        }

        // Проверяем наличие парной входящей транзакции получателя
        const recipientTransaction = await transactionsRepository.findOne({
          where: {
            wallet: {
              id: recipientWallet.id,
            },
            idempotencyKey,
            type: WalletTransactionType.TRANSFER_IN,
            relatedWalletId: senderWallet.id,
          },
        });

        // Если парная запись отсутствует, считаем состояние некорректным
        if (!recipientTransaction || recipientTransaction.amount !== amount) {
          throw new ConflictException('Transfer history is inconsistent');
        }

        // Возвращаем актуальные балансы без повторного перевода
        return {
          senderBalance: senderWallet.balance,
          recipientBalance: recipientWallet.balance,
        };
      }

      // Проверяем, достаточно ли денег у отправителя
      if (senderWallet.balance < amount) {
        throw new BadRequestException('Insufficient funds');
      }

      // Списываем сумму с баланса отправителя
      senderWallet.balance -= amount;

      // Зачисляем сумму на баланс получателя
      recipientWallet.balance += amount;

      // Сохраняем оба обновлённых кошелька
      await walletsRepository.save([senderWallet, recipientWallet]);

      // Создаём запись о списании у отправителя
      const outgoingTransaction = transactionsRepository.create({
        wallet: senderWallet,
        type: WalletTransactionType.TRANSFER_OUT,
        amount,
        balanceAfter: senderWallet.balance,
        idempotencyKey,
        relatedWalletId: recipientWallet.id,
      });

      // Создаём запись о зачислении у получателя
      const incomingTransaction = transactionsRepository.create({
        wallet: recipientWallet,
        type: WalletTransactionType.TRANSFER_IN,
        amount,
        balanceAfter: recipientWallet.balance,
        idempotencyKey,
        relatedWalletId: senderWallet.id,
      });

      // Сохраняем обе записи истории в той же транзакции БД
      await transactionsRepository.save([
        outgoingTransaction,
        incomingTransaction,
      ]);

      // Возвращаем балансы обоих пользователей
      return {
        senderBalance: senderWallet.balance,
        recipientBalance: recipientWallet.balance,
      };
    });
  }

  // Проверяем сумму операции и ключ идемпотентности
  private validateRequest(amount: number, idempotencyKey: string): void {
    // Проверяем, что ключ является непустой строкой длиной не более 100 символов
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.length > 100
    ) {
      throw new BadRequestException('Invalid idempotency key');
    }

    // Проверяем, что сумма является положительным безопасным целым числом
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Amount must be a positive integer');
    }
  }
}
