// Увеличиваем лимит запросов только для E2E-тестов
process.env.THROTTLE_LIMIT = '1000';
process.env.THROTTLE_TTL = '60';
