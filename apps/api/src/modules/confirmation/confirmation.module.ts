import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ConfirmationController } from './confirmation.controller.js';
import { ConfirmationQueueService } from './confirmation-queue.service.js';

/** Staff confirmation by phone: call queue, call outcomes, order notes (task C5). */
@Module({
  imports: [OrdersModule],
  controllers: [ConfirmationController],
  providers: [ConfirmationQueueService],
  exports: [ConfirmationQueueService],
})
export class ConfirmationModule {}
