import AppDataSource from '../data-source';

import { createAdmin } from './seed-admin-core';

import 'dotenv/config';
async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email) {
    throw new Error('ADMIN_EMAIL не задан');
  }
  if (!password) {
    throw new Error('ADMIN_PASSWORD не задан');
  }

  console.log('Настройки администратора получены');

  await AppDataSource.initialize();

  try {
    await createAdmin(AppDataSource, email, password);
  } finally {
    await AppDataSource.destroy();
  }
}

seedAdmin().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
