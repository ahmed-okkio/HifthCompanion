'use client';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

const OPEN = 'mobile-sheet:open';
/** Sheets mounted on this page: the reader toolbar offers only the ones that exist. */
export const mountedSheets = new Set<string>();
export const openSheet = (testid: string) => window.dispatchEvent(new CustomEvent(OPEN, { detail: testid }));
const CHANGED = 'mobile-sheet:changed';
const onSheetsChanged = (cb: () => void) => { window.addEventListener(CHANGED, cb); return () => window.removeEventListener(CHANGED, cb); };
/** Re-renders when a sheet mounts or unmounts (the toolbar may render before the sheet does). */
export const useHasSheet = (testid: string) => useSyncExternalStore(onSheetsChanged, () => mountedSheets.has(testid), () => false);

/**
 * Mobile: `children` in a bottom sheet, opened with openSheet(testid) from the reader
 * toolbar. Desktop (lg): the sheet box is `display:contents`, so `children` render inline
 * as before. Children mount once either way, keeping their state.
 */
export default function MobileSheet({ testid, children }: {
  testid: string;
  icon?: ReactNode;
  label?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    mountedSheets.add(testid);
    window.dispatchEvent(new Event(CHANGED));
    const onOpen = (e: Event) => { if ((e as CustomEvent<string>).detail === testid) setOpen(true); };
    window.addEventListener(OPEN, onOpen);
    return () => { mountedSheets.delete(testid); window.removeEventListener(OPEN, onOpen); window.dispatchEvent(new Event(CHANGED)); };
  }, [testid]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      {open && (
        <div onClick={() => setOpen(false)} aria-hidden className="lg:hidden fixed inset-0 z-(--z-sticky) bg-overlay" />
      )}
      <div
        data-testid={`${testid}-sheet`}
        className={`fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto p-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] bg-surface-main rounded-t-xl shadow-e3 transition-[translate,visibility] duration-300 ease-sheet ${open ? 'translate-y-0' : 'translate-y-full invisible'} lg:contents lg:visible`}
      >
        <div className="lg:hidden flex justify-center pb-2">
          <div className="w-9 h-1 rounded-full bg-neutral-300" />
        </div>
        {children}
      </div>
    </>
  );
}
