import { Body, Controller, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiAcceptedResponse, ApiBadRequestResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CheckYourEmailResponse, CustomerAccessTokenResponse } from '@nuvora/contracts';
import type { Response } from 'express';
import { AuthRateLimited, Public, RequestMeta, type RequestMetadata } from '../../common/auth/decorators.js';
import { CustomerAuthCookies } from './customer-auth-cookies.js';
import { CustomerRegistrationService } from './customer-registration.service.js';
import { RegisterCustomerDto, ResendVerificationDto, VerifyEmailDto } from './dto/registration.dto.js';

const CHECK_YOUR_EMAIL: CheckYourEmailResponse = { status: 'check_your_email' };

@ApiTags('customer auth')
@Controller('customer/auth')
export class CustomerAuthController {
  constructor(
    private readonly registration: CustomerRegistrationService,
    private readonly cookies: CustomerAuthCookies,
  ) {}

  @Post('register')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Create a customer account; a verification link is e-mailed' })
  @ApiAcceptedResponse({ description: 'Always the same answer, whether or not the address has an account.' })
  async register(@Body() input: RegisterCustomerDto): Promise<CheckYourEmailResponse> {
    await this.registration.register(input);
    return CHECK_YOUR_EMAIL;
  }

  @Post('verify-email')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Confirm the e-mail address with the link token; signs the customer in' })
  @ApiOkResponse({ description: 'Access token in the body; refresh and CSRF tokens set as cookies.' })
  @ApiBadRequestResponse({ description: 'Unknown, used, superseded or expired link.' })
  async verifyEmail(
    @Body() input: VerifyEmailDto,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CustomerAccessTokenResponse> {
    const grant = await this.registration.verify(input.token, meta);
    this.cookies.setSessionCookies(response, grant.refreshToken, grant.refreshExpiresAt);
    return grant.body;
  }

  @Post('verify-email/resend')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Send the verification link again (at most 3 per hour)' })
  async resend(@Body() input: ResendVerificationDto): Promise<CheckYourEmailResponse> {
    await this.registration.resendVerification(input.email);
    return CHECK_YOUR_EMAIL;
  }
}
