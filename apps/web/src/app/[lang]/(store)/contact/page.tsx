import { MailIcon, MapPinIcon, PhoneIcon, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { MarkdownBlocks } from '@/components/shared/markdown-view';
import { siteConfig } from '@/config/site';
import { fetchPublicPage } from '@/features/content/content-api';
import { leadLine, pageMetadata } from '@/features/content/storefront/page-body';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';
import { parseMarkdown } from '@/lib/markdown';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { locale, t } = await resolveI18n(props);
  return pageMetadata(await fetchPublicPage('contact', locale), { title: t.contact.title, description: t.contact.lead });
};

// Whitespace removed for tel: links: "+213 555 12 34 56" → "+213555123456"; "0555123456" is unchanged.
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&flags=g&testString=%2B213%20555%2012%2034%2056%0A0555123456
const WHITESPACE = /\s+/g;

type Channel = { icon: LucideIcon; label: string; value: string; href: string | null; latin: boolean };

export default async function ContactPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const { email, phone, address } = siteConfig.support;
  // The back office edits the text above the channels; the channels come from the store settings.
  const page = await fetchPublicPage('contact', locale);
  const blocks = page ? parseMarkdown(page.body) : [];
  const lead = page ? leadLine(blocks) : t.contact.lead;
  const intro = lead === undefined ? blocks : [];

  // Only channels the store has configured are listed; nothing is invented.
  const channels: Channel[] = [
    email ? { icon: MailIcon, label: t.contact.email, value: email, href: `mailto:${email}`, latin: true } : null,
    phone ? { icon: PhoneIcon, label: t.contact.phone, value: phone, href: `tel:${phone.replace(WHITESPACE, '')}`, latin: true } : null,
    address ? { icon: MapPinIcon, label: t.contact.address, value: address, href: null, latin: false } : null,
  ].filter((channel): channel is Channel => channel !== null);

  return (
    <>
      <PageIntro title={page?.title ?? t.contact.title} lead={lead} />
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
        <div className="flex flex-col gap-8">
          {intro.length > 0 ? <MarkdownBlocks blocks={intro} className="max-w-[68ch] text-muted-foreground" /> : null}
          {channels.length ? (
            <ul className="grid gap-4 sm:grid-cols-2">
              {channels.map(({ icon: Icon, label, value, href, latin }) => (
                <li key={label} className="flex gap-4 rounded-2xl border bg-card p-5">
                  <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
                  <div className="min-w-0">
                    <p className="text-sm text-muted-foreground">{label}</p>
                    {href ? (
                      <a href={href} dir={latin ? 'ltr' : undefined} className="mt-1 block wrap-break-word font-medium hover:text-primary">
                        {value}
                      </a>
                    ) : (
                      <p className="mt-1 font-medium">{value}</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Alert>
              <AlertDescription>{t.contact.notConfigured}</AlertDescription>
            </Alert>
          )}
        </div>
        <aside className="h-fit rounded-2xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">{t.contact.faqPrompt}</p>
          <Link
            href={localizePath(locale, '/faq')}
            className="mt-3 inline-block text-sm font-semibold text-primary underline-offset-4 hover:underline"
          >
            {t.contact.faqLink}
          </Link>
        </aside>
      </div>
    </>
  );
}
