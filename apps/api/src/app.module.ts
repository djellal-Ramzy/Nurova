import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor.js';
import { SecurityModule } from './common/security/security.module.js';
import { appConfiguration, validateEnvironment } from './config/env.config.js';
import { PrismaModule } from './database/prisma.module.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { EmailModule } from './modules/email/email.module.js';
import { AccountTokensModule } from './modules/account-tokens/account-tokens.module.js';
import { CustomerAuthModule } from './modules/customer-auth/customer-auth.module.js';
import { CustomerAccountModule } from './modules/customer-account/customer-account.module.js';
import { GoogleModule } from './modules/google/google.module.js';
import { GeoModule } from './modules/geo/geo.module.js';
import { CustomerAccountsAdminModule } from './modules/customer-accounts-admin/customer-accounts-admin.module.js';
import { CatalogAdminModule } from './modules/catalog-admin/catalog-admin.module.js';
import { MediaModule } from './modules/media/media.module.js';
import { CatalogPublicModule } from './modules/catalog-public/catalog-public.module.js';
import { ContentModule } from './modules/content/content.module.js';
import { DiscountsModule } from './modules/discounts/discounts.module.js';
import { CartModule } from './modules/cart/cart.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { IntegrationsModule } from './modules/integrations/integrations.module.js';
import { SettingsModule } from './modules/settings/settings.module.js';
import { OutboxModule } from './modules/outbox/outbox.module.js';
import { OrdersModule } from './modules/orders/orders.module.js';
import { ShippingModule } from './modules/shipping/shipping.module.js';
import { RiskModule } from './modules/risk/risk.module.js';
import { CheckoutModule } from './modules/checkout/checkout.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { ConfirmationModule } from './modules/confirmation/confirmation.module.js';
import { ShipmentsModule } from './modules/shipments/shipments.module.js';
import { ReturnsModule } from './modules/returns/returns.module.js';
import { AnalyticsModule } from './modules/analytics/analytics.module.js';
import { CustomersAdminModule } from './modules/customers-admin/customers-admin.module.js';
import { RequestIdempotencyModule } from './common/idempotency/request-idempotency.module.js';
import { RolesModule } from './modules/roles/roles.module.js';
import { SessionsModule } from './modules/sessions/sessions.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // pnpm runs the API with apps/api as cwd; the monorepo keeps one .env at the root.
      // A local apps/api/.env, if present, wins. Real environment variables always win.
      envFilePath: ['.env', resolve(import.meta.dirname, '../../../.env')],
      load: [appConfiguration],
      validate: validateEnvironment,
    }),
    PrismaModule,
    SecurityModule,
    IntegrationsModule,
    SettingsModule,
    OutboxModule,
    AuditModule,
    // Registers the global AccessTokenGuard + PermissionsGuard.
    AuthModule,
    SessionsModule,
    UsersModule,
    RolesModule,
    HealthModule,
    MaintenanceModule,
    EmailModule,
    AccountTokensModule,
    // After AuthModule: its global guard runs after the rate limiter.
    CustomerAuthModule,
    CustomerAccountModule,
    GoogleModule,
    CustomerAccountsAdminModule,
    GeoModule,
    MediaModule,
    CatalogAdminModule,
    CatalogPublicModule,
    ContentModule,
    DiscountsModule,
    CartModule,
    InventoryModule,
    OrdersModule,
    ShippingModule,
    RiskModule,
    RequestIdempotencyModule,
    CheckoutModule,
    NotificationsModule,
    ConfirmationModule,
    ShipmentsModule,
    ReturnsModule,
    AnalyticsModule,
    CustomersAdminModule,
  ],
  controllers: [AppController],
  providers: [AppService, HttpExceptionFilter, LoggingInterceptor],
})
export class AppModule {}
