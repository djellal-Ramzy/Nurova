import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getApplicationInfo(): { name: string; version: string } {
    return {
      name: 'NUVORA API',
      version: '0.1.0',
    };
  }
}
