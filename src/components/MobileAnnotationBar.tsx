'use client';
import { useState } from 'react';
import { type Tool, ALL_TOOLS, TOOL_ICONS, PRESET_COLORS } from '@/lib/canvasTools';
import { useI18n } from '@/components/I18nProvider';
import type { MessageKey } from '@/lib/i18n/dictionaries';
import { mountedSheets, openSheet } from './MobileSheet';
import { ICON_PATHS } from './PanelCard';
import { RecallIcon } from './RecallCover';

interface Props {
  activeTool: Tool;
  activeColor: string;
  canUndo: boolean;
  canRedo: boolean;
  /** Canvas has something to clear. */
  canClear: boolean;
  saving: boolean;
  mode: 'move' | 'draw';
  onModeChange: (m: 'move' | 'draw') => void;
  onToolClick: (t: Tool) => void;
  onColorChange: (c: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onFullScreen?: () => void;
  /** Absent where there is nothing to test: a shared mushaf, the two opening pages. */
  onRecall?: () => void;
}

type Popover = 'tools' | 'colors' | 'more' | null;

const cardCls = 'absolute bottom-[calc(100%+8px)] z-2 rounded-xl border border-subtle bg-surface-main p-2 shadow-e3';

const triggerCls = 'flex h-13 flex-col items-center justify-center gap-0.5 rounded-md transition-colors duration-(--duration-fast) ease-out';
const disabledCls = 'pointer-events-none [&>svg]:opacity-40';
const labelCls = 'text-micro font-semibold leading-none';

export default function MobileAnnotationBar({
  activeTool, activeColor, canUndo, canRedo, canClear, saving,
  mode, onModeChange, onToolClick, onColorChange, onUndo, onRedo, onClear, onFullScreen, onRecall,
}: Props) {
  const { t } = useI18n();
  const toolLabel = (tool: Tool) => t(`tool.${tool}` as MessageKey);
  const colorLabel = (name: string) => t(`color.${name}` as MessageKey);
  const drawing = mode === 'draw';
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
      data-testid="mobile-annotation-bar"
      data-chrome="bottom"
      /* Docked flush on the tab bar, full width, so the two read as one bottom panel.
         iOS Safari bug: position:fixed + backdrop-filter on the SAME
         element drops the fixed behaviour on scroll — keep this fixed layer plain; any
         surface/blur lives on the inner wrapper. */
      className="fixed inset-x-0 bottom-[calc(0px+var(--tab-bar-h,env(safe-area-inset-bottom,0px)))] z-45 lg:hidden"
    >
      {/* Opaque surface: translucent glass let page content (e.g. the Sets card) read through the controls. */}
      <div className="relative border-t border-subtle bg-surface-main">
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
          className="fixed inset-0 z-1 bg-transparent"
        />
      )}

      {/* Tool grid popover */}
      {open === 'tools' && (
        <div role="menu" data-tool-picker aria-label={t('annot.tools')} className={`${cardCls} left-2 right-2 flex`}>
          {ALL_TOOLS.map((t, i) => [i === 3 && notesItem, (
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

      {/* Overflow menu popover */}
      {open === 'more' && (
        <div role="menu" aria-label={t('annot.moreActions')} className={`${cardCls} right-2 min-w-56`}>
          {mountedSheets.has('share-card') && (
            <button
              data-testid="share-card-button"
              onClick={() => { close(); openSheet('share-card'); }}
              className="btn btn-ghost w-full justify-start gap-2.5 rounded-md text-primary"
            >
              <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
                <path d={ICON_PATHS.share} />
              </svg>
              <span className="text-body font-semibold">{t('share.shareButton')}</span>
            </button>
          )}
          {onRecall && (
            <button onClick={() => { close(); onModeChange('move'); onRecall(); }} className="btn btn-ghost w-full justify-start gap-2.5 rounded-md text-primary [&>svg]:text-green-600">
              <RecallIcon />
              <span className="text-body font-semibold">{t('recall.title')}</span>
            </button>
          )}
          {/* Leaves draw mode: while drawing, a tap marks the page instead of bringing the bars back. */}
          <button
            onClick={() => { close(); onModeChange('move'); onFullScreen?.(); }}
            className="btn btn-ghost w-full justify-start gap-2.5 rounded-md text-primary"
          >
            <svg className="w-5 h-5 text-green-600" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
              <path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3" />
            </svg>
            <span className="text-body font-semibold">{t('reader.fullScreen')}</span>
          </button>
          {canClear && (
          <button
            onClick={() => { onClear(); close(); }}
            title={t('annot.clearAll')}
            aria-label={t('annot.clearAll')}
            className={`btn btn-danger-ghost w-full justify-start gap-2.5 rounded-md`}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
            <span className="text-body font-semibold">{t('annot.clearPage')}</span>
          </button>
          )}
        </div>
      )}

      {/* The bar row — five evenly-spaced controls, always fits (no horizontal scroll). */}
      <div data-testid="mobile-annotation-row" className="relative z-2 flex items-center justify-around gap-1 px-2 py-1.25">
        {/* Move / Draw toggle — default Move lets a finger scroll the page; tap to draw. */}
        <button
          onClick={() => onModeChange(drawing ? 'move' : 'draw')}
          title={drawing ? t('annot.drawingTapScroll') : t('annot.scrollingTapDraw')}
          aria-label={drawing ? t('annot.drawingModeAria') : t('annot.scrollModeAria')}
          aria-pressed={drawing}
          className={`${triggerCls} px-3 text-small font-bold [&>svg]:h-5 [&>svg]:w-5 ${drawing ? 'bg-green-600 text-accent-contrast' : 'bg-transparent text-secondary'}`}
        >
          {drawing ? (
            // pencil
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M12 20h9" />
              <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
            </svg>
          ) : (
            // hand / move
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M18 11V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2M14 10V4a2 2 0 0 0-2-2 2 2 0 0 0-2 2v2" />
              <path d="M10 10.5V6a2 2 0 0 0-2-2 2 2 0 0 0-2 2v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
            </svg>
          )}
          <span className={labelCls}>{drawing ? t('annot.draw') : t('annot.move')}</span>
        </button>

        {/* Tool selector — shows active tool + chevron */}
        <button
          onClick={() => toggle('tools')}
          title={t('annot.tools')}
          aria-label={t('annot.tools')}
          aria-expanded={open === 'tools'}
          className={`${triggerCls} min-w-13 px-1 ${drawing || open === 'tools' ? 'text-green-600' : 'text-secondary'} [&>svg]:h-5 [&>svg]:w-5 ${open === 'tools' ? 'bg-accent-muted' : 'bg-transparent'}`}
        >
          {TOOL_ICONS[activeTool]}
          <span className={labelCls}>{toolLabel(activeTool)}</span>
        </button>

        {/* Color selector — shows current color dot */}
        <button
          onClick={() => toggle('colors')}
          title={t('annot.color')}
          aria-label={t('annot.color')}
          aria-expanded={open === 'colors'}
          className={`${triggerCls} min-w-12 px-1 text-secondary ${open === 'colors' ? 'bg-accent-muted' : 'bg-transparent'}`}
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
          className={`${triggerCls} min-w-12 px-1 text-secondary ${!canUndo ? disabledCls : ''}`}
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
          className={`${triggerCls} min-w-12 px-1 text-secondary ${!canRedo ? disabledCls : ''}`}
        >
          <svg data-mirror className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M21 10h-10a8 8 0 00-8 8v2M21 10l-6 6m6-6l-6-6" />
          </svg>
          <span className={labelCls}>{t('annot.redo')}</span>
        </button>

        <button
          onClick={() => toggle('more')}
          title={t('annot.more')}
          aria-label={t('annot.moreActions')}
          aria-expanded={open === 'more'}
          className={`${triggerCls} min-w-12 px-1 text-secondary ${open === 'more' ? 'bg-accent-muted' : 'bg-transparent'}`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.4} d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
          <span className={labelCls}>{t('annot.more')}</span>
        </button>
      </div>
      </div>
    </div>
  );
}
