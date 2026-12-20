'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnnotationSet } from '@/types';
import { getPageImageUrl } from '@/lib/quran';
import type { MarkColors } from '@/lib/markedPages';
import { type Tool } from '@/lib/canvasTools';
import { useToolState } from '@/hooks/useAnnotationCanvas';
import AnnotationCanvas, { type CanvasHandle } from '@/components/AnnotationCanvas';
import { useViewportState, useHoverState } from '@/hooks/canvas/useViewportState';
import AnnotationToolbar from '@/components/AnnotationToolbar';
import { BookmarkRibbon } from '@/components/Bookmark';
import ToolHoverPopover from '@/components/ToolHoverPopover';
import ZoomControl from '@/components/ZoomControl';
import { LegendButton } from '@/components/LegendModal';
import SpreadToggle from '@/components/SpreadToggle';
import { useI18n } from '@/components/I18nProvider';

interface Props {
  /** [low, high] page numbers. RTL: low/odd renders on the RIGHT, high/even on the LEFT. */
  pages: [number, number];
  sets: Pick<AnnotationSet, 'id' | 'name'>[];
  user: { id: string } | null;
  lockedSet?: boolean;
  /** When set (e.g. `/share/{setId}`), prev/next links target the share route instead of /reader. */
  sharePageBasePath?: string;
  /** PRD 0009 R3: patch the reader's Marked tab after a save (page, new mark count). */
  onSaved?: (setId: string, page: number, count: number, colors: MarkColors) => void;
}

/**
 * M4 — unifies the controls across the two spread canvases.
 *  - ONE shared ToolState drives both pages (F2).
 *  - ONE zoom/pan + ONE Clear fan out to both (F3).
 *  - A shell-level history controller owns the cross-page ordering so undo/redo is a single
 *    chronological timeline regardless of which page each action hit (F4); empty = no-op (F5).
 * Per PRD D10 each canvas keeps its OWN CanvasHistory; this controller only owns the order
 * arrays and calls the right canvas's undo/redo.
 */
export default function SpreadAnnotation({ pages, sets, user, lockedSet = false, sharePageBasePath, onSaved }: Props) {
  const { t } = useI18n();
  const tools = useToolState();
  const { activeTool, setActiveTool, activeColor, setActiveColor, opacity, setOpacity, penWidth, setPenWidth, eraserSize, setEraserSize } = tools;

  // Index 0 = RIGHT (low/odd page), index 1 = LEFT (high/even page) — matches the render order.
  const rightRef = useRef<CanvasHandle>(null);
  const leftRef = useRef<CanvasHandle>(null);
  const handles = [rightRef, leftRef] as const;

  // Cross-page undo ordering (F4). undoOrder holds the canvas id of each committed action in
  // chronological order; redoOrder is the mirror of undone actions. A new commit clears the
  // redo future (standard semantics + matches each CanvasHistory slicing its own future).
  const undoOrder = useRef<number[]>([]);
  const redoOrder = useRef<number[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  // Per-canvas mark presence, indexed like `handles`. Clear fans out to BOTH pages, so it is
  // live when either one has something to clear.
  const [marks, setMarks] = useState<[boolean, boolean]>([false, false]);
  const canClear = marks[0] || marks[1];
  const setMarksAt = useCallback((id: number, has: boolean) => {
    setMarks(prev => (prev[id] === has ? prev : id === 0 ? [has, prev[1]] : [prev[0], has]));
  }, []);
  const sync = useCallback(() => {
    setCanUndo(undoOrder.current.length > 0);
    setCanRedo(redoOrder.current.length > 0);
  }, []);

  const onCommit = useCallback((id: number) => {
    undoOrder.current.push(id);
    redoOrder.current = [];
    sync();
  }, [sync]);

  const undo = useCallback(() => {
    const id = undoOrder.current.pop();
    if (id === undefined) return; // F5: empty timeline = safe no-op
    handles[id].current?.undo();
    redoOrder.current.push(id);
    sync();
  }, [sync]);

  const redo = useCallback(() => {
    const id = redoOrder.current.pop();
    if (id === undefined) return; // F5
    handles[id].current?.redo();
    undoOrder.current.push(id);
    sync();
  }, [sync]);

  const clear = useCallback(() => {
    if (!canClear) return; // F5-style no-op: matches undo/redo on an empty timeline
    if (!confirm(t('annot.confirmClearBoth'))) return;
    rightRef.current?.clear();
    leftRef.current?.clear();
  }, [canClear]);

  const view = useViewportState([pages[0], pages[1]]);
  const { zoom, dragging, moveTool, setMoveTool, onPanDown, onPanMove, endPan, clampZoom, setZoom, resetView } = view;

  // Drive the drag off window listeners while active, so leaving the overlay bounds (the gutter
  // or the outer canvas edge) never ends the drag mid-swipe or leaks the move into a pen stroke.
  useEffect(() => {
    if (!dragging) return;
    const move = (e: MouseEvent) => onPanMove(e);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', endPan);
    return () => { window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', endPan); };
  }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hover popover (pen width / opacity) — shell-local since the toolbar lives here now.
  const { hoveredTool, hoverPos, onHoverEnter, onHoverLeave, onHoverCancelLeave } = useHoverState();

  const onToolClick = (t: Tool) => { setMoveTool(false); setActiveTool(prev => prev === t ? 'pen' : t); };

  return (
    <div data-page-column className="flex w-full flex-col items-stretch gap-3">
      <div className="hidden lg:block lg:pt-3">
        <AnnotationToolbar
          activeTool={activeTool}
          activeColor={activeColor}
          canUndo={canUndo}
          canRedo={canRedo}
          canClear={canClear}
          saving={false}
          onToolClick={onToolClick}
          onColorChange={setActiveColor}
          onUndo={undo}
          onRedo={redo}
          onClear={clear}
          onHoverEnter={onHoverEnter}
          onHoverLeave={onHoverLeave}
          moveActive={moveTool}
          onMoveToggle={() => setMoveTool(m => !m)}
        />
      </div>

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

      {/* Low/odd page on the RIGHT, high/even on the LEFT — a physical book layout, identical
          in both locales. Pin dir=ltr so the flush/arrow logic (authored physical) isn't
          logical-flipped under ar's dir=rtl (which double-flipped the pages). */}
      {/* mb-9 leaves the ribbon room above the zoom row (PAGE_BOTTOM_GAP in useCanvasViewport). */}
      <div className="relative mb-9">
      <BookmarkRibbon pages={pages} basePath={sharePageBasePath} />
      <div
        className="relative flex flex-row-reverse items-start overflow-hidden rounded-page shadow-e2"
        dir="ltr"
      >
        {/* ONE pan overlay across both pages (move tool) so a drag crossing the gutter doesn't
            stall on a per-slot mouseleave. Only mounted while zoomed-in + move tool active. */}
        {moveTool && (
          <div
            aria-label={t('annot.dragToMove')}
            onMouseDown={onPanDown}
            className={`absolute inset-0 z-3 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          />
        )}
        <div className="flex-1 min-w-0">
          <AnnotationCanvas
            ref={rightRef}
            pageNum={pages[0]}
            imageUrl={getPageImageUrl(pages[0])}
            sets={sets}
            user={user}
            lockedSet={lockedSet}
            tools={tools}
            onCommit={() => onCommit(0)}
            onMarksChange={has => setMarksAt(0, has)}
            onSaved={onSaved}
            view={view}
            flush="start"
            sharePageBasePath={sharePageBasePath}
          />
        </div>
        <div className="flex-1 min-w-0">
          <AnnotationCanvas
            ref={leftRef}
            pageNum={pages[1]}
            imageUrl={getPageImageUrl(pages[1])}
            sets={sets}
            user={user}
            lockedSet={lockedSet}
            showSetsCard={false}
            tools={tools}
            onCommit={() => onCommit(1)}
            onMarksChange={has => setMarksAt(1, has)}
            onSaved={onSaved}
            view={view}
            flush="end"
            sharePageBasePath={sharePageBasePath}
          />
        </div>
      </div>
      </div>

      <div className="flex justify-center items-center gap-3">
        <LegendButton />
        <ZoomControl
          zoom={zoom}
          onZoomOut={() => setZoom(z => clampZoom(z - 10))}
          onZoomIn={() => setZoom(z => clampZoom(z + 10))}
          onReset={resetView}
        />
        {/* M5 C1: spread toggle sits by the zoom control (spread mode → turn spread OFF). */}
        <SpreadToggle page={pages[0]} active={true} basePath={sharePageBasePath} />
      </div>
    </div>
  );
}
