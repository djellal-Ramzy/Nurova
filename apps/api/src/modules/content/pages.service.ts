import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { AdminPage, AdminPageSummary, ContentLocaleKey, PageTranslationInput, PublicPage } from '@nuvora/contracts';
import type { Prisma } from '@nuvora/database';
import { CONTENT_LOCALES, PAGE_KEYS, PAGE_ROUTE, REQUIRED_CONTENT_LOCALE, type PageKey } from '@nuvora/validation';
import { PrismaService } from '../../database/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { SavePageDto } from './pages.dto.js';

const TRANSACTION_TIMEOUT_MS = 10_000;

type PageRow = Prisma.PageGetPayload<{ include: { translations: true } }>;
type TranslationRow = PageRow['translations'][number];

export type PageActor = { actorId: string; ipAddress: string | null };

const isPageKey = (value: string): value is PageKey => (PAGE_KEYS as readonly string[]).includes(value);

const isContentLocale = (value: string): value is ContentLocaleKey => (CONTENT_LOCALES as readonly string[]).includes(value);

/** Only the optional SEO fields that hold text are returned, so the editor's absent field stays absent. */
const toInput = (row: TranslationRow): PageTranslationInput => ({
  title: row.title,
  body: row.body,
  ...(row.seoTitle === null ? {} : { seoTitle: row.seoTitle }),
  ...(row.seoDescription === null ? {} : { seoDescription: row.seoDescription }),
});

const localesOf = (row: PageRow): ContentLocaleKey[] =>
  CONTENT_LOCALES.filter((locale) => row.translations.some((translation) => translation.locale === locale));

/** The static pages (about, FAQ, policies, contact): six fixed keys, text per language. */
@Injectable()
export class PagesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Always one entry per known page, in PAGE_KEYS order, whether or not it was ever saved. */
  async list(): Promise<AdminPageSummary[]> {
    const rows = await this.prisma.page.findMany({ include: { translations: true } });
    return PAGE_KEYS.map((key) => {
      const row = rows.find((candidate) => candidate.key === key);
      return { key, isActive: row?.isActive ?? false, locales: row ? localesOf(row) : [], updatedAt: row?.updatedAt.toISOString() ?? null };
    });
  }

  async get(rawKey: string): Promise<AdminPage> {
    const key = requireKey(rawKey);
    return toAdmin(key, await this.prisma.page.findUnique({ where: { key }, include: { translations: true } }));
  }

  /** Replaces the page's whole text in one transaction: given languages are written, the others deleted. */
  async save(rawKey: string, input: SavePageDto, actor: PageActor): Promise<AdminPage> {
    const key = requireKey(rawKey);
    const given = CONTENT_LOCALES.flatMap((locale) => {
      const translation = input.translations[locale];
      return translation ? [{ locale, translation }] : [];
    });
    if (input.isActive && !given.some(({ locale }) => locale === REQUIRED_CONTENT_LOCALE)) {
      throw new BadRequestException({ message: 'A published page needs its Arabic text', code: 'arabic_required' });
    }
    const slug = PAGE_ROUTE[key];
    return this.prisma.$transaction(
      async (tx) => {
        const page = await tx.page.upsert({ where: { key }, create: { key, isActive: input.isActive }, update: { isActive: input.isActive } });
        await tx.pageTranslation.deleteMany({ where: { pageId: page.id, locale: { notIn: given.map(({ locale }) => locale) } } });
        await Promise.all(
          given.map(({ locale, translation }) => {
            const data = {
              title: translation.title,
              body: translation.body,
              slug,
              seoTitle: translation.seoTitle ?? null,
              seoDescription: translation.seoDescription ?? null,
            };
            return tx.pageTranslation.upsert({
              where: { pageId_locale: { pageId: page.id, locale } },
              create: { pageId: page.id, locale, ...data },
              update: data,
            });
          }),
        );
        await this.audit.record(
          {
            ...actor,
            action: 'content.page_updated',
            entityType: 'page',
            entityId: key,
            after: { key, locales: given.map(({ locale }) => locale), isActive: input.isActive },
          },
          tx,
        );
        return toAdmin(key, await tx.page.findUnique({ where: { id: page.id }, include: { translations: true } }));
      },
      { timeout: TRANSACTION_TIMEOUT_MS },
    );
  }

  /** A published page in exactly the requested language; no fallback to another language. */
  async publicPage(rawKey: string, locale: ContentLocaleKey): Promise<PublicPage> {
    const notFound = new NotFoundException({ message: 'Page not found', code: 'page_not_found' });
    if (!isPageKey(rawKey)) throw notFound;
    const row = await this.prisma.page.findUnique({ where: { key: rawKey }, include: { translations: true } });
    const translation = row?.isActive ? row.translations.find((candidate) => candidate.locale === locale) : undefined;
    if (!row || !translation) throw notFound;
    return {
      key: rawKey,
      locale,
      title: translation.title,
      body: translation.body,
      seoTitle: translation.seoTitle,
      seoDescription: translation.seoDescription,
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}

const requireKey = (value: string): PageKey => {
  if (!isPageKey(value)) throw new NotFoundException({ message: 'Unknown page', code: 'unknown_page' });
  return value;
};

const toAdmin = (key: PageKey, row: PageRow | null): AdminPage => {
  if (!row) return { key, isActive: false, translations: {}, updatedAt: null };
  const translations: Partial<Record<ContentLocaleKey, PageTranslationInput>> = {};
  for (const translation of row.translations) {
    if (isContentLocale(translation.locale)) translations[translation.locale] = toInput(translation);
  }
  return { key, isActive: row.isActive, translations, updatedAt: row.updatedAt.toISOString() };
};

