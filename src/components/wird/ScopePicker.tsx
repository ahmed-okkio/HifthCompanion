'use client';

/**
 * ScopePicker — the scope half of the wird form (K2–K6).
 *
 * A SegmentedControl of four presets (whole mushaf / juz range / sūras /
 * what I've memorized). 'whole' and 'juz' FILL page_start/page_end (K2); the two
 * page NumberSteppers below stay editable, and editing either clears the active
 * preset (K3). 'memorized' hides the page steppers, sets scope_source
 * 'memorized' and shows the D8/K5 note. 'surahs' picks any set of sūras (read in
 * mushaf order, skipping the pages between them) and hides the steppers too; the
 * service derives the page envelope. The rest are 'pages' (K6).
 */

import { useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { SegmentedControl, NumberStepper } from '@/components/ui';
import { SurahCombobox, Icon } from '@/components/tracker/ui';
import { juzPageBounds, getSurahName, TOTAL_JUZ, TOTAL_SURAHS, TOTAL_PAGES } from '@/lib/quran';
import type { WirdScopeSource } from '@/types';

export type Preset = 'whole' | 'juz' | 'surahs' | 'memorized' | '';

export interface ScopeValue {
  scope_source: WirdScopeSource;
  page_start: number;
  page_end: number;
  /** 'surahs' scope only, ascending. */
  surahs?: number[];
}

export function ScopePicker({
  preset,
  setPreset,
  value,
  setValue,
  canUseMemorized,
}: {
  preset: Preset;
  setPreset: (p: Preset) => void;
  value: ScopeValue;
  setValue: (v: ScopeValue) => void;
  canUseMemorized: boolean;
}) {
  const { t, locale, fmtNum } = useI18n();
  // Juz-range picker state; only meaningful while preset === 'juz'.
  const [juzFrom, setJuzFrom] = useState(1);
  const [juzTo, setJuzTo] = useState(1);
  // Kept across preset switches so flipping away and back restores the picks.
  const [surahs, setSurahs] = useState<number[]>(value.surahs ?? []);

  const pickPreset = (key: string) => {
    const p = key as Preset;
    if (p === 'whole') {
      setPreset(p);
      setValue({ scope_source: 'pages', page_start: 1, page_end: TOTAL_PAGES });
    } else if (p === 'juz') {
      setPreset(p);
      fillJuz(juzFrom, juzTo);
    } else if (p === 'surahs') {
      setPreset(p);
      fillSurahs(surahs);
    } else if (p === 'memorized') {
      if (!canUseMemorized) return;
      setPreset(p);
      // Bounds are derived server-side from user_hifth (D7); the stored values
      // are ignored for 'memorized', so leave the page fields as-is.
      setValue({ ...value, scope_source: 'memorized' });
    }
  };

  const fillJuz = (from: number, to: number) => {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    setValue({
      scope_source: 'pages',
      page_start: juzPageBounds(lo)[0],
      page_end: juzPageBounds(hi)[1],
    });
  };

  // Page bounds are derived server-side from the surahs; leave them as-is here.
  const fillSurahs = (list: number[]) => {
    setSurahs(list);
    setValue({ ...value, scope_source: 'surahs', surahs: list });
  };

  // K3: hand-editing either page number drops the preset (now a custom range).
  const editStart = (page_start: number) => {
    setPreset('');
    setValue({ scope_source: 'pages', page_start, page_end: value.page_end });
  };
  const editEnd = (page_end: number) => {
    setPreset('');
    setValue({ scope_source: 'pages', page_start: value.page_start, page_end });
  };

  const presets = [
    { key: 'whole', label: t('wird.presetWhole') },
    { key: 'juz', label: t('wird.presetJuz') },
    { key: 'surahs', label: t('wird.presetSurahs') },
    { key: 'memorized', label: t('wird.presetMemorized') },
  ];

  return (
    <div className="flex flex-col gap-3">
      <span className="text-xs font-semibold text-secondary">
        {t('wird.formScope')}
      </span>
      <div className="hidden lg:block"><SegmentedControl options={presets} value={preset} onChange={pickPreset} /></div>
      {/* Four labels don't fit one phone row, so they sit two by two. */}
      <div className="lg:hidden grid grid-cols-2 gap-2">
        {presets.map((p) => (
          <button key={p.key} type="button" aria-pressed={preset === p.key} disabled={p.key === 'memorized' && !canUseMemorized}
                  onClick={() => pickPreset(p.key)} className={`btn btn-lg px-2 whitespace-normal leading-tight ${preset === p.key ? 'btn-primary' : 'btn-outline'}`}>
            {p.label}
          </button>
        ))}
      </div>

      {preset === 'juz' && (
        <div className="flex flex-wrap items-end gap-2 max-lg:grid max-lg:grid-cols-2">
          <NumberStepper
            label={t('wird.juzFrom')}
            value={juzFrom}
            min={1}
            max={TOTAL_JUZ}
            onChange={(v) => { setJuzFrom(v); fillJuz(v, juzTo); }}
          />
          <NumberStepper
            label={t('wird.juzTo')}
            value={juzTo}
            min={1}
            max={TOTAL_JUZ}
            onChange={(v) => { setJuzTo(v); fillJuz(juzFrom, v); }}
          />
        </div>
      )}

      {preset === 'surahs' && (
        <div className="flex flex-col gap-2">
          {surahs.length > 0 && (
            <ul className="list-none m-0 p-0 flex flex-wrap gap-2" aria-label={t('wird.presetSurahs')}>
              {surahs.map((s) => (
                <li key={s} className="flex items-center gap-1 ps-3 rounded-full bg-accent-muted text-sm text-primary">
                  {fmtNum(s)}. {getSurahName(s, locale)}
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon btn-sm"
                    aria-label={t('wird.removeSurah', { name: getSurahName(s, locale) })}
                    onClick={() => fillSurahs(surahs.filter((x) => x !== s))}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <SurahCombobox
            value={0}
            onChange={(s) => { if (s) fillSurahs([...surahs, s].sort((a, b) => a - b)); }}
            surahs={Array.from({ length: TOTAL_SURAHS }, (_, i) => i + 1).filter((s) => !surahs.includes(s))}
            locale={locale}
            placeholder={t('wird.addSurah')}
          />
        </div>
      )}

      {preset === 'memorized' && (
        <p className="text-sm text-secondary leading-normal">
          {t('wird.memorizedNote')}
        </p>
      )}

      {preset !== 'memorized' && preset !== 'surahs' && (
        <div className="flex flex-wrap items-end gap-2 max-lg:grid max-lg:grid-cols-2">
          <NumberStepper
            label={t('wird.pageStart')}
            value={value.page_start}
            min={1}
            max={TOTAL_PAGES}
            onChange={editStart}
          />
          <NumberStepper
            label={t('wird.pageEnd')}
            value={value.page_end}
            min={1}
            max={TOTAL_PAGES}
            onChange={editEnd}
          />
        </div>
      )}

      {!canUseMemorized && preset !== 'memorized' && (
        <p className="text-xs text-muted">
          {t('wird.memorizedUnavailable')}
        </p>
      )}
    </div>
  );
}
