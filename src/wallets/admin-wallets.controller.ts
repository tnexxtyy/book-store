import {
  Body,
  Controller,
  Headers,
  Param,
  ParseIntPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { WalletsService } from './wallets.service';
import { DepositDto } from './dto/deposit.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('admin/wallets')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminWalletsController {
  constructor(private readonly walletsService: WalletsService) {}
  @Post(':userId/deposit')
  deposit(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: DepositDto,
    @Headers('idempotency-key') idempotencyKey: string,
  ) {
    return this.walletsService.deposit(userId, dto.amount, idempotencyKey);
  }
}
