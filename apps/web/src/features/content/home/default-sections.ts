import type { ContentLocale, SectionConfigMap } from '@nuvora/validation';
import type { Dictionary } from '@/i18n/dictionaries';
import type { CreateSectionInput } from '../api';

type Dictionaries = Readonly<Record<ContentLocale, Dictionary>>;
type HomeCopy = Dictionary['home'];
type Localized = { ar: string; fr: string; en: string };

/** The same text in every language, read from each dictionary's homepage copy. */
const localized = (dictionaries: Dictionaries, pick: (home: HomeCopy) => string): Localized => ({
  ar: pick(dictionaries.ar.home),
  fr: pick(dictionaries.fr.home),
  en: pick(dictionaries.en.home),
});

/** The steps section's anchor; the hero's second button scrolls to it. */
export const STEPS_ANCHOR = '#how-it-works';
const SHOP_PATH = '/shop';
/** As many new products as the built-in homepage shows. */
const NEW_ARRIVALS_COUNT = 10;
const COLLECTION_KEYS = ['electronics', 'home', 'fashion'] as const;
const PROMISE_ICON_ORDER = ['receipt-text', 'lock-keyhole', 'languages', 'badge-check'] as const;

const section = <K extends keyof SectionConfigMap>(kind: K, config: SectionConfigMap[K]): CreateSectionInput => ({
  kind,
  config,
});

/**
 * The built-in homepage as editable sections, in today's order and in every
 * language. Collection tiles open the whole shop: the built-in tiles guess a
 * matching category at render time, which a stored link cannot do.
 */
export const defaultSections = (dictionaries: Dictionaries): CreateSectionInput[] => {
  const text = (pick: (home: HomeCopy) => string): Localized => localized(dictionaries, pick);
  const steps = dictionaries.ar.home.steps.map((_, index) => ({
    title: text((home) => home.steps[index]?.title ?? ''),
    body: text((home) => home.steps[index]?.body ?? ''),
  }));
  const promises = PROMISE_ICON_ORDER.map((icon, index) => ({
    icon,
    title: text((home) => home.promises[index]?.title ?? ''),
    body: text((home) => home.promises[index]?.body ?? ''),
  }));

  return [
    section('hero', {
      title: text((home) => home.heroTitle),
      lead: text((home) => home.heroLead),
      primaryCta: { label: text((home) => home.shopNow), href: SHOP_PATH },
      secondaryCta: { label: text((home) => home.heroPrimary), href: STEPS_ANCHOR },
    }),
    section('collections', {
      title: text((home) => home.collectionsTitle),
      items: [
        ...COLLECTION_KEYS.map((key) => ({ label: text((home) => home.collections[key]), href: SHOP_PATH })),
        {
          label: text((home) => home.collections.all),
          note: text((home) => home.collections.allNote),
          href: SHOP_PATH,
        },
      ],
    }),
    section('categories', { title: text((home) => home.categoriesTitle) }),
    section('new_arrivals', { title: text((home) => home.newArrivalsTitle), count: NEW_ARRIVALS_COUNT }),
    section('steps', { title: text((home) => home.stepsTitle), items: steps }),
    section('promises', { title: text((home) => home.promisesTitle), items: promises }),
    section('help_cta', {
      title: text((home) => home.helpTitle),
      body: text((home) => home.helpBody),
      primaryCta: { label: text((home) => home.helpPrimary), href: '/faq' },
      secondaryCta: { label: text((home) => home.helpSecondary), href: '/contact' },
    }),
  ];
};
