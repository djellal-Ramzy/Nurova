import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { ConfirmationController } from './confirmation.controller.js';
import { ConfirmationQueueService } from './confirmation-queue.service.js';
import { PhoneVerificationStartHandler } from './phone-verification-start.handler.js';
import { PhoneVerificationController } from './phone-verification.controller.js';
import { PhoneVerificationService } from './phone-verification.service.js';

/**
 * Order confirmation: the staff call queue, call outcomes and order notes
 * (task C5), and phone verification codes (task C6). Verification only
 * records phone_verified_at; it never confirms an order.
 */
@Module({
  imports: [OrdersModule],
  controllers: [ConfirmationController, PhoneVerificationController],
  providers: [ConfirmationQueueService, PhoneVerificationService, PhoneVerificationStartHandler],
  exports: [ConfirmationQueueService, PhoneVerificationService],
})
export class ConfirmationModule {}
