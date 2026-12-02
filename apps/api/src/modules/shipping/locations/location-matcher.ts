import type { ProviderLocation } from '../core/provider-adapter.js';

export type WilayaRef = { id: number; nameFr: string; nameAr: string };
export type CommuneRef = { id: number; wilayaId: number; nameFr: string; nameAr: string };

/** NUVORA's own wilayas and communes, indexed for matching. */
export type LocationReference = {
  wilayas: ReadonlyMap<number, WilayaRef>;
  communes: ReadonlyMap<number, CommuneRef>;
  wilayasByName: ReadonlyMap<string, readonly WilayaRef[]>;
  communesByName: ReadonlyMap<string, readonly CommuneRef[]>;
};

/** A carrier location placed on NUVORA's reference: confirmed by official code, or only suggested by name. */
export type LocationMatch = { method: 'code' | 'name_suggestion'; wilayaId: number; communeId: number | null };

// Combining marks (accents, Arabic harakat) left after NFD. Matches the accent of "é" once decomposed; rejects "e".
// https://regex101.com/?flavor=javascript&flags=gu&regex=%5Cp%7BM%7D&testString=e%CC%81
const COMBINING_MARKS = /\p{M}/gu;
// The Arabic tatweel (elongation stroke), which carries no meaning. Matches "ـ" in "بـاب"; rejects "ب".
// https://regex101.com/?flavor=javascript&flags=gu&regex=%5Cu0640&testString=%D8%A8%D9%80%D8%A7%D8%A8
const TATWEEL = /ـ/gu;
// A run of anything but letters and digits, in any script. Matches "-" and "  " in "Bab-Ezzouar  x"; rejects "a", "ب", "7".
// https://regex101.com/?flavor=javascript&flags=gu&regex=%5B%5E%5Cp%7BL%7D%5Cp%7BN%7D%5D%2B&testString=Bab-Ezzouar%20%20x
const SEPARATORS = /[^\p{L}\p{N}]+/gu;

/** Case, accents, tatweel, punctuation and spacing removed: "Bab-Ezzouar" and "bab ezzouar" compare equal. */
export const normalizePlaceName = (name: string): string =>
  name.normalize('NFD').replace(COMBINING_MARKS, '').replace(TATWEEL, '').toLowerCase().replace(SEPARATORS, ' ').trim();

const indexByName = <T extends { nameFr: string; nameAr: string }>(items: readonly T[]): Map<string, T[]> =>
  items.reduce((index, item) => {
    [...new Set([normalizePlaceName(item.nameFr), normalizePlaceName(item.nameAr)])]
      .filter((key) => key.length > 0)
      .forEach((key) => index.set(key, [...(index.get(key) ?? []), item]));
    return index;
  }, new Map<string, T[]>());

export const buildReference = (wilayas: readonly WilayaRef[], communes: readonly CommuneRef[]): LocationReference => ({
  wilayas: new Map(wilayas.map((wilaya) => [wilaya.id, wilaya])),
  communes: new Map(communes.map((commune) => [commune.id, commune])),
  wilayasByName: indexByName(wilayas),
  communesByName: indexByName(communes),
});

const only = <T>(items: readonly T[] | undefined): T | null => (items?.length === 1 ? (items[0] ?? null) : null);

const wilayaByName = (name: string | null, reference: LocationReference): WilayaRef | null => (name ? only(reference.wilayasByName.get(normalizePlaceName(name))) : null);

/** The official wilaya code when it exists in the reference, otherwise a unique wilaya name match. */
const resolveWilaya = (location: ProviderLocation, reference: LocationReference): { id: number; byCode: boolean } | null => {
  if (location.officialWilayaCode !== null && reference.wilayas.has(location.officialWilayaCode)) return { id: location.officialWilayaCode, byCode: true };
  const named = wilayaByName(location.externalWilayaName, reference);
  return named ? { id: named.id, byCode: false } : null;
};

/**
 * Places a carrier location on NUVORA's reference, never by guess:
 * - an official commune code that exists (and belongs to the stated wilaya,
 *   when one is stated) is a confirmed match;
 * - otherwise a unique name match (French or Arabic, within the wilaya when
 *   known) is only a suggestion for staff to confirm;
 * - anything else — unknown, ambiguous — is null.
 */
export const matchLocation = (location: ProviderLocation, reference: LocationReference): LocationMatch | null => {
  const coded = location.officialCommuneCode === null ? undefined : reference.communes.get(location.officialCommuneCode);
  if (coded && (location.officialWilayaCode === null || location.officialWilayaCode === coded.wilayaId)) {
    return { method: 'code', wilayaId: coded.wilayaId, communeId: coded.id };
  }
  const wilaya = resolveWilaya(location, reference);
  if (location.externalCommuneCode === null) {
    return wilaya ? { method: wilaya.byCode ? 'code' : 'name_suggestion', wilayaId: wilaya.id, communeId: null } : null;
  }
  if (!location.externalCommuneName) return null;
  const candidates = (reference.communesByName.get(normalizePlaceName(location.externalCommuneName)) ?? []).filter((commune) => wilaya === null || commune.wilayaId === wilaya.id);
  const commune = only(candidates);
  return commune ? { method: 'name_suggestion', wilayaId: commune.wilayaId, communeId: commune.id } : null;
};
