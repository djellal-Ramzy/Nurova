import { Controller, Get, Logger, NotFoundException, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { AuthRateLimited, Public, RequestMeta, type RequestMetadata } from '../../common/auth/decorators.js';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { CustomerAuthCookies } from '../customer-auth/customer-auth-cookies.js';
import { resolveEmailLocale } from '../email/templates/render.js';
import { CustomerGoogleService, GoogleSignInRefused } from './customer-google.service.js';
import { GOOGLE_FLOW_PATH, GoogleFlowCookie } from './google-flow-cookie.js';

const CALLBACK_PATH = `${GOOGLE_FLOW_PATH}/callback`;

/**
 * Browser-facing redirects of "Continue with Google". Both routes answer
 * 404 when Google is not configured. The callback never shows an error page:
 * it sends the browser back to the store, signed in or with ?error=google.
 */
@ApiExcludeController()
@Controller('customer/auth/google')
export class CustomerGoogleController {
  private readonly logger = new Logger(CustomerGoogleController.name);

  constructor(
    private readonly google: CustomerGoogleService,
    private readonly flowCookie: GoogleFlowCookie,
    private readonly sessionCookies: CustomerAuthCookies,
    private readonly config: ConfigService<ValidatedEnvironment, true>,
  ) {}

  @Get('start')
  @Public()
  @AuthRateLimited()
  start(@Query('locale') locale: string | undefined, @Res() response: Response): void {
    this.assertEnabled();
    const { url, flow } = this.google.start(this.redirectUri(), locale ?? '');
    this.flowCookie.set(response, flow);
    response.redirect(url);
  }

  @Get('callback')
  @Public()
  @AuthRateLimited()
  async callback(@Req() request: Request, @RequestMeta() meta: RequestMetadata, @Res() response: Response): Promise<void> {
    this.assertEnabled();
    const flow = this.flowCookie.read(request);
    this.flowCookie.clear(response);
    const locale = resolveEmailLocale(flow?.locale ?? '');
    try {
      const { grant, onboardingComplete } = await this.google.complete(this.callbackUrl(request), flow, meta);
      this.sessionCookies.setSessionCookies(response, grant.refreshToken, grant.refreshExpiresAt);
      response.redirect(this.webUrl(locale, onboardingComplete ? 'account' : 'account/welcome'));
    } catch (error: unknown) {
      if (error instanceof GoogleSignInRefused) this.logger.warn(`Google sign-in refused: ${error.message}`);
      else this.logger.error('Google sign-in failed', error instanceof Error ? error.stack : String(error));
      response.redirect(this.webUrl(locale, 'sign-in?error=google'));
    }
  }

  private assertEnabled(): void {
    if (!this.google.enabled) throw new NotFoundException();
  }

  private redirectUri(): string {
    return `${this.config.get('PUBLIC_API_URL', { infer: true })}${CALLBACK_PATH}`;
  }

  /** The URL Google redirected to, with its query: what openid-client validates. */
  private callbackUrl(request: Request): URL {
    const query = request.originalUrl.split('?')[1] ?? '';
    return new URL(`${this.redirectUri()}?${query}`);
  }

  private webUrl(locale: string, page: string): string {
    return `${this.config.get('PUBLIC_WEB_URL', { infer: true })}/${locale}/${page}`;
  }
}
