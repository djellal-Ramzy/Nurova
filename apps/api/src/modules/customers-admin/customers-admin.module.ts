import { Module } from '@nestjs/common';
import { CustomersAdminController } from './customers-admin.controller.js';
import { CustomersAdminService } from './customers-admin.service.js';

/** Back-office customers (phase 5): every customer, with or without an account. */
@Module({
  controllers: [CustomersAdminController],
  providers: [CustomersAdminService],
})
export class CustomersAdminModule {}
