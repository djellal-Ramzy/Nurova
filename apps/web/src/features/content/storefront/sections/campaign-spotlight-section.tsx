import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { Countdown } from '@/components/shared/countdown';
import { Reveal } from '@/components/motion/reveal';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { HomeSectionSkeleton, ProductRow, productsFor } from '@/features/storefront/components/home-catalog';
import { localizePath } from '@/i18n/config';
import type { SectionProps } from './section-types';

const BAND_SIZES = '(min-width: 1280px) 1280px, 100vw';

/** The campaign banner, or the brand band when it has none; its name always reads on solid brand colour. */
const SpotlightBand = ({ section, locale, t }: Pick<SectionProps<'campaign_spotlight'>, 'section' | 'locale' | 't'>): ReactNode => {
  const { campaign } = section;
  return (
    <Reveal className="relative isolate flex min-h-40 flex-col justify-end gap-3 overflow-hidden rounded-xl bg-brand-spruce p-5 shadow-sm sm:p-7">
      {campaign.bannerUrl ? <CloudImage src={campaign.bannerUrl} alt="" fill sizes={BAND_SIZES} className="-z-10 object-cover" /> : null}
      {campaign.bannerUrl ? <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-brand-spruce via-brand-spruce/60 to-transparent" /> : null}
      <p className="type-h2 text-white">{campaign.title}</p>
      {campaign.showCountdown ? (
        <Countdown endsAt={campaign.endsAt} locale={locale} copy={t.shop} className="inline-block self-start rounded-md bg-deal px-3 py-1 text-sm font-semibold text-white" />
      ) : null}
    </Reveal>
  );
};

const SpotlightRow = async (props: SectionProps<'campaign_spotlight'>): Promise<ReactNode> => {
  const { section, locale, t, headingId } = props;
  const slug = section.campaign.slug;
  const cards = await productsFor({ locale, campaign: slug, inStock: true, pageSize: section.count });
  if (cards.length === 0) return null;

  return (
    <div className="flex flex-col gap-4">
      <SpotlightBand section={section} locale={locale} t={t} />
      <ProductRow
        cards={cards}
        locale={locale}
        t={t}
        title={section.title}
        headingId={headingId}
        href={localizePath(locale, `/offers/${encodeURIComponent(slug)}`)}
        action={t.home.allOffers}
      />
    </div>
  );
};

/** A live campaign: its banner and countdown above a row of its products; nothing when none is on offer. */
export const CampaignSpotlightSection = (props: SectionProps<'campaign_spotlight'>): ReactNode => (
  <Suspense fallback={<HomeSectionSkeleton />}>
    <SpotlightRow {...props} />
  </Suspense>
);
