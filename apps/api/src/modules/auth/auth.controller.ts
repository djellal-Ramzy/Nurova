import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import {
  AUTH_CSRF_HEADER,
  type AccessTokenResponse,
  type CurrentUserResponse,
} from '@nuvora/contracts';
import type { Request, Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user.js';
import {
  Authenticated,
  AuthRateLimited,
  CurrentUser,
  Public,
  RequestMeta,
  type RequestMetadata,
} from '../../common/auth/decorators.js';
import { AuthCookies } from './auth-cookies.js';
import { AuthService } from './auth.service.js';
import { ChangePasswordDto, ForgotPasswordRequestDto, LoginDto, ResetPasswordWithTokenDto } from './dto/auth.dto.js';
import { OwnerRecoveryService } from './owner-recovery.service.js';
import { CsrfGuard } from './guards/csrf.guard.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookies: AuthCookies,
    private readonly ownerRecovery: OwnerRecoveryService,
  ) {}

  @Post('password/forgot')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Owner only: e-mail a password reset link (same answer for any address)' })
  async forgotPassword(
    @Body() input: ForgotPasswordRequestDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<{ status: 'check_your_email' }> {
    await this.ownerRecovery.requestReset(input.email, meta);
    return { status: 'check_your_email' };
  }

  @Post('password/reset')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Owner only: set a new password with the e-mailed link; signs out every device' })
  async resetPassword(@Body() input: ResetPasswordWithTokenDto, @RequestMeta() meta: RequestMetadata): Promise<void> {
    await this.ownerRecovery.reset(input.token, input.newPassword, meta);
  }

  @Post('login')
  @Public()
  @AuthRateLimited()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with e-mail and password' })
  @ApiOkResponse({
    description:
      'Access token in the body; refresh + CSRF tokens set as cookies.',
  })
  @ApiUnauthorizedResponse({
    description: 'Invalid email or password (generic).',
  })
  @ApiTooManyRequestsResponse({ description: 'Rate limit or account lockout.' })
  async login(
    @Body() credentials: LoginDto,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    const grant = await this.auth.login(credentials, meta);
    this.cookies.setSessionCookies(
      response,
      grant.refreshToken,
      grant.refreshExpiresAt,
    );
    return grant.body;
  }

  @Post('refresh')
  @Public()
  @AuthRateLimited()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  @ApiOperation({
    summary: 'Rotate the refresh cookie and issue a new access token',
  })
  async refresh(
    @Req() request: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AccessTokenResponse> {
    try {
      const grant = await this.auth.refresh(
        this.cookies.readRefreshToken(request),
        meta,
      );
      this.cookies.setSessionCookies(
        response,
        grant.refreshToken,
        grant.refreshExpiresAt,
      );
      return grant.body;
    } catch (error: unknown) {
      this.cookies.clearSessionCookies(response);
      throw error;
    }
  }

  @Post('logout')
  @Public()
  @AuthRateLimited()
  @UseGuards(CsrfGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiHeader({ name: AUTH_CSRF_HEADER, required: true })
  @ApiOperation({
    summary: 'Revoke the current session (identified by the refresh cookie)',
  })
  @ApiNoContentResponse()
  async logout(
    @Req() request: Request,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(this.cookies.readRefreshToken(request), meta);
    this.cookies.clearSessionCookies(response);
  }

  @Post('logout-all')
  @Authenticated()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({
    summary: 'Revoke every session of the current user, this one included',
  })
  @ApiNoContentResponse()
  async logoutAll(
    @CurrentUser() user: AuthenticatedUser,
    @RequestMeta() meta: RequestMetadata,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logoutEverywhere(user, meta);
    this.cookies.clearSessionCookies(response);
  }

  @Get('me')
  @Authenticated()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Current user, role and effective permissions' })
  async me(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CurrentUserResponse> {
    return this.auth.currentUser(user);
  }

  @Patch('change-password')
  @Authenticated()
  @AuthRateLimited()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change own password; other sessions are revoked' })
  @ApiNoContentResponse()
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: ChangePasswordDto,
    @RequestMeta() meta: RequestMetadata,
  ): Promise<void> {
    await this.auth.changePassword(user, input, meta);
  }
}
