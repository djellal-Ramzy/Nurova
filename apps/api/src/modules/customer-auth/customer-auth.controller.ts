import { Body, Controller, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AUTH_CSRF_HEADER, type CheckYourEmailResponse, type CustomerAccessTokenResponse } from '@nuvora/contracts';
import type { Request, Response } from 'express';
import type { AuthenticatedCustomer } from '../../common/auth/authenticated-customer.js';
import {
  AllowDuringOnboarding,
  AuthRateLimited,
  CurrentCustomer,
  CustomerAuthenticated,
  Public,
  RequestMeta,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { LoginDto } from '../auth/dto/auth.dto.js';
import { CustomerAuthService } from './customer-auth.service.js';
import { CustomerAuthCookies } from './customer-auth-cookies.js';
import { CustomerRegistrationService } from './customer-registration.service.js';
import { CustomerCredentialsService } from './customer-credentials.service.js';
import {
  ForgotPasswordDto,
  LinkTokenDto,
  RegisterCustomerDto,
  ResendVerificationDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './dto/registration.dto.js';
import { CustomerCsrfGuard } from './guards/customer-csrf.guard.js';

const CHECK_YOUR_EMAIL: CheckYourEmailResponse = { status: 'check_your_email' };

@ApiTags('customer auth')
@Controller('customer/auth')
export class CustomerAuthController {
  constructor(
    private readonly registration: CustomerRegistrationService,
    private readonly auth: CustomerAuthService,
    private readonly credentials: CustomerCredentialsService,
    private readonly cookies: CustomerAuthCookies,
  ) {}

  @Post('login')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Customer sign-in with e-mail and password' })
  @ApiOkResponse({ description: 'Access token in the body; refresh and CSRF tokens set as cookies.' })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password (generic).' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit or lockout.' })
  async login(
    @Body() credentials: LoginDto,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CustomerAccessTokenResponse> {
    const grant = await this.auth.login(credentials, meta);
    this.cookies.setSessionCookies(response, grant.refreshToken, grant.refreshExpiresAt);
    return grant.body;
  }

  @Post('refresh')
  @Public()
  @AuthRateLimited()
  @UseGuards(CustomerCsrfGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  @ApiOperation({ summary: 'Rotate the customer refresh cookie and issue a new access token' })
  async refresh(
    @Req() request: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<CustomerAccessTokenResponse> {
    try {
      const grant = await this.auth.refresh(this.cookies.readRefreshToken(request), meta);
      this.cookies.setSessionCookies(response, grant.refreshToken, grant.refreshExpiresAt);
      return grant.body;
    } catch (error: unknown) {
      this.cookies.clearSessionCookies(response);
      throw error;
    }
  }

  @Post('logout')
  @Public()
  @UseGuards(CustomerCsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  @ApiOperation({ summary: 'Sign out this device' })
  async logout(
    @Req() request: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(this.cookies.readRefreshToken(request), meta);
    this.cookies.clearSessionCookies(response);
  }

  @Post('logout-all')
  @CustomerAuthenticated()
  @AllowDuringOnboarding()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Sign out every device of this account' })
  async logoutAll(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutAll(customer, meta);
    this.cookies.clearSessionCookies(response);
  }

  @Post('password/forgot')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'E-mail a password reset link (30 min, single use)' })
  async forgotPassword(@Body() input: ForgotPasswordDto, @RequestMeta() meta: RequestMetadata): Promise<CheckYourEmailResponse> {
    await this.credentials.forgotPassword(input.email, meta);
    return CHECK_YOUR_EMAIL;
  }

  @Post('password/reset')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Set a new password with the reset link; signs out every device' })
  @ApiBadRequestResponse({ description: 'Invalid or expired link, or a password the policy refuses.' })
  async resetPassword(@Body() input: ResetPasswordDto, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.credentials.resetPassword(input.token, input.newPassword, meta);
  }

  @Post('email/confirm')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Confirm a new e-mail address with the link sent to it' })
  async confirmEmail(@Body() input: LinkTokenDto, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.credentials.confirmEmailChange(input.token, meta);
  }

  @Post('register')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Create a customer account; a verification link is e-mailed' })
  @ApiAcceptedResponse({ description: 'Always the same answer, whether or not the address has an account.' })
  async register(@Body() input: RegisterCustomerDto, @RequestMeta() meta: RequestMetadata): Promise<CheckYourEmailResponse> {
    await this.registration.register(input, meta);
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
    const grant = await this.registration.verify(input.token, input.password, meta);
    this.cookies.setSessionCookies(response, grant.refreshToken, grant.refreshExpiresAt);
    return grant.body;
  }

  @Post('verify-email/resend')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Send the verification link again (at most 3 per hour)' })
  async resend(@Body() input: ResendVerificationDto, @RequestMeta() meta: RequestMetadata): Promise<CheckYourEmailResponse> {
    await this.registration.resendVerification(input.email, meta);
    return CHECK_YOUR_EMAIL;
  }
}
