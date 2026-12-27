'use client';
import { useState } from 'react';
import { type Tool, TOOL_ICONS, PRESET_COLORS } from '@/lib/canvasTools';
import { useI18n } from '@/components/I18nProvider';
import type { MessageKey } from '@/lib/i18n/dictionaries';
import { mountedSheets, openSheet } from './MobileSheet';

interface Props {
  activeTool: Tool;
  activeColor: string;
  canUndo: boolean;
  canRedo: boolean;
  /** Canvas has something to clear. */
  canClear: boolean;
  saving: boolean;
  /** The finger pans and zooms the page instead of marking it. */
  moving: boolean;
  onMoveToggle: () => void;
  onToolClick: (t: Tool) => void;
  onColorChange: (c: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onDone: () => void;
}

// Highlighting is the common job on a phone, so it leads.
const PHONE_TOOLS: Tool[] = ['highlighter', 'eraser', 'pen', 'underline', 'text'];

type Popover = 'tools' | 'colors' | null;

const cardCls = 'absolute bottom-[calc(100%+8px)] z-2 rounded-xl border border-subtle bg-surface-main p-2 shadow-e3';

const triggerCls = 'flex h-13 flex-col items-center justify-center gap-0.5 rounded-md transition-colors duration-(--duration-fast) ease-out';
const disabledCls = 'pointer-events-none [&>svg]:opacity-40';
const labelCls = 'text-micro font-semibold leading-none';

/** Pinch zoom leaves fixed elements on the unzoomed layout, off screen. Keep the bar on the
 *  bottom edge of what is visible, at its normal size. */
function pinToVisibleScreen(el: HTMLDivElement | null) {
  const vv = window.visualViewport;
  if (!el || !vv) return;
  const place = () => {
    // offsetTop/Left ignore the transform, so this never compounds.
    el.style.transform = vv.scale > 1.01
      ? `translate(${vv.offsetLeft - el.offsetLeft}px, ${vv.offsetTop + vv.height - el.offsetTop - el.offsetHeight}px) scale(${1 / vv.scale})`
      : '';
  };
  place();
  vv.addEventListener('resize', place);
  vv.addEventListener('scroll', place);
  return () => {
    vv.removeEventListener('resize', place);
    vv.removeEventListener('scroll', place);
  };
}

/** Phone, while marking the page: takes the tab bar's place until Done, so only one bar ever shows. */
export default function MobileAnnotationBar({
  activeTool, activeColor, canUndo, canRedo, canClear, saving, moving, onMoveToggle,
  onToolClick, onColorChange, onUndo, onRedo, onClear, onDone,
}: Props) {
  const { t } = useI18n();
  const toolLabel = (tool: Tool) => t(`tool.${tool}` as MessageKey);
  const colorLabel = (name: string) => t(`color.${name}` as MessageKey);
  const [open, setOpen] = useState<Popover>(null);
  const toggle = (p: Popover) => setOpen(cur => (cur === p ? null : p));
  const close = () => setOpen(null);
  // Notes sit with the tools (pen, highlighter, eraser, notes, …): they open the notes sheet.
  const notesItem = mountedSheets.has('notes-card') && (
    <button
      key="notes"
      data-testid="notes-card-button"
      onClick={() => { close(); openSheet('notes-card'); }}
      className="flex flex-auto h-14 flex-col items-center justify-center gap-1 rounded-md text-secondary [&>svg]:h-5 [&>svg]:w-5"
    >
      <svg fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      <span className={labelCls}>{t('notes.title')}</span>
    </button>
  );

  return (
    <div
      ref={pinToVisibleScreen}
      data-testid="mobile-annotation-bar"
      data-marking
      /* iOS Safari bug: position:fixed + backdrop-filter on the SAME
         element drops the fixed behaviour on scroll — keep this fixed layer plain; any
         surface/blur lives on the inner wrapper. */
      className="fixed inset-x-0 bottom-0 z-45 origin-bottom-left lg:hidden"
    >
      {/* Opaque surface: translucent glass let page content (e.g. the Sets card) read through the controls. */}
      <div className="relative h-(--tab-bar-h) border-t border-subtle bg-surface-main">
      {saving && (
        <span
          aria-hidden
          className="absolute right-2 top-1.5 z-3 h-1.5 w-1.5 rounded-full bg-green-600"
        />
      )}

      {/* Outside-tap backdrop — covers the page (within this fixed bar's stacking context) so
          a tap anywhere off the popover closes it. Popovers sit above it via z-index. */}
      {open && (
        <div
          aria-hidden
          onClick={close}
          className="absolute inset-x-0 bottom-0 z-1 h-screen bg-transparent"
        />
      )}

      {/* Tool grid popover */}
      {open === 'tools' && (
        <div role="menu" data-tool-picker aria-label={t('annot.tools')} className={`${cardCls} inset-x-2`}>
          <div className="flex">
          {PHONE_TOOLS.map((t, i) => [i === 3 && notesItem, (
            <button
              key={t}
              onClick={() => { onToolClick(t); close(); }}
              title={toolLabel(t)}
              aria-label={toolLabel(t)}
              className={`flex flex-auto h-14 flex-col items-center justify-center gap-1 rounded-md [&>svg]:h-5 [&>svg]:w-5 ${activeTool === t ? 'bg-accent-muted text-green-600' : 'text-secondary'}`}
            >
              {TOOL_ICONS[t]}
              <span className={labelCls}>{toolLabel(t)}</span>
            </button>
          )])}
          </div>
        </div>
      )}

      {/* Color palette popover */}
      {open === 'colors' && (
        <div role="menu" aria-label={t('annot.colors')} className={`${cardCls} inset-x-2 flex items-center justify-around`}>
          {PRESET_COLORS.map(c => (
            <button
              key={c.value}
              onClick={() => { onColorChange(c.value); close(); }}
              title={colorLabel(c.name)}
              aria-label={colorLabel(c.name)}
              className="flex size-11 shrink-0 items-center justify-center"
            >
              <span
                className={`size-8.5 rounded-full border-2 ${activeColor === c.value ? 'border-primary ring-2 ring-surface-app' : 'border-transparent'}`}
                // eslint-disable-next-line shadcn/no-inline-styles -- preset swatch colour from data
                style={{ backgroundColor: c.value }}
              />
              <span className="sr-only">{colorLabel(c.name)}</span>
            </button>
          ))}
        </div>
      )}

      {/* The bar row — evenly-spaced controls, always fits (no horizontal scroll). */}
      <div data-testid="mobile-annotation-row" className="relative z-2 flex items-center justify-around px-1 pt-0.75">
        {/* Tool selector — shows active tool + chevron */}
        <button
          // While moving, the first tap picks the held tool up; the next opens the list.
          onClick={() => (moving ? (close(), onToolClick(activeTool)) : toggle('tools'))}
          title={t('annot.tools')}
          aria-label={t('annot.tools')}
          aria-expanded={open === 'tools'}
          className={`${triggerCls} min-w-11 px-0.5 ${moving ? 'text-secondary' : 'text-green-600'} [&>svg]:h-5 [&>svg]:w-5 ${open === 'tools' ? 'bg-accent-muted' : 'bg-transparent'}`}
        >
          {TOOL_ICONS[activeTool]}
          <span className={labelCls}>{toolLabel(activeTool)}</span>
        </button>

        <button
          onClick={() => { close(); onMoveToggle(); }}
          title={t('annot.move')}
          aria-label={t('annot.move')}
          aria-pressed={moving}
          className={`${triggerCls} min-w-11 px-0.5 ${moving ? 'bg-accent-muted text-green-600' : 'text-secondary'}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20" />
          </svg>
          <span className={labelCls}>{t('annot.move')}</span>
        </button>

        {/* Color selector — shows current color dot */}
        <button
          onClick={() => toggle('colors')}
          title={t('annot.color')}
          aria-label={t('annot.color')}
          aria-expanded={open === 'colors'}
          className={`${triggerCls} min-w-11 px-0.5 text-secondary ${open === 'colors' ? 'bg-accent-muted' : 'bg-transparent'}`}
        >
          <span
            className="h-5 w-5 rounded-full ring-1 ring-inset ring-default"
            // eslint-disable-next-line shadcn/no-inline-styles -- user-picked colour
            style={{ backgroundColor: activeColor }}
          />
          <span className={labelCls}>{t('annot.color')}</span>
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          suppressHydrationWarning
          title={t('annot.undo')}
          aria-disabled={!canUndo}
          className={`${triggerCls} min-w-11 px-0.5 text-secondary ${!canUndo ? disabledCls : ''}`}
        >
          <svg data-mirror className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
          </svg>
          <span className={labelCls}>{t('annot.undo')}</span>
        </button>

        <button
          onClick={onRedo}
          disabled={!canRedo}
          suppressHydrationWarning
          title={t('annot.redo')}
          aria-disabled={!canRedo}
          className={`${triggerCls} min-w-11 px-0.5 text-secondary max-[359px]:hidden ${!canRedo ? disabledCls : ''}`}
        >
          <svg data-mirror className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6" />
          </svg>
          <span className={labelCls}>{t('annot.redo')}</span>
        </button>

        {/* In the open, not inside a menu; Undo brings the page back. */}
        <button
          onClick={() => { close(); onClear(); }}
          disabled={!canClear}
          title={t('annot.clearPage')}
          aria-label={t('annot.clearPage')}
          className={`${triggerCls} min-w-11 px-0.5 text-danger ${!canClear ? disabledCls : ''}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
          <span className={labelCls}>{t('annot.clear')}</span>
        </button>

        {/* Back to reading: the tab bar returns and a finger moves the page again. */}
        <button type="button" onClick={onDone} className="btn btn-primary px-3">{t('annot.done')}</button>
      </div>
      </div>
    </div>
  );
}
