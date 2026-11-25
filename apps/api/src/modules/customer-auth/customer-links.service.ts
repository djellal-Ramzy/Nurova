import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { resolveEmailLocale } from '../email/templates/render.js';

/** Storefront pages that e-mail links open. */
export type CustomerLinkPage = 'account/verify' | 'reset-password' | 'account/confirm-email';

/** Builds the links e-mails carry: PUBLIC_WEB_URL/<locale>/<page>?token=…. */
@Injectable()
export class CustomerLinksService {
  constructor(private readonly config: ConfigService<ValidatedEnvironment, true>) {}

  link(locale: string, page: CustomerLinkPage, token: string): string {
    const base = this.config.get('PUBLIC_WEB_URL', { infer: true });
    return `${base}/${resolveEmailLocale(locale)}/${page}?token=${encodeURIComponent(token)}`;
  }
}
