import type { Metadata } from 'next';
import { Suspense, type ReactNode } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { TrackScreen } from '@/features/orders/components/track-screen';
import { resolveI18n, type LocaleParams } from '@/i18n/server';

type TrackParams = LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> };

export const generateMetadata = async (props: LocaleParams): Promise<Metadata> => {
  const { t } = await resolveI18n(props);
  return { title: t.orderPage.track.title, robots: { index: false, follow: false } };
};

/** Order tracking by number and phone (?order= prefills the number, e.g. from an order page on another device). */
export default function TrackOrderPage(props: TrackParams): ReactNode {
  return (
    <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
      <Suspense fallback={<Skeleton className="mx-auto h-80 w-full max-w-md rounded-xl" />}>
        <TrackContent {...props} />
      </Suspense>
    </div>
  );
}

const TrackContent = async ({ searchParams }: TrackParams): Promise<ReactNode> => {
  const { order } = await searchParams;
  return <TrackScreen initialOrderNumber={typeof order === 'string' ? order : ''} />;
};
