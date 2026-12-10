import { HttpStatus } from '@nestjs/common';
import type { AdminProduct, PublicCampaign, PublicCategoryNode, PublicCategoryPage, PublicProductCard, PublicProductDetail, PublicProductsPage } from '@nuvora/contracts';
import request from 'supertest';
import { DiscountLookupService } from '../src/modules/discounts/discount-lookup.service.js';
import { FIXTURE_W1 } from './support/analytics-fixture.js';
import { bearer, createTestApp, createUser, login, resetDatabase, type TestContext } from './support/harness.js';

const CHEAP = '1500.00';
const DEAR = '4200.00';
const COST = '777.77';
const STOCK = 5;
const LOW_THRESHOLD = 2;
const LOW_STOCK = 1;
const MS_PER_DAY = 86_400_000;
const TWO_DAYS_MS = 2 * MS_PER_DAY;
const PHONE_SUFFIX_DIGITS = 4;

/** Keys that must never appear in a public body. */
const PRIVATE_KEYS = ['costPrice', 'onHand', 'reserved', 'lowStockThreshold', 'status', 'deletedAt'];

const keysOf = (value: unknown): string[] => {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, nested]) => [key, ...keysOf(nested)]);
};

/** The storefront catalogue: published products only, public fields only. */
describe('Public catalogue (e2e)', () => {
  let ctx: TestContext;
  let manager: string;
  let publisher: string;
  const http = () => request(ctx.app.getHttpServer());

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  beforeEach(async () => {
    await resetDatabase(ctx.prisma);
    manager = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'inventory_manager', email: 'stock@nuvora.test' })));
    publisher = bearer(await login(ctx.app, await createUser(ctx.prisma, { roleKey: 'administrator', email: 'admin@nuvora.test' })));
  });

  afterAll(async () => {
    await ctx.app.close();
  });

  type Setup = { price?: string; stock?: number; costPrice?: string; publish?: boolean; categoryId?: string; fr?: { title: string; slug: string } };

  /** A product made through the admin API: Arabic texts, one priced variant, optional stock and French. */
  const product = async (slug: string, title: string, setup: Setup = {}): Promise<AdminProduct> => {
    const translations = { ar: { title, slug, description: `وصف ${title}` }, ...(setup.fr ? { fr: { ...setup.fr, description: `Description ${setup.fr.title}` } } : {}) };
    const created = (await http().post('/api/products').set('Authorization', manager).send({ translations }).expect(HttpStatus.CREATED)).body as AdminProduct;
    await http()
      .put(`/api/products/${created.id}/variants`)
      .set('Authorization', manager)
      .send({
        options: [],
        variants: [{ id: created.variants[0].id, combination: [], sku: `SKU-${slug}`, price: setup.price ?? CHEAP, costPrice: setup.costPrice, stock: setup.stock ?? STOCK }],
      })
      .expect(HttpStatus.OK);
    if (setup.categoryId) {
      await http().patch(`/api/products/${created.id}`).set('Authorization', manager).send({ categories: [{ id: setup.categoryId, isPrimary: true }] }).expect(HttpStatus.OK);
    }
    if (setup.publish ?? true) await http().post(`/api/products/${created.id}/publish`).set('Authorization', publisher).expect(HttpStatus.OK);
    return (await http().get(`/api/products/${created.id}`).set('Authorization', manager).expect(HttpStatus.OK)).body as AdminProduct;
  };

  const category = async (slug: string, name: string, parentId?: string): Promise<{ id: string }> =>
    (await http().post('/api/categories').set('Authorization', manager).send({ parentId, translations: { ar: { name, slug } } }).expect(HttpStatus.CREATED)).body as { id: string };

  const list = async (query: Record<string, unknown> = {}): Promise<PublicProductsPage> =>
    (await http().get('/api/catalog/products').query(query).expect(HttpStatus.OK)).body as PublicProductsPage;

  const detail = (slug: string, locale = 'ar') => http().get(`/api/catalog/products/${slug}`).query({ locale });

  const slugs = (page: PublicProductsPage) => page.items.map((item) => item.slug);

  it('shows only published products: drafts, archived, deleted and future-dated stay hidden', async () => {
    await product('visible', 'ظاهر');
    await product('draft', 'مسودة', { publish: false });
    const archived = await product('archived', 'مؤرشف');
    await http().post(`/api/products/${archived.id}/archive`).set('Authorization', publisher).expect(HttpStatus.OK);
    const deleted = await product('deleted', 'محذوف');
    await http().delete(`/api/products/${deleted.id}`).set('Authorization', publisher).expect(HttpStatus.NO_CONTENT);
    const future = await product('future', 'لاحق');
    await ctx.prisma.product.update({ where: { id: future.id }, data: { publishedAt: new Date(Date.now() + MS_PER_DAY) } });

    expect(slugs(await list())).toEqual(['visible']);
    await detail('visible').expect(HttpStatus.OK);
    await Promise.all(['draft', 'archived', 'deleted', 'future'].map((slug) => detail(slug).expect(HttpStatus.NOT_FOUND)));
  });

  it('never exposes cost prices or stock counts', async () => {
    await product('robe', 'فستان', { costPrice: COST });
    const bodies = [await list(), (await detail('robe').expect(HttpStatus.OK)).body];
    bodies.forEach((body) => {
      const keys = keysOf(body);
      expect(keys.filter((key) => PRIVATE_KEYS.includes(key))).toEqual([]);
      expect(JSON.stringify(body)).not.toContain(COST);
      expect(JSON.stringify(body)).not.toContain(`"available":${STOCK}`);
    });
  });

  it('flags availability without counts: out of stock, few left, backorder', async () => {
    const out = await product('epuise', 'نفد', { stock: 0 });
    const few = await product('peu', 'قليل', { stock: LOW_STOCK });
    await http().patch(`/api/inventory/items/${few.variants[0].id}`).set('Authorization', manager).send({ lowStockThreshold: LOW_THRESHOLD }).expect(HttpStatus.OK);
    const backorder = await product('commande', 'طلب مسبق', { stock: 0 });
    await http().patch(`/api/variants/${backorder.variants[0].id}`).set('Authorization', manager).send({ allowBackorder: true }).expect(HttpStatus.OK);

    expect((await detail('epuise').expect(HttpStatus.OK)).body).toMatchObject({ available: false, variants: [{ id: out.variants[0].id, available: false, lowStock: false }] });
    expect((await detail('peu').expect(HttpStatus.OK)).body.variants[0]).toMatchObject({ available: true, lowStock: true });
    expect((await detail('commande').expect(HttpStatus.OK)).body.variants[0]).toMatchObject({ available: true });
    expect(slugs(await list({ inStock: true })).toSorted()).toEqual(['commande', 'peu']);
  });

  describe('languages', () => {
    it('falls back to Arabic, not indexed, when French is missing', async () => {
      await product('robe', 'فستان');
      const body = (await detail('robe', 'fr').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(body).toMatchObject({ contentLocale: 'ar', indexable: false, canonicalSlug: 'robe', title: 'فستان', alternates: { ar: 'robe' } });
      expect(body.alternates.fr).toBeUndefined();
      expect((await list({ locale: 'fr' })).items[0]).toMatchObject({ slug: 'robe', contentLocale: 'ar', title: 'فستان' });
    });

    it('answers the slug of another language with the canonical one', async () => {
      await product('robe', 'فستان', { fr: { title: 'Robe', slug: 'robe-fr' } });
      const fromArabicSlug = (await detail('robe', 'fr').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(fromArabicSlug).toMatchObject({ canonicalSlug: 'robe-fr', contentLocale: 'fr', indexable: true, title: 'Robe', alternates: { ar: 'robe', fr: 'robe-fr' } });
      const fromFrenchSlug = (await detail('robe-fr', 'ar').expect(HttpStatus.OK)).body as PublicProductDetail;
      expect(fromFrenchSlug).toMatchObject({ canonicalSlug: 'robe', contentLocale: 'ar' });
    });
  });

  it('filters by category (sub-categories included), price, attribute and searches titles', async () => {
    const clothes = await category('vetements', 'ملابس');
    const dresses = await category('robes', 'فساتين', clothes.id);
    const material = (
      await http()
        .post('/api/attributes')
        .set('Authorization', manager)
        .send({ code: 'material', kind: 'select', filterable: true, labelAr: 'الخامة', options: [{ code: 'cotton', labelAr: 'قطن' }, { code: 'linen', labelAr: 'كتان' }] })
        .expect(HttpStatus.CREATED)
    ).body as { id: string; options: { id: string; code: string }[] };
    await http()
      .put(`/api/categories/${clothes.id}/attributes`)
      .set('Authorization', manager)
      .send({ items: [{ attributeId: material.id, isRequired: false, position: 0 }] })
      .expect(HttpStatus.OK);
    const summer = await product('robe-ete', 'فستان صيفي', { categoryId: dresses.id, price: CHEAP });
    await product('manteau', 'معطف', { categoryId: clothes.id, price: DEAR });
    await product('lampe', 'مصباح', { price: DEAR });
    const [cotton] = material.options;
    await http()
      .put(`/api/products/${summer.id}/attributes`)
      .set('Authorization', manager)
      .send({ values: [{ attributeId: material.id, optionIds: [cotton.id] }] })
      .expect(HttpStatus.OK);

    expect(slugs(await list({ category: 'vetements', sort: 'price_asc' }))).toEqual(['robe-ete', 'manteau']);
    expect(slugs(await list({ priceMax: '2000' }))).toEqual(['robe-ete']);
    expect(slugs(await list({ sort: 'price_desc', priceMin: '2000' })).toSorted()).toEqual(['lampe', 'manteau']);
    expect(slugs(await list({ filter: 'material:cotton' }))).toEqual(['robe-ete']);
    expect(slugs(await list({ q: 'صيفي' }))).toEqual(['robe-ete']);

    const page = (await http().get('/api/catalog/categories/vetements').expect(HttpStatus.OK)).body as PublicCategoryPage;
    expect(page).toMatchObject({ name: 'ملابس', children: [{ slug: 'robes' }], filters: [{ code: 'material', options: [{ code: 'cotton' }, { code: 'linen' }] }] });
    const dressesPage = (await http().get('/api/catalog/categories/robes').expect(HttpStatus.OK)).body as PublicCategoryPage;
    expect(dressesPage.breadcrumbs.map((link) => link.slug)).toEqual(['vetements', 'robes']);
  });

  it('lists the active category tree', async () => {
    const clothes = await category('vetements', 'ملابس');
    await category('robes', 'فساتين', clothes.id);
    const hidden = await category('cache', 'مخفي');
    await http().patch(`/api/categories/${hidden.id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    const tree = (await http().get('/api/catalog/categories').expect(HttpStatus.OK)).body as PublicCategoryNode[];
    expect(tree).toMatchObject([{ slug: 'vetements', name: 'ملابس', children: [{ slug: 'robes', children: [] }] }]);
    await http().get('/api/catalog/categories/cache').expect(HttpStatus.NOT_FOUND);
  });

  it('shows chosen related products, else others of the same category, published only', async () => {
    const clothes = await category('vetements', 'ملابس');
    const main = await product('robe', 'فستان', { categoryId: clothes.id });
    const chosen = await product('jupe', 'تنورة');
    await product('manteau', 'معطف', { categoryId: clothes.id });
    await product('brouillon', 'مسودة', { categoryId: clothes.id, publish: false });

    expect((await detail('robe').expect(HttpStatus.OK)).body.related.map((card: { slug: string }) => card.slug)).toEqual(['manteau']);
    await http().patch(`/api/products/${main.id}`).set('Authorization', manager).send({ related: [chosen.id] }).expect(HttpStatus.OK);
    expect((await detail('robe').expect(HttpStatus.OK)).body.related.map((card: { slug: string }) => card.slug)).toEqual(['jupe']);
  });

  it('resolves a slug in the requested language first, then Arabic', async () => {
    // A slug is unique per language only: two products may share it across languages.
    await product('chemise-blanche', 'قميص أبيض');
    await product('qamis', 'قميص آخر', { fr: { title: 'Chemise blanche', slug: 'chemise-blanche' } });
    expect((await detail('chemise-blanche', 'fr').expect(HttpStatus.OK)).body).toMatchObject({ title: 'Chemise blanche', canonicalSlug: 'chemise-blanche' });
    expect((await detail('chemise-blanche', 'ar').expect(HttpStatus.OK)).body).toMatchObject({ title: 'قميص أبيض', canonicalSlug: 'chemise-blanche' });

    const arabicOnly = await category('robes', 'فساتين');
    const other = (await http().post('/api/categories').set('Authorization', manager).send({ translations: { ar: { name: 'أخرى', slug: 'autres' }, fr: { name: 'Robes', slug: 'robes' } } }).expect(HttpStatus.CREATED)).body as { id: string };
    expect(arabicOnly.id).not.toBe(other.id);
    expect((await http().get('/api/catalog/categories/robes').query({ locale: 'fr' }).expect(HttpStatus.OK)).body.name).toBe('Robes');
    expect((await http().get('/api/catalog/categories/robes').query({ locale: 'ar' }).expect(HttpStatus.OK)).body.name).toBe('فساتين');
  });

  it('hides a published product that has no active variant left', async () => {
    const shirt = await product('chemise', 'قميص');
    await http().patch(`/api/variants/${shirt.variants[0].id}`).set('Authorization', manager).send({ isActive: false }).expect(HttpStatus.OK);
    await detail('chemise').expect(HttpStatus.NOT_FOUND);
    expect(slugs(await list())).toEqual([]);
  });

  it('is public and cacheable', async () => {
    await product('robe', 'فستان');
    const response = await http().get('/api/catalog/products').expect(HttpStatus.OK);
    expect(response.headers['cache-control']).toContain('public');
    await http().get('/api/catalog/products/robe').query({ locale: 'de' }).expect(HttpStatus.BAD_REQUEST);
  });
  describe('sales and campaigns', () => {
    const LIST = '2000.00';
    const TWENTY = '20.00';
    const CAMPAIGN_PRICE = '1200.00';
    const TWENTY_PERCENT = 20;
    const FORTY_PERCENT = 40;
    const QUARTER = 25;

    type CampaignSeed = Partial<{ valueType: string; value: string; appliesTo: string; categoryIds: string[]; productIds: string[]; startsAt: Date; endsAt: Date; isActive: boolean; titleFr: string; titleEn: string }>;

    beforeEach(() => {
      ctx.app.get(DiscountLookupService).forget();
    });

    const campaign = async (slug: string, seed: CampaignSeed = {}) =>
      ctx.prisma.discount.create({
        data: {
          name: slug,
          titleAr: `عرض ${slug}`,
          titleFr: seed.titleFr,
          titleEn: seed.titleEn,
          slug,
          method: 'automatic',
          valueType: seed.valueType ?? 'percentage',
          value: seed.value ?? TWENTY,
          appliesTo: seed.appliesTo ?? 'store',
          showCountdown: true,
          isActive: seed.isActive ?? true,
          startsAt: seed.startsAt ?? new Date(Date.now() - MS_PER_DAY),
          endsAt: seed.endsAt ?? new Date(Date.now() + MS_PER_DAY),
          categories: { create: (seed.categoryIds ?? []).map((categoryId) => ({ categoryId })) },
          products: { create: (seed.productIds ?? []).map((productId) => ({ productId })) },
        },
      });

    const compareAt = (created: AdminProduct, price: string) => ctx.prisma.productVariant.update({ where: { id: created.variants[0].id }, data: { compareAtPrice: price } });

    it('card shows sale for a live category campaign', async () => {
      const clothes = await category('vetements', 'ملابس');
      const dresses = await category('robes', 'فساتين', clothes.id);
      await product('robe', 'فستان', { categoryId: dresses.id });
      await product('lampe', 'مصباح');
      const eid = await campaign('eid', { appliesTo: 'categories', categoryIds: [clothes.id] });

      const cards = (await list()).items;
      expect(cards.find((card) => card.slug === 'robe')?.sale).toEqual({
        price: CAMPAIGN_PRICE,
        listPrice: CHEAP,
        percent: TWENTY_PERCENT,
        endsAt: eid.endsAt?.toISOString(),
        showCountdown: true,
        campaignSlug: 'eid',
      });
      expect(cards.find((card) => card.slug === 'lampe')?.sale).toBeNull();
      expect(((await detail('robe').expect(HttpStatus.OK)).body as PublicProductDetail).sale).toMatchObject({ price: CAMPAIGN_PRICE, campaignSlug: 'eid' });
    });

    it('sale percent from list price', async () => {
      await compareAt(await product('robe', 'فستان'), LIST);
      await campaign('soldes');
      expect((await list()).items[0].sale).toMatchObject({ price: CAMPAIGN_PRICE, listPrice: LIST, percent: FORTY_PERCENT });
    });

    it('compareAtPrice above price counts as onSale', async () => {
      await compareAt(await product('barre', 'مشطوب'), LIST);
      await compareAt(await product('egal', 'مساو'), CHEAP);
      await product('normal', 'عادي');
      const chosen = await product('choisi', 'مختار');
      await campaign('choix', { appliesTo: 'products', productIds: [chosen.id] });

      const page = await list({ onSale: true });
      expect(slugs(page).toSorted()).toEqual(['barre', 'choisi']);
      expect(page.items.find((card) => card.slug === 'barre')?.sale).toEqual({ price: CHEAP, listPrice: LIST, percent: QUARTER, endsAt: null, showCountdown: false, campaignSlug: null });
    });

    it('campaign=<slug> lists only covered products', async () => {
      const chosen = await product('choisi', 'مختار');
      await product('autre', 'آخر');
      await campaign('choix', { appliesTo: 'products', productIds: [chosen.id] });
      await campaign('fini', { endsAt: new Date(Date.now() - 1) });

      expect(slugs(await list({ campaign: 'choix' }))).toEqual(['choisi']);
      expect(slugs(await list({ campaign: 'fini' }))).toEqual([]);
      expect(slugs(await list({ campaign: 'inconnu' }))).toEqual([]);
    });

    it('campaign page 404 when ended, stopped or unknown', async () => {
      await campaign('vivant');
      await campaign('fini', { startsAt: new Date(Date.now() - TWO_DAYS_MS), endsAt: new Date(Date.now() - MS_PER_DAY) });
      await campaign('arrete', { isActive: false });
      await campaign('bientot', { startsAt: new Date(Date.now() + MS_PER_DAY), endsAt: new Date(Date.now() + TWO_DAYS_MS) });

      const live = await http().get('/api/catalog/campaigns/vivant').expect(HttpStatus.OK);
      expect(live.body).toMatchObject({ slug: 'vivant', title: 'عرض vivant', bannerUrl: null, showCountdown: true });
      expect(live.headers['cache-control']).toContain('public');
      await Promise.all(['fini', 'arrete', 'bientot', 'inconnu'].map((slug) => http().get(`/api/catalog/campaigns/${slug}`).expect(HttpStatus.NOT_FOUND)));
    });

    it('campaign title falls back EN→FR→AR', async () => {
      await campaign('aid', { titleFr: 'Aïd' });
      const title = async (locale: string) => ((await http().get('/api/catalog/campaigns/aid').query({ locale }).expect(HttpStatus.OK)).body as PublicCampaign).title;
      expect(await title('en')).toBe('Aïd');
      expect(await title('fr')).toBe('Aïd');
      expect(await title('ar')).toBe('عرض aid');
    });

    /** Each test starts from an empty database, so only its own products and campaigns are seen. */
    describe('payable price', () => {
      const TEN = '10.00';
      const FIVE_HUNDRED = '500.00';
      const TWO_THOUSAND = '2000.00';
      const SIXTY = '60.00';
      const SMALL = '270.00';
      const MID = '2000.00';
      const BEST_OF_BOTH = '3700.00';
      const BEST_OF_BOTH_PRICE = 3700;
      const SMALL_SALE_CEILING = 250;

      const findCard = async (slug: string): Promise<PublicProductCard | undefined> =>
        (await list()).items.find((card) => card.slug === slug);

      const slugsWhere = async (query: Record<string, unknown>): Promise<string[]> => slugs(await list(query));

      const cardsOf = async (wanted: readonly string[]): Promise<PublicProductCard[]> => {
        const { items } = await list();
        return wanted.flatMap((slug) => items.filter((card) => card.slug === slug));
      };

      const shownPrices = async (wanted: readonly string[]): Promise<number[]> =>
        (await cardsOf(wanted)).map((card) => Number(card.sale?.price ?? card.priceMin));

      it('payable price uses the best of overlapping campaigns', async () => {
        const clothes = await category('vetements', 'ملابس');
        await product('manteau', 'معطف', { categoryId: clothes.id, price: DEAR });
        await campaign('dix', { value: TEN });
        await campaign('cinq-cents', { valueType: 'fixed_amount', value: FIVE_HUNDRED, appliesTo: 'categories', categoryIds: [clothes.id] });

        expect((await findCard('manteau'))?.sale?.price).toBe(BEST_OF_BOTH);
        expect(await slugsWhere({ priceMax: BEST_OF_BOTH_PRICE })).toContain('manteau');
        expect(await slugsWhere({ priceMax: BEST_OF_BOTH_PRICE - 1 })).not.toContain('manteau');
      });

      it('payable price floors at zero', async () => {
        const gift = await product('cadeau', 'هدية', { price: CHEAP });
        await campaign('offert', { valueType: 'fixed_amount', value: TWO_THOUSAND, appliesTo: 'products', productIds: [gift.id] });
        expect(await slugsWhere({ priceMax: 0 })).toContain('cadeau');
      });

      it('price filter keeps a sale product under its list price', async () => {
        await product('bracelet', 'سوار', { price: SMALL });
        await campaign('vingt');
        expect(await slugsWhere({ priceMax: SMALL_SALE_CEILING })).toContain('bracelet');
      });

      it('price sorts follow the card price', async () => {
        // 4200 at 60% off → 1680: between the 1500 and the 2000 products.
        const coat = await product('manteau', 'معطف', { price: DEAR });
        await product('robe', 'فستان', { price: MID });
        await product('jupe', 'تنورة', { price: CHEAP });
        await campaign('soixante', { value: SIXTY, appliesTo: 'products', productIds: [coat.id] });

        const ascending = await shownPrices(await slugsWhere({ sort: 'price_asc' }));
        expect(ascending).toEqual([...ascending].sort((a, b) => a - b));
        const descending = await shownPrices(await slugsWhere({ sort: 'price_desc' }));
        expect(descending).toEqual([...descending].sort((a, b) => b - a));
      });

      it('a product without an Arabic or requested-language translation is neither listed nor counted', async () => {
        const uniqueWord = 'Zorblax';
        const french = await product('zorblax-ar', 'زوربلاكس', { fr: { title: uniqueWord, slug: 'zorblax' } });
        await ctx.prisma.productTranslation.deleteMany({ where: { productId: french.id, locale: 'ar' } });

        const page = await list({ locale: 'en', q: uniqueWord });
        expect(page.total).toBe(0);
        expect(page.items).toHaveLength(0);
        expect(slugs(await list({ locale: 'fr', q: uniqueWord }))).toEqual(['zorblax']);
      });
    });
  });

  describe('option filter', () => {
    const firstShirt = 'tshirt-un';
    const secondShirt = 'tshirt-deux';

    type ShirtVariant = { size: string; color: string; stock: number };

    const slugsWhere = async (query: Record<string, unknown>): Promise<string[]> => slugs(await list(query));
    const expectStatus = async (path: string, status: HttpStatus): Promise<void> => {
      await http().get(`/api${path}`).expect(status);
    };

    /** A published T-shirt whose variants carry a Size and a Color. */
    const shirt = async (slug: string, variants: readonly ShirtVariant[]): Promise<AdminProduct> => {
      const created = await product(slug, `قميص ${slug}`);
      const values = (key: 'size' | 'color') => [...new Set(variants.map((variant) => variant[key]))].map((value) => ({ ref: `${key}-${value}`, value }));
      await http()
        .put(`/api/products/${created.id}/variants`)
        .set('Authorization', manager)
        .send({
          options: [
            { name: 'Size', nameAr: 'المقاس', values: values('size') },
            { name: 'Color', nameAr: 'اللون', values: values('color') },
          ],
          variants: variants.map((variant, index) => ({
            ...(index === 0 ? { id: created.variants[0].id } : {}),
            combination: [`size-${variant.size}`, `color-${variant.color}`],
            sku: `SKU-${slug}-${variant.size}-${variant.color}`,
            price: CHEAP,
            stock: variant.stock,
          })),
        })
        .expect(HttpStatus.OK);
      return created;
    };

    beforeEach(async () => {
      await shirt(firstShirt, [
        { size: 'M', color: 'Red', stock: STOCK },
        { size: 'L', color: 'Black', stock: STOCK },
        { size: 'L', color: 'Red', stock: STOCK },
      ]);
      const second = await shirt(secondShirt, [{ size: 'M', color: 'Black', stock: 0 }]);
      // The admin API trims names; a stored name with spaces and another case must still match.
      await ctx.prisma.productOption.updateMany({ where: { productId: second.id, name: 'Size' }, data: { name: ' size ' } });
    });

    it('options must sit on one variant', async () => {
      expect(await slugsWhere({ option: ['size:m', 'color:black'] })).toEqual([secondShirt]); // first has no M+Black
    });

    it('values inside a group are alternatives', async () => {
      expect(await slugsWhere({ option: ['size:m', 'size:l'] })).toEqual(expect.arrayContaining([firstShirt, secondShirt]));
    });

    it('in stock applies to the matching variant', async () => {
      expect(await slugsWhere({ option: ['size:m', 'color:black'], inStock: true })).toEqual([]);
    });

    it('option match ignores case and spaces', async () => {
      expect(await slugsWhere({ option: ['SIZE:M'] })).toEqual(expect.arrayContaining([firstShirt, secondShirt]));
    });

    it('rejects a malformed option', async () => {
      await expectStatus(`/catalog/products?option=size`, HttpStatus.BAD_REQUEST);
    });
  });

  describe('merchandising queries', () => {
    const SOLD_OLD_DAYS = 31;
    const BIG_ORDER_UNITS = 10;
    const UNITS_A = 3;
    const UNITS_B = 5;
    const TOO_MANY_IDS = 25;
    const FIXTURE_UUID = '00000000-0000-4000-8000-000000000000';
    let sequence = 0;

    beforeEach(async () => {
      await ctx.prisma.wilaya.upsert({ where: { id: FIXTURE_W1 }, update: {}, create: { id: FIXTURE_W1, code: String(FIXTURE_W1), nameFr: 'Wilaya A', nameAr: 'ولاية' } });
    });

    /** One order of `units` of `productId`, in that status, created that many days ago. */
    const sell = async (productId: string, units: number, status = 'delivered', daysAgo = 0): Promise<void> => {
      sequence += 1;
      const number = sequence;
      const customer = await ctx.prisma.customer.create({ data: { phoneE164: `+21355500${String(number).padStart(PHONE_SUFFIX_DIGITS, '0')}`, fullName: `Client ${number}` } });
      await ctx.prisma.order.create({
        data: {
          orderNumber: `BS-${number}`, customerId: customer.id, status, shippingFullName: customer.fullName, shippingPhoneE164: customer.phoneE164,
          wilayaId: FIXTURE_W1, wilayaName: 'Wilaya A', subtotal: '1500.00', total: '1500.00', codAmount: '1500.00', createdAt: new Date(Date.now() - daysAgo * MS_PER_DAY),
          items: { create: { productId, productTitle: 'x', sku: `S-${number}`, quantity: units, unitPrice: '1500.00', listPrice: '1500.00', lineTotal: '1500.00' } },
        },
      });
    };

    it('best_selling ranks by units sold in 30 days', async () => {
      const a = await product('a', 'ا');
      const b = await product('b', 'ب');
      await product('c', 'ج');
      await sell(a.id, UNITS_A);
      await sell(b.id, UNITS_B);
      expect(slugs(await list({ sort: 'best_selling' }))).toEqual(['b', 'a', 'c']);
    });

    it('best_selling ignores cancelled, refused, returned and old orders', async () => {
      const a = await product('a', 'ا');
      const b = await product('b', 'ب');
      await Promise.all(['cancelled', 'failed_delivery', 'returning', 'returned'].map((status) => sell(a.id, BIG_ORDER_UNITS, status)));
      await sell(a.id, BIG_ORDER_UNITS, 'delivered', SOLD_OLD_DAYS);
      await sell(b.id, 1);
      expect(slugs(await list({ sort: 'best_selling' }))).toEqual(['b', 'a']);
    });

    it('ids keeps the given order without sort', async () => {
      const a = await product('a', 'ا', { price: DEAR });
      const b = await product('b', 'ب');
      const c = await product('c', 'ج');
      const page = await list({ ids: [c.id, a.id, b.id] });
      const given = ['c', 'a', 'b'];
      expect(slugs(page)).toEqual(given);
      expect(page.total).toBe(given.length);
    });

    it('ids drops unpublished', async () => {
      const a = await product('a', 'ا');
      const draft = await product('draft', 'مسودة', { publish: false });
      expect(slugs(await list({ ids: [draft.id, a.id] }))).toEqual(['a']);
    });

    it('ids with sort applies the sort', async () => {
      const a = await product('a', 'ا', { price: DEAR });
      const b = await product('b', 'ب', { price: '2000.00' });
      const c = await product('c', 'ج');
      expect(slugs(await list({ ids: [a.id, b.id, c.id], sort: 'price_asc' }))).toEqual(['c', 'b', 'a']);
    });

    it('more than 24 ids is a bad request', async () => {
      const ids = Array.from({ length: TOO_MANY_IDS }, () => FIXTURE_UUID);
      await http().get('/api/catalog/products').query({ ids }).expect(HttpStatus.BAD_REQUEST);
    });
  });
});
