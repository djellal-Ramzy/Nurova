import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SparkBadge } from '@/components/brand/spark-badge';
import { buttonVariants } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';

type FeatureUnavailableProps = {
  icon: LucideIcon;
  badge: string;
  title: string;
  body: string;
  action: { href: string; label: string };
};

/**
 * Shown in place of a storefront feature whose API does not exist yet
 * (see config/capabilities.ts). It states plainly that the feature is not
 * open; it never imitates a working catalogue, cart or checkout.
 */
export const FeatureUnavailable = ({ icon: Icon, badge, title, body, action }: FeatureUnavailableProps): ReactNode => (
  <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
    <Empty className="border bg-card py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon" className="size-12 rounded-xl bg-secondary text-primary">
          <Icon className="size-6" aria-hidden />
        </EmptyMedia>
        <SparkBadge>{badge}</SparkBadge>
        <EmptyTitle className="text-xl font-semibold">{title}</EmptyTitle>
        <EmptyDescription className="text-base">{body}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <Link href={action.href} className={buttonVariants({ variant: 'outline', size: 'lg' })}>
          {action.label}
        </Link>
      </EmptyContent>
    </Empty>
  </div>
);
