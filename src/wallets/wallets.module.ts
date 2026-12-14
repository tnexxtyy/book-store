import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Wallet } from './entities/wallet.entity';
import { WalletTransaction } from './entities/wallet-transaction.entity';
import { WalletsController } from './wallets.controller';
import { WalletsService } from './wallets.service';
import { RedisModule } from '../redis/redis.module';
import { AdminWalletsController } from './admin-wallets.controller';
@Module({
  imports: [TypeOrmModule.forFeature([Wallet, WalletTransaction]), RedisModule],
  controllers: [WalletsController, AdminWalletsController],
  providers: [WalletsService],
  exports: [WalletsService],
})
export class WalletsModule {}
