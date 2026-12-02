import { Body, Controller, Headers, HttpCode, HttpStatus, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiHeader, ApiProperty, ApiTags } from '@nestjs/swagger';
import { ORDER_TOKEN_HEADER, PHONE_CODE_LENGTH, type PhoneCodeSent, type PhoneCodeVerified, type VerifyPhoneCodeRequest } from '@nuvora/contracts';
import { IsString, Matches } from 'class-validator';
import { AuthRateLimited, Public, RequestMeta, type RequestMetadata } from '../../common/auth/decorators.js';
import { OrderNumberPipe } from '../orders/order-access.dto.js';
import { OrderAccessService, type OrderOwner } from '../orders/order-access.service.js';
import { PhoneVerificationService } from './phone-verification.service.js';

// Exactly PHONE_CODE_LENGTH digits, spaces around allowed. Matches "042817", " 042817 "; rejects "42817", "04281a", "0428170".
// https://regex101.com/?flavor=javascript&regex=%5E%5Cs*%5Cd%7B6%7D%5Cs*%24&testString=042817%0A%20042817%20%0A42817%0A04281a%0A0428170
const CODE_PATTERN = new RegExp(`^\\s*\\d{${PHONE_CODE_LENGTH}}\\s*$`);

export class VerifyPhoneCodeDto implements VerifyPhoneCodeRequest {
  @ApiProperty({ example: '042817' })
  @IsString()
  @Matches(CODE_PATTERN, { message: `code must be ${PHONE_CODE_LENGTH} digits` })
  code!: string;
}

/** A missing token is answered like a wrong one. */
const ownerOf = (token: string | undefined): OrderOwner => {
  if (!token) throw new NotFoundException({ message: 'Order not found', code: 'order_not_found' });
  return { type: 'token', token };
};

/**
 * Phone verification codes for a guest's order (spec §7.2), with the same
 * access rule as the order page: the order's token in x-order-token, unknown
 * order or wrong token → the same 404.
 */
@ApiTags('orders (customer)')
@ApiHeader({ name: ORDER_TOKEN_HEADER, required: true })
@Controller('order-access')
export class PhoneVerificationController {
  constructor(
    private readonly access: OrderAccessService,
    private readonly verification: PhoneVerificationService,
  ) {}

  /** Sends a code, or a new one. 409 phone_verification_unavailable when no messaging provider is ready: nothing is sent. */
  @Post(':orderNumber/phone-code')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  async start(
    @Param('orderNumber', OrderNumberPipe) orderNumber: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<PhoneCodeSent> {
    const orderId = await this.access.orderIdFor(orderNumber, ownerOf(token));
    return this.verification.start(orderId, { type: 'customer', ipAddress: meta.ipAddress });
  }

  @Post(':orderNumber/phone-code/verify')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  async verify(
    @Param('orderNumber', OrderNumberPipe) orderNumber: string,
    @Headers(ORDER_TOKEN_HEADER) token: string | undefined,
    @Body() input: VerifyPhoneCodeDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<PhoneCodeVerified> {
    const orderId = await this.access.orderIdFor(orderNumber, ownerOf(token));
    return this.verification.verify(orderId, input.code, meta.ipAddress);
  }
}
