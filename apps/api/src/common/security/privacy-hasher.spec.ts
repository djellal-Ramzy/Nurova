import { PrivacyHasher } from './privacy-hasher.js';

const KEY = 'privacy-test-key-0123456789abcdef0123456789';
const OTHER_KEY = 'another-privacy-key-0123456789abcdef012345';

describe('PrivacyHasher', () => {
  const hasher = new PrivacyHasher(KEY);

  it('hashes an IP with the key: stable, opaque, not the address', () => {
    const hash = hasher.ipHash('41.200.10.7');
    expect(hash).toBe(hasher.ipHash('41.200.10.7'));
    expect(hash).not.toContain('41.200');
    expect(hash).not.toBe(new PrivacyHasher(OTHER_KEY).ipHash('41.200.10.7'));
    expect(hash).not.toBe(hasher.ipHash('41.200.10.8'));
  });

  it('groups IPv6 by /64 and reads IPv4-mapped addresses as IPv4', () => {
    expect(hasher.ipHash('2001:db8:abcd:12::1')).toBe(hasher.ipHash('2001:db8:abcd:12:ffff::9'));
    expect(hasher.ipHash('2001:db8:abcd:12::1')).not.toBe(hasher.ipHash('2001:db8:abcd:13::1'));
    expect(hasher.ipHash('::ffff:41.200.10.7')).toBe(hasher.ipHash('41.200.10.7'));
  });

  it('stores nothing without an address or without a key', () => {
    expect(hasher.ipHash(null)).toBeNull();
    expect(hasher.ipHash('')).toBeNull();
    expect(new PrivacyHasher(undefined).ipHash('41.200.10.7')).toBeNull();
    expect(new PrivacyHasher(undefined).isConfigured).toBe(false);
  });
});
