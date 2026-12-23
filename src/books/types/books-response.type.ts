import { Book } from '../entities/book.entity';

export type BooksPaginationMeta =
  | {
      mode: 'offset';
      total: number;
      page: number;
      limit: number;
      totalPages: number;
    }
  | {
      mode: 'cursor';
      limit: number;
      nextCursor: number | null;
    };

export interface BooksResponse {
  data: Book[];
  meta: {
    pagination: BooksPaginationMeta;
  };
}
