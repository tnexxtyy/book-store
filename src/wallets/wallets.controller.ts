import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  UseGuards,
} from '@nestjs/common';

import { WalletsService } from './wallets.service';
import { TransferDto } from './dto/transfer.dto';
import { DepositDto } from './dto/deposit.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';

interface AuthUser {
  userId: number;
  email: string;
}

@UseGuards(JwtAuthGuard)
@Controller('wallets')
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @Post('me')
  createWallet(@CurrentUser() user: AuthUser) {
    return this.walletsService.createWallet(user.userId);
  }

  @Get('me/balance')
  getBalance(@CurrentUser() user: AuthUser) {
    return this.walletsService.getBalance(user.userId);
  }

  @Get('me/transactions')
  getTransactions(@CurrentUser() user: AuthUser) {
    return this.walletsService.getTransactions(user.userId);
  }

  @Post('me/deposit')
  deposit(
    @CurrentUser() user: AuthUser,
    @Body() dto: DepositDto,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    return this.walletsService.deposit(user.userId, dto.amount, idempotencyKey);
  }

  @Post('me/transfer')
  transfer(
    @CurrentUser() user: AuthUser,
    @Body() dto: TransferDto,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    return this.walletsService.transfer(user.userId, dto, idempotencyKey);
  }
}
