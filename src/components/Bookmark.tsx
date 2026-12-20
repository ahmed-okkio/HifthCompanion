'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { qk } from '@/lib/query/keys';
import { getNotice, setNotice, subscribeBookmarks, syncBookmarks } from '@/lib/bookmark';
import { usePinnedPage } from '@/hooks/usePinnedPage';
import { useGoToPage } from '@/hooks/useGoToPage';
import { useI18n } from '@/components/I18nProvider';

/** Top-bar toggle: filled when the bookmark is on an open page. `pages` is one page, or the spread's two. */
export function BookmarkButton({ pages, basePath }: { pages: number[]; basePath?: string }) {
  const { t } = useI18n();
  const [pinned, toggle] = usePinnedPage(basePath);
  const on = pinned !== null && pages.includes(pinned);
  const label = t(on ? 'reader.removeBookmark' : pinned ? 'reader.moveBookmark' : 'reader.bookmarkPage');
  return (
    <button
      type="button"
      data-testid="bookmark-toggle"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => toggle(on ? pinned : pages[0])}
      className={`flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors duration-150 hover:bg-neutral-200 ${on ? 'text-green-600' : 'text-secondary'}`}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z" />
      </svg>
    </button>
  );
}

/**
 * Ribbon hanging off the mushaf's bottom edge while the bookmark is on another page; tap to jump.
 * Sits on the inside edge (odd pages are right-hand, so their inside is the left), or on the
 * centre fold of a spread. The parent must be `relative`, hug the page and not clip.
 */
export function BookmarkRibbon({ pages, basePath }: { pages: number[]; basePath?: string }) {
  const { t } = useI18n();
  const [pinned] = usePinnedPage(basePath);
  const spread = pages.length > 1;
  const { goToPage } = useGoToPage({ basePath, isSpread: spread });
  if (pinned === null || pages.includes(pinned)) return null;
  const label = t('reader.goToBookmark', { n: pinned });
  return (
    <button
      type="button"
      dir="ltr" // left/right follow the printed page, not the UI language
      data-testid="bookmark-ribbon"
      aria-label={label}
      title={label}
      onClick={() => { void goToPage(pinned); }}
      className={`absolute top-full z-5 flex h-11 w-11 cursor-pointer drop-shadow-sm ${
        spread ? 'left-1/2 -translate-x-1/2 justify-center' : pages[0] % 2 ? 'left-0 justify-start pl-4' : 'right-0 justify-end pr-4'
      }`}
    >
      <span aria-hidden className="h-11 w-3.5 bg-green-800 [clip-path:polygon(0_0,100%_0,100%_100%,50%_calc(100%_-_9px),0_100%)]" />
    </button>
  );
}

/** Mounted once per reader shell: syncs with the account, and shows the Undo / error message. */
export function BookmarkSync() {
  const { t } = useI18n();
  useQuery({
    queryKey: qk.bookmarks,
    queryFn: async () => { await syncBookmarks(); return true; },
    staleTime: 0, // returning to the tab picks up another device's change
  });
  const notice = useSyncExternalStore(subscribeBookmarks, getNotice, () => null);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(id);
  }, [notice]);
  if (!notice) return null;
  const error = !('undo' in notice);
  return createPortal(
    <div
      role={error ? 'alert' : 'status'}
      data-shown="true"
      data-tone={error ? 'error' : undefined}
      className="action-toast bottom-24! pointer-events-auto! whitespace-nowrap data-[tone=error]:whitespace-normal"
    >
      {!('undo' in notice) ? t(notice.kind === 'offline' ? 'common.offlineWrite' : 'reader.bookmarkFailed')
        : (
          <>
            {t(notice.kind === 'set' ? 'reader.bookmarkSet' : 'reader.bookmarkRemoved', { n: notice.page })}
            <button type="button" onClick={notice.undo} className="-my-2 min-h-11 cursor-pointer px-2 font-bold text-accent">
              {t('annot.undo')}
            </button>
          </>
        )}
    </div>,
    document.body,
  );
}
