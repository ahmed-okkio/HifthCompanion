'use client';
import { useState } from 'react';
import { type Tool, TOOL_ICONS, PRESET_COLORS } from '@/lib/canvasTools';
import { useI18n } from '@/components/I18nProvider';
import type { MessageKey } from '@/lib/i18n/dictionaries';
import { mountedSheets, openSheet } from './MobileSheet';

interface Props {
  /** Slid up while marking; otherwise off screen and inert. */
  open: boolean;
  activeTool: Tool;
  activeColor: string;
  canUndo: boolean;
  canRedo: boolean;
  /** Canvas has something to clear. */
  canClear: boolean;
  saving: boolean;
  onToolClick: (t: Tool) => void;
  onColorChange: (c: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onDone: () => void;
}

// The common jobs sit on the bar, highlighting first; the rest are under More.
const BAR_TOOLS: Tool[] = ['highlighter', 'eraser', 'pen'];
const MORE_TOOLS: Tool[] = ['underline', 'text'];

type Popover = 'more' | 'colors' | null;

const cardCls = 'absolute bottom-[calc(100%+8px)] z-2 rounded-xl border border-subtle bg-surface-main p-2 shadow-e3';

const triggerCls = 'flex h-13 min-w-9 flex-col items-center justify-center gap-0.5 rounded-md transition-colors duration-(--duration-fast) ease-out';
const disabledCls = 'pointer-events-none [&>svg]:opacity-40';
const labelCls = 'text-micro font-semibold leading-none';
// Below 360px the bar is icons only, so Clear and Done still fit.
const barLabelCls = `${labelCls} max-[359px]:sr-only`;
const itemCls = 'flex flex-auto h-14 flex-col items-center justify-center gap-1 rounded-md [&>svg]:h-5 [&>svg]:w-5';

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
  activeTool, activeColor, canUndo, canRedo, canClear, saving, open: shown,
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
      className={`${itemCls} text-secondary`}
    >
      <svg fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
      </svg>
      <span className={labelCls}>{t('notes.title')}</span>
    </button>
  );

  const held = MORE_TOOLS.includes(activeTool) ? activeTool : null;
  const redoIcon = (
    <svg data-mirror fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6" />
    </svg>
  );

  return (
    <div
      ref={pinToVisibleScreen}
      data-testid="mobile-annotation-bar"
      data-marking={shown || undefined}
      /* iOS Safari bug: position:fixed + backdrop-filter on the SAME
         element drops the fixed behaviour on scroll — keep this fixed layer plain; any
         surface/blur lives on the inner wrapper. */
      className={`fixed inset-x-0 bottom-0 z-45 origin-bottom-left transition-[translate,visibility] duration-300 ease-sheet motion-reduce:transition-none lg:hidden ${shown ? 'translate-y-0' : 'translate-y-full invisible'}`}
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

      {/* Everything that isn't on the bar. */}
      {open === 'more' && (
        <div role="menu" data-tool-picker aria-label={t('annot.tools')} className={`${cardCls} inset-x-2 flex`}>
          {MORE_TOOLS.map((tool) => (
            <button
              key={tool}
              onClick={() => { onToolClick(tool); close(); }}
              title={toolLabel(tool)}
              aria-label={toolLabel(tool)}
              className={`${itemCls} ${activeTool === tool ? 'bg-accent-muted text-green-600' : 'text-secondary'}`}
            >
              {TOOL_ICONS[tool]}
              <span className={labelCls}>{toolLabel(tool)}</span>
            </button>
          ))}
          {notesItem}
          <button
            onClick={() => { close(); onRedo(); }}
            disabled={!canRedo}
            suppressHydrationWarning
            title={t('annot.redo')}
            aria-disabled={!canRedo}
            className={`${itemCls} text-secondary ${!canRedo ? disabledCls : ''}`}
          >
            {redoIcon}
            <span className={labelCls}>{t('annot.redo')}</span>
          </button>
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
        {BAR_TOOLS.map((tool) => (
          <button
            key={tool}
            onClick={() => { close(); onToolClick(tool); }}
            title={toolLabel(tool)}
            aria-label={toolLabel(tool)}
            aria-pressed={activeTool === tool}
            className={`${triggerCls} px-0.5 [&>svg]:h-5 [&>svg]:w-5 ${activeTool === tool ? 'bg-accent-muted text-green-600' : 'text-secondary'}`}
          >
            {TOOL_ICONS[tool]}
            <span className={barLabelCls}>{toolLabel(tool)}</span>
          </button>
        ))}

        <button
          onClick={() => toggle('more')}
          title={t('annot.more')}
          aria-label={t('annot.more')}
          aria-expanded={open === 'more'}
          className={`${triggerCls} px-0.5 [&>svg]:h-5 [&>svg]:w-5 ${held || open === 'more' ? 'bg-accent-muted' : ''} ${held ? 'text-green-600' : 'text-secondary'}`}
        >
          {held ? TOOL_ICONS[held] : (
            <svg fill="currentColor" viewBox="0 0 24 24" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
          )}
          <span className={barLabelCls}>{held ? toolLabel(held) : t('annot.more')}</span>
        </button>

        {/* Color selector — shows current color dot */}
        <button
          onClick={() => toggle('colors')}
          title={t('annot.color')}
          aria-label={t('annot.color')}
          aria-expanded={open === 'colors'}
          className={`${triggerCls} px-0.5 text-secondary ${open === 'colors' ? 'bg-accent-muted' : 'bg-transparent'}`}
        >
          <span
            className="h-5 w-5 rounded-full ring-1 ring-inset ring-default"
            // eslint-disable-next-line shadcn/no-inline-styles -- user-picked colour
            style={{ backgroundColor: activeColor }}
          />
          <span className={barLabelCls}>{t('annot.color')}</span>
        </button>

        <button
          onClick={onUndo}
          disabled={!canUndo}
          suppressHydrationWarning
          title={t('annot.undo')}
          aria-disabled={!canUndo}
          className={`${triggerCls} px-0.5 text-secondary ${!canUndo ? disabledCls : ''}`}
        >
          <svg data-mirror className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
          </svg>
          <span className={barLabelCls}>{t('annot.undo')}</span>
        </button>

        {/* In the open, not inside a menu; Undo brings the page back. */}
        <button
          onClick={() => { close(); onClear(); }}
          disabled={!canClear}
          title={t('annot.clearPage')}
          aria-label={t('annot.clearPage')}
          className={`${triggerCls} px-0.5 text-danger ${!canClear ? disabledCls : ''}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
          </svg>
          <span className={barLabelCls}>{t('annot.clear')}</span>
        </button>

        {/* Back to reading: the tab bar returns and a finger moves the page again. */}
        <button type="button" onClick={() => { close(); onDone(); }} className="btn btn-primary px-2">{t('annot.done')}</button>
      </div>
      </div>
    </div>
  );
}
