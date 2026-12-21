'use client';

/**
 * WirdForm — create a wird (M7, contract §K). A modal over /wird, matching the
 * shipped LegendModal dialog pattern (overlay + Escape + click-out close).
 *
 * Captures name, scope (via ScopePicker) and rate, and states the projected
 * finish before saving (K1). Rate is a page count + a period of 1/7/14/30 days;
 * the daily portion is derived through C2 (wirdRate.portionSizes), never
 * floor(pages/days) (K7). An end page before the start is rejected with a fix
 * message (K8); an empty name and a 'memorized' wird with no ranges are rejected
 * by the service (D10/F2) and surfaced here. A legal but slow rate saves, and
 * the same projected-finish line states how long the pass takes (K9).
 */

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { NumberStepper } from '@/components/ui';
import { createWird, updateWird } from '@/lib/services/wird';
import { dailyRate, portionSizes, projectedFinishDays } from '@/lib/wirdRate';
import { TOTAL_PAGES, getAyahsOnPage, getSurahName } from '@/lib/quran';
import { fmtDate } from '@/lib/i18n/dates';
import { surahPages } from '@/lib/wirdRead';
import { ScopePicker, type Preset, type ScopeValue } from './ScopePicker';

const PERIODS = [1, 7, 14, 30] as const;

/** An existing wird to edit; omit to create. */
export interface WirdEdit {
  id: string;
  name: string;
  scope_source: ScopeValue['scope_source'];
  page_start: number;
  page_end: number;
  surahs?: number[] | null;
  pages_per_period: number;
  period_days: number;
}

export default function WirdForm({
  open,
  onClose,
  onCreated,
  onSubmitStart,
  onFailed,
  canUseMemorized,
  memorizedPages,
  wird,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
  /** Fired the instant the dialog hides (write in flight) so the parent can show
      a loading placeholder for the gap until the refreshed card arrives. */
  onSubmitStart?: () => void;
  /** Fired when the write fails and the dialog re-appears, to clear that placeholder. */
  onFailed?: () => void;
  canUseMemorized: boolean;
  /** Caller's memorized pages, ascending and unique (gap-skipping), for the
      memorized start bounds and projection. Empty if none. */
  memorizedPages: number[];
  wird?: WirdEdit;
}) {
  const { t, locale, fmtNum } = useI18n();
  const editing = wird != null;

  const [name, setName] = useState(wird?.name ?? '');
  const [openedAt] = useState(() => Date.now());
  const [preset, setPreset] = useState<Preset>(
    wird ? (wird.scope_source === 'pages' ? '' : wird.scope_source) : 'whole',
  );
  const [scope, setScope] = useState<ScopeValue>(
    wird
      ? { scope_source: wird.scope_source, page_start: wird.page_start, page_end: wird.page_end, surahs: wird.surahs ?? undefined }
      : { scope_source: 'pages', page_start: 1, page_end: TOTAL_PAGES },
  );
  const [pagesPerPeriod, setPagesPerPeriod] = useState(wird?.pages_per_period ?? 1);
  const [periodDays, setPeriodDays] = useState<number>(wird?.period_days ?? 1);
  // Create-only: begin the first pass midway (already partway through). Null = scope start.
  const [startPage, setStartPage] = useState<number | null>(null);
  const [startOpen, setStartOpen] = useState(false);
  // Optimistic: on submit the dialog hides instantly (feels instant, no spinner)
  // but the component stays mounted, so if the write fails it re-appears with
  // every field intact and an error. onCreated (parent) closes + refreshes.
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  // Optimistic hide: dialog is gone the instant Create is tapped. Still mounted,
  // so a failed write flips this back and restores the form with its values.
  if (pending) return null;

  const rate = dailyRate(pagesPerPeriod, periodDays);
  // C2 portion sizes across the period — the display never uses floor(pages/days).
  const sizes = portionSizes(periodDays, rate);
  const minSize = Math.min(...sizes);
  const maxSize = Math.max(...sizes);
  const dailyLabel =
    minSize === maxSize
      ? t(minSize === 1 ? 'wird.dailyPortionOne' : 'wird.dailyPortion', { n: minSize })
      : t('wird.dailyPortionRange', { min: minSize, max: maxSize });

  // Pages in one pass. For 'memorized' and 'surahs' the range is server-derived
  // and gappy, so use their page lists for the start bounds and projection.
  const gappy =
    scope.scope_source === 'memorized' ? memorizedPages
      : scope.scope_source === 'surahs' ? surahPages(scope.surahs ?? [])
        : null;
  const endBeforeStart = scope.scope_source === 'pages' && scope.page_end < scope.page_start;
  const noSurahs = scope.scope_source === 'surahs' && gappy?.length === 0;
  const lo = gappy ? gappy[0] : scope.page_start;
  const hi = gappy ? gappy[gappy.length - 1] : scope.page_end;
  const showStart = !editing && !endBeforeStart && (!gappy || gappy.length > 0);
  // Clamped at render so a scope change never leaves the start outside it.
  // Gappy scopes: the stepper only offers their pages (gaps skipped).
  const firstPage = showStart ? Math.min(Math.max(startPage ?? lo, lo), hi) : lo;
  // What the start page holds, e.g. "Al-Baqara 6–16" or "Al-Ikhlas 1–4 · Al-Falaq 1–5".
  const onPage = showStart ? getAyahsOnPage(firstPage) : [];
  const pageContent = [...new Set(onPage.map((a) => a.surah))]
    .map((s) => {
      const ayahs = onPage.filter((a) => a.surah === s).map((a) => a.ayah);
      const [a, b] = [ayahs[0], ayahs[ayahs.length - 1]];
      return `${getSurahName(s, locale)} ${a === b ? a : `${a}–${b}`}`;
    })
    .join(' · ');
  const passPages = gappy
    ? gappy.filter((p) => p >= firstPage).length
    : scope.page_end - firstPage + 1;

  const finishDays = passPages > 0 ? projectedFinishDays(passPages, rate) : 0;
  const finishDate = fmtDate(new Date(openedAt + finishDays * 86_400_000).toISOString(), locale);
  const projectionLabel =
    finishDays > 0 ? t('wird.projectedFinish', { days: finishDays, date: finishDate }) : '';

  const submit = () => {
    if (name.trim() === '') { setError(t('wird.errorName')); return; }
    if (endBeforeStart) { setError(t('wird.errorEndBeforeStart')); return; }
    if (noSurahs) { setError(t('wird.errorNoSurahs')); return; }
    setError('');
    setPending(true); // dialog vanishes now; write runs in the background
    onSubmitStart?.(); // parent shows a loading placeholder for the gap
    const payload = {
      name,
      scope_source: scope.scope_source,
      page_start: scope.scope_source === 'pages' ? scope.page_start : undefined,
      page_end: scope.scope_source === 'pages' ? scope.page_end : undefined,
      surahs: scope.scope_source === 'surahs' ? scope.surahs : undefined,
      start_page: showStart ? firstPage : undefined,
      pages_per_period: pagesPerPeriod,
      period_days: periodDays,
    };
    (editing ? updateWird(wird.id, payload) : createWird(payload))
      .then(() => onCreated()) // parent closes + refreshes → the card appears
      .catch(() => {
        // Service rejects empty name / no-ranges memorized (D10) server-side too.
        // Un-hide with the form intact so nothing typed is lost.
        setPending(false);
        onFailed?.();
        setError(t(editing ? 'wird.updateFailed' : 'wird.createFailed'));
      });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t(editing ? 'wird.editWird' : 'wird.newWird')}
      dir={locale === 'ar' ? 'rtl' : 'ltr'}
      onClick={onClose}
      className="fixed inset-0 z-(--z-overlay) bg-overlay flex items-end lg:items-center justify-center lg:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-surface-main rounded-t-xl lg:rounded-xl shadow-e3 w-full max-lg:animate-sheet-up max-w-120 max-h-[92dvh] flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between pt-5 max-lg:pt-3 px-6 max-lg:px-4 pb-3 shrink-0">
          <h2 className="text-heading-m font-bold text-primary m-0">
            {t(editing ? 'wird.editWird' : 'wird.newWird')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('wird.cancel')}
            className="btn btn-ghost btn-icon btn-sm max-lg:-me-2"
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="thin-scroll overflow-y-auto overscroll-contain px-6 max-lg:px-4 pb-6 flex flex-col gap-5">
          {/* Name */}
          <label className="flex flex-col gap-1 text-xs font-semibold text-secondary">
            {t('wird.formName')}
            <input
              className="input font-normal"
              value={name}
              placeholder={t('wird.formNamePlaceholder')}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          {/* Scope (K2–K6) */}
          <ScopePicker
            preset={preset}
            setPreset={setPreset}
            value={scope}
            setValue={setScope}
            canUseMemorized={canUseMemorized}
          />

          {showStart && !startOpen && startPage === null && (
            <button type="button" className="self-start min-h-11 p-0 bg-transparent border-0 cursor-pointer text-small font-semibold text-accent" onClick={() => setStartOpen(true)}>{t('wird.startPartway')}</button>
          )}
          {showStart && (startOpen || startPage !== null) && (
            <div className="flex flex-col items-start max-lg:items-stretch gap-1">
              <NumberStepper
                label={t('wird.startFrom')}
                value={firstPage}
                min={lo}
                max={hi}
                values={gappy ?? undefined}
                onChange={setStartPage}
              />
              <span data-testid="start-page-content" className="text-sm font-semibold text-primary">
                {pageContent}
              </span>
              <span className="text-xs text-muted max-lg:hidden">{t('wird.startFromHint')}</span>
            </div>
          )}

          {/* Rate (K7) */}
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold text-secondary">
              {t('wird.formRate')}
            </span>
            <div className="flex flex-wrap items-end gap-3 max-lg:grid max-lg:grid-cols-2">
              <NumberStepper
                label={t('wird.ratePages')}
                value={pagesPerPeriod}
                // At least one whole page per day (min = the period's day count):
                // a lower rate would size some days at 0 pages and split the
                // portion across empty Done taps.
                min={periodDays}
                max={TOTAL_PAGES}
                onChange={setPagesPerPeriod}
              />
              <label className="flex flex-col gap-1 text-xs text-secondary">
                {t('wird.ratePeriod')}
                <select
                  className="input h-10 w-auto max-lg:h-11 max-lg:w-full"
                  value={periodDays}
                  onChange={(e) => {
                    const d = Number(e.target.value);
                    setPeriodDays(d);
                    // keep rate ≥ 1 page/day (never a 0-page portion)
                    if (pagesPerPeriod < d) setPagesPerPeriod(d);
                  }}
                >
                  {PERIODS.map((p) => (
                    <option key={p} value={p}>{t(`wird.period${p}`)}</option>
                  ))}
                </select>
              </label>
            </div>
            {periodDays > 1 && <p className="text-sm font-semibold text-primary">{dailyLabel}</p>}
          </div>

          {/* Projected finish + slow-rate consequence (K1/K9) */}
          {projectionLabel && (
            <p className="text-sm text-secondary leading-normal">
              {projectionLabel}
            </p>
          )}

          {endBeforeStart && (
            <p className="text-sm text-danger leading-normal" role="alert">{t('wird.errorEndBeforeStart')}</p>
          )}
          {error && (
            <p className="text-sm text-danger leading-normal" role="alert">
              {error}
            </p>
          )}

        </div>
        {/* Outside the scrolling fields, so saving never needs a scroll. */}
        <div className="flex-none flex flex-wrap items-center justify-end gap-2 px-6 max-lg:px-4 py-4 max-lg:pt-3 border-t border-subtle pb-[calc(16px+env(safe-area-inset-bottom,0px))]">
          <button type="button" onClick={onClose} className="btn btn-ghost btn-lg max-lg:hidden">
            {t('wird.cancel')}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={endBeforeStart}
            className="btn btn-primary btn-lg max-lg:flex-1 max-lg:min-h-13"
          >
            {t(editing ? 'wird.saveChanges' : 'wird.create')}
          </button>
        </div>
      </div>
    </div>
  );
}
