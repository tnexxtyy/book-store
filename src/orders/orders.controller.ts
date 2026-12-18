import {
  Req,
  UseGuards,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { Order } from './entities/order.entity';
import { PaginationQueryDto } from '../common/dto/pagination-query.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  create(
    @Body() dto: CreateOrderDto,
    @Req()
    req: {
      user: {
        userId: number;
        email: string;
        role: string;
      };
    },
  ): Promise<Order> {
    return this.ordersService.create(dto, req.user.userId);
  }

  @Roles('admin')
  @Get()
  findAll(@Query() query: PaginationQueryDto): Promise<Order[]> {
    return this.ordersService.findAll(query.page, query.limit);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: { userId: number; role: string } },
  ): Promise<Order> {
    return this.ordersService.findOne(id, req.user.userId, req.user.role);
  }

  @Patch(':id')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateOrderDto,
    @Req() req: { user: { userId: number; role: string } },
  ): Promise<Order> {
    return this.ordersService.update(id, dto, req.user.userId, req.user.role);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: { user: { userId: number; role: string } },
  ): Promise<void> {
    return this.ordersService.remove(id, req.user.role);
  }
}
