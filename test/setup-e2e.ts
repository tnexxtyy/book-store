// Увеличиваем лимит запросов только для E2E-тестов
process.env.THROTTLE_LIMIT = '1000';
process.env.THROTTLE_TTL = '60';

process.env.JWT_SECRET ??= 'test-access-secret';
process.env.JWT_REFRESH_SECRET ??= 'test-refresh-secret';
process.env.JWT_EXPIRES_IN ??= '15m';
process.env.JWT_REFRESH_EXPIRES_IN ??= '7d';
