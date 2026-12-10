import { describe, expect, test, vi } from 'vitest';
import { cloudinaryLoader } from './image-loader';
import { shopEn } from '@/i18n/dictionaries/storefront/en';
import { shopAr } from '@/i18n/dictionaries/storefront/ar';
import { shopFr } from '@/i18n/dictionaries/storefront/fr';
import { countdownText, saleOfCard } from './sale';
import { DEFAULT_SHOP_PARAMS, parseShopParams, shopSearch, toCatalogQuery, toFacetsQuery, type ShopParams } from './shop-params';
import { shopChips, clearAllHref, type ShopChipCopy } from './shop-chips';
import { emptyKind, listingTotal, pageWindow, previousPage } from './page-window';
import { EMPTY_FACETS, EMPTY_PAGE, fetchShopListing } from './catalog-api';
import { chosenCount, stagedPrice, toggleStaged } from './staged';
import { stagedFacetsAction } from './staged-facets-action';

vi.mock('./catalog-api', async (original) => ({ ...(await original<typeof import('./catalog-api')>()), fetchShopListing: vi.fn() }));

const WIDTH = 640;
const SECOND_PAGE = 2;
const MIN_PRICE = 1000;

describe('shop filters and the URL', () => {
  test('reads filters from the address, ignoring what it does not know', () => {
    expect(
      parseShopParams({ q: ' robe ', sort: 'price_asc', priceMin: '1000', priceMax: 'abc', inStock: '1', page: '2', filter: ['material:cotton', 'bad filter'], utm: 'x' }),
    ).toEqual({ q: 'robe', sort: 'price_asc', priceMin: '1000', priceMax: '', inStock: true, onSale: false, page: SECOND_PAGE, filters: ['material:cotton'], options: [] });
    expect(parseShopParams({ sort: 'cheapest', page: '-3' })).toMatchObject({ sort: 'best_selling', page: 1 });
  });

  test('best selling is a valid sort and the default', () => {
    expect(parseShopParams({ sort: 'best_selling' }).sort).toBe('best_selling');
  });

  test('writes them back, leaving defaults out', () => {
    const params: ShopParams = { q: 'robe', sort: 'newest', priceMin: '', priceMax: '5000', inStock: true, onSale: false, page: 1, filters: ['material:cotton', 'material:linen'], options: [] };
    expect(shopSearch(params)).toBe('?q=robe&sort=newest&priceMax=5000&inStock=1&filter=material%3Acotton&filter=material%3Alinen');
    expect(shopSearch({ ...params, q: '', priceMax: '', inStock: false, filters: [], page: SECOND_PAGE })).toBe('?sort=newest&page=2');
    expect(shopSearch({ ...params, q: '', priceMax: '', inStock: false, filters: [], options: [] })).toBe('?sort=newest');
  });

  test('round-trips through the address', () => {
    const params: ShopParams = { q: 'جاكيت', sort: 'price_desc', priceMin: '100', priceMax: '', inStock: false, onSale: false, page: SECOND_PAGE, filters: ['washable:true'], options: [] };
    const search = new URLSearchParams(shopSearch(params));
    const raw = Object.fromEntries([...new Set(search.keys())].map((key) => [key, search.getAll(key).length > 1 ? search.getAll(key) : (search.get(key) ?? '')]));
    expect(parseShopParams(raw)).toEqual(params);
  });

  test('becomes the catalogue API query', () => {
    expect(toCatalogQuery({ q: '', sort: 'newest', priceMin: '1000', priceMax: '', inStock: true, onSale: false, page: 1, filters: ['material:cotton'], options: [] }, 'fr', 'robes')).toEqual({
      locale: 'fr',
      category: 'robes',
      priceMin: MIN_PRICE,
      inStock: true,
      sort: 'newest',
      page: 1,
      filter: ['material:cotton'],
    });
  });
});

describe('shop address: options, default sort, chips, pages', () => {
  const CHIP_COPY: ShopChipCopy = { locale: 'en', inStock: 'In stock', onSale: 'On sale', priceUnder: 'Under {amount}', priceFrom: 'From {amount}', priceBetween: '{min} to {max}' };
  const THIRD_PAGE = 3;
  const FIVE = 5;
  const NINE = 9;

  test('options round-trip through the address', () => {
    const params = parseShopParams({ option: ['size:m', 'color:black'] });
    expect(params.options).toEqual(['size:m', 'color:black']);
    expect(shopSearch(params)).toBe('?option=size%3Am&option=color%3Ablack');
  });

  test('drops a malformed option', () => expect(parseShopParams({ option: 'size' }).options).toEqual([]));

  test('best selling is the default and stays out of the address', () => {
    expect(parseShopParams({}).sort).toBe('best_selling');
    expect(shopSearch({ ...DEFAULT_SHOP_PARAMS, sort: 'newest' })).toBe('?sort=newest');
    expect(shopSearch(DEFAULT_SHOP_PARAMS)).toBe('');
  });

  test('the catalogue query sends options and the facets query has no sort or page', () => {
    const params = { ...DEFAULT_SHOP_PARAMS, page: THIRD_PAGE, options: ['size:m'] };
    expect(toCatalogQuery(params, 'ar')).toMatchObject({ option: ['size:m'], sort: 'best_selling', page: THIRD_PAGE });
    const facets = toFacetsQuery(params, 'ar', 'robes', 'eid');
    expect(facets).not.toHaveProperty('page');
    expect(facets).not.toHaveProperty('sort');
    expect(facets).toMatchObject({ locale: 'ar', category: 'robes', campaign: 'eid', option: ['size:m'] });
  });

  test('a chip removes only its own choice and resets the page', () => {
    const params = { ...DEFAULT_SHOP_PARAMS, options: ['size:m'], onSale: true, page: THIRD_PAGE };
    const facets = { ...EMPTY_FACETS, variantOptions: [{ name: 'size', label: 'Size', values: [{ code: 'm', label: 'M', count: 2, swatchHex: null }] }] };
    const chips = shopChips(params, facets, '/ar/shop', CHIP_COPY);
    expect(chips.find((chip) => chip.label === 'M')).toMatchObject({ href: '/ar/shop?onSale=1' });
    expect(chips.find((chip) => chip.key.startsWith('onSale'))?.href).toBe('/ar/shop?option=size%3Am');
  });

  test('chips and clear-all href from an empty result', () => {
    const params = { ...DEFAULT_SHOP_PARAMS, sort: 'newest' as const, q: 'robe', filters: ['material:cotton'], options: ['size:m'], inStock: true, page: THIRD_PAGE };
    const chips = shopChips(params, EMPTY_FACETS, '/ar/shop', CHIP_COPY);
    expect(chips.map((chip) => chip.label)).toEqual(['“robe”', 'In stock', 'cotton', 'm']);
    expect(clearAllHref(params, '/ar/shop')).toBe('/ar/shop?sort=newest');
    expect(clearAllHref(DEFAULT_SHOP_PARAMS, '/ar/shop')).toBe('/ar/shop');
  });

  test('price chip wording', () => {
    const label = (priceMin: string, priceMax: string): string | undefined =>
      shopChips({ ...DEFAULT_SHOP_PARAMS, priceMin, priceMax }, EMPTY_FACETS, '/en/shop', CHIP_COPY)[0]?.label;
    expect(label('', '5000')).toMatch(/^Under /);
    expect(label('1000', '')).toMatch(/^From /);
    expect(label('1000', '5000')).toMatch(/ to /);
  });

  test('page window', () => {
    expect(pageWindow(1, THIRD_PAGE)).toEqual([1, 2, 3]);
    expect(pageWindow(FIVE, NINE)).toEqual([3, 4, 5, 6, 7]);
    expect(pageWindow(NINE, NINE)).toEqual([5, 6, 7, 8, 9]);
    expect(pageWindow(1, 1)).toEqual([1]);
  });

  test('empty state: none with cards, past the end when there are results on earlier pages, else no match or no products', () => {
    expect(emptyKind(1, FIVE, true)).toBe('none');
    expect(emptyKind(0, FIVE, false)).toBe('past_end');
    expect(emptyKind(0, FIVE, true)).toBe('past_end');
    expect(emptyKind(0, 0, true)).toBe('no_match');
    expect(emptyKind(0, 0, false)).toBe('no_products');
  });

  test('listing total: the page\'s own total, or the facets\' total on an empty page (the list counts only its rows)', () => {
    expect(listingTotal(1, FIVE, NINE)).toBe(FIVE);
    expect(listingTotal(0, 0, NINE)).toBe(NINE);
  });

  test('previous arrow never points past the last page', () => {
    expect(previousPage(THIRD_PAGE, FIVE)).toBe(SECOND_PAGE);
    expect(previousPage(NINE, SECOND_PAGE)).toBe(SECOND_PAGE);
  });
});

describe('Cloudinary images', () => {
  test('ask Cloudinary for the width the browser needs', () => {
    expect(cloudinaryLoader({ src: 'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto/nuvora/abc', width: WIDTH })).toBe(
      `https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,w_${WIDTH},c_limit/nuvora/abc`,
    );
  });

  test('leave other addresses alone', () => {
    expect(cloudinaryLoader({ src: 'https://example.test/a.jpg', width: WIDTH })).toBe('https://example.test/a.jpg');
  });
});

describe('sales on the storefront', () => {
  const ONE_MINUTE = 60_000;
  const NOW = new Date('2026-12-08T10:00:00Z');
  const later = (minutes: number): string => new Date(NOW.getTime() + minutes * ONE_MINUTE).toISOString();
  const TWO_DAYS_FOURTEEN_HOURS = (2 * 24 + 14) * 60;
  const FIVE_HOURS_TEN_MINUTES = 5 * 60 + 10;
  const ONE_DAY = 24 * 60;
  const THREE_DAYS_ONE_HOUR = (3 * 24 + 1) * 60;
  const ELEVEN_DAYS = 11 * 24 * 60;

  test('onSale round-trips in the URL', () => {
    const params: ShopParams = { ...DEFAULT_SHOP_PARAMS, onSale: true };
    expect(shopSearch(params)).toBe('?onSale=1');
    expect(parseShopParams({ onSale: '1' })).toEqual(params);
    expect(parseShopParams({ onSale: 'yes' }).onSale).toBe(false);
    expect(toCatalogQuery(params, 'ar', undefined, 'eid')).toMatchObject({ onSale: true, campaign: 'eid' });
  });

  test('percent badge text', () => {
    const base = { priceMin: '2000.00', compareAtPrice: null };
    const sale = { price: '1600.00', listPrice: '2000.00', percent: 20, endsAt: null, showCountdown: false, campaignSlug: 'eid' };
    expect(saleOfCard({ ...base, sale }, 'en', shopEn.discount)).toEqual({ price: '1600.00', listPrice: '2000.00', badge: '−20%' });
    expect(saleOfCard({ ...base, sale }, 'fr', shopFr.discount)).toMatchObject({ badge: '−20 %' });
    expect(saleOfCard({ priceMin: '900.00', compareAtPrice: '1200.00', sale: null }, 'en', shopEn.discount)).toEqual({ price: '900.00', listPrice: '1200.00', badge: '−25%' });
    expect(saleOfCard({ ...base, sale: null }, 'en', shopEn.discount)).toBeNull();
  });

  test('countdown formats days/hours/minutes per locale and stops at zero', () => {
    expect(countdownText(shopEn, 'en', later(TWO_DAYS_FOURTEEN_HOURS), NOW)).toBe('Ends in 2 d 14 h');
    expect(countdownText(shopFr, 'fr', later(TWO_DAYS_FOURTEEN_HOURS), NOW)).toBe('Se termine dans 2 j 14 h');
    expect(countdownText(shopEn, 'en', later(FIVE_HOURS_TEN_MINUTES), NOW)).toBe('Ends in 5 h 10 min');
    expect(countdownText(shopEn, 'en', later(1), NOW)).toBe('Ends in 1 min');
    expect(countdownText(shopAr, 'ar', later(THREE_DAYS_ONE_HOUR), NOW)).toBe('ينتهي خلال 3 أيام 1 سا');
    expect(countdownText(shopAr, 'ar', later(TWO_DAYS_FOURTEEN_HOURS), NOW)).toBe('ينتهي خلال يومين 14 سا');
    expect(countdownText(shopAr, 'ar', later(ELEVEN_DAYS), NOW)).toBe('ينتهي خلال 11 يومًا');
    expect(countdownText(shopAr, 'ar', later(ONE_DAY), NOW)).toBe('ينتهي خلال يوم واحد');
    expect(countdownText(shopEn, 'en', later(0), NOW)).toBe('Offer ended');
    expect(countdownText(shopEn, 'en', later(-ONE_MINUTE), NOW)).toBe('Offer ended');
  });
});

describe('shop copy for counts, chips and pages', () => {
  const KEYS = ['priceUnder', 'priceFrom', 'priceBetween', 'removeFilter', 'clearAll', 'firstPage', 'lastPage', 'previousPage', 'nextPage', 'pastLastPage'] as const;

  test.each([
    { language: 'ar', copy: shopAr },
    { language: 'fr', copy: shopFr },
    { language: 'en', copy: shopEn },
  ])('$language defines every new key', ({ copy }) => {
    const texts: Record<string, unknown> = copy;
    const filled = (value: unknown): boolean => typeof value === 'string' && value.trim() !== '';
    KEYS.forEach((key) => expect(filled(texts[key]), key).toBe(true));
    const sorts: Record<string, unknown> = copy.sorts;
    expect(filled(sorts.best_selling)).toBe(true);
  });

  test('price chip wording carries its placeholders', () => {
    [shopAr, shopFr, shopEn].forEach((copy) => {
      const texts: Record<string, unknown> = copy;
      expect(texts.priceUnder).toContain('{amount}');
      expect(texts.priceFrom).toContain('{amount}');
      expect(texts.priceBetween).toContain('{min}');
      expect(texts.priceBetween).toContain('{max}');
    });
  });
});

describe('phone filter sheet', () => {
  const PAGE_FOUR = 4;
  const STAGED_TOTAL = 7;

  test('staging a choice resets the page', () => expect(toggleStaged({ ...DEFAULT_SHOP_PARAMS, page: PAGE_FOUR }, { onSale: true }).page).toBe(1));

  test('chosen count counts the price range once', () =>
    expect(chosenCount({ ...DEFAULT_SHOP_PARAMS, priceMin: '100', priceMax: '900', options: ['size:m'], onSale: true })).toBe(3));

  test('chosen count counts the query, each value and nothing for the defaults', () => {
    expect(chosenCount(DEFAULT_SHOP_PARAMS)).toBe(0);
    expect(chosenCount({ ...DEFAULT_SHOP_PARAMS, q: 'robe', inStock: true, filters: ['material:cotton', 'material:linen'], sort: 'newest', page: 2 })).toBe(4);
  });

  test('typed prices stage as they are, trimmed, and an unfinished or bad one stages nothing', () => {
    expect(stagedPrice(' 100 ', '900')).toEqual({ priceMin: '100', priceMax: '900' });
    expect(stagedPrice('', '1500.5')).toEqual({ priceMin: '', priceMax: '1500.5' });
    expect(stagedPrice('12.', 'abc')).toEqual({ priceMin: '', priceMax: '' });
  });

  test('staged facets reject bad input with empty facets', async () => expect(await stagedFacetsAction({ locale: 'xx' })).toEqual(EMPTY_FACETS));

  test('staged facets are the whole facets of the staged address (counts and total), scoped like the page', async () => {
    const stagedFacets = { ...EMPTY_FACETS, total: STAGED_TOTAL, inStock: STAGED_TOTAL };
    vi.mocked(fetchShopListing).mockResolvedValueOnce({ page: EMPTY_PAGE, facets: stagedFacets });
    const params: ShopParams = { ...DEFAULT_SHOP_PARAMS, onSale: true, options: ['size:m'] };
    expect(await stagedFacetsAction({ locale: 'fr', params, campaign: 'eid' })).toEqual(stagedFacets);
    expect(fetchShopListing).toHaveBeenLastCalledWith(toCatalogQuery(params, 'fr', undefined, 'eid'), toFacetsQuery(params, 'fr', undefined, 'eid'));
  });

  test('staged facets drop what the address would not accept', async () => {
    vi.mocked(fetchShopListing).mockResolvedValueOnce({ page: EMPTY_PAGE, facets: { ...EMPTY_FACETS, total: 1 } });
    await stagedFacetsAction({ locale: 'ar', params: { ...DEFAULT_SHOP_PARAMS, priceMin: 'abc', filters: ['bad filter'] }, category: 'robes' });
    expect(fetchShopListing).toHaveBeenLastCalledWith(toCatalogQuery(DEFAULT_SHOP_PARAMS, 'ar', 'robes'), toFacetsQuery(DEFAULT_SHOP_PARAMS, 'ar', 'robes'));
  });
});

describe('phone sheet copy', () => {
  test.each([
    { language: 'ar', copy: shopAr },
    { language: 'fr', copy: shopFr },
    { language: 'en', copy: shopEn },
  ])('$language defines the sheet keys with their counts', ({ copy }) => {
    const texts: Record<string, unknown> = copy;
    expect(texts.filtersCount).toContain('{count}');
    expect(texts.showProducts).toContain('{count}');
    expect(typeof texts.clearStaged === 'string' && texts.clearStaged.trim() !== '').toBe(true);
    expect(typeof texts.closeFilters === 'string' && texts.closeFilters.trim() !== '').toBe(true);
  });
});
