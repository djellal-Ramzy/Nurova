import type { LookupAddress } from 'node:dns';
import { assertPublicHttpsUrl, BlockedHostError, guardedLookup, isPublicAddress, type Resolver } from './host-guard.js';

const IPV4 = 4;
const IPV6 = 6;
const PUBLIC_V4 = '41.111.200.10';
const PUBLIC_V6 = '2a00:1450:4006:80b::200e';

const resolverReturning =
  (addresses: LookupAddress[]): Resolver =>
  (_hostname, callback) =>
    callback(null, addresses);

const lookupOnce = (resolver: Resolver, hostname: string) =>
  new Promise<{ error: Error | null; address: unknown }>((resolve) => {
    guardedLookup(resolver)(hostname, {}, (error, address) => resolve({ error, address }));
  });

describe('host guard', () => {
  it('accepts public addresses only', () => {
    expect(isPublicAddress(PUBLIC_V4)).toBe(true);
    expect(isPublicAddress(PUBLIC_V6)).toBe(true);
    [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.5',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:10.0.0.1',
      '::ffff:127.0.0.1',
      '64:ff9b::a00:1',
      'not-an-ip',
    ].forEach((address) => expect(isPublicAddress(address)).toBe(false));
  });

  it('refuses plain HTTP, credentials in the URL, private literals and local names', () => {
    expect(assertPublicHttpsUrl('https://api.example.dz/v1').hostname).toBe('api.example.dz');
    ['http://api.example.dz', 'https://user:pass@api.example.dz', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://localhost:8443', 'https://printer.local', 'ftp://x', 'nonsense'].forEach((url) =>
      expect(() => assertPublicHttpsUrl(url)).toThrow(BlockedHostError),
    );
  });

  it('refuses a host name that resolves to a private address at connection time', async () => {
    const privateName = await lookupOnce(resolverReturning([{ address: '10.0.0.7', family: IPV4 }]), 'innocent.example.dz');
    expect(privateName.error).toBeInstanceOf(BlockedHostError);
    // One private address among public ones is enough to refuse (rebinding, split answers).
    const mixed = await lookupOnce(resolverReturning([{ address: PUBLIC_V4, family: IPV4 }, { address: '127.0.0.1', family: IPV4 }]), 'mixed.example.dz');
    expect(mixed.error).toBeInstanceOf(BlockedHostError);
    const ok = await lookupOnce(resolverReturning([{ address: PUBLIC_V6, family: IPV6 }]), 'api.example.dz');
    expect(ok).toEqual({ error: null, address: PUBLIC_V6 });
  });
});
