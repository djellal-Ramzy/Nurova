import { buildReference, matchLocation, normalizePlaceName } from './location-matcher.js';
import type { ProviderLocation } from '../core/provider-adapter.js';

const ALGIERS = 16;
const ORAN = 31;
const BAB_EZZOUAR = 1605;
const BIR_EL_DJIR = 3118;
const UNKNOWN_COMMUNE = 9999;
const TWIN_IN_ALGIERS = 1;
const TWIN_IN_ORAN = 2;

const reference = buildReference(
  [
    { id: ALGIERS, nameFr: 'Alger', nameAr: 'الجزائر' },
    { id: ORAN, nameFr: 'Oran', nameAr: 'وهران' },
  ],
  [
    { id: BAB_EZZOUAR, wilayaId: ALGIERS, nameFr: 'Bab Ezzouar', nameAr: 'باب الزوار' },
    { id: BIR_EL_DJIR, wilayaId: ORAN, nameFr: 'Bir El Djir', nameAr: 'بئر الجير' },
  ],
);

const location = (overrides: Partial<ProviderLocation>): ProviderLocation => ({
  externalWilayaCode: 'W',
  externalWilayaName: null,
  externalCommuneCode: 'C',
  externalCommuneName: null,
  officialWilayaCode: null,
  officialCommuneCode: null,
  deliverable: true,
  supportsHome: true,
  supportsStopDesk: false,
  ...overrides,
});

describe('location matcher', () => {
  it('normalises names: case, accents, punctuation, spacing', () => {
    expect(normalizePlaceName('  Bab-Ezzouar ')).toBe(normalizePlaceName('bab ezzouar'));
    expect(normalizePlaceName('Béjaïa')).toBe('bejaia');
    expect(normalizePlaceName('باب الزوار')).toBe(normalizePlaceName('باب  الزوار'));
  });

  it('confirms a commune by its official code', () => {
    expect(matchLocation(location({ officialCommuneCode: BAB_EZZOUAR, officialWilayaCode: ALGIERS }), reference)).toEqual({ method: 'code', wilayaId: ALGIERS, communeId: BAB_EZZOUAR });
  });

  it('distrusts a commune code that belongs to another wilaya, and falls back to the name', () => {
    expect(matchLocation(location({ officialCommuneCode: BAB_EZZOUAR, officialWilayaCode: ORAN, externalCommuneName: 'Bir el Djir' }), reference)).toEqual({
      method: 'name_suggestion',
      wilayaId: ORAN,
      communeId: BIR_EL_DJIR,
    });
  });

  it('confirms a wilaya-level entry by its official code', () => {
    expect(matchLocation(location({ externalCommuneCode: null, officialWilayaCode: ORAN }), reference)).toEqual({ method: 'code', wilayaId: ORAN, communeId: null });
  });

  it('only suggests a match found by name (French or Arabic)', () => {
    expect(matchLocation(location({ externalWilayaName: 'ALGER', externalCommuneName: 'bab ezzouar' }), reference)).toEqual({ method: 'name_suggestion', wilayaId: ALGIERS, communeId: BAB_EZZOUAR });
    expect(matchLocation(location({ externalWilayaName: 'وهران', externalCommuneName: 'بئر الجير' }), reference)).toEqual({ method: 'name_suggestion', wilayaId: ORAN, communeId: BIR_EL_DJIR });
  });

  it('returns null rather than guessing: unknown name, unknown code, ambiguous name', () => {
    expect(matchLocation(location({ externalCommuneName: 'Nowhere' }), reference)).toBeNull();
    expect(matchLocation(location({ officialCommuneCode: UNKNOWN_COMMUNE }), reference)).toBeNull();
    const ambiguous = buildReference(
      [
        { id: ALGIERS, nameFr: 'Alger', nameAr: 'الجزائر' },
        { id: ORAN, nameFr: 'Oran', nameAr: 'وهران' },
      ],
      [
        { id: TWIN_IN_ALGIERS, wilayaId: ALGIERS, nameFr: 'Ain Benian', nameAr: 'عين البنيان' },
        { id: TWIN_IN_ORAN, wilayaId: ORAN, nameFr: 'Ain Benian', nameAr: 'عين البنيان' },
      ],
    );
    expect(matchLocation(location({ externalCommuneName: 'Ain Benian' }), ambiguous)).toBeNull();
  });
});
