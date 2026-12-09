import type { ReactNode } from 'react';
import { Suspense } from 'react';
import { Countdown } from '@/components/shared/countdown';
import { Reveal } from '@/components/motion/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import { CloudImage } from '@/features/shop/components/cloud-image';
import { HomeSectionSkeleton, ProductList, productsFor, SeeAllLink } from '@/features/storefront/components/home-catalog';
import { localizePath } from '@/i18n/config';
import type { SectionProps } from './section-types';

const BAND_SIZES = '(min-width: 1280px) 1280px, 100vw';

/** The band's title is the section's heading; it reads on solid brand colour whether or not the campaign has a banner. */
const SpotlightBand = ({ section, locale, t, headingId }: Pick<SectionProps<'campaign_spotlight'>, 'section' | 'locale' | 't' | 'headingId'>): ReactNode => {
  const { campaign } = section;
  const hasBanner = Boolean(campaign.bannerUrl);
  return (
    <div className={`relative isolate flex flex-col justify-end gap-3 overflow-hidden rounded-xl bg-brand-spruce p-5 shadow-sm sm:p-7 dark:ring-1 dark:ring-white/10 ${hasBanner ? 'min-h-40' : ''}`}>
      {campaign.bannerUrl ? <CloudImage src={campaign.bannerUrl} alt="" fill sizes={BAND_SIZES} className="-z-10 object-cover" /> : null}
      {campaign.bannerUrl ? <div aria-hidden className="absolute inset-0 -z-10 bg-linear-to-t from-brand-spruce via-brand-spruce/60 to-transparent" /> : null}
      <h2 id={headingId} className="type-h2 text-white">
        {section.title}
      </h2>
      {campaign.showCountdown ? (
        <Countdown endsAt={campaign.endsAt} locale={locale} copy={t.shop} className="inline-block self-start rounded-md bg-deal px-3 py-1 text-sm font-semibold text-white" />
      ) : null}
    </div>
  );
};

const SpotlightRow = async (props: SectionProps<'campaign_spotlight'>): Promise<ReactNode> => {
  const { section, locale, t, headingId } = props;
  const slug = section.campaign.slug;
  const cards = await productsFor({ locale, campaign: slug, inStock: true, pageSize: section.count });
  if (cards.length === 0) return null;

  return (
    <Reveal as="section" aria-labelledby={headingId} className="flex flex-col gap-4">
      <SpotlightBand section={section} locale={locale} t={t} headingId={headingId} />
      <div className="flex flex-col gap-2 rounded-xl bg-card p-5 shadow-sm sm:p-7">
        <div className="flex justify-end">
          <SeeAllLink href={localizePath(locale, `/offers/${encodeURIComponent(slug)}`)} action={t.home.allOffers} />
        </div>
        <ProductList cards={cards} locale={locale} t={t} />
      </div>
    </Reveal>
  );
};

/** The band's height while a spotlight loads, so the page does not jump when it arrives. */
const SpotlightSkeleton = (): ReactNode => (
  <div className="flex flex-col gap-4">
    <Skeleton aria-hidden className="h-40 rounded-xl" />
    <HomeSectionSkeleton />
  </div>
);

/** A live campaign: its banner and countdown above a row of its products; nothing when none is on offer. */
export const CampaignSpotlightSection = (props: SectionProps<'campaign_spotlight'>): ReactNode => (
  <Suspense fallback={<SpotlightSkeleton />}>
    <SpotlightRow {...props} />
  </Suspense>
);
