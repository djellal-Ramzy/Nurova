import { Injectable } from '@nestjs/common';
import type { ContentLocaleKey, PublicCampaign } from '@nuvora/contracts';
import { DiscountLookupService } from '../discounts/discount-lookup.service.js';
import { localizedLabel } from '../discounts/discount-rules.js';

/** The storefront's `/offers/<slug>` header: title in the asked language, banner, dates and countdown. */
@Injectable()
export class PublicCampaignsService {
  constructor(private readonly discounts: DiscountLookupService) {}

  async page(slug: string, locale: ContentLocaleKey): Promise<PublicCampaign | null> {
    const live = await this.discounts.liveCampaignPage(slug, new Date());
    if (!live) return null;
    return {
      slug: live.slug,
      title: localizedLabel(live.label, locale),
      bannerUrl: live.bannerUrl,
      startsAt: live.startsAt.toISOString(),
      endsAt: live.endsAt.toISOString(),
      showCountdown: live.showCountdown,
    };
  }
}
