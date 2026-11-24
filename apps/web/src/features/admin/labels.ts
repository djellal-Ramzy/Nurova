import type { RoleSummary } from '@nuvora/contracts';
import type { Dictionary } from '@/i18n/dictionaries';

type RoleNames = Dictionary['admin']['roles']['roleNames'];

const isSystemRoleKey = (key: string, names: RoleNames): key is keyof RoleNames => key in names;

/** System roles are translated; any other role shows the name stored by the API. */
export const roleLabel = (role: Pick<RoleSummary, 'key' | 'name'>, t: Dictionary): string => {
  const names = t.admin.roles.roleNames;
  return isSystemRoleKey(role.key, names) ? names[role.key] : role.name;
};

const MAX_INITIALS = 2;

// Runs of whitespace between name parts: "Amina  Benali" splits into "Amina", "Benali"; "Amina" stays whole.
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&flags=gu&testString=Amina%20%20Benali%0AAmina
const NAME_SEPARATOR = /\s+/u;

/** "Amina Benali" → "AB"; works for Arabic names too ("أمينة بن علي" → "أب"). */
export const initials = (fullName: string): string =>
  fullName
    .trim()
    .split(NAME_SEPARATOR)
    .slice(0, MAX_INITIALS)
    .map((part) => [...part][0] ?? '')
    .join('')
    .toUpperCase();
