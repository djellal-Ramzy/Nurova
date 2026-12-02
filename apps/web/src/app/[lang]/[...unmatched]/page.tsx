import { notFound } from 'next/navigation';

/**
 * Sends every unknown URL below a locale to that locale's not-found page,
 * so a 404 keeps the visitor's language and the site chrome.
 */
export const generateStaticParams = (): Array<{ unmatched: string[] }> => [
  // Cache Components require at least one param; this placeholder only renders the 404.
  { unmatched: ['__not-found__'] },
];

export default function UnmatchedPage(): never {
  notFound();
}
