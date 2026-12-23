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
import { UserResponseDto } from './dto/user-response.dto';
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
  async findMe(
    @Req()
    req: {
      user: {
        userId: number;
        email: string;
        role: string;
      };
    },
  ): Promise<UserResponseDto> {
    return UserResponseDto.from(
      await this.usersService.findOne(req.user.userId),
    );
  }

  @Patch('me')
  async updateMe(
    @Req()
    req: {
      user: {
        userId: number;
        email: string;
        role: string;
      };
    },
    @Body() dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    return UserResponseDto.from(
      await this.usersService.update(req.user.userId, dto),
    );
  }
  @Roles('admin')
  @Get()
  async findAll(
    @Query() query: PaginationQueryDto,
  ): Promise<UserResponseDto[]> {
    return (await this.usersService.findAll(query.page, query.limit)).map(
      UserResponseDto.from,
    );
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
  async findOne(
    @Param('id', ParseIntPipe) id: number,
  ): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.usersService.findOne(id));
  }
  @Roles('admin')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateUserDto,
  ): Promise<UserResponseDto> {
    return UserResponseDto.from(await this.usersService.update(id, dto));
  }
  @Roles('admin')
  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseIntPipe) id: number): Promise<void> {
    return this.usersService.remove(id);
  }
}
