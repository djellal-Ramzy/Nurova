import { Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { IntegrationCredentialService } from '../src/modules/integrations/integration-credential.service.js';
import { SecretBox, CredentialUnavailableError, parseKeyring } from '../src/modules/integrations/index.js';
import { createTestApp, resetDatabase, type TestContext } from './support/harness.js';

const KEY_BYTES = 32;
const PROVIDER = 'mock-full';
const SECRETS = { apiId: 'merchant-42', apiToken: 'tok_live_9f3a1c7d2e' };
const ROTATED = { apiId: 'merchant-42', apiToken: 'tok_live_new_5b6c8d' };
const SHORT_SECRET = 'abc';
const MASK = '••••';
const NEW_KEY_VERSION = 2;

/** Credentials sealed with the integration keyring: secrets never stored or logged in clear. */
describe('Integration credentials (e2e)', () => {
  let ctx: TestContext;
  let credentials: IntegrationCredentialService;
  const logged: string[] = [];

  beforeAll(async () => {
    ctx = await createTestApp();
    credentials = ctx.app.get(IntegrationCredentialService);
    (['log', 'error', 'warn', 'debug', 'verbose'] as const).forEach((level) =>
      vi.spyOn(Logger.prototype, level).mockImplementation((...args: unknown[]) => {
        logged.push(args.map(String).join(' '));
      }),
    );
  });

  beforeEach(async () => {
    logged.length = 0;
    await resetDatabase(ctx.prisma);
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    await resetDatabase(ctx.prisma);
    await ctx.app.close();
  });

  const row = (id: string) => ctx.prisma.integrationCredential.findUniqueOrThrow({ where: { id } });

  it('stores only ciphertext and reveals the original values', async () => {
    const { id } = await credentials.save({ provider: PROVIDER, label: 'Main depot', secrets: SECRETS });
    const stored = await row(id);
    expect(stored.encryptedData).not.toContain(SECRETS.apiToken);
    expect(stored.encryptedData).not.toContain(SECRETS.apiId);
    expect(stored.keyVersion).toBe(1);
    expect(await credentials.reveal(id)).toEqual(SECRETS);
    expect((await row(id)).lastUsedAt).not.toBeNull();
    expect(logged.join('\n')).not.toContain(SECRETS.apiToken);
  });

  it('masks values to at most their last four characters', async () => {
    const { id } = await credentials.save({ provider: PROVIDER, label: 'Main depot', secrets: { ...SECRETS, pin: SHORT_SECRET } });
    expect(await credentials.masked(id)).toEqual({ apiId: `${MASK}t-42`, apiToken: `${MASK}7d2e`, pin: MASK });
  });

  it('a ciphertext copied onto another row does not open there', async () => {
    const a = await credentials.save({ provider: PROVIDER, label: 'A', secrets: SECRETS });
    const b = await credentials.save({ provider: PROVIDER, label: 'B', secrets: ROTATED });
    const stolen = await row(a.id);
    await ctx.prisma.integrationCredential.update({ where: { id: b.id }, data: { encryptedData: stolen.encryptedData } });
    await expect(credentials.reveal(b.id)).rejects.toThrow();
  });

  it('rotation replaces the values', async () => {
    const { id } = await credentials.save({ provider: PROVIDER, label: 'Main depot', secrets: SECRETS });
    await credentials.rotate(id, ROTATED);
    expect(await credentials.reveal(id)).toEqual(ROTATED);
  });

  it('destroy leaves no ciphertext and the credential can no longer be used', async () => {
    const { id } = await credentials.save({ provider: PROVIDER, label: 'Main depot', secrets: SECRETS });
    await credentials.destroy(id);
    const stored = await row(id);
    expect(stored.encryptedData).toBe('');
    expect(stored.isActive).toBe(false);
    await expect(credentials.reveal(id)).rejects.toThrow(CredentialUnavailableError);
    await expect(credentials.rotate(id, ROTATED)).rejects.toThrow(CredentialUnavailableError);
  });

  it('re-encrypts credentials sealed with an older key version', async () => {
    const { id } = await credentials.save({ provider: PROVIDER, label: 'Main depot', secrets: SECRETS });
    const current = ctx.app.get(SecretBox);
    const oldKeys = JSON.parse(process.env.INTEGRATIONS_ENCRYPTION_KEYS ?? '{}') as Record<string, string>;
    const rotatedBox = new SecretBox(parseKeyring(JSON.stringify({ ...oldKeys, [NEW_KEY_VERSION]: randomBytes(KEY_BYTES).toString('base64') }), String(NEW_KEY_VERSION)));
    const rotatedService = new IntegrationCredentialService(ctx.prisma, rotatedBox);

    expect(await rotatedService.reencryptAll()).toEqual({ reencrypted: 1, unchanged: 0 });
    expect((await row(id)).keyVersion).toBe(NEW_KEY_VERSION);
    expect(await rotatedService.reveal(id)).toEqual(SECRETS);
    expect(await rotatedService.reencryptAll()).toEqual({ reencrypted: 0, unchanged: 1 });
    // The app's own box (key 1 only) can no longer read it: rotation really moved it.
    await expect(new IntegrationCredentialService(ctx.prisma, current).reveal(id)).rejects.toThrow();
  });
});
