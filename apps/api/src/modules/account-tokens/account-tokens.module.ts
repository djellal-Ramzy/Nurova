import { Module } from '@nestjs/common';
import { AccountTokensService } from './account-tokens.service.js';

@Module({
  providers: [AccountTokensService],
  exports: [AccountTokensService],
})
export class AccountTokensModule {}
