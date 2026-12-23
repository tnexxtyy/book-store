import { UserResponseDto } from './user-response.dto';
import { User } from '../entities/user.entity';

describe('UserResponseDto', () => {
  it('should exclude password and refresh token hashes', () => {
    const user: User = {
      id: 1,
      name: 'Alex',
      email: 'alex@example.com',
      age: 25,
      role: 'user',
      createdAt: new Date(),
      orders: [],
      passwordHash: 'test-password-hash',
      refreshTokenHash: 'test-refresh-hash',
    };

    const response = UserResponseDto.from(user);

    expect(response).not.toHaveProperty('passwordHash');
    expect(response).not.toHaveProperty('refreshTokenHash');
    expect(response.id).toBe(1);
    expect(response.email).toBe('alex@example.com');
  });
});
