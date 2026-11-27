import { describe, expect, test } from 'vitest';
import { cloudinaryLoader } from './image-loader';
import { parseShopParams, shopSearch, toCatalogQuery, type ShopParams } from './shop-params';

const WIDTH = 640;
const SECOND_PAGE = 2;
const MIN_PRICE = 1000;

describe('shop filters and the URL', () => {
  test('reads filters from the address, ignoring what it does not know', () => {
    expect(
      parseShopParams({ q: ' robe ', sort: 'price_asc', priceMin: '1000', priceMax: 'abc', inStock: '1', page: '2', filter: ['material:cotton', 'bad filter'], utm: 'x' }),
    ).toEqual({ q: 'robe', sort: 'price_asc', priceMin: '1000', priceMax: '', inStock: true, page: SECOND_PAGE, filters: ['material:cotton'] });
    expect(parseShopParams({ sort: 'cheapest', page: '-3' })).toMatchObject({ sort: 'newest', page: 1 });
  });

  test('writes them back, leaving defaults out', () => {
    const params: ShopParams = { q: 'robe', sort: 'newest', priceMin: '', priceMax: '5000', inStock: true, page: 1, filters: ['material:cotton', 'material:linen'] };
    expect(shopSearch(params)).toBe('?q=robe&priceMax=5000&inStock=1&filter=material%3Acotton&filter=material%3Alinen');
    expect(shopSearch({ ...params, q: '', priceMax: '', inStock: false, filters: [], page: SECOND_PAGE })).toBe('?page=2');
    expect(shopSearch({ ...params, q: '', priceMax: '', inStock: false, filters: [] })).toBe('');
  });

  test('round-trips through the address', () => {
    const params: ShopParams = { q: 'جاكيت', sort: 'price_desc', priceMin: '100', priceMax: '', inStock: false, page: SECOND_PAGE, filters: ['washable:true'] };
    const search = new URLSearchParams(shopSearch(params));
    const raw = Object.fromEntries([...new Set(search.keys())].map((key) => [key, search.getAll(key).length > 1 ? search.getAll(key) : (search.get(key) ?? '')]));
    expect(parseShopParams(raw)).toEqual(params);
  });

  test('becomes the catalogue API query', () => {
    expect(toCatalogQuery({ q: '', sort: 'newest', priceMin: '1000', priceMax: '', inStock: true, page: 1, filters: ['material:cotton'] }, 'fr', 'robes')).toEqual({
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
