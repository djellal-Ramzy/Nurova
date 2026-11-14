import { Injectable } from '@nestjs/common';

@Injectable()
export class UsersService {
  listUsers(): string[] {
    return ['admin'];
  }
}
