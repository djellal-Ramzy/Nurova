import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';

type StatusScreenProps = {
  icon: LucideIcon;
  title: string;
  body: string;
  children?: ReactNode;
};

/** Full-area message for 404, error and forbidden states. `children` holds the recovery actions. */
export const StatusScreen = ({ icon: Icon, title, body, children }: StatusScreenProps): ReactNode => (
  <Empty className="min-h-[60dvh]">
    <EmptyHeader>
      <EmptyMedia variant="icon" className="size-12 rounded-xl bg-secondary text-primary">
        <Icon className="size-6" aria-hidden />
      </EmptyMedia>
      <EmptyTitle className="text-xl font-semibold">{title}</EmptyTitle>
      <EmptyDescription className="text-base">{body}</EmptyDescription>
    </EmptyHeader>
    {children ? <EmptyContent className="flex-row flex-wrap justify-center">{children}</EmptyContent> : null}
  </Empty>
);
