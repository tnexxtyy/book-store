import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './entities/user.entity';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import {
  isPgError,
  PG_FOREIGN_KEY_VIOLATION,
  PG_UNIQUE_VIOLATION,
} from '../common/pg-error';
import { WalletTransaction } from '../wallets/entities/wallet-transaction.entity';
const EMAIL_TAKEN = 'Пользователь с таким email уже существует';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async create(dto: CreateUserDto): Promise<User> {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.usersRepository.findOneBy({ email });

    if (existingUser) {
      throw new ConflictException(EMAIL_TAKEN);
    }

    const user = this.usersRepository.create({
      name: dto.name,
      age: dto.age,
      email,
    });

    return this.saveUser(user);
  }
  async createWithPassword(
    dto: CreateUserDto,
    passwordHash: string,
  ): Promise<Omit<User, 'passwordHash'>> {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.usersRepository.findOneBy({ email });

    if (existingUser) {
      throw new ConflictException(EMAIL_TAKEN);
    }

    const user = this.usersRepository.create({
      name: dto.name,
      age: dto.age,
      email,
      passwordHash,
    });

    const savedUser = await this.saveUser(user);

    const { passwordHash: _, ...safeUser } = savedUser;

    return safeUser;
  }

  async findAll(page = 1, limit = 20): Promise<User[]> {
    return this.usersRepository.find({
      skip: (page - 1) * limit,
      take: limit,
      order: { id: 'ASC' },
    });
  }

  async findOne(id: number): Promise<User> {
    const user = await this.usersRepository.findOne({
      where: { id },
      relations: { orders: true },
    });

    if (!user) {
      throw new NotFoundException(`Пользователь с ID ${id} не найден`);
    }

    return user;
  }
  async findById(id: number): Promise<User | null> {
    return this.usersRepository.findOneBy({ id });
  }

  async findByEmailWithPassword(email: string): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', {
        email: email.trim().toLowerCase(),
      })
      .getOne();
  }
  async findByIdWithRefreshTokenHash(id: number): Promise<User | null> {
    return this.usersRepository
      .createQueryBuilder('user')
      .addSelect('user.refreshTokenHash')
      .where('user.id = :id', { id })
      .getOne();
  }
  async updateRefreshTokenHash(
    userId: number,
    refreshTokenHash: string | null,
  ): Promise<void> {
    await this.usersRepository.update(userId, {
      refreshTokenHash,
    });
  }

  async update(id: number, dto: UpdateUserDto): Promise<User> {
    const user = await this.findOne(id);

    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();

      if (email !== user.email) {
        const existingUser = await this.usersRepository.findOneBy({ email });

        if (existingUser) {
          throw new ConflictException(EMAIL_TAKEN);
        }
      }

      user.email = email;
    }

    if (dto.name !== undefined) {
      user.name = dto.name;
    }

    if (dto.age !== undefined) {
      user.age = dto.age;
    }

    return this.saveUser(user);
  }

  async remove(id: number): Promise<void> {
    const user = await this.usersRepository.findOne({
      where: { id },
      relations: { orders: true },
    });

    if (!user) {
      throw new NotFoundException(`Пользователь с ID ${id} не найден`);
    }

    if (user.orders.length > 0) {
      throw new ConflictException(
        'Нельзя удалить пользователя, у которого есть заказы',
      );
    }
    const hasWalletTransactions = await this.usersRepository.manager.existsBy(
      WalletTransaction,
      { wallet: { user: { id } } },
    );

    if (hasWalletTransactions) {
      throw new ConflictException(
        'Нельзя удалить пользователя с финансовой историей',
      );
    }

    try {
      await this.usersRepository.remove(user);
    } catch (error) {
      if (isPgError(error, PG_FOREIGN_KEY_VIOLATION)) {
        throw new ConflictException(
          'Нельзя удалить пользователя, пока с ним связаны заказы или финансовые операции',
        );
      }

      throw error;
    }
  }

  // Проверка выше даёт понятный ответ в обычном случае, но два одновременных
  // запроса она пропустит оба — второй упрётся в UQ_users_email.
  private async saveUser(user: User): Promise<User> {
    try {
      return await this.usersRepository.save(user);
    } catch (error) {
      if (isPgError(error, PG_UNIQUE_VIOLATION)) {
        throw new ConflictException(EMAIL_TAKEN);
      }
      throw error;
    }
  }
}
