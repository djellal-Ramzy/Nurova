import { Injectable } from '@nestjs/common';
import type { Prisma } from '@nuvora/database';
import { PrismaService } from '../../database/prisma.service.js';
import { SecretBox, type SecretValues } from './secret-box.js';

type Tx = Prisma.TransactionClient;

export type CredentialInput = {
  /** Provider code, e.g. a catalogue entry ("manual" never has credentials). */
  provider: string;
  label: string;
  secrets: SecretValues;
};

export type ReencryptResult = { reencrypted: number; unchanged: number };

/** The credential was destroyed (connection disconnected) or deactivated. */
export class CredentialUnavailableError extends Error {
  constructor() {
    super('Integration credential is not available');
    this.name = 'CredentialUnavailableError';
  }
}

const MASK = '••••';
/** Shorter values are fully masked: four visible characters would be most of them. */
const MIN_LENGTH_TO_SHOW_TAIL = 9;
const VISIBLE_TAIL = 4;
const DESTROYED = '';

const maskValue = (value: string): string => (value.length < MIN_LENGTH_TO_SHOW_TAIL ? MASK : `${MASK}${value.slice(-VISIBLE_TAIL)}`);

/** Binds a ciphertext to its row: copied onto another credential, it does not open. */
const aadOf = (id: string, provider: string): string => `${id}:${provider}`;

/**
 * The only reader and writer of integration_credentials. Secrets are sealed
 * by SecretBox before they reach the database and opened only for the
 * duration of a provider call (`reveal`). Nothing here logs values; callers
 * show `masked` values only.
 */
@Injectable()
export class IntegrationCredentialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly box: SecretBox,
  ) {}

  async save(input: CredentialInput, tx?: Tx): Promise<{ id: string }> {
    const client = tx ?? this.prisma;
    // The id is part of the AAD, so it is drawn before sealing.
    const [{ id }] = await client.$queryRaw<{ id: string }[]>`SELECT uuid_generate_v7()::text AS id`;
    const sealed = this.box.seal(input.secrets, aadOf(id, input.provider));
    await client.integrationCredential.create({
      data: { id, provider: input.provider, label: input.label, encryptedData: sealed.ciphertext, keyVersion: sealed.keyVersion },
    });
    return { id };
  }

  /** Replaces the secrets (new values typed by the owner), sealed with the active key. */
  async rotate(id: string, secrets: SecretValues, tx?: Tx): Promise<void> {
    const client = tx ?? this.prisma;
    const row = await this.requireUsable(client, id);
    const sealed = this.box.seal(secrets, aadOf(id, row.provider));
    await client.integrationCredential.update({ where: { id }, data: { encryptedData: sealed.ciphertext, keyVersion: sealed.keyVersion } });
  }

  /** Erases the ciphertext for good; the row stays so history keeps pointing at it. */
  async destroy(id: string, tx?: Tx): Promise<void> {
    await (tx ?? this.prisma).integrationCredential.update({ where: { id }, data: { encryptedData: DESTROYED, isActive: false } });
  }

  /** Each field reduced to at most its last four characters, for display. */
  async masked(id: string): Promise<Record<string, string>> {
    const values = await this.open(await this.requireUsable(this.prisma, id));
    return Object.fromEntries(Object.entries(values).map(([field, value]) => [field, maskValue(value)]));
  }

  /** Decrypted values for one provider call. Never return them to a client or log them. */
  async reveal(id: string): Promise<Record<string, string>> {
    const values = await this.open(await this.requireUsable(this.prisma, id));
    await this.prisma.integrationCredential.update({ where: { id }, data: { lastUsedAt: new Date() } });
    return values;
  }

  /** Moves every stored credential onto the active key version (after a key rotation). */
  async reencryptAll(): Promise<ReencryptResult> {
    const active = this.box.activeVersion;
    const rows = await this.prisma.integrationCredential.findMany({
      where: { encryptedData: { not: DESTROYED } },
      select: { id: true, provider: true, encryptedData: true, keyVersion: true },
      orderBy: { createdAt: 'asc' },
    });
    const stale = rows.filter((row) => row.keyVersion !== active);
    await stale.reduce(async (previous, row) => {
      await previous;
      const sealed = this.box.seal(await this.open(row), aadOf(row.id, row.provider));
      await this.prisma.integrationCredential.update({ where: { id: row.id }, data: { encryptedData: sealed.ciphertext, keyVersion: sealed.keyVersion } });
    }, Promise.resolve());
    return { reencrypted: stale.length, unchanged: rows.length - stale.length };
  }

  private async open(row: { id: string; provider: string; encryptedData: string; keyVersion: number }): Promise<Record<string, string>> {
    return this.box.open({ ciphertext: row.encryptedData, keyVersion: row.keyVersion }, aadOf(row.id, row.provider));
  }

  private async requireUsable(client: Tx | PrismaService, id: string) {
    const row = await client.integrationCredential.findUnique({
      where: { id },
      select: { id: true, provider: true, encryptedData: true, keyVersion: true, isActive: true },
    });
    if (!row || !row.isActive || row.encryptedData === DESTROYED) throw new CredentialUnavailableError();
    return row;
  }
}
