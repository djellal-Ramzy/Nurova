import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';

/** The address of a provider's API is refused (private network, loopback, plain HTTP…). */
export class BlockedHostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedHostError';
  }
}

/** Never reachable from a provider call: private, loopback, link-local, carrier-grade NAT, documentation, multicast, reserved. */
const BLOCKED_IPV4 = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
] as const;

/** Unspecified, loopback, unique-local, link-local, multicast, documentation, NAT64 (can reach private IPv4). IPv4-mapped is checked as IPv4. */
const BLOCKED_IPV6 = ['::/128', '::1/128', 'fc00::/7', 'fe80::/10', 'ff00::/8', '2001:db8::/32', '64:ff9b::/96'] as const;

const IPV4_FAMILY = 4;

const addRanges = (list: BlockList, ranges: readonly string[], type: 'ipv4' | 'ipv6'): void =>
  ranges.forEach((cidr) => {
    const [network = '', prefix = ''] = cidr.split('/');
    list.addSubnet(network, Number(prefix), type);
  });

const blockList = (() => {
  const list = new BlockList();
  addRanges(list, BLOCKED_IPV4, 'ipv4');
  addRanges(list, BLOCKED_IPV6, 'ipv6');
  return list;
})();

// An IPv4 address written inside IPv6 ("::ffff:10.0.0.1"). Matches "::ffff:10.0.0.1" (captures "10.0.0.1"); rejects "2001:db8::1".
// https://regex101.com/?flavor=javascript&flags=i&regex=%5E%3A%3Affff%3A(%5Cd%2B%5C.%5Cd%2B%5C.%5Cd%2B%5C.%5Cd%2B)%24&testString=%3A%3Affff%3A10.0.0.1%0A2001%3Adb8%3A%3A1
const IPV4_MAPPED = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i;

/** Whether an address is on the public internet. */
export const isPublicAddress = (address: string): boolean => {
  const mapped = IPV4_MAPPED.exec(address)?.[1];
  if (mapped) return isPublicAddress(mapped);
  const family = isIP(address);
  if (family === 0) return false;
  return !blockList.check(address, family === IPV4_FAMILY ? 'ipv4' : 'ipv6');
};

// The square brackets around an IPv6 host in a URL. Matches "[" and "]" in "[2001:db8::1]"; rejects "2001:db8::1" (nothing to strip).
// https://regex101.com/?flavor=javascript&flags=g&regex=%5E%5C%5B%7C%5C%5D%24&testString=%5B2001%3Adb8%3A%3A1%5D
const IPV6_BRACKETS = /^\[|\]$/g;

/** HTTPS only, no embedded credentials, and a host that is not a literal private address. */
export const assertPublicHttpsUrl = (raw: string): URL => {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedHostError('Not a valid address');
  }
  if (url.protocol !== 'https:') throw new BlockedHostError('Provider addresses must use HTTPS');
  if (url.username || url.password) throw new BlockedHostError('Credentials do not belong in the address');
  const host = url.hostname.replace(IPV6_BRACKETS, '');
  if (isIP(host) !== 0 && !isPublicAddress(host)) throw new BlockedHostError('Private or reserved addresses are refused');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) throw new BlockedHostError('Local host names are refused');
  return url;
};

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;
export type Resolver = (hostname: string, callback: (error: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

const systemResolver: Resolver = (hostname, callback) => dnsLookup(hostname, { all: true }, callback);

/**
 * A `lookup` for https.request that refuses a host if ANY of its addresses
 * is not public, at connection time — so a name that resolves to a private
 * address (or changes to one after a first check: DNS rebinding) never
 * gets a connection.
 */
export const guardedLookup =
  (resolver: Resolver = systemResolver) =>
  (hostname: string, options: { all?: boolean }, callback: LookupCallback): void => {
    resolver(hostname, (error, addresses) => {
      if (error) return callback(error, []);
      if (addresses.length === 0 || addresses.some((entry) => !isPublicAddress(entry.address))) {
        return callback(Object.assign(new BlockedHostError(`${hostname} resolves to a private or reserved address`), { code: 'EBLOCKEDHOST' }), []);
      }
      const [first] = addresses;
      return options.all ? callback(null, addresses) : callback(null, first.address, first.family);
    });
  };
