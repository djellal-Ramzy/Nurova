import type { Locale } from '../config';
import { ar } from './ar';
import { en, type Dictionary } from './en';
import { fr } from './fr';

export type { Dictionary } from './en';

const DICTIONARIES = { ar, fr, en } as const satisfies Record<Locale, Dictionary>;

export const getDictionary = (locale: Locale): Dictionary => DICTIONARIES[locale];
