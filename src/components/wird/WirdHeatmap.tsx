'use client';

/**
 * WirdHeatmap — a GitHub-style consistency grid for one wird: 7 day-rows
 * (Mon–Sun, labelled on alternate rows) × N week-columns, a cell filled when
 * that wird was completed on that date. Cells are flex/aspect-ratio squares so
 * the whole grid scales to the container width — mobile-friendly, no scroll.
 */

import { useI18n } from '@/components/I18nProvider';

const DAY_MS = 86_400_000;
const localISO = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export default function WirdHeatmap({ doneDates, weeks = 16, grid = true }: { doneDates: string[]; weeks?: number; grid?: boolean }) {
  const { locale, t } = useI18n();
  const done = new Set(doneDates);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayIso = localISO(today);
  // Monday-of-this-week, then go back so the grid ends on the current week.
  const dow = (today.getDay() + 6) % 7; // 0 = Mon … 6 = Sun
  const thisMonday = new Date(today.getTime() - dow * DAY_MS);
  const start = new Date(thisMonday.getTime() - (weeks - 1) * 7 * DAY_MS);

  // Narrow weekday letters from Intl (locale-aware), one per row.
  const nf = new Intl.DateTimeFormat(locale === 'ar' ? 'ar' : 'en', { weekday: 'narrow' });
  const dayLabel = (row: number) => nf.format(new Date(thisMonday.getTime() + row * DAY_MS));

  // Row-major fill: [label, cell×weeks] per day-row.
  const items: React.ReactNode[] = [];
  for (let row = 0; row < 7; row += 1) {
    items.push(
      <span
        key={`l${row}`}
        aria-hidden
        className="text-caption font-semibold text-secondary text-end self-center leading-none"
      >
        {dayLabel(row)}
      </span>,
    );
    for (let col = 0; col < weeks; col += 1) {
      const d = new Date(start.getTime() + (col * 7 + row) * DAY_MS);
      const iso = localISO(d);
      const future = iso > todayIso;
      const filled = done.has(iso);
      items.push(
        <span
          key={`${row}-${col}`}
          title={iso}
          data-done={filled || undefined}
          // out-of-range future days: hold the slot, draw nothing
          className={`min-w-0 rounded-xs ${filled ? 'bg-green-600' : 'bg-neutral-200'} ${future ? 'opacity-0' : ''}`}
        />,
      );
    }
  }

  const month = localISO(new Date(today.getTime() - 29 * DAY_MS));
  const recent = [...done].filter((d) => d >= month && d <= todayIso).length;

  return (
    <div aria-label={t('wird.history')}>
      <div className="flex items-center justify-between gap-3 mb-2 text-caption text-secondary">
        <span>{t('wird.read7', { n: recent })}</span>
        {grid && (
          <span aria-hidden className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-xs bg-green-600" />{t('wird.heatRead')}
          </span>
        )}
      </div>
      {grid && <div
        aria-hidden
        className="grid gap-1 items-stretch"
        // eslint-disable-next-line shadcn/no-inline-styles -- column count from weeks prop
        style={{ gridTemplateColumns: `14px repeat(${weeks}, 1fr)`, gridAutoRows: "1.25rem" }}
      >
        {items}
      </div>}
    </div>
  );
}
