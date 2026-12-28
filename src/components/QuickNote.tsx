'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { fabric } from 'fabric';
import { useI18n } from '@/components/I18nProvider';
import { useIsMobile } from '@/hooks/useIsMobile';
import { ICON_PATHS } from '@/components/PanelCard';
import { Icon } from '@/components/tracker/ui';
import type { NoteAdd } from '@/components/NotesPanel';

interface Props {
  fabricRef: React.RefObject<fabric.Canvas | null>;
  setId: string;
  pageNum: number;
  canvasReady: boolean;
}

interface Draft {
  id: string;
  text: string;
  failed: boolean;
  /** Phone: false while it is only the "Add note" chip. */
  open: boolean;
  /** The mark on screen: its horizontal middle and its edges. */
  x: number;
  top: number;
  bottom: number;
  /** Top of the page: above it sit the toolbar and header. */
  pageTop: number;
}

const WIDTH = 280;
const HEIGHT = 44;
const GAP = 8;
const CHIP_MS = 8000;

/** The screen left over once a phone keyboard is up. */
const subscribeViewport = (cb: () => void) => {
  window.visualViewport?.addEventListener('resize', cb);
  return () => window.visualViewport?.removeEventListener('resize', cb);
};

/** Above the mark, so the lines still to be marked stay clear; below when there is no room. */
function place(d: Draft, width: number, screenHeight: number) {
  const above = d.top - HEIGHT - GAP;
  const top = above >= Math.max(GAP, d.pageTop) ? above : d.bottom + GAP;
  return {
    left: Math.max(GAP, Math.min(d.x - width / 2, window.innerWidth - width - GAP)),
    top: Math.max(GAP, Math.min(top, screenHeight - HEIGHT - GAP)),
  };
}

/**
 * Optional comment on the mark just made, in a popover against that mark. Desktop: focused, so
 * typing is enough. Phone: a chip, so the keyboard only opens when asked. Nothing typed,
 * nothing saved.
 */
export default function QuickNote({ fabricRef, setId, pageNum, canvasReady }: Props) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const [draft, setDraft] = useState<Draft | null>(null);
  const screenHeight = useSyncExternalStore(subscribeViewport, () => window.visualViewport?.height ?? window.innerHeight, () => 0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  // The draft not yet sent. Cleared on send, so Enter followed by blur cannot save twice.
  const pending = useRef<Draft | null>(null);

  const close = () => { pending.current = null; setDraft(null); };

  const send = () => {
    const d = pending.current;
    const body = inputRef.current?.value.trim();
    close();
    if (!d || !body) return;
    const retry = () => {
      const next = { ...d, text: body, failed: true, open: true };
      pending.current = next;
      setDraft(next);
    };
    const detail: NoteAdd = { setId, pageNum, body, fabricObjectId: d.id, onFail: retry };
    window.dispatchEvent(new CustomEvent('hifth:note-add', { detail }));
    if (!detail.handled) retry();
  };
  const sendRef = useRef(send);
  useEffect(() => { sendRef.current = send; });

  useEffect(() => {
    const canvas = fabricRef.current;
    if (!canvas || !canvasReady || !setId) return;
    const onMark = (e: fabric.IEvent) => {
      const mark = ((e as fabric.IEvent & { path?: fabric.Object }).path ?? e.target) as (fabric.Object & { id?: string }) | undefined;
      const el = (canvas as unknown as { upperCanvasEl?: HTMLElement }).upperCanvasEl;
      if (!mark?.id || !el) return;
      sendRef.current();
      const page = el.getBoundingClientRect();
      const box = mark.getBoundingRect();
      const scale = page.width / canvas.getWidth();
      const next = {
        id: mark.id, text: '', failed: false, open: false,
        x: page.left + (box.left + box.width / 2) * scale,
        top: page.top + box.top * scale,
        bottom: page.top + (box.top + box.height) * scale,
        pageTop: page.top,
      };
      pending.current = next;
      setDraft(next);
    };
    // Fabric does not move focus, so a new stroke has to send the typed note itself.
    const onDown = () => sendRef.current();
    // Undo or erase took the mark away: nothing left to comment on.
    const onRemoved = (e: fabric.IEvent) => {
      if ((e.target as (fabric.Object & { id?: string }) | undefined)?.id === pending.current?.id) close();
    };
    canvas.on('object:removed', onRemoved);
    canvas.on('mouse:down', onDown);
    canvas.on('path:created', onMark);
    canvas.on('mark:created', onMark);
    return () => {
      sendRef.current(); // leaving the page keeps what was typed
      canvas.off('object:removed', onRemoved);
      canvas.off('mouse:down', onDown);
      canvas.off('path:created', onMark);
      canvas.off('mark:created', onMark);
    };
  }, [fabricRef, canvasReady, setId, pageNum]);

  const chip = isMobile && !!draft && !draft.open;
  useEffect(() => {
    if (!chip) return;
    const timer = setTimeout(close, CHIP_MS);
    return () => clearTimeout(timer);
  }, [chip, draft]);

  if (!draft || typeof document === 'undefined') return null;

  const pill = 'fixed z-61 flex items-center rounded-full border border-subtle bg-surface-main shadow-e3 animate-fade-in-scale';
  const icon = (
    <svg className="size-4 shrink-0 text-green-600" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
      <path d={ICON_PATHS.note} />
    </svg>
  );

  if (chip) {
    return createPortal(
      <button
        type="button"
        data-testid="quick-note-chip"
        className={`${pill} h-11 gap-2 px-4 text-small font-semibold text-primary`}
        // eslint-disable-next-line shadcn/no-inline-styles -- placed against the mark
        style={place(draft, 160, screenHeight)}
        onClick={() => setDraft({ ...draft, open: true })}
      >
        {icon}
        {t('notes.addNote')}
      </button>,
      document.body,
    );
  }

  const width = Math.min(WIDTH, window.innerWidth - GAP * 2);
  return createPortal(
    <form
      data-testid="quick-note"
      className={`${pill} h-11 gap-2 ps-4 pe-1.5 focus-within:border-green-600`}
      // eslint-disable-next-line shadcn/no-inline-styles -- placed against the mark
      style={{ ...place(draft, width, screenHeight), width }}
      onSubmit={e => { e.preventDefault(); send(); }}
    >
      {icon}
      <input
        key={draft.id}
        ref={inputRef}
        autoFocus
        dir="auto"
        enterKeyHint="send"
        defaultValue={draft.text}
        aria-label={t('notes.addNote')}
        placeholder={t('notes.placeholder')}
        // 16px on phones, or iOS zooms the page on focus.
        className="min-w-0 flex-1 bg-transparent text-body text-primary outline-none lg:text-small"
        onBlur={send}
        onKeyDown={e => {
          if (e.key === 'Escape') { e.preventDefault(); close(); return; }
          // Nothing typed yet: page turns and undo still work.
          if (!e.currentTarget.value && (e.ctrlKey || e.metaKey || e.key.startsWith('Arrow'))) {
            e.preventDefault();
            close();
            window.dispatchEvent(new KeyboardEvent('keydown', e.nativeEvent));
          }
        }}
      />
      <button
        type="submit"
        aria-label={t('notes.addNote')}
        // Keep focus in the input, or its blur sends first.
        onPointerDown={e => e.preventDefault()}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-contrast"
      >
        <svg className="size-4" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={t('common.close')}
        // As above: a blur here would save what was meant to be dropped.
        onPointerDown={e => e.preventDefault()}
        onClick={close}
        className="flex size-8 shrink-0 items-center justify-center rounded-full text-secondary hover:text-primary"
      >
        <Icon name="x" size={16} />
      </button>
      {draft.failed && <p role="alert" className="absolute inset-x-0 top-full mt-1 rounded-md bg-surface-main px-3 py-1 text-caption text-danger shadow-e2">{t('notes.saveFailed')}</p>}
    </form>,
    document.body,
  );
}
