import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { resolveEmailLocale } from './templates/render.js';

/** Web pages that e-mail links open: storefront account pages and the staff (owner) reset page, outside the back-office sign-in gate. */
export type WebLinkPage = 'account/verify' | 'reset-password' | 'account/confirm-email' | 'staff/reset-password';

/** Builds the links e-mails carry: PUBLIC_WEB_URL/<locale>/<page>?token=…. */
@Injectable()
export class WebLinksService {
  constructor(private readonly config: ConfigService<ValidatedEnvironment, true>) {}

  link(locale: string, page: WebLinkPage, token: string): string {
    const base = this.config.get('PUBLIC_WEB_URL', { infer: true });
    return `${base}/${resolveEmailLocale(locale)}/${page}?token=${encodeURIComponent(token)}`;
  }
}
