import * as Joi from 'joi';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';
import { BooksModule } from './books/books.module';
import { AuthorsModule } from './authors/authors.module';
import { UsersModule } from './users/users.module';
import { OrdersModule } from './orders/orders.module';
import { WalletsModule } from './wallets/wallets.module';
import { RedisModule } from './redis/redis.module';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard, seconds } from '@nestjs/throttler';
import { RedisThrottlerStorage } from '@nestjs-redis/throttler-storage';
import { RedisService } from './redis/redis.service';
import { AuthModule } from './auth/auth.module';
import { ConfigModule, ConfigService } from '@nestjs/config';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,

      validationOptions: {
        libraryOptions: {
          abortEarly: false,
          allowUnknown: true,
        },
      },
      validationSchema: Joi.object({
        DB_HOST: Joi.string().trim().min(1).required(),
        DB_PORT: Joi.number().port().required(),
        DB_USERNAME: Joi.string().trim().min(1).required(),
        DB_PASSWORD: Joi.string().trim().min(1).required(),
        DB_NAME: Joi.string().trim().min(1).required(),

        REDIS_URL: Joi.string()
          .uri({
            scheme: ['redis', 'rediss'],
          })
          .required(),

        JWT_SECRET: Joi.string().trim().min(16).required(),
        JWT_REFRESH_SECRET: Joi.string().trim().min(16).required(),
        JWT_EXPIRES_IN: Joi.string().trim().min(1).required(),
        JWT_REFRESH_EXPIRES_IN: Joi.string().trim().min(1).required(),

        THROTTLE_LIMIT: Joi.number().integer().positive().required(),
        THROTTLE_TTL: Joi.number().integer().positive().required(),
      }),
    }),

    ThrottlerModule.forRootAsync({
      imports: [RedisModule, ConfigModule],
      inject: [RedisService, ConfigService],
      useFactory: (redisService: RedisService, config: ConfigService) => ({
        throttlers: [
          {
            limit: config.getOrThrow<number>('THROTTLE_LIMIT'),
            ttl: seconds(config.getOrThrow<number>('THROTTLE_TTL')),
          },
        ],
        storage: new RedisThrottlerStorage(redisService.getClient()),
      }),
    }),
    CacheModule.registerAsync({
      isGlobal: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        stores: [createKeyv(config.getOrThrow<string>('REDIS_URL'))],
      }),
    }),

    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.getOrThrow<string>('DB_HOST'),
        port: config.getOrThrow<number>('DB_PORT'),
        username: config.getOrThrow<string>('DB_USERNAME'),
        password: config.getOrThrow<string>('DB_PASSWORD'),
        database: config.getOrThrow<string>('DB_NAME'),

        autoLoadEntities: true,
      }),
    }),
    BooksModule,
    AuthorsModule,
    UsersModule,
    OrdersModule,
    WalletsModule,
    RedisModule,
    AuthModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
