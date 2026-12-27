'use client';
import { useEffect, useRef, useState, useCallback, useLayoutEffect } from 'react';
import { fabric } from 'fabric';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePathname } from '@/lib/i18n/usePathname';
import type { AnnotationSet } from '@/types';
import { CanvasHistory } from '@/lib/canvasHistory';
import { getToolCursor } from '@/lib/canvasTools';
import type { MarkColors } from '@/lib/markedPages';

import { ensureObjectId } from '@/lib/canvasHistory';
import { useToolState, useCanvasTools, type ToolState } from './canvas/useCanvasTools';
import { useCanvasViewport } from './canvas/useCanvasViewport';
import { useCanvasPersistence, lockMark } from './canvas/useCanvasPersistence';

export type { ToolState };
export { useToolState };

interface UseAnnotationCanvasProps {
  pageNum: number;
  imageUrl: string;
  sets: Pick<AnnotationSet, 'id' | 'name'>[];
  user: { id: string } | null;
  /** Collaborator (locked-set) mode: a save rejected by RLS means access was revoked. */
  lockedSet?: boolean;
  /** M4 spread mode: external tool state shared across both canvases (F2). Omit ⇒ own state. */
  tools?: ToolState;
  /** M4 spread mode: fires ONCE per committed user action so the shell controller can record
   *  which canvas it hit, building the unified undo ordering (F4). Not called for the baseline
   *  load snapshot. */
  onCommit?: () => void;
  /** PRD 0009 R3: fired after a successful save with the page's new mark count
   *  (objects.length; 0 on the empty-delete path). Lets the reader patch the Marked
   *  tab in place without refetching. */
  onSaved?: (setId: string, page: number, count: number, colors: MarkColors) => void;
  /** Share of the page image that shows; 1 is the whole page. */
  visibleWidth?: number;
}

export function useAnnotationCanvas({ pageNum, imageUrl, sets, user, lockedSet = false, tools, onCommit, onSaved, visibleWidth = 1 }: UseAnnotationCanvasProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const containerRef = useRef<HTMLDivElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fabricRef = useRef<fabric.Canvas | null>(null);
  const historyRef = useRef<CanvasHistory | null>(null);
  
  const loadedKeyRef = useRef<{ setId: string; page: number } | null>(null);
  const naturalSizeRef = useRef<{ w: number; h: number }>({ w: 0, h: 0 });

  const pageNumRef = useRef(pageNum);
  const imageUrlRef = useRef(imageUrl);
  const visibleWidthRef = useRef(visibleWidth);
  useLayoutEffect(() => { pageNumRef.current = pageNum; });
  useLayoutEffect(() => { visibleWidthRef.current = visibleWidth; });
  useLayoutEffect(() => { imageUrlRef.current = imageUrl; });

  const [selectedSetId, setSelectedSetId] = useState<string>(() => searchParams.get('set') ?? sets[0]?.id ?? '');
  const [canvasReady, setCanvasReady] = useState(false);

  const internalTools = useToolState();
  const resolvedTools = tools ?? internalTools;
  const { activeTool, setActiveTool, activeColor, setActiveColor, opacity, setOpacity, penWidth, setPenWidth, eraserSize, setEraserSize } = resolvedTools;

  // The URL's ?set= wins; with none, fall back to the first set. Adjusted during render.
  const setFromUrl = searchParams.get('set');
  if (setFromUrl && setFromUrl !== selectedSetId) setSelectedSetId(setFromUrl);
  else if (!setFromUrl && !selectedSetId && sets[0]?.id) setSelectedSetId(sets[0].id);

  const viewport = useCanvasViewport({ containerRef, wrapperRef, canvasRef, fabricRef, naturalSizeRef, visibleWidthRef });
  
  const persistence = useCanvasPersistence({
    pageNum, imageUrl, user, selectedSetId, lockedSet, onCommit, onSaved,
    fabricRef, historyRef, setCanvasReady,
    sizeCanvasForImage: viewport.sizeCanvasForImage,
    rescaleObjects: viewport.rescaleObjects,
    loadedKeyRef,
  });

  const canvasTools = useCanvasTools({
    fabricRef, tools: resolvedTools, user, selectedSetId, pageNum,
    commit: persistence.commit, saveNow: persistence.saveNow, canvasReady
  });

  const activeToolRef = useRef(activeTool);
  useLayoutEffect(() => { activeToolRef.current = activeTool; });

  const updateSelectedSetInUrl = useCallback((setId: string) => {
    const params = new URLSearchParams(searchParams.toString());
    if (setId) params.set('set', setId);
    else params.delete('set');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
  }, [searchParams, router, pathname]);

  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return;
    let isMounted = true;
    const img = new Image();
    // Same CORS mode as the fabric background loader (crossOrigin: 'anonymous'). Without it
    // the browser keys this probe and the real background load into two separate HTTP cache
    // entries, so every page was fetched over the wire twice.
    img.crossOrigin = 'anonymous';
    img.src = imageUrlRef.current;
    let canvas: fabric.Canvas | null = null;

    img.onload = async () => {
      if (!isMounted) return;
      const natW = img.naturalWidth || 1;
      const natH = img.naturalHeight || 1;
      naturalSizeRef.current = { w: natW, h: natH };
      const fitSize = viewport.computeFitSize(natW, natH);
      viewport.setCanvasSize(fitSize);

      viewport.backingRatioRef.current = viewport.pageBackingRatio(natW, fitSize.width, viewport.displayZoomRef.current);
      (fabric as unknown as { devicePixelRatio: number }).devicePixelRatio = viewport.backingRatioRef.current;

      canvas = new fabric.Canvas(canvasRef.current!, {
        width: fitSize.width,
        height: fitSize.height,
        enableRetinaScaling: true,
        imageSmoothingEnabled: true,
        isDrawingMode: !!user && !!selectedSetId && activeTool === 'pen',
        defaultCursor: getToolCursor(activeTool),
        hoverCursor: getToolCursor(activeTool),
        moveCursor: getToolCursor(activeTool),
        freeDrawingCursor: getToolCursor('pen'),
      });
      canvas.setDimensions({ width: fitSize.width, height: fitSize.height });
      viewport.applyHiQ(canvas);
      if (canvasRef.current) {
        canvasRef.current.style.width = `${fitSize.width}px`;
        canvasRef.current.style.height = `${fitSize.height}px`;
      }
      canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
      canvas.freeDrawingBrush.width = penWidth;
      canvas.freeDrawingBrush.color = activeColor;
      fabricRef.current = canvas;
      historyRef.current = new CanvasHistory(canvas);
      
      window.fabricCanvas = canvas;
      (window.__hifthCanvasByPage ??= {})[pageNumRef.current] = canvas;
      window.__hifthFabricCreatedCount = (window.__hifthFabricCreatedCount ?? 0) + 1;

      canvas.on('before:render', () => {
        if (!canvas) return;
        (fabric as unknown as { devicePixelRatio: number }).devicePixelRatio = viewport.backingRatioRef.current;
        viewport.applyHiQ(canvas);
      });

      await persistence.applyBackground(canvas, imageUrlRef.current);

      if (selectedSetId && isMounted) {
        loadedKeyRef.current = { setId: selectedSetId, page: pageNumRef.current };
        persistence.loadAnnotation(canvas, selectedSetId, pageNumRef.current);
      } else {
        historyRef.current.snapshot();
        persistence.refreshHistory();
        setCanvasReady(true);
      }

      const handleCompletedDraw = (e: fabric.IEvent) => {
        const path = (e as fabric.IEvent & { path?: fabric.Object }).path;
        if (path && activeToolRef.current === 'highlighter') {
          path.set({ strokeLineCap: 'round', strokeLineJoin: 'round' });
          path.globalCompositeOperation = 'multiply';
        }
        persistence.commitRef.current();
        void persistence.saveNowRef.current();
      };
      // Before the stroke is added, so every snapshot and save carries the id a quick note binds to.
      canvas.on('before:path:created' as string, (e: fabric.IEvent) => {
        ensureObjectId((e as fabric.IEvent & { path: fabric.Object }).path);
      });
      canvas.on('path:created', handleCompletedDraw);
      canvas.on('object:modified', () => { persistence.commitRef.current(); persistence.scheduleSaveRef.current(); });
      canvas.on('object:removed', () => { persistence.commitRef.current(); persistence.scheduleSaveRef.current(); });
      canvas.on('object:added', (e) => { persistence.commitRef.current(); lockMark(e.target); });
    };

    const refit = () => {
      const c = fabricRef.current;
      const { w, h } = naturalSizeRef.current;
      if (!c || !w || !h) return;
      const prevW = c.getWidth();
      const next = viewport.computeFitSize(w, h);
      if (next.width === prevW && next.height === c.getHeight()) return;
      const fitSize = viewport.sizeCanvasForImage(c, w, h);
      viewport.rescaleObjects(c, prevW ? fitSize.width / prevW : 1);
      const bg = c.backgroundImage as fabric.Image | undefined;
      if (bg && typeof bg.scaleToWidth === 'function') bg.scaleToWidth(fitSize.width);
      c.renderAll();
    };
    const ro = new ResizeObserver(refit);
    if (wrapperRef.current) ro.observe(wrapperRef.current);
    window.addEventListener('resize', refit); // a height-only change leaves the wrapper alone

    return () => {
      isMounted = false;
      ro.disconnect();
      window.removeEventListener('resize', refit);
      if (window.fabricCanvas === fabricRef.current) delete window.fabricCanvas;
      if (fabricRef.current) { fabricRef.current.dispose(); fabricRef.current = null; }
      // The next canvas instance must flip ready false→true so effects keyed on canvasReady
      // (mobile move/draw gating) re-apply to it — auth resolving re-creates the canvas.
      setCanvasReady(false);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, persistence.applyBackground]);

  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas) return;

    // No set (e.g. a new user): nothing to load or flush, but the page image must still follow
    // the page — otherwise a soft page turn leaves the previous image under a skeleton forever.
    // ponytail: no ordering guard on the image load; a fast double-turn relies on cache order.
    if (!selectedSetId) {
      const page = pageNum;
      void persistence.applyBackground(canvas, imageUrlRef.current).then(() => {
        if (pageNumRef.current !== page) return;
        persistence.cancelSkeleton();
        setCanvasReady(true);
      });
      return;
    }

    const prev = loadedKeyRef.current;
    const changed = !prev || prev.setId !== selectedSetId || prev.page !== pageNum;
    loadedKeyRef.current = { setId: selectedSetId, page: pageNum };

    // The debounced save is bound to the page it was scheduled for but reads the canvas at
    // fire time — after a page turn that's the WRONG page's content. The explicit flush below
    // covers the outgoing page, so drop the timer.
    persistence.cancelPendingSave();

    const run = async () => {
      if (changed && prev) {
        // Flush the OUTGOING page under its own key. saveNow() is bound to the new
        // pageNum while the canvas still holds the old page's objects — using it here
        // writes the previous page's marks onto the incoming page.
        // Only safe while the canvas actually holds prev's objects: on a fast double-turn
        // the load for prev never finished, so the canvas still shows the page BEFORE it —
        // saving that under prev.page duplicates those marks onto the next page.
        const held = persistence.lastLoadedRef.current;
        if (user && prev.setId && held?.setId === prev.setId && held.pageNum === prev.page) {
          await persistence.saveCanvas(canvas, prev.setId, prev.page);
        }
      }
      await persistence.loadAnnotation(canvas, selectedSetId, pageNum);
    };
    void run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSetId, pageNum, persistence.loadAnnotation, persistence.saveCanvas, user]);

  return {
    containerRef, wrapperRef, canvasRef, fabricRef,
    selectedSetId, saving: persistence.saving, accessRevoked: persistence.accessRevoked,
    activeTool, activeColor, opacity, penWidth, eraserSize,
    canUndo: persistence.canUndo, canRedo: persistence.canRedo, hasMarks: persistence.hasMarks,
    canvasReady, canvasSize: viewport.canvasSize, pageMaxHeightOffset: viewport.pageMaxHeightOffset,
    hoveredTool: canvasTools.hoveredTool, hoverPos: canvasTools.hoverPos,
    interactionMode: canvasTools.interactionMode, setInteractionMode: canvasTools.setInteractionMode,
    setSelectedSetId, setActiveColor, setOpacity, setPenWidth, setEraserSize,
    handleUndo: persistence.handleUndo, handleRedo: persistence.handleRedo,
    handleClear: persistence.handleClear, handleToolClick: canvasTools.handleToolClick, startMarking: canvasTools.startMarking,
    updateSelectedSetInUrl,
    onHoverEnter: canvasTools.onHoverEnter, onHoverLeave: canvasTools.onHoverLeave, onHoverCancelLeave: canvasTools.onHoverCancelLeave,
    applyBackingForZoom: viewport.applyBackingForZoom,
  };
}
