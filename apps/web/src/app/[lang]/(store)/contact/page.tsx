import { MailIcon, MapPinIcon, PhoneIcon, type LucideIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { siteConfig } from '@/config/site';
import { PageIntro } from '@/features/storefront/components/page-intro';
import { localizePath } from '@/i18n/config';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.contact.title, description: t.contact.lead };
};

// Whitespace removed for tel: links: "+213 555 12 34 56" → "+213555123456"; "0555123456" is unchanged.
// https://regex101.com/?flavor=javascript&regex=%5Cs%2B&flags=g&testString=%2B213%20555%2012%2034%2056%0A0555123456
const WHITESPACE = /\s+/g;

type Channel ={ icon: LucideIcon; label: string; value: string; href: string | null; latin: boolean };

export default async function ContactPage(props: LocaleParams): Promise<ReactNode> {
  const { locale, t } = await resolveI18n(props);
  const { email, phone, address } = siteConfig.support;

  // Only channels the store has configured are listed; nothing is invented.
  const channels: Channel[] = [
    email ? { icon: MailIcon, label: t.contact.email, value: email, href: `mailto:${email}`, latin: true } : null,
    phone ? { icon: PhoneIcon, label: t.contact.phone, value: phone, href: `tel:${phone.replace(WHITESPACE, '')}`, latin: true } : null,
    address ? { icon: MapPinIcon, label: t.contact.address, value: address, href: null, latin: false } : null,
  ].filter((channel): channel is Channel => channel !== null);

  return (
    <>
      <PageIntro title={t.contact.title} lead={t.contact.lead} />
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-[1fr_18rem] lg:py-16">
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
