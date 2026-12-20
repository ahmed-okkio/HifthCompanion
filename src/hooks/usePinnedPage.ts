import { useSyncExternalStore } from 'react';
import { readBookmark, setBookmark, subscribeBookmarks } from '@/lib/bookmark';

/** The mushaf's bookmarked page (null during SSR) and a toggle that sets, moves or removes it. */
export function usePinnedPage(basePath?: string): [number | null, (page: number) => void] {
  const pinned = useSyncExternalStore(subscribeBookmarks, () => readBookmark(basePath), () => null);
  return [pinned, page => { void setBookmark(basePath, pinned === page ? null : page); }];
}
