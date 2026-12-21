'use client';
import { usePathname } from '@/lib/i18n/usePathname';
import { spreadOf } from '@/lib/quran';
import { useGoToPage } from '@/hooks/useGoToPage';
import { useI18n } from '@/components/I18nProvider';

/** localStorage key holding the persisted spread/single preference ('1' = spread). */
export const SPREAD_MODE_KEY = 'reader-spread-mode';

/** Double page is the default wherever two pages fit (>= lg); only an explicit '0' opts out. */
export const prefersSpread = () =>
  localStorage.getItem(SPREAD_MODE_KEY) !== '0' && window.matchMedia('(min-width: 1024px)').matches;

/**
 * M5 — desktop spread/single mode toggle (C1–C4, E2). Renders with the zoom control (ViewControls).
 * Writes the preference to localStorage and client-navigates N↔N-M with the existing pairing
 * helpers. Desktop-only (`hidden lg:flex`) and /reader-only (share routes never go spread).
 */
export default function SpreadToggle({ page, active, basePath }: { page: number; active: boolean; basePath?: string }) {
  const { t } = useI18n();
  const pathname = usePathname();
  const base = basePath ?? '/reader';
  const { goToPage } = useGoToPage({ basePath: base });
  if (!pathname.startsWith(`${base}/`)) return null; // not on this route

  const toggle = () => {
    localStorage.setItem(SPREAD_MODE_KEY, active ? '0' : '1');
    // C2: leaving spread lands on the lower page of the pair.
    void goToPage(active ? spreadOf(page)[0] : page, !active);
  };

  return (
    <button
      type="button"
      data-testid="spread-toggle"
      aria-pressed={active}
      onClick={toggle}
      className="hidden lg:flex flex-1 flex-col items-center justify-center gap-1 py-3 px-1 rounded-md border-0 bg-transparent cursor-pointer select-none text-center text-meta leading-tight text-secondary hover:bg-accent-muted hover:text-green-600"
    >
      <svg width="20" height="20" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
        <rect x="3" y="4" width="8" height="16" rx="1" strokeWidth={2} />
        <rect x="13" y="4" width="8" height="16" rx="1" strokeWidth={2} />
      </svg>
      {active ? t('reader.singlePage') : t('reader.doublePage')}
    </button>
  );
}
