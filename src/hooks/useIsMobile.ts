import { useSyncExternalStore } from 'react';

const MQ = '(max-width: 1023px)';
const subscribe = (cb: () => void) => {
  const mq = window.matchMedia(MQ);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
};

/** Below `lg` (the app's phone/tablet layout). False during SSR and hydration. */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(MQ).matches, () => false);
}
