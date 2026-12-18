import {
  ForbiddenException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Query,
  UseGuards,
  Req,
} from '@nestjs/common';
import { UsersService } from './users.service';

import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';
import { OrdersService } from '../orders/orders.service';
import { Order } from '../orders/entities/order.entity';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
@Controller('users')
@UseGuards(JwtAuthGuard, RolesGuard)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly ordersService: OrdersService,
  ) {}

  @Get('me')
  findMe(
    @Req()
    req: {
      user: {
        userId: number;
        email: string;
        role: string;
      };
    },
  ): Promise<User> {
    return this.usersService.findOne(req.user.userId);
  }

  @Patch('me')
  updateMe(
    @Req()
    req: {
      user: {
        userId: number;
        email: string;
        role: string;
      };
    },
    @Body() dto: UpdateUserDto,
  ): Promise<User> {
    return this.usersService.update(req.user.userId, dto);
  }
  @Roles('admin')
  @Get()
  findAll(@Query() query: PaginationQueryDto): Promise<User[]> {
    return this.usersService.findAll(query.page, query.limit);
  }

  @Get(':id/orders')
  findUserOrders(
    @Param('id', ParseIntPipe) id: number,
    @Req()
    req: {
      user: {
        userId: number;
        role: string;
      };
    },
  ): Promise<Order[]> {
    if (req.user.role !== 'admin' && req.user.userId !== id) {
      throw new ForbiddenException('You cannot access another user orders');
    }

    return this.ordersService.findByUser(id);
  }

  @Roles('admin')
  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number): Promise<User> {
    return this.usersService.findOne(id);
  }
  @Roles('admin')
  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ): Promise<User> {
    return this.usersService.update(id, dto);
  }
  @Roles('admin')
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.usersService.remove(id);
  }
}
