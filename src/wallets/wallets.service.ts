import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { InjectRepository } from '@nestjs/typeorm';

import { DataSource, Repository } from 'typeorm';

import { Wallet } from './entities/wallet.entity';

import {
  WalletTransaction,
  WalletTransactionType,
} from './entities/wallet-transaction.entity';

import { User } from '../users/entities/user.entity';

import { TransferDto } from './dto/transfer.dto';

@Injectable()
export class WalletsService {
  constructor(
    @InjectRepository(Wallet)
    private readonly walletsRepository: Repository<Wallet>,

    private readonly dataSource: DataSource,
  ) {}

  async createWallet(userId: number): Promise<Wallet> {
    const userRepository = this.dataSource.getRepository(User);

    const user = await userRepository.findOneBy({
      id: userId,
    });

    if (user === null) {
      throw new NotFoundException('User not found');
    }

    const existingWallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    if (existingWallet) {
      throw new ConflictException('Wallet already exists');
    }

    const wallet = this.walletsRepository.create({
      user,
      balance: 0,
    });

    return this.walletsRepository.save(wallet);
  }

  async getBalance(userId: number): Promise<number> {
    const wallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

    return wallet.balance;
  }

  async getTransactions(userId: number): Promise<WalletTransaction[]> {
    const wallet = await this.walletsRepository.findOne({
      where: {
        user: {
          id: userId,
        },
      },
    });

    if (!wallet) {
      throw new NotFoundException('Wallet not found');
    }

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

  async deposit(
    userId: number,
    amount: number,
    idempotencyKey: string,
  ): Promise<number> {
    this.validateRequest(amount, idempotencyKey);

    return this.dataSource.transaction(async (manager) => {
      const walletsRepository = manager.getRepository(Wallet);
      const transactionsRepository = manager.getRepository(WalletTransaction);

      // Блокировка предотвращает потерю изменений при параллельных пополнениях.
      const wallet = await walletsRepository
        .createQueryBuilder('wallet')
        .innerJoin('wallet.user', 'user')
        .where('user.id = :userId', { userId })
        .setLock('pessimistic_write')
        .getOne();

      if (!wallet) {
        throw new NotFoundException('Wallet not found');
      }

      const previousTransaction = await transactionsRepository.findOne({
        where: {
          wallet: {
            id: wallet.id,
          },
          idempotencyKey,
        },
      });

      if (previousTransaction) {
        if (
          previousTransaction.type !== WalletTransactionType.DEPOSIT ||
          previousTransaction.amount !== amount
        ) {
          throw new ConflictException(
            'Idempotency key was used for another operation',
          );
        }

        return wallet.balance;
      }

      wallet.balance += amount;

      await walletsRepository.save(wallet);

      const transaction = transactionsRepository.create({
        wallet,
        type: WalletTransactionType.DEPOSIT,
        amount,
        balanceAfter: wallet.balance,
        idempotencyKey,
        relatedWalletId: null,
      });

      await transactionsRepository.save(transaction);
      return wallet.balance;
    });
  }

  async transfer(
    fromUserId: number,
    dto: TransferDto,
    idempotencyKey: string,
  ): Promise<{ senderBalance: number; recipientBalance: number }> {
    const { toUserId, amount } = dto;

    this.validateRequest(amount, idempotencyKey);

    if (!Number.isSafeInteger(toUserId) || toUserId <= 0) {
      throw new BadRequestException('Invalid recipient ID');
    }

    if (fromUserId === toUserId) {
      throw new BadRequestException('Cannot transfer to yourself');
    }

    const sortedUserIds = [fromUserId, toUserId].sort((a, b) => a - b);

    return this.dataSource.transaction(async (manager) => {
      const walletsRepository = manager.getRepository(Wallet);
      const transactionsRepository = manager.getRepository(WalletTransaction);

      // Единый порядок блокировки предотвращает deadlock при встречных переводах.
      const lockedWallets = await walletsRepository
        .createQueryBuilder('wallet')
        .innerJoinAndSelect('wallet.user', 'user')
        .where('user.id IN (:...userIds)', {
          userIds: sortedUserIds,
        })
        .orderBy('user.id', 'ASC')
        .setLock('pessimistic_write', undefined, ['wallet'])
        .getMany();

      const senderWallet = lockedWallets.find(
        (wallet) => wallet.user.id === fromUserId,
      );

      const recipientWallet = lockedWallets.find(
        (wallet) => wallet.user.id === toUserId,
      );

      if (!senderWallet || !recipientWallet) {
        throw new NotFoundException('Sender or recipient wallet not found');
      }

      const previousTransaction = await transactionsRepository.findOne({
        where: {
          wallet: {
            id: senderWallet.id,
          },
          idempotencyKey,
        },
      });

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

        if (!recipientTransaction || recipientTransaction.amount !== amount) {
          throw new ConflictException('Transfer history is inconsistent');
        }

        return {
          senderBalance: senderWallet.balance,
          recipientBalance: recipientWallet.balance,
        };
      }

      if (senderWallet.balance < amount) {
        throw new BadRequestException('Insufficient funds');
      }

      senderWallet.balance -= amount;

      recipientWallet.balance += amount;

      await walletsRepository.save([senderWallet, recipientWallet]);

      const outgoingTransaction = transactionsRepository.create({
        wallet: senderWallet,
        type: WalletTransactionType.TRANSFER_OUT,
        amount,
        balanceAfter: senderWallet.balance,
        idempotencyKey,
        relatedWalletId: recipientWallet.id,
      });

      const incomingTransaction = transactionsRepository.create({
        wallet: recipientWallet,
        type: WalletTransactionType.TRANSFER_IN,
        amount,
        balanceAfter: recipientWallet.balance,
        idempotencyKey,
        relatedWalletId: senderWallet.id,
      });

      await transactionsRepository.save([
        outgoingTransaction,
        incomingTransaction,
      ]);

      return {
        senderBalance: senderWallet.balance,
        recipientBalance: recipientWallet.balance,
      };
    });
  }

  private validateRequest(amount: number, idempotencyKey: string): void {
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.length > 100
    ) {
      throw new BadRequestException('Invalid idempotency key');
    }

    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new BadRequestException('Amount must be a positive integer');
    }
  }
}
