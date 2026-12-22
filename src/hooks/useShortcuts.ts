import { useEffect, useRef } from 'react';

/**
 * Keyboard shortcuts for the whole window. Keyed by physical key (`KeyP`, `ArrowLeft`), with
 * `mod+` / `mod+shift+` for Ctrl or ⌘, so they work on an Arabic layout too. Typing, open
 * dialogs and other modifier combinations are left alone.
 */
export function useShortcuts(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  useEffect(() => { latest.current = keys; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.altKey || e.defaultPrevented || el.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      const mod = e.ctrlKey || e.metaKey;
      const run = latest.current[`${mod ? 'mod+' : ''}${e.shiftKey ? 'shift+' : ''}${e.code}`];
      // Closed phone drawers stay in the page, hidden.
      if (!run || [...document.querySelectorAll('[role="dialog"]')].some((d) => d.checkVisibility())) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
