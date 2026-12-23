import { User } from '../entities/user.entity';

export class UserResponseDto {
  id: number;
  name: string;
  email: string;
  age: number;
  role: User['role'];
  createdAt: Date;
  orders?: User['orders'];

  static from(user: User): UserResponseDto {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      age: user.age,
      role: user.role,
      createdAt: user.createdAt,
      orders: user.orders,
    };
  }
}
