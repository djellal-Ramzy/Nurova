import { useSyncExternalStore } from 'react';

const MOBILE_BREAKPOINT = 768;
const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`;

const subscribe = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

const isMobileViewport = (): boolean => window.matchMedia(MOBILE_QUERY).matches;

/** The server renders the desktop layout; the client corrects it on hydration without an effect. */
const isMobileOnServer = (): boolean => false;

export const useIsMobile = (): boolean => useSyncExternalStore(subscribe, isMobileViewport, isMobileOnServer);
