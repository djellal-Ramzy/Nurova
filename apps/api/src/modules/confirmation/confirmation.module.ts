import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module.js';
import { AutoConfirmationHandler } from './auto-confirmation.handler.js';
import { AutoConfirmationService } from './auto-confirmation.service.js';
import { ConfirmationExpiryService } from './confirmation-expiry.service.js';
import { ConfirmationController } from './confirmation.controller.js';
import { ConfirmationQueueService } from './confirmation-queue.service.js';
import { PhoneVerificationStartHandler } from './phone-verification-start.handler.js';
import { PhoneVerificationController } from './phone-verification.controller.js';
import { PhoneVerificationService } from './phone-verification.service.js';

/**
 * Order confirmation: the staff call queue, call outcomes and order notes
 * (task C5), phone verification codes (task C6), the auto-confirmation
 * policy and the expiry of unconfirmed orders (task C7). Verification only
 * records phone_verified_at; the policy only confirms, expiry only cancels
 * orders still awaiting confirmation.
 */
@Module({
  imports: [OrdersModule],
  controllers: [ConfirmationController, PhoneVerificationController],
  providers: [ConfirmationQueueService, PhoneVerificationService, PhoneVerificationStartHandler, AutoConfirmationService, AutoConfirmationHandler, ConfirmationExpiryService],
  exports: [ConfirmationQueueService, PhoneVerificationService, AutoConfirmationService, ConfirmationExpiryService],
})
export class ConfirmationModule {}
