import { BadRequestException, Injectable } from '@nestjs/common';
import {
  SETTINGS_NAMESPACES,
  type SettingsFieldErrors,
  type SettingsNamespace,
  type SettingsResponse,
  type SettingsValues,
} from '@nuvora/contracts';
import { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService, type AuditActor } from '../audit/audit.service.js';
import { MESSAGE_CHANNELS, NOTIFICATION_PROVIDERS, type MessageChannel } from './notification-providers.js';
import { applyPatch, readStored } from './settings-validation.js';

type Client = Prisma.TransactionClient | PrismaService;

const TRANSACTION_TIMEOUT_MS = 10_000;

type Snapshot<N extends SettingsNamespace> = { values: SettingsValues<N>; updatedAt: Date | null };

const invalid = (fields: SettingsFieldErrors): BadRequestException =>
  new BadRequestException({ message: 'Some settings are invalid', code: 'invalid_settings', fields });

const ENABLED_KEY: Readonly<Record<MessageChannel, 'smsEnabled' | 'whatsappEnabled'>> = { sms: 'smsEnabled', whatsapp: 'whatsappEnabled' };
const CONNECTION_KEY: Readonly<Record<MessageChannel, 'smsConnectionId' | 'whatsappConnectionId'>> = { sms: 'smsConnectionId', whatsapp: 'whatsappConnectionId' };
const CHANNEL_LABEL: Readonly<Record<MessageChannel, string>> = { sms: 'SMS', whatsapp: 'WhatsApp' };

const toResponse = <N extends SettingsNamespace>(namespace: N, snapshot: Snapshot<N>): SettingsResponse<N> => ({
  namespace,
  values: snapshot.values,
  updatedAt: snapshot.updatedAt?.toISOString() ?? null,
});

const pick = (values: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> =>
  Object.fromEntries(keys.map((key) => [key, values[key]]));

/**
 * Typed, validated store settings (store_settings: one row per namespace and
 * key; a key never saved reads as its default). Definitions, defaults and
 * limits come from @nuvora/contracts. Changes are serialised per namespace,
 * all-or-nothing, and audited with the values before and after.
 */
@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async get<N extends SettingsNamespace>(namespace: N): Promise<SettingsValues<N>> {
    return (await this.read(this.prisma, namespace)).values;
  }

  async view<N extends SettingsNamespace>(namespace: N): Promise<SettingsResponse<N>> {
    return toResponse(namespace, await this.read(this.prisma, namespace));
  }

  async list(): Promise<SettingsResponse[]> {
    return Promise.all(SETTINGS_NAMESPACES.map(async (namespace) => this.view(namespace) as Promise<SettingsResponse>));
  }

  /** Applies any subset of a namespace's fields; 400 `invalid_settings` lists every problem and saves nothing. */
  async update<N extends SettingsNamespace>(namespace: N, patch: unknown, actor: AuditActor): Promise<SettingsResponse<N>> {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`nuvora:settings:${namespace}`}))`;
        const current = await this.read(tx, namespace);
        const result = applyPatch(namespace, current.values, patch);
        if (!result.ok) throw invalid(result.errors);
        const crossErrors = await this.crossCheck(tx, namespace, result.values as Record<string, unknown>);
        if (Object.keys(crossErrors).length > 0) throw invalid(crossErrors);
        if (result.changed.length === 0) return toResponse(namespace, current);

        const values = result.values as Record<string, unknown>;
        await Promise.all(
          result.changed.map((key) =>
            tx.storeSetting.upsert({
              where: { namespace_key: { namespace, key } },
              create: { namespace, key, value: values[key] as Prisma.InputJsonValue },
              update: { value: values[key] as Prisma.InputJsonValue },
            }),
          ),
        );
        await this.audit.record(
          {
            ...actor,
            action: 'settings.updated',
            entityType: 'settings',
            entityId: namespace,
            before: pick(current.values as Record<string, unknown>, result.changed),
            after: pick(values, result.changed),
          },
          tx,
        );
        return toResponse(namespace, await this.read(tx, namespace));
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  private async read<N extends SettingsNamespace>(client: Client, namespace: N): Promise<Snapshot<N>> {
    const rows = await client.storeSetting.findMany({ where: { namespace }, select: { key: true, value: true, updatedAt: true } });
    const updatedAt = rows.reduce<Date | null>((latest, row) => (latest && latest > row.updatedAt ? latest : row.updatedAt), null);
    return { values: readStored(namespace, rows), updatedAt };
  }

  /** Rules spanning fields or namespaces: messaging needs a real provider, phone verification needs messaging. */
  private async crossCheck(tx: Prisma.TransactionClient, namespace: SettingsNamespace, values: Record<string, unknown>): Promise<SettingsFieldErrors> {
    if (namespace === 'notifications') return this.checkMessaging(tx, values);
    if (namespace === 'phone_verification' && values.mode !== 'off') {
      const messaging = await this.read(tx, 'notifications');
      if (!messaging.values.smsEnabled && !messaging.values.whatsappEnabled) {
        return { mode: 'Turn on SMS or WhatsApp messages first: codes are sent through them' };
      }
    }
    return {};
  }

  private async checkMessaging(tx: Prisma.TransactionClient, values: Record<string, unknown>): Promise<SettingsFieldErrors> {
    const problems = await Promise.all(
      MESSAGE_CHANNELS.map(async (channel): Promise<[string, string | null]> => [ENABLED_KEY[channel], await this.channelProblem(tx, channel, values)]),
    );
    const errors: SettingsFieldErrors = Object.fromEntries(problems.flatMap(([key, problem]) => (problem === null ? [] : [[key, problem]])));
    const verification = await this.read(tx, 'phone_verification');
    if (verification.values.mode !== 'off' && !values.smsEnabled && !values.whatsappEnabled) {
      return { ...errors, smsEnabled: errors.smsEnabled ?? 'Phone verification sends codes through SMS or WhatsApp: turn it off first' };
    }
    return errors;
  }

  private async channelProblem(tx: Prisma.TransactionClient, channel: MessageChannel, values: Record<string, unknown>): Promise<string | null> {
    if (values[ENABLED_KEY[channel]] !== true) return null;
    const providers = NOTIFICATION_PROVIDERS[channel];
    if (providers.length === 0) return `No ${CHANNEL_LABEL[channel]} provider is available yet`;
    const connectionId = values[CONNECTION_KEY[channel]];
    if (typeof connectionId !== 'string') return `Choose the ${CHANNEL_LABEL[channel]} provider connection`;
    const credential = await tx.integrationCredential.findUnique({ where: { id: connectionId }, select: { provider: true, isActive: true } });
    return credential?.isActive && providers.includes(credential.provider) ? null : `Choose an active ${CHANNEL_LABEL[channel]} provider connection`;
  }
}
