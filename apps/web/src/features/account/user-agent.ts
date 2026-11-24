/**
 * Readable device names for the sessions list. Order matters: Edge and Opera
 * also announce "Chrome", and Chrome also announces "Safari".
 */
const BROWSERS: ReadonlyArray<readonly [token: string, name: string]> = [
  ['Edg/', 'Edge'],
  ['OPR/', 'Opera'],
  ['Firefox/', 'Firefox'],
  ['Chrome/', 'Chrome'],
  ['Safari/', 'Safari'],
];

const SYSTEMS: ReadonlyArray<readonly [token: string, name: string]> = [
  ['Windows', 'Windows'],
  ['Android', 'Android'],
  ['iPhone', 'iOS'],
  ['iPad', 'iPadOS'],
  ['Mac OS X', 'macOS'],
  ['Linux', 'Linux'],
];

const findName = (userAgent: string, table: ReadonlyArray<readonly [string, string]>): string | null =>
  table.find(([token]) => userAgent.includes(token))?.[1] ?? null;

export type DeviceDescription = { browser: string; os: string } | null;

export const describeUserAgent = (userAgent: string | null): DeviceDescription => {
  if (!userAgent) return null;
  const browser = findName(userAgent, BROWSERS);
  const os = findName(userAgent, SYSTEMS);
  return browser && os ? { browser, os } : null;
};
