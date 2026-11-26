import { fill } from '@/i18n/format';

export type PublishCopy = { description: string; priced_variant: string; attribute: string };

const ATTRIBUTE_PREFIX = 'attribute:';

/** What the API listed as blocking publication, in words; attributes are named by their label. */
export const publishProblems = (missing: readonly string[], copy: PublishCopy, attributeLabels: ReadonlyMap<string, string>): string[] =>
  missing.map((requirement) => {
    if (requirement === 'description') return copy.description;
    if (requirement === 'priced_variant') return copy.priced_variant;
    const code = requirement.startsWith(ATTRIBUTE_PREFIX) ? requirement.slice(ATTRIBUTE_PREFIX.length) : requirement;
    return fill(copy.attribute, { label: attributeLabels.get(code) ?? code });
  });
