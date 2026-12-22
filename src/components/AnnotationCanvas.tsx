'use client';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import type { AnnotationSet } from '@/types';
import { TOTAL_PAGES } from '@/lib/quran';
import type { MarkColors } from '@/lib/markedPages';
import PageDisplayFrame from '@/components/PageDisplayFrame';
import { openSheet } from '@/components/MobileSheet';
import MeaningsPanel, { MeaningsFoot, MeaningsSheet, OPEN_MEANINGS, RowButton, type MeaningsPlace } from '@/components/MeaningsPanel';
import { pageCrop } from '@/lib/pageCrop';
import { BookmarkRibbon } from '@/components/Bookmark';
import { TOOL_ICONS } from '@/lib/canvasTools';
import PageNavArrow from '@/components/PageNavArrow';
import { RecallBar, RecallCover, useRecall } from '@/components/Recall';
import ReaderWird from '@/components/wird/ReaderWird';
import { useShortcuts } from '@/hooks/useShortcuts';
import AnnotationToolbar from '@/components/AnnotationToolbar';
import MobileAnnotationBar from '@/components/MobileAnnotationBar';
import ToolHoverPopover from '@/components/ToolHoverPopover';
import SetsCard from '@/components/SetsCard';
import ViewControls from '@/components/ViewControls';
import { SETS_ENABLED } from '@/lib/features';
import NoteBadgeLayer from '@/components/NoteBadgeLayer';
import { useAnnotationCanvas, type ToolState } from '@/hooks/useAnnotationCanvas';
import { useGoToPage } from '@/hooks/useGoToPage';
import { useI18n } from '@/components/I18nProvider';

import { useReadingFirst, useViewportState, useHoverState, type CanvasView } from '@/hooks/canvas/useViewportState';

/** Imperative handle the spread shell controller drives for the unified undo timeline (F4). */
export interface CanvasHandle {
  undo: () => void;
  redo: () => void;
  clear: () => void;
}

interface Props {
  pageNum: number;
  imageUrl: string;
  sets: Pick<AnnotationSet, 'id' | 'name'>[];
  user: { id: string } | null;
  /** Collaborator share view: lock to the single shared set and hide the set swapper. */
  lockedSet?: boolean;
  /** Spread mode mounts two canvases that share the one #sets-card-portal slot; only the
   *  primary instance renders the SetsCard so it isn't duplicated. */
  showSetsCard?: boolean;
  /** M4 spread mode: shared tool state from the shell so a tool chosen once drives both (F2). */
  tools?: ToolState;
  /** M4 spread mode: notify the shell controller of a committed action (F4). */
  onCommit?: () => void;
  /** M4 spread mode: report whether THIS page holds marks, so the shared Clear can light up
   *  when either page of the spread has something to clear. */
  onMarksChange?: (hasMarks: boolean) => void;
  /** Spread mode horizontal alignment: 'start' = flush-left (right page toward center),
   *  'end' = flush-right (left page toward center). Default 'center' (single mode). */
  flush?: 'start' | 'end';
  /** When set (e.g. `/share/{setId}`), prev/next links target the share route instead of /reader. */
  sharePageBasePath?: string;
  /** PRD 0009 R3: patch the reader's Marked tab after a save (page, new mark count). */
  onSaved?: (setId: string, page: number, count: number, colors: MarkColors) => void;
  /** Pass view from SpreadAnnotation for spread mode. Or use internal state. */
  view?: CanvasView;
  /** Phone: a tap on the page (not a swipe, not while drawing) hides or brings back the bars. */
  onToggleFullScreen?: () => void;
}

function AnnotationCanvasInner(
  { pageNum, imageUrl, sets, user, lockedSet = false, showSetsCard = true, tools, onCommit, onMarksChange, view, flush, sharePageBasePath, onSaved, onToggleFullScreen }: Props,
  ref: React.Ref<CanvasHandle>,
) {
  // Two-page view keeps the printed book's layout, side columns included.
  const crop = view ? null : pageCrop(pageNum);
  const [meaningsOpen, setMeaningsOpen] = useState(false);
  const place = (useSearchParams().get('place') ?? 'row') as MeaningsPlace;
  useEffect(() => {
    const open = () => setMeaningsOpen(true);
    window.addEventListener(OPEN_MEANINGS, open);
    return () => window.removeEventListener(OPEN_MEANINGS, open);
  }, []);
  const {
    containerRef, wrapperRef, canvasRef, fabricRef,
    selectedSetId, saving, accessRevoked, activeTool, activeColor, opacity, penWidth, eraserSize,
    canUndo, canRedo, hasMarks, canvasReady, canvasSize, pageMaxHeightOffset, hoveredTool, hoverPos,
    interactionMode, setInteractionMode,
    setActiveColor, setOpacity, setPenWidth, setEraserSize,
    handleUndo, handleRedo, handleClear, handleToolClick,
    updateSelectedSetInUrl, onHoverEnter, onHoverLeave, onHoverCancelLeave,
    applyBackingForZoom,
  } = useAnnotationCanvas({ pageNum, imageUrl, sets, user, lockedSet, tools, onCommit, onSaved, visibleWidth: crop?.width });
  const { t } = useI18n();

  const onMarksChangeRef = useRef(onMarksChange);
  useLayoutEffect(() => { onMarksChangeRef.current = onMarksChange; });
  useEffect(() => { onMarksChangeRef.current?.(hasMarks); }, [hasMarks]);

  // Spread shell drives undo/redo/clear through this handle (F4).
  useImperativeHandle(ref, () => ({
    undo: handleUndo,
    redo: handleRedo,
    clear: handleClear,
  }), [handleUndo, handleRedo, handleClear]);

  const controlled = !!view;
  const router = useRouter();
  const { goToPage } = useGoToPage({ basePath: sharePageBasePath });

  // The wird's own button takes the middle of the row, so the arrows drop their words.
  const wirdOpen = useSearchParams().get('task') === 'wird';
  const recall = useRecall();
  const testing = !!recall?.on;
  const reviewing = useSearchParams().get('task') === 'review';
  const inRow = !!crop && place === 'row' && !wirdOpen;
  const go = (page: number) => { void goToPage(page); };

  // Spread-mode arrows navigate straight to the target SPREAD segment ("N-M") so
  // we never bounce through a single page that only re-expands if the localStorage
  // spread preference happens to be set (that made spread nav collapse to single).
  const goSpread = (page: number) => { void goToPage(page, true); };
  // The page turns the way the arrow points. In a spread the right-hand canvas speaks for both.
  const turn = (by: number) => (controlled ? goSpread(pageNum + by * 2) : go(pageNum + by));
  useShortcuts(flush === 'end' ? {} : {
    ArrowLeft: () => { if (pageNum < TOTAL_PAGES - (controlled ? 1 : 0)) turn(1); },
    ArrowRight: () => { if (pageNum > 1) turn(-1); },
  });

  // D2: a collaborator's access was revoked mid-session — their next save was rejected by RLS.
  // Show a toast, then bounce them to their own reader.
  useEffect(() => {
    if (!accessRevoked) return;
    const t = setTimeout(() => router.push('/reader/1'), 1500);
    return () => clearTimeout(t);
  }, [accessRevoked, router]);

  useEffect(() => {
    localStorage.setItem('hifth:lastPage', String(pageNum));
  }, [pageNum]);

  // The Sets card renders at the TOP of the right context panel (a slot owned by ReaderShell),
  // not above the page. Portal it there once that slot is in the DOM so it shares canvas state.
  const [setsSlot, setSetsSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the slot is ReaderShell's DOM node; it only exists after commit
    setSetsSlot(document.getElementById('sets-card-portal'));
  }, []);

  const internalView = useViewportState([pageNum], useReadingFirst());
  const eff: CanvasView = view ?? internalView;

  // Zoom-in (>100) keeps the layout box fixed and clips (via the overflow wrapper) so it never
  // pushes the zoom control — transform:scale is layout-invisible. But that same invisibility
  // leaves the wrapper full-height on zoom-OUT, so a shrunk page sits in an over-tall box (gap
  // below it). CSS `zoom` (<100) shrinks the actual layout box so the wrapper hugs the page.
  // Pan is always 0 at ≤100 (onPanMove bails), so dropping the translate here loses nothing.
  const innerZoomStyle = (origin: string): CSSProperties => eff.zoom < 100
    ? { zoom: eff.zoom / 100 }
    : {
        transform: `translate(${eff.pan.x}px, ${eff.pan.y}px) scale(${eff.zoom / 100})`,
        transformOrigin: origin,
        transition: eff.dragging ? 'none' : 'transform 120ms var(--ease-out, ease)',
      };

  // Mobile page swipe. RTL mushaf: drag right -> next (higher) page, like pulling the
  // next leaf in from the left edge of a right-to-left book.
  // ponytail: plain touch events, no gesture lib. Off in draw mode so strokes aren't eaten.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const swipeProps = controlled || interactionMode === 'draw' ? {} : {
    onTouchStart: (e: React.TouchEvent) => {
      const p = e.touches[0];
      touchStart.current = { x: p.clientX, y: p.clientY };
    },
    onTouchEnd: (e: React.TouchEvent) => {
      const start = touchStart.current;
      touchStart.current = null;
      if (!start) return;
      const p = e.changedTouches[0];
      const dx = p.clientX - start.x;
      const dy = p.clientY - start.y;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy)) return; // too short / vertical scroll
      go(dx > 0 ? pageNum + 1 : pageNum - 1);
    },
    // A click only follows a real tap, never a swipe, scroll or pinch. Note badges keep their own tap.
    onClick: (e: React.MouseEvent) => {
      if (!(e.target as HTMLElement).closest('button')) onToggleFullScreen?.();
    },
  };

  // Re-rasterize the canvas backing at the new zoom once it settles (debounced so the smooth
  // CSS-transform zoom isn't fighting a re-render mid-animation). The transform handles the visual
  // scale instantly; this sharpens the pixels a beat later, up to the source's native res.
  useEffect(() => {
    const id = setTimeout(() => applyBackingForZoom(eff.zoom / 100), 160);
    return () => clearTimeout(id);
  }, [eff.zoom, applyBackingForZoom]);

  return (
    <div className={`flex w-full ${flush === 'end' ? 'justify-end' : flush === 'start' ? 'justify-start' : 'justify-center'}`}>
      {accessRevoked && (
        <div
          role="alert"
          className="fixed left-1/2 top-4 z-1000 -translate-x-1/2 rounded-lg border border-subtle bg-surface-main px-4 py-3 text-small font-medium text-primary shadow-e2"
        >
          {t('annot.accessRevoked')}
        </div>
      )}
      {/* V3 Story 9 — single workspace column: horizontal annotation bar ABOVE the page,
          the contain-fit page BELOW it. (Was a 72px | page | 72px grid with a vertical
          toolbar.) measurePageOffset reads the live top of .page-display-frame, so moving the
          bar above the page automatically shifts the available height used to fit the page —
          desktop still fits with no document scroll. */}
      <div data-page-column className="flex w-full flex-col items-stretch gap-4 sm:gap-5">
        {!controlled && testing && <div className="max-lg:hidden"><RecallBar /></div>}
        {!controlled && !testing && (
        <div className="hidden lg:block">
          <AnnotationToolbar
            activeTool={activeTool}
            activeColor={activeColor}
            canUndo={canUndo}
            canRedo={canRedo}
            canClear={hasMarks}
            saving={saving}
            onToolClick={t => { eff.setMoveTool(false); handleToolClick(t); }}
            onColorChange={setActiveColor}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onClear={handleClear}
            onHoverEnter={onHoverEnter}
            onHoverLeave={onHoverLeave}
            moveActive={eff.moveTool}
            onMoveToggle={() => eff.setMoveTool(m => !m)}
          />
        </div>
        )}

        {/* Reviewing on a phone: the verdict card, with its own arrows, takes that space. */}
        {!controlled && !testing && !reviewing && interactionMode === 'draw' && (
        <MobileAnnotationBar
          activeTool={activeTool}
          activeColor={activeColor}
          canUndo={canUndo}
          canRedo={canRedo}
          canClear={hasMarks}
          saving={saving}
          onDone={() => setInteractionMode('move')}
          onToolClick={handleToolClick}
          onColorChange={setActiveColor}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onClear={handleClear}
        />
        )}

        {!controlled && (
        <ToolHoverPopover
          hoveredTool={hoveredTool}
          hoverPos={hoverPos}
          penWidth={penWidth}
          opacity={opacity}
          eraserSize={eraserSize}
          onPenWidthChange={setPenWidth}
          onOpacityChange={setOpacity}
          onEraserSizeChange={setEraserSize}
          onMouseEnter={onHoverCancelLeave}
          onMouseLeave={onHoverLeave}
        />
        )}

        {/* Sets card portaled into the right context panel top (replaces the old wide bar).
            Hidden in the locked collaborator share view — only the one shared set is editable. */}
        {SETS_ENABLED && showSetsCard && !lockedSet && setsSlot && createPortal(
          <SetsCard
            user={user}
            sets={sets}
            selectedSetId={selectedSetId}
            saving={saving}
            /* URL is the single source of truth for the active set — the sync effect in
               useAnnotationCanvas derives selectedSetId from it. Setting state here too raced
               the async router.replace: the sync effect saw the stale URL and reverted the set,
               desyncing the canvas so a drawing leaked across sets. */
            onSetChange={id => updateSelectedSetInUrl(id)}
          />,
          setsSlot,
        )}

        <div ref={wrapperRef} className="min-w-0 w-full">
          {/* V3 Story 12 — zoom controls positioned below the cream hero.
              Uses position:relative on this wrapper + position:absolute on the control
              so the zoom bar contributes ZERO layout height — the desktop no-document-scroll
              constraint is not disturbed. The control floats 12px below the hero bottom edge
              and is clipped by the workspace overflow:hidden if viewport is very short.
              INERT PLACEHOLDER: aria-disabled on every interactive child; no click handlers;
              pointerEvents:none on buttons. Fabric zoom deferred to future Opus story. */}
          <div className={`relative flex flex-col${flush ? '' : ' items-center'}`}>
            {/* transform: scale zooms the page from its center (contain-fit size = 100% baseline).
                The clip wrapper is sized to the un-scaled page (transform doesn't change layout),
                so a zoomed-in page is cropped to its own box and never overflows onto the zoom
                control below. Drawing is best at 100% (the default). */}
            {controlled ? (
            // Spread zoom scales about the gutter edge (not each page's own center) so both pages
            // zoom as one book image instead of growing toward the gutter and clipping each other.
            <div className="flex flex-row items-stretch">
              {flush === 'end' && (
              <PageNavArrow
                direction="left"
                onClick={() => goSpread(pageNum + 2)}
                disabled={pageNum >= TOTAL_PAGES - (controlled ? 1 : 0)}
                aria-label={t('reader.nextPage')}
                className={`relative z-4 w-10 shrink-0 ${testing ? 'invisible' : ''}`}
              />
              )}
            {/* Spread: no per-slot clip. The shared parent row (SpreadAnnotation) owns the single
                overflow:hidden so a panned/zoomed page can slide across the gutter as ONE image
                instead of each slot clipping its neighbor at the center line. */}
            <div data-page-slot className="relative min-w-0 flex-1 overflow-visible rounded-page">
              {/* eslint-disable-next-line shadcn/no-inline-styles -- runtime zoom/pan transform */}
              <div style={innerZoomStyle(flush === 'start' ? 'left center' : flush === 'end' ? 'right center' : 'center center')}>
                <PageDisplayFrame containerRef={containerRef} size={canvasSize} maxHeightOffset={pageMaxHeightOffset} ready={canvasReady} align={flush} noShadow>
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line shadcn/no-inline-styles -- Fabric rewrites this element's inline style; keep ours inline alongside */}
                    <canvas ref={canvasRef} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%' }} />
                    <NoteBadgeLayer fabricRef={fabricRef} setId={selectedSetId} pageNum={pageNum} canvasReady={canvasReady} />
                    {canvasReady && <RecallCover page={pageNum} />}
                  </div>
                </PageDisplayFrame>
              </div>
              {/* Spread pan overlay is rendered ONCE by SpreadAnnotation across both pages, so a
                  drag that crosses the gutter doesn't hit a per-slot onMouseLeave and stall. */}
            </div>
              {flush === 'start' && (
              <PageNavArrow
                direction="right"
                onClick={() => goSpread(pageNum - 2)}
                disabled={pageNum <= 1}
                aria-label={t('reader.prevPage')}
                className={`relative z-4 w-10 shrink-0 ${testing ? 'invisible' : ''}`}
              />
              )}
            </div>
            ) : (
            <div className="relative inline-flex items-center">
              <PageNavArrow
                direction="left"
                onClick={() => go(pageNum + (controlled ? 2 : 1))}
                disabled={pageNum >= TOTAL_PAGES - (controlled ? 1 : 0)}
                aria-label={t('reader.nextPage')}
                className={`absolute inset-y-0 right-[calc(100%+20px)] z-4 hidden w-[16vw] lg:flex${testing ? ' invisible' : ''}`}
              />
            {crop && !testing && !reviewing && place === 'foot' && interactionMode !== 'draw' && <MeaningsFoot onClick={() => setMeaningsOpen(true)} />}
            {crop && !testing && <MeaningsPanel page={pageNum} side={crop.side} open={meaningsOpen} onOpenChange={setMeaningsOpen} />}
            <div {...swipeProps} className="relative overflow-hidden rounded-page">
              {/* eslint-disable-next-line shadcn/no-inline-styles -- runtime zoom/pan transform */}
              <div style={innerZoomStyle('center center')}>
                <PageDisplayFrame containerRef={containerRef} size={canvasSize} maxHeightOffset={pageMaxHeightOffset} ready={canvasReady} align={flush} crop={crop}>
                  <div className="relative inline-block">
                    {/* eslint-disable-next-line shadcn/no-inline-styles -- Fabric rewrites this element's inline style; keep ours inline alongside */}
                    <canvas ref={canvasRef} style={{ display: 'block', maxWidth: '100%', maxHeight: '100%' }} />
                    <NoteBadgeLayer fabricRef={fabricRef} setId={selectedSetId} pageNum={pageNum} canvasReady={canvasReady} />
                    {canvasReady && <RecallCover page={pageNum} />}
                  </div>
                </PageDisplayFrame>
              </div>

              {/* Pan overlay — present while the Move tool is active. Captures drag to move the
                  zoomed page (and blocks drawing); absent otherwise so annotation drawing works. */}
              {eff.moveTool && (
                <div
                  aria-label={t('annot.dragToMove')}
                  onMouseDown={eff.onPanDown}
                  onMouseMove={eff.onPanMove}
                  onMouseUp={eff.endPan}
                  onMouseLeave={eff.endPan}
                  className={`absolute inset-0 z-3 ${eff.dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
                />
              )}
            </div>
              <PageNavArrow
                direction="right"
                onClick={() => go(pageNum - (controlled ? 2 : 1))}
                disabled={pageNum <= 1}
                aria-label={t('reader.prevPage')}
                className={`absolute inset-y-0 left-[calc(100%+20px)] z-4 hidden w-[16vw] lg:flex${testing ? ' invisible' : ''}`}
              />
              {!testing && <BookmarkRibbon pages={[pageNum]} basePath={sharePageBasePath} />}
            </div>
            )}

            {/* Mobile page nav: the big side arrows are off-canvas on a phone, so small
                buttons sit under the page (dir:ltr keeps next/left physically on the left). */}
            {!controlled && testing && <div className="lg:hidden w-full px-4 pt-3"><RecallBar /></div>}
            {!controlled && !testing && !reviewing && (
              <div className={`page-arrows grid lg:hidden items-center w-full px-4 pt-2 ${inRow ? 'grid-cols-[auto_1fr_auto] gap-2' : 'grid-cols-[1fr_auto_1fr]'}`} dir="ltr">
                <PageNavArrow
                  direction="left"
                  onClick={() => go(pageNum + 1)}
                  disabled={pageNum >= TOTAL_PAGES}
                  aria-label={t('reader.nextPage')}
                  label={wirdOpen || inRow ? undefined : t('reader.next')}
                  className="justify-self-start h-11 gap-1 px-3 text-small font-semibold text-secondary bg-surface-main! shadow-e1!"
                />
                <div className="flex items-center gap-2">
                {inRow && <RowButton label={t('reader.meaningsShort')} onClick={() => setMeaningsOpen(true)} />}
                <ReaderWird page={pageNum} />
                <button
                  type="button"
                  onClick={() => setInteractionMode('draw')}
                  title={t('annot.markPage')}
                  aria-label={t('annot.markPage')}
                  className={`btn ${wirdOpen ? 'bg-surface-main text-green-600 shadow-e1' : 'btn-primary'} btn-icon size-13! rounded-full ${interactionMode === 'draw' ? 'invisible' : ''}`}
                >
                  <span className="contents [&>svg]:size-5.5">{TOOL_ICONS.pen}</span>
                </button>
                {inRow && <RowButton label={t('notes.title')} onClick={() => openSheet('notes-card')} />}
                </div>
                <PageNavArrow
                  direction="right"
                  onClick={() => go(pageNum - 1)}
                  disabled={pageNum <= 1}
                  aria-label={t('reader.prevPage')}
                  label={wirdOpen || inRow ? undefined : t('reader.previous')}
                  className="justify-self-end h-11 gap-1 px-3 text-small font-semibold text-secondary bg-surface-main! shadow-e1!"
                />
              </div>
            )}

            {/* In spread mode the shell renders ONE set that scales both pages. */}
            {!controlled && (
              <ViewControls
                zoom={eff.zoom}
                onZoomOut={() => eff.setZoom(z => eff.clampZoom(z - 10))}
                onZoomIn={() => eff.setZoom(z => eff.clampZoom(z + 10))}
                onReset={eff.resetView}
                page={pageNum} spread={false} basePath={sharePageBasePath}
              />
            )}
          </div>
        </div>
      </div>
      {crop && <MeaningsSheet page={pageNum} open={meaningsOpen} onOpenChange={setMeaningsOpen} />}
    </div>
  );
}

const AnnotationCanvas = forwardRef(AnnotationCanvasInner);
export default AnnotationCanvas;
