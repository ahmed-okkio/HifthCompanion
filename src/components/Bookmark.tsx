'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@/lib/query/useQuery';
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
 * Sits on the inside edge (odd pages are right-hand, so their inside is the left), or just
 * beside the centre fold of a spread. Below lg a row of buttons sits right under the page, so there it hangs
 * from the legend instead, over the page's empty bottom margin, and ends above the buttons. The parent must be `relative`, hug the page and not clip.
 */
export function BookmarkRibbon({ pages, basePath }: { pages: number[]; basePath?: string }) {
  const { t } = useI18n();
  const [pinned] = usePinnedPage(basePath);
  const spread = pages.length > 1;
  const { goToPage } = useGoToPage({ basePath, isSpread: spread });
  if (pinned === null || pages.includes(pinned)) return null;
  // Never on the fold itself: as in a bound book, it lies on one page, toward the bookmarked one (later pages are leftward).
  const later = pinned > pages[0];
  const label = t('reader.goToBookmark', { n: pinned });
  return (
    // Spans the page's width so cqw units scale the ribbon with it (capped at the gap above the zoom row).
    // 3% of one page in both views; a spread is two pages plus 40px of arrow gutter each side.
    // ltr: left/right follow the printed page, not the UI language.
    // Hidden while a page beside it is still loading, so it never hangs from a blank sheet.
    <div
      dir="ltr"
      className={`@container pointer-events-none absolute inset-x-0 top-full z-5 flex transition-opacity duration-350 [:has(.page-display-frame:not([data-canvas-ready]))>&]:invisible [:has(.page-display-frame:not([data-canvas-ready]))>&]:opacity-0 ${
        spread ? 'justify-center' : pages[0] % 2 ? 'justify-start' : 'justify-end'
      }`}
    >
      <button
        type="button"
        data-testid="bookmark-ribbon"
        aria-label={label}
        title={label}
        onClick={() => { void goToPage(pinned); }}
        className={`group pointer-events-auto flex h-11 w-11 cursor-pointer drop-shadow-sm ${spread ? '' : 'max-lg:-mt-9.75'} ${
          spread ? (later ? '-translate-x-1/2 justify-end pr-[min(1.75cqw,16px)]' : 'translate-x-1/2 justify-start pl-[min(1.75cqw,16px)]') : pages[0] % 2 ? 'justify-start pl-[min(3.5cqw,16px)]' : 'justify-end pr-[min(3.5cqw,16px)]'
        }`}
      >
        <span
          aria-hidden
          className={`origin-top bg-brand-gold transition-transform duration-200 ease-out group-hover:scale-y-115 group-focus-visible:scale-y-115 motion-reduce:transition-none [clip-path:polygon(0_0,100%_0,100%_100%,50%_80%,0_100%)] ${
            spread ? 'aspect-7/22 self-start w-[clamp(6px,(50cqw_-_40px)*0.03,12px)]' : 'w-[clamp(6px,3cqw,12px)] max-lg:h-[min(5.2cqw_+_5px,44px)] max-lg:self-end lg:aspect-7/22 lg:self-start'
          }`}
        />
      </button>
    </div>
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
