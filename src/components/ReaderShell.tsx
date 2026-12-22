'use client';
import { useSearchParams, useRouter } from 'next/navigation';
import { usePathname } from '@/lib/i18n/usePathname';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useClientValue } from '@/hooks/useClientValue';
import { useI18n } from './I18nProvider';
import { PanelIcon, ICON_PATHS } from './PanelCard';
import type { AnnotationSet } from '@/types';
import { getPageImageUrl, clampPage } from '@/lib/quran';
import { prefetchPageImages } from '@/lib/pagePrefetch';
import { LAST_READER_PAGE_KEY } from '@/lib/tracker/lastCircle';
import { prefersSpread } from './SpreadToggle';
import ReaderNav from './ReaderNav';
import Brand from './Brand';
import SurahNavPanel from './SurahNavPanel';
import MobileSurahDrawer, { MobileMarkedSheet } from './MobileSurahDrawer';
import { BookmarkSync } from './Bookmark';
import MobileTabBar from './MobileTabBar';
import NotifyBanner from './NotifyBanner';
import ReaderTaskBanner from './ReaderTaskBanner';
import { ReviewBack } from './tracker/ReaderReview';
import { useGoToPage } from '@/hooks/useGoToPage';
import AnnotationCanvas from './AnnotationCanvas';
import SpreadAnnotation from './SpreadAnnotation';
import NavRail from './NavRail';
import { RecallProvider } from './Recall';
import { createClient } from '@/lib/supabase/client';
import { markedPages as fetchMarkedPages } from '@/lib/services/markedPages';
import type { MarkColors, MarkedPage } from '@/lib/markedPages';

const SIDE_PANEL_KEY = 'reader-side-panel';
const SURAH_LIST_KEY = 'reader-surah-list';
const FALLBACK_NAV_HEIGHT = 72; // mirrored by h-18 / [--nav-h:72px] in ReaderShellSkeleton

/** Shared shimmer gradient classes for skeleton blocks. */
const SHIMMER = 'rounded-md skeleton';
const ROW_WIDTHS = ['w-[85%]', 'w-[75%]', 'w-[65%]'];

/** Full-shell skeleton shown while a redirect is pending.
 *  Mirrors all three regions so the entire page appears at once after the redirect. */
function ShellSkeleton() {
  // Spread routes (/reader/N-M) get a two-page placeholder on desktop.
  const spread = /\/\d+-\d+\/?$/.test(usePathname() ?? '');
  return (
    <>
      {/* REGION 1 skeleton — nav rail + surah sidebar (desktop only) */}
      <div className="hidden lg:flex flex-shrink-0 h-full overflow-hidden z-1">
        {/* Nav rail slot */}
        <div className="flex-shrink-0 w-24 h-full">
          <NavRail />
        </div>
        {/* Surah sidebar skeleton */}
        <div
          className="flex flex-col flex-shrink-0 gap-3 w-64 h-full overflow-hidden bg-surface-main shadow-e2 px-3 py-4"
        >
          {/* Search bar skeleton */}
          <div className={`${SHIMMER} h-10 w-full`} />
          {/* Surah list item skeletons */}
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className={`${SHIMMER} h-9 ${ROW_WIDTHS[i % 3]}`} />
          ))}
        </div>
      </div>

      {/* REGION 2 skeleton — canvas workspace */}
      <div
        className="flex-1 min-w-0 bg-surface-app lg:h-full lg:min-h-0 lg:overflow-hidden lg:flex lg:flex-col lg:flex-1 lg:min-w-0"
      >
        <main className="w-full flex-grow px-4 pt-6 pb-2 sm:px-6 sm:pt-8 lg:flex lg:flex-col lg:justify-center lg:min-h-0 lg:overflow-hidden lg:px-3 lg:py-0">
          <div className="mx-auto flex w-full max-w-330 flex-col gap-6 items-stretch lg:h-full lg:min-h-0 lg:justify-center">
            {/* data-spread here (client nav) or on <html> (set pre-hydration in the root layout, so the
                prebuilt static shell gets it too) switches to a two-page placeholder on desktop. */}
            <div data-spread={spread ? '' : undefined} className="mx-auto flex w-fit">
              {/* Quran page ~= 1:1.42 */}
              <div className={`${SHIMMER} hidden aspect-page rounded-page rounded-r-none shadow-page in-data-spread:lg:block lg:w-[clamp(280px,28vw,540px)]`} />
              <div
                className={`${SHIMMER} w-[clamp(280px,40vw,540px)] aspect-page rounded-page shadow-page in-data-spread:lg:w-[clamp(280px,28vw,540px)] in-data-spread:lg:rounded-l-none`}
              />
            </div>
          </div>
        </main>
      </div>

      {/* REGION 3 skeleton — context panel */}
      <div
        className="w-full px-4 pt-6 sm:px-6 lg:flex lg:flex-col lg:flex-shrink-0 lg:w-22 lg:px-0 lg:h-full lg:min-h-0"
      >
        <div className="flex flex-col gap-4">
          {/* Sets card skeleton */}
          <div className={`${SHIMMER} h-13 w-full`} />
          {/* Notes / share panel skeleton */}
          <div className={`${SHIMMER} h-40 w-full`} />
          <div className={`${SHIMMER} h-25 w-4/5`} />
        </div>
      </div>
    </>
  );
}


/** Standalone full-frame reader skeleton — includes the top nav bar so it can stand in
 *  for the WHOLE shell while the layout's data streams (used as the reader layout's
 *  Suspense fallback). Reuses ShellSkeleton for the three regions. Shown instantly on
 *  entry so there's no blank delay before the reader paints. */
export function ReaderShellSkeleton() {
  return (
    <div className="lg:h-dvh lg:flex lg:flex-col lg:overflow-hidden bg-surface-app">
      {/* Top nav bar placeholder — mirrors ReaderNav height/chrome. */}
      <div
        className="lg:flex-shrink-0 flex items-center gap-3 h-18 px-4 bg-surface-main border-b border-subtle shadow-e1"
      >
        {/* Brand is static — render it for real (only the page navigator + profile shimmer). */}
        <span className="hidden lg:flex min-w-0"><Brand /></span>
        <div className={`${SHIMMER} w-45 h-10 mx-auto`} />
        <div className={`${SHIMMER} size-9 !rounded-full`} />
      </div>
      <div
        className="[--nav-h:72px] flex flex-col mobile-nav-offset bg-surface-app lg:flex-1 lg:min-h-0 lg:flex-row lg:items-stretch lg:gap-4 lg:pe-4"
      >
        <ShellSkeleton />
      </div>
    </div>
  );
}

function readPageFromUrl(pathname: string, search: string): number {
  const qp = parseInt(new URLSearchParams(search).get('page') ?? '', 10);
  if (!isNaN(qp) && qp > 0) return qp;
  const match = pathname.match(/\/reader\/(\d+)|\/share\/[^/]+\/(\d+)/);
  if (match) return parseInt(match[1] || match[2], 10);
  return 1;
}

interface ReaderShellProps {
  children: React.ReactNode;
  user: { id: string } | null;
  sets: Pick<AnnotationSet, 'id' | 'name'>[];
  /** Signed-in user's chrome summary (name + email), or null when logged out. */
  account?: { name: string; email: string } | null;
  /** Collaborator share view: lock the canvas to the single shared set (hides the swapper). */
  lockedSet?: boolean;
  /** Optional banner rendered at the top of the right panel (region 3) (e.g. "Editing X's Mushaf"). */
  banner?: React.ReactNode;
  /** When set (e.g. `/share/{setId}`), nav + surah links target the share route instead of /reader. */
  sharePageBasePath?: string;
}

const NO_MARKED: MarkedPage[] = [];

const RAIL_BUTTON = 'flex flex-col items-center justify-center gap-1 py-3 px-1 rounded-md border-0 bg-transparent cursor-pointer text-center text-meta leading-tight text-secondary hover:bg-accent-muted hover:text-green-600 [&>svg]:size-5';

export default function ReaderShell({ children, user, sets, account = null, lockedSet = false, banner, sharePageBasePath }: ReaderShellProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  // Remember the last real reader page so the NavRail "My Mushaf" item links straight
  // here (one hop, no /reader index redirect). Skip the share view (own base path).
  useEffect(() => {
    if (sharePageBasePath) return;
    const seg = pathname.match(/^\/reader\/(\d[\d-]*)$/)?.[1]; // not the /reader/view shell path
    if (seg) localStorage.setItem(LAST_READER_PAGE_KEY, seg);
  }, [pathname, sharePageBasePath]);

  // Spread mode (M2): `/reader/N-M`. Derived from the same pathname the page number is read
  // from — no prop plumbing, since this shell lives in the layout and never sees the route
  // param. M3 reads `spread` here to light up the second canvas. `null` ⇒ single-page mode.
  // Anchored to the LAST path segment so a uuid in the share base (`/share/{uuid}/N-M`)
  // — which itself contains digit-hyphen-digit runs — can't be misread as a spread pair.
  const spreadBase = sharePageBasePath ?? '/reader';
  // These redirects rewrite the URL, so they must go through the shared builder like every
  // other page change: rebuilding `${spreadBase}/${seg}` by hand dropped the query, which
  // silently killed a homework/exam link's ?task=…&g=1 the moment the spread preference
  // kicked in — the banner (and the teacher's grade control) vanished on arrival.
  const { hrefFor } = useGoToPage({ basePath: spreadBase });
  const spreadMatch = pathname.match(/\/(\d+)-(\d+)$/);
  const spread: [number, number] | null = spreadMatch
    ? [parseInt(spreadMatch[1], 10), parseInt(spreadMatch[2], 10)]
    : null;

  // E1: on a narrow (sub-lg, <1024px) viewport a spread collapses to the lower/right single
  // page. Detection is CSS-only in this codebase, so the redirect fires from a client effect.
  useEffect(() => {
    if (!spread) return;
    const mq = window.matchMedia('(max-width: 1023px)');
    const apply = () => { if (mq.matches) router.replace(hrefFor(spread[0], false)); };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  // Soft page swap (Story 24): the page number is derived from the URL inside this
  // persistent layout shell, so navigating between /reader/N pages re-renders the canvas
  // with new props WITHOUT remounting it (the page segment that holds the notes column
  // still remounts, which is fine — notes are meant to swap). The Fabric canvas instance
  // therefore survives navigation and only its background image + objects are swapped.
  const pageNum = clampPage(readPageFromUrl(pathname, searchParams.toString()));
  const imageUrl = getPageImageUrl(pageNum);

  // Warm the surrounding pages so a flip is a cache hit. Idle-scheduled and one-at-a-time,
  // and the service worker keeps what it fetches — so reading forward leaves a widening
  // window of instant pages behind it.
  useEffect(() => { prefetchPageImages(pageNum); }, [pageNum]);

  // C3: apply the persisted spread preference on load (and on each /reader nav). Desktop-only —
  // the >=lg guard makes this disjoint from the mobile redirect (E1, <=1023px), so the two can
  // never ping-pong: on a narrow screen only the mobile effect runs, on a wide screen only this
  // one. Share routes never go spread, so skip them. Each branch settles in one hop (toggling to
  // the target state makes its own condition false on the re-render).
  useEffect(() => {
    if (!window.matchMedia('(min-width: 1024px)').matches) return;
    // Don't apply spread preference on the bare index route (/reader) — the
    // ReaderIndexPage handles its own redirect there, including the pinned
    // surah bookmark.  Without this guard, C3 fires second (parent effect)
    // and clobbers the child's pinned-surah redirect with page 1.
    if (pathname === spreadBase || pathname === `${spreadBase}/`) return;
    const want = prefersSpread();
    if (want && !spread) router.replace(hrefFor(pageNum, true));
    else if (!want && spread) router.replace(hrefFor(spread[0], false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Detect any URL state that will trigger an immediate redirect so we can show a skeleton
  // instead of the wrong canvas layout. This covers:
  //   1. Bare index route (/reader) — ReaderIndexPage reads pinned page + spread pref
  //   2. Spread/single mode mismatch — C3 effect will redirect (desktop only)
  //   3. Mobile spread URL — E1 effect will collapse to single page
  // Using state so it's only computed once after hydration (avoids SSR mismatch on
  // window/localStorage reads). Resets on every pathname change.
  const [pendingRedirect, setPendingRedirect] = useState(true);
  useEffect(() => {
    const isIndex = pathname === spreadBase || pathname === `${spreadBase}/`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- post-hydration read of window/localStorage, recomputed only on route change (see above)
    if (isIndex) { setPendingRedirect(true); return; }

    const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
    const want = prefersSpread();

    // Mode mismatch: pref says spread but URL is single (or vice versa) on desktop
    const wantsSpread = want && !spread;
    const wantsSingle = !want && !!spread && isDesktop;
    // Mobile + spread URL → E1 will collapse
    const mobileSpread = !isDesktop && !!spread;

    setPendingRedirect(wantsSpread || wantsSingle || mobileSpread);
  }, [pathname, spread, spreadBase]);

  // PRD 0009 R3/R5: marked-pages aggregate for the active set. Fetched ONCE per set (initial
  // load + set-switch); page navigation never refetches (this shell is persistent). Draw-saves
  // patch a single page's count in place via patchMarked (wired to the canvas onSaved callback).
  const activeSetId = searchParams.get('set') ?? sets[0]?.id ?? '';
  const [fetchedMarked, setMarkedRows] = useState<MarkedPage[]>([]);
  const markedRows = user && activeSetId ? fetchedMarked : NO_MARKED;
  useEffect(() => {
    if (!user || !activeSetId) return;
    let cancelled = false;
    fetchMarkedPages(createClient(), activeSetId)
      .then(rows => { if (!cancelled) setMarkedRows(rows); })
      .catch(() => { if (!cancelled) setMarkedRows([]); });
    return () => { cancelled = true; };
  }, [activeSetId, user]);

  // R3/R4: upsert the saved page's count in memory (count 0 removes the row). No refetch.
  // Ignore saves for a different set — a set-switch flushes the OUTGOING set, whose onSaved
  // would otherwise pollute the incoming set's list (draw in set A showing in set B).
  const patchMarked = useCallback((setId: string, page: number, count: number, colors: MarkColors) => {
    if (setId !== activeSetId) return;
    setMarkedRows(prev => {
      const rest = prev.filter(r => r.page !== page);
      // Colours ride along with the count — rebuilding the row without them would blank the
      // page's colour chips until the next set-switch refetch.
      return count > 0 ? [...rest, { page, count, colors }] : rest;
    });
  }, [activeSetId]);

  const navRef = useRef<HTMLDivElement>(null);
  const [navHeight, setNavHeight] = useState(FALLBACK_NAV_HEIGHT);
  const [surahOpen, setSurahOpen] = useState(false);
  const [markedOpen, setMarkedOpen] = useState(false);
  // Phone: a tap on the page leaves only the page (styles: [data-full-screen] in globals.css). Kept across page turns.
  const [fullScreen, setFullScreen] = useState(false);

  // Desktop: Notes and Share stay closed so the mushaf gets the width; the choice is remembered.
  // Open from the start where the panel is the point: a task to mark, someone else's mushaf, a login prompt.
  const { t } = useI18n();
  // A wird sits in the top bar instead, so the mushaf keeps its width.
  const hasTask = searchParams.has('task') && searchParams.get('task') !== 'wird';
  // A self-test clears everything but the page.
  const testing = !sharePageBasePath && searchParams.has('recall');
  const [panelChoice, setPanelChoice] = useState<boolean | null>(null);
  const panelStored = useClientValue(() => { try { return localStorage.getItem(SIDE_PANEL_KEY) === '1'; } catch { return false; } }, false);
  const panelOpen = panelChoice ?? (panelStored || !user || !!sharePageBasePath || hasTask);
  const taskOnly = panelChoice === null && !panelStored && !!user && hasTask && (!sharePageBasePath || searchParams.get('task') === 'review');
  const choosePanel = (open: boolean) => {
    setPanelChoice(open);
    try { localStorage.setItem(SIDE_PANEL_KEY, open ? '1' : '0'); } catch {}
  };
  // Desktop: hiding the surah list gives its width to the pages; the choice is remembered.
  const [listChoice, setListChoice] = useState<boolean | null>(null);
  const listStored = useClientValue(() => { try { return localStorage.getItem(SURAH_LIST_KEY) !== '0'; } catch { return true; } }, true);
  // A review is about one page, so it starts without the list.
  const listOpen = listChoice ?? (listStored && searchParams.get('task') !== 'review');
  const chooseList = (open: boolean) => {
    setListChoice(open);
    try { localStorage.setItem(SURAH_LIST_KEY, open ? '1' : '0'); } catch {}
  };
  // A note badge tapped on the page scrolls to its note, so the panel must be on screen first.
  useEffect(() => {
    const reveal = () => flushSync(() => setPanelChoice(true));
    window.addEventListener('hifth:note-focus', reveal);
    return () => window.removeEventListener('hifth:note-focus', reveal);
  }, []);

  useEffect(() => {
    const wrap = navRef.current;
    if (!wrap) return;
    // Measure the <nav> itself, not its wrapper: on mobile the nav is position:fixed (out of
    // flow), so the wrapper collapses to 0 height. Using the wrapper there left --nav-h at the
    // fallback and the fixed nav covered the top of the page. The nav element keeps its real
    // (possibly multi-row) height in both layouts.
    const navEl = wrap.querySelector('nav') ?? wrap;
    const measure = () => {
      const height = navEl.getBoundingClientRect().height;
      if (height > 0) setNavHeight(height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(navEl);
    return () => ro.disconnect();
  }, []);

  const shell = (
    <div
      data-full-screen={(fullScreen && !testing) || undefined}
      className="app-shell lg:h-dvh lg:flex lg:flex-col lg:overflow-hidden bg-surface-app"
    >
      <div ref={navRef} className="lg:flex-shrink-0">
        <ReaderNav
          currentPage={pageNum}
          onOpenSurah={() => setSurahOpen(true)}
          onOpenMarked={() => setMarkedOpen(true)}
          account={account}
          sharePageBasePath={sharePageBasePath}
          isSpread={!!spread}
          onFullScreen={() => setFullScreen(true)}
        />
      </div>
      {/* Notification opt-in also belongs here: the reader is where a signed-in
          user LANDS (start_url "/" redirects here), and AppShell — which carries
          this on every other page — does not wrap the reader. Signed-in only: an
          anonymous share viewer has no row to store a subscription against.

          Desktop only at this point in the tree. On mobile ReaderNav is
          position:fixed, so anything here renders underneath it; the mobile copy
          lives inside the .mobile-nav-offset column below. */}
      {user && (
        <div className="hidden lg:block">
          <NotifyBanner />
        </div>
      )}

      {/* On mobile the nav is position:fixed so content starts at top-0;
          --nav-h drives the mobile padding-top via CSS; lg: resets it to 0. */}
      {/* V3 Story 3 — desktop three-region workspace shell:
            [icon rail 72px + surah sidebar 260px] | flexible workspace | context panel 320px,
          24px gutters, against the fixed 100dvh app-shell. The left sidebar and the right
          context panel scroll internally; the workspace centers the canvas and does NOT scroll
          (lg:overflow-hidden preserves the no-document-scroll behavior). Mobile is unchanged:
          everything collapses to the single stacked column it was before. */}
      <div
        className="flex flex-col mobile-nav-offset bg-surface-app lg:flex-1 lg:min-h-0 lg:flex-row lg:items-stretch lg:gap-4 lg:pe-4"
        // eslint-disable-next-line shadcn/no-inline-styles -- measured nav height
        style={{ ['--nav-h' as string]: `${navHeight}px` } as React.CSSProperties}
        suppressHydrationWarning
      >
        {/* Mobile copy — inside the nav offset so it clears the fixed ReaderNav. */}
        {user && (
          <div data-chrome="extra" className="lg:hidden">
            <NotifyBanner />
          </div>
        )}

        {pendingRedirect ? (
          <>
            <ShellSkeleton />
            {/* Children must stay mounted (hidden) so page-level effects (e.g. the index
                redirect in ReaderIndexPage) still fire and resolve the pending redirect. */}
            <div className="absolute size-0 overflow-hidden pointer-events-none" aria-hidden>
              {children}
            </div>
          </>
        ) : (
          <>
            {/* REGION 1 — left navigation + surah sidebar.
                Icon rail (72px) is an empty placeholder column for now (Story 4 fills it); the
                surah sidebar (260px) carries the existing SurahNavPanel and its scroll logic. */}
            <div
              className="hidden lg:flex flex-shrink-0 h-full overflow-hidden z-1"
            >
              <div
                data-testid="nav-rail-slot"
                className="flex-shrink-0 w-24 h-full"
              >
                <NavRail />
              </div>
              {/* Surah sidebar. Hidden, not unmounted: it keeps its scroll position and tab. */}
              <div
                className={`${listOpen && !testing ? 'flex' : 'hidden'} flex-col flex-shrink-0 w-64 h-full overflow-hidden bg-surface-main shadow-e2`}
              >
                <SurahNavPanel currentPage={pageNum} topOffset={navHeight} basePath={sharePageBasePath} isSpread={!!spread} markedPages={markedRows} />
              </div>
            </div>

            {/* REGION 2 — centered Quran workspace. Does not scroll on desktop. */}
            <div
              className="flex-1 min-w-0 bg-surface-app lg:h-full lg:min-h-0 lg:overflow-hidden lg:flex lg:flex-col lg:flex-1 lg:min-w-0"
            >
              {/* No transform-based animation here: the mobile annotation bar inside this
                  subtree is position:fixed and a transformed ancestor (e.g. animate-fade-in,
                  which keeps a computed matrix via animation-fill-mode: both) would make it the
                  containing block, pinning the fixed bar to <main> instead of the viewport. */}
              <main className="w-full flex-grow px-4 pt-0 pb-2 sm:px-6 sm:pt-8 lg:flex lg:flex-col lg:min-h-0 lg:overflow-hidden lg:px-3 lg:pt-4 lg:pb-0">
                <div data-canvas-centered className="mx-auto flex w-full max-w-330 flex-col gap-6 items-stretch lg:h-full lg:min-h-0">

                  <div className="flex min-w-0 flex-col gap-4">
                    {/* Mobile: bleed past <main>'s px-4 so the page spans the full viewport width. */}
                    <div className="-mx-4 sm:mx-auto sm:w-full">
                      {/* Persistent across page navigation — Fabric is not torn down (Story 24).
                          M3: in spread mode (`/reader/N-M`, desktop only — E1 redirects narrow
                          viewports to single) we mount TWO independent persistent canvases. Each
                          has its own refs/Fabric instance inside useAnnotationCanvas, so they
                          soft-swap (background+objects) on spread→spread nav without disposing
                          (__hifthFabricCreatedCount stays 2). Each saves to its own page_number.
                          RTL (B2): flex-row-reverse puts the DOM-first lower/odd page on the RIGHT
                          and the higher/even page on the LEFT, while data stays page-numeric. */}
                      {spread ? (
                        <SpreadAnnotation
                          pages={spread}
                          sets={sets}
                          user={user}
                          lockedSet={lockedSet}
                          sharePageBasePath={sharePageBasePath}
                          onSaved={patchMarked}
                        />
                      ) : (
                        <AnnotationCanvas
                          pageNum={pageNum}
                          imageUrl={imageUrl}
                          sets={sets}
                          user={user}
                          lockedSet={lockedSet}
                          sharePageBasePath={sharePageBasePath}
                          onSaved={patchMarked}
                          onToggleFullScreen={() => setFullScreen((on) => !on)}
                        />
                      )}
                    </div>
                  </div>

                </div>
              </main>
            </div>

            {/* REGION 3 — right context panel. Holds the per-page notes / share column (the route
                children, rendered exactly once so the single NotesPanel/canvas stay mounted).
                Desktop: a 320px column that scrolls internally. Mobile: full-width, in normal
                document flow below the workspace (the layout it had before this story), carrying
                the fixed-bottom-bar offset. Card contents are restyled in Stories 13–15; here it
                scaffolds the slot. */}
            {/* V3 Story 16: mobile-context-panel testid added (context-panel preserved for desktop E2E) */}
            <div
              data-testid="context-panel"
              data-mobile-testid="mobile-context-panel"
              className={`w-full px-4 sm:px-6 ${testing ? 'hidden' : 'lg:flex'} lg:gap-3 lg:flex-shrink-0 lg:w-auto lg:px-0 lg:pb-0 lg:h-full lg:min-h-0 pt-6 lg:pt-4`}
            >
              <div className={panelOpen ? 'max-lg:contents lg:w-68 lg:h-full lg:overflow-y-auto thin-scroll lg:pb-4' : 'contents lg:hidden'}>
                <div className="hidden lg:flex items-center justify-between mb-1">
                  <ReviewBack className="btn btn-ghost btn-sm -ms-2 no-underline" withLabel />
                  <button type="button" onClick={() => choosePanel(false)} aria-label={t('reader.closePanel')} title={t('reader.closePanel')} className="btn btn-ghost btn-icon btn-sm ms-auto">
                    <PanelIcon d="M6 6l12 12M18 6 6 18" />
                  </button>
                </div>
                {/* Opened from a homework/exam/wird card → what the page is for, plus marking.
                    Lives here, not above the mushaf, so the page never shrinks for it. */}
                <ReaderTaskBanner />
                {/* Opened for a task: only the task shows until Notes or Share is asked for. */}
                <div className={taskOnly ? 'contents lg:hidden' : 'contents'}>
                  {banner}
                  {/* Sets card portal target — AnnotationCanvas renders the SetsCard here (top of the
                      right panel) so the set selector + "New set" share the canvas state. */}
                  <div id="sets-card-portal" className="lg:mb-4 lg:empty:mb-0" />
                  {children}
                </div>
              </div>
              {/* The rail never moves: the panel opens beside it. */}
              <div className="hidden lg:flex flex-col gap-2 w-22 shrink-0 h-full overflow-y-auto no-scrollbar pb-4">
                <div className="flex flex-col gap-1 card p-1 shrink-0">
                  {([['note', 'notes.title'], ['share', 'share.shareButton']] as const).map(([icon, label]) => (
                    <button key={icon} type="button" aria-expanded={panelOpen && !taskOnly} onClick={() => choosePanel(taskOnly || !panelOpen)}
                            className={RAIL_BUTTON}>
                      <PanelIcon d={ICON_PATHS[icon]} />
                      {t(label)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col card p-1 shrink-0">
                  <button type="button" aria-pressed={listOpen} onClick={() => chooseList(!listOpen)} className={RAIL_BUTTON}>
                    <PanelIcon d="M4 5h16v14H4zM10 5v14" />
                    {t(listOpen ? 'reader.hideSurahs' : 'reader.showSurahs')}
                  </button>
                  {/* Portal target for ViewControls: the canvas owns the zoom. */}
                  <div id="view-controls-portal" className="contents" />
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      <MobileSurahDrawer open={surahOpen} onOpenChange={setSurahOpen} basePath={sharePageBasePath} isSpread={!!spread} />
      <MobileMarkedSheet open={markedOpen} onOpenChange={setMarkedOpen} basePath={sharePageBasePath} isSpread={!!spread} currentPage={pageNum} rows={markedRows} />
      <BookmarkSync />
      <MobileTabBar />
      {/* The bars are out of the accessibility tree in full screen, so a screen reader needs its own way back. */}
      {fullScreen && <button type="button" className="sr-only lg:hidden" onClick={() => setFullScreen(false)}>{t('reader.exitFullScreen')}</button>}
    </div>
  );
  return sharePageBasePath ? shell : <RecallProvider pages={spread ?? [pageNum]} isSpread={!!spread}>{shell}</RecallProvider>;
}
