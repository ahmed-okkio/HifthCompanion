'use client';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { usePathname } from '@/lib/i18n/usePathname';
import { activeGroupPage, filterSurahGroups, getJuzForPage, getJuzStartPage, getSurahName, pageFromLocation, type SurahPageGroup } from '@/lib/quran';
import { usePinnedPage } from '@/hooks/usePinnedPage';
import { useI18n } from '@/components/I18nProvider';
import { useGoToPage } from '@/hooks/useGoToPage';
import { sortMarked, type MarkedPage } from '@/lib/markedPages';
import MarkedPagesList from '@/components/MarkedPagesList';
import PageJump from '@/components/PageJump';
import { SegmentedControl } from '@/components/ui';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  basePath?: string;
  /** M6: when true, surah jumps target the spread URL containing the page (D3). */
  isSpread?: boolean;
  /** Marked pages for the active set; undefined hides the Annotations tab (as in SurahNavPanel). */
  markedPages?: MarkedPage[];
}

export default function MobileSurahDrawer({ open, onOpenChange, basePath = '/reader', isSpread = false, markedPages }: Props) {
  const { t, locale, fmtNum } = useI18n();
  const [tab, setTab] = useState<'surahs' | 'marked'>('surahs');
  const markedRows = useMemo(() => sortMarked(markedPages ?? []), [markedPages]);
  const showMarked = markedPages !== undefined && tab === 'marked';
  const [query, setQuery] = useState('');
  const [bookmarkedPage, toggleBookmarkedPage] = usePinnedPage(basePath);
  const activeButtonRef = useRef<HTMLButtonElement | null>(null);
  const hasAutoScrolledRef = useRef(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);

  const toggleBookmark = (page: number) => {
    toggleBookmarkedPage(page);
    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(15);
  };

  const startLongPress = (page: number) => {
    suppressClickRef.current = false;
    longPressTimer.current = setTimeout(() => {
      suppressClickRef.current = true;
      toggleBookmark(page);
    }, 500);
  };
  const cancelLongPress = () => {
    if (longPressTimer.current) { clearTimeout(longPressTimer.current); longPressTimer.current = null; }
  };

  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { goToPage } = useGoToPage({ basePath, isSpread });

  const currentPage = useMemo(() => pageFromLocation(pathname, searchParams), [pathname, searchParams]);
  const activePage = useMemo(() => activeGroupPage(currentPage), [currentPage]);
  const filtered = useMemo(() => filterSurahGroups(query), [query]);

  useEffect(() => {
    if (!open) return;
    hasAutoScrolledRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (query.trim()) return;
    if (hasAutoScrolledRef.current) return;
    if (!activeButtonRef.current) return;
    activeButtonRef.current.scrollIntoView({ block: 'center', inline: 'nearest' });
    hasAutoScrolledRef.current = true;
  }, [open, activePage, query]);

  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
      if (open) setQuery(''); // closing clears the search
    };
  }, [open]);

  const handleSelect = (group: SurahPageGroup) => {
    onOpenChange(false);
    void goToPage(group.page);
  };

  return (
    <>
      {/* Backdrop */}
      {open && (
        <div
          onClick={() => onOpenChange(false)}
          aria-hidden
          className="fixed inset-0 z-(--z-sticky) bg-overlay"
        />
      )}

      {/* Bottom sheet — V3 Story 16: white surface (--surface-main), token radius, e3 shadow */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('reader.surahNavigation')}
        data-testid="mobile-surah-sheet"
        className={`lg:hidden flex fixed bottom-0 left-0 right-0 z-50 h-[85vh] flex-col bg-surface-main rounded-t-xl shadow-e3 transition-transform duration-300 ease-sheet will-change-transform ${open ? 'translate-y-0' : 'translate-y-full'}`}
      >
        {/* Drag handle */}
        <div className="flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-9 h-1 rounded-full bg-neutral-300" />
        </div>

        {/* Header */}
        <div className="px-3 pt-2 pb-3 shrink-0">
          {/* Only while open: closed, the sheet is off-screen but still in the DOM. */}
          {open && (
            <div className="mb-2 flex h-11 items-center justify-center">
              <PageJump
                currentPage={currentPage}
                label={fmtNum(currentPage)}
                onGo={page => { onOpenChange(false); void goToPage(page); }}
              />
            </div>
          )}
          <div className="rounded-lg border border-subtle bg-surface-app p-3">
            <div className="flex items-center justify-between gap-2 mb-3">
              {markedPages === undefined ? (
                <span className="text-heading-m text-primary">
                  {t('reader.surahs')}
                </span>
              ) : (
                <div className="flex-1 min-w-0">
                <SegmentedControl
                  tabs
                  options={[
                    { key: 'surahs', label: t('reader.surahs') },
                    { key: 'marked', label: t('reader.marked') },
                  ]}
                  value={tab}
                  onChange={k => setTab(k as 'surahs' | 'marked')}
                />
                </div>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label={t('reader.closeSurahList')}
                className="btn btn-ghost btn-icon"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" aria-hidden>
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>

            {!showMarked && <div className="relative">
              <svg
                className="absolute start-3.5 top-1/2 -translate-y-1/2 size-4.5 text-muted pointer-events-none"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                aria-hidden
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-4.35-4.35" />
                <circle cx="11" cy="11" r="6" strokeWidth={2} />
              </svg>
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={t('reader.searchSurah')}
                className="input input-sm w-full bg-transparent ps-11"
                aria-label={t('reader.searchSurah')}
              />
            </div>}
          </div>
        </div>

        {showMarked && (
          <div data-testid="mobile-marked-scroll-list" className="thin-scroll flex-1 overflow-y-auto pb-8">
            <MarkedPagesList
              rows={markedRows}
              currentPage={currentPage}
              onJump={page => { onOpenChange(false); void goToPage(page); }}
            />
          </div>
        )}

        {/* Scrollable list */}
        <div
          data-testid="mobile-surah-scroll-list"
          className={`thin-scroll flex-1 overflow-y-auto px-2 pb-8 ${showMarked ? 'hidden' : ''}`}
        >
          <ul className="flex flex-col gap-1">
            {filtered.map((group, i) => {
              const active = activePage === group.page;
              const isMultiSurah = group.surahs.length > 1;
              // Same juz dividers as the desktop panel (SurahNavPanel): every juz begun since the
              // previous row, each jumping to its first page.
              const juz = getJuzForPage(group.page);
              const fromJuz = i === 0 ? juz : getJuzForPage(filtered[i - 1].page) + 1;
              const juzHere = Array.from({ length: Math.max(0, juz - fromJuz + 1) }, (_, k) => fromJuz + k);
              return (
                <Fragment key={group.page}>
                {juzHere.map(j => {
                  const start = getJuzStartPage(j);
                  return (
                    <li key={`juz-${j}`} data-testid="juz-divider" className="px-2 pt-2">
                      <button
                        type="button"
                        onClick={() => { onOpenChange(false); void goToPage(start); }}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 cursor-pointer text-meta font-bold text-green-600 transition-colors duration-(--duration-fast) active:bg-neutral-100 hover:bg-neutral-50"
                      >
                        <span>{t('reader.juz', { n: j })}</span>
                        <span className="tabular-nums font-semibold text-muted">{t('reader.pageNum', { n: start })}</span>
                      </button>
                    </li>
                  );
                })}
                <li className="px-2 py-0.5 flex items-center gap-1">
                  <button
                    ref={active ? activeButtonRef : undefined}
                    type="button"
                    onClick={() => {
                      if (suppressClickRef.current) { suppressClickRef.current = false; return; }
                      void handleSelect(group);
                    }}
                    onPointerDown={() => startLongPress(group.page)}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onPointerCancel={cancelLongPress}
                    onContextMenu={e => e.preventDefault()}
                    className={`flex-1 min-w-0 rounded-lg px-3 text-start border cursor-pointer transition-all duration-(--duration-fast) ease-out ${isMultiSurah ? 'py-3.5' : 'py-2.5'} ${
                      active ? 'border-accent-border bg-accent-muted' : 'border-transparent bg-surface-main'
                    }`}
                  >
                    <div className={`flex ${isMultiSurah ? 'flex-col gap-2' : 'flex-row gap-0'}`}>
                      {group.surahs.map(n => (
                        <div key={n} className="flex w-full items-center gap-3">
                          <span
                            className={`inline-flex items-center justify-center min-w-7 h-7 rounded-sm px-1.5 text-caption font-bold tabular-nums shadow-e1 text-green-600 outline outline-accent-border shrink-0 ${active ? 'bg-surface-main' : 'bg-green-soft'}`}
                          >
                            {fmtNum(n)}
                          </span>
                          <span
                            className={`text-body font-semibold leading-tight truncate ${active ? 'text-accent' : 'text-primary'}`}
                          >
                            {getSurahName(n, locale)}
                          </span>
                          {locale !== 'ar' && (
                            <span lang="ar" dir="rtl" className="ms-auto shrink-0 text-body font-semibold text-secondary">{getSurahName(n, 'ar')}</span>
                          )}
                        </div>
                      ))}
                    </div>
                    <div
                      className={`mt-1 ps-10 text-caption font-medium flex items-center gap-1.5 ${active ? 'text-accent' : 'text-muted'}`}
                    >
                      {t('reader.pageNum', { n: group.page })}{group.surahs.length > 1 ? ` · ${t('reader.surahsCount', { count: group.surahs.length })}` : ''}
                      {bookmarkedPage === group.page && (
                        <span className="inline-flex items-center gap-0.75 text-green-600 font-bold">
                          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" aria-hidden>
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z" />
                          </svg>
                          {t('reader.default')}
                        </span>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-pressed={bookmarkedPage === group.page}
                    aria-label={`${t('reader.bookmarkPage')}: ${t('reader.pageNum', { n: group.page })}`}
                    onClick={() => toggleBookmark(group.page)}
                    className={`btn btn-ghost btn-icon shrink-0 ${bookmarkedPage === group.page ? 'text-green-600' : 'text-muted'}`}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill={bookmarkedPage === group.page ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4.2L5 21V4a1 1 0 0 1 1-1z" />
                    </svg>
                  </button>
                </li>
                </Fragment>
              );
            })}
          </ul>
        </div>
      </div>
    </>
  );
}
