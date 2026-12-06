import { OrderItem } from './entities/order-item.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { User } from '../users/entities/user.entity';
import { Book } from '../books/entities/book.entity';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controller';
import { BooksModule } from '../books/books.module';
@Module({
  imports: [
    TypeOrmModule.forFeature([Order, User, Book, OrderItem]),
    BooksModule,
  ],
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
