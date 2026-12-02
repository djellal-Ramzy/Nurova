import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ValidatedEnvironment } from '../../config/env.config.js';
import { CustomerAuthModule } from '../customer-auth/customer-auth.module.js';
import { EmailModule } from '../email/email.module.js';
import { CustomerGoogleController } from './customer-google.controller.js';
import { CustomerGoogleService } from './customer-google.service.js';
import { GoogleFlowCookie } from './google-flow-cookie.js';
import { DisabledGoogleOidc, GoogleOidc } from './google-oidc.js';
import { OpenidGoogleOidc } from './openid-google-oidc.js';

const googleFrom = (config: ConfigService<ValidatedEnvironment, true>): GoogleOidc => {
  const clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
  const clientSecret = config.get('GOOGLE_CLIENT_SECRET', { infer: true });
  return clientId && clientSecret ? new OpenidGoogleOidc({ clientId, clientSecret }) : new DisabledGoogleOidc();
};

/** "Continue with Google" for storefront customers (staff sign in with e-mail and password). */
@Module({
  imports: [CustomerAuthModule, EmailModule],
  controllers: [CustomerGoogleController],
  providers: [
    { provide: GoogleOidc, useFactory: googleFrom, inject: [ConfigService] },
    GoogleFlowCookie,
    CustomerGoogleService,
  ],
})
export class GoogleModule {}
