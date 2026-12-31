import { DataSource } from 'typeorm';
import { User } from '../src/users/entities/user.entity';
import * as bcrypt from 'bcrypt';

export async function createAdmin(
  dataSource: DataSource,
  email: string,
  password: string,
) {
  const usersRepository = dataSource.getRepository(User);

  const existingUser = await usersRepository.findOneBy({ email });

  if (existingUser) {
    if (existingUser.role !== 'admin') {
      throw new Error('Email уже занят обычным пользователем');
    }

    console.log('Администратор уже существует');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const admin = usersRepository.create({
    name: 'Administrator',
    age: 20,
    email,
    passwordHash,
    role: 'admin',
  });

  await usersRepository.save(admin);

  console.log('Администратор успешно создан');
}
