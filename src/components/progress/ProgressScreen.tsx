'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@/lib/query/useQuery';
import { createClient } from '@/lib/supabase/client';
import { qk } from '@/lib/query/keys';
import { loadProgress } from '@/lib/progressRead';
import { FRESH_DAYS, isDue, pageStates, weeklyPages, portions, reviseNext, type Level, type PageState, type Portion } from '@/lib/strength';
import { getSurahForPage, getSurahName, juzPageBounds, TOTAL_JUZ, TOTAL_PAGES } from '@/lib/quran';
import { spanPages } from '@/lib/wirdRate';
import { useI18n } from '@/components/I18nProvider';
import { useIsMobile } from '@/hooks/useIsMobile';
import { Sk } from '@/components/Skeleton';
import QueryFallback from '@/components/QueryFallback';
import { Chevron, Icon, SectionTitle, FormSheet, pageRange } from '@/components/tracker/ui';
import { fmtDay } from '@/lib/i18n/dates';
import { pluralKey } from '@/lib/i18n/plural';
import { closingRef } from '@/components/wird/ref';

const FILL: Record<Level | 'none', string> = { clear: 'fill-green-600', few: 'fill-brand-gold/45', many: 'fill-brand-gold', none: 'fill-neutral-200' };
const SWATCH: Record<Level, string> = { clear: 'bg-green-600', few: 'bg-brand-gold/45', many: 'bg-brand-gold' };
/** Pages offered as one self-test. */
const SITTING = 10;
const ORDER: Level[] = ['clear', 'few', 'many'];

const pagesKey = (locale: string, n: number) => pluralKey(locale, n, 'progress.pages', { one: 'progress.pagesOne', two: 'progress.pagesTwo', few: 'progress.pagesFew' });
const marksKey = (locale: string, n: number) => (n === 0 ? 'progress.clear' : pluralKey(locale, n, 'progress.marks', { one: 'progress.marksOne', two: 'progress.marksTwo', few: 'progress.marksFew' }));

export default function ProgressScreen() {
  const { t, locale } = useI18n();
  const isMobile = useIsMobile();
  const q = useQuery({ queryKey: qk.wirdProgress, queryFn: () => loadProgress(createClient()) });
  const states = useMemo(() => (q.data ? pageStates(q.data) : new Map<number, PageState>()), [q.data]);
  const [picked, setPicked] = useState<number | null>(null);
  const [meaning, setMeaning] = useState<Level | null>(null);
  if (!q.data) return <QueryFallback q={q} skeleton={<ProgressSkeleton />} />;

  const today = q.data.today;
  if (states.size === 0) {
    return (
      <Frame>
        <div className="card flex flex-col items-center gap-3 py-10 px-6 text-center">
          <svg viewBox={BOX} aria-hidden className="h-24 fill-accent-muted stroke-green-600"><path d={ARCH} strokeWidth={1.5} /></svg>
          <h2 className="m-0 text-heading-m font-bold text-primary">{t('progress.emptyTitle')}</h2>
          <p className="m-0 text-small text-secondary">{t('progress.emptyHint')}</p>
          <Link href="/settings" className="btn btn-primary btn-tall">{t('progress.emptyAction')}</Link>
        </div>
      </Frame>
    );
  }

  const count = (s: Level) => [...states.values()].filter((v) => v.level === s).length;
  const next = reviseNext(states, today);
  const due = [...states.values()].filter((s) => isDue(s, today)).length;
  const sitting = next.flatMap((p) => spanPages(p.start, p.end)).slice(0, SITTING);
  const weeks = weeklyPages(q.data.reads, today);
  const detail = picked && <JuzDetail juz={picked} states={states} today={today} />;

  const summary = (
    <section className="card flex flex-col gap-4 p-4 lg:p-5">
      <p className="m-0 flex items-baseline gap-2">
        <span className="text-xl font-extrabold text-primary leading-none">{t(pagesKey(locale, states.size), { n: states.size })}</span>
        <span className="text-small text-secondary">{t('progress.ofPages', { total: TOTAL_PAGES })}</span>
      </p>
      <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-neutral-200">
        {ORDER.map((s) => count(s) > 0 && (
          // eslint-disable-next-line shadcn/no-inline-styles -- share of the mushaf
          <span key={s} className={SWATCH[s]} style={{ width: `${(count(s) / TOTAL_PAGES) * 100}%`, minWidth: 4 }} />
        ))}
      </div>
      <ul className="m-0 p-0 list-none grid grid-cols-3 gap-2">
        {ORDER.map((s) => (
          <li key={s} className="flex flex-col gap-0.5">
            <button type="button" aria-expanded={meaning === s} onClick={() => setMeaning(meaning === s ? null : s)}
                    className="flex flex-col gap-0.5 p-0 min-h-11 text-start border-0 bg-transparent cursor-pointer">
              <span className="flex items-center gap-1.5 text-small font-semibold text-primary underline decoration-dotted decoration-neutral-300 underline-offset-4"><span aria-hidden className={`size-2.5 rounded-xs ${SWATCH[s]}`} />{t(`progress.${s}`)}</span>
              <span className="text-meta text-secondary">{t(pagesKey(locale, count(s)), { n: count(s) })}</span>
            </button>
          </li>
        ))}
      </ul>
      {meaning && <p className="m-0 text-small text-secondary">{t(`progress.${meaning}Means`)}</p>}
      {due > 0 && <p className="m-0 pt-3 border-t border-subtle text-small text-secondary">{t('progress.due', { pages: t(pagesKey(locale, due), { n: due }), n: FRESH_DAYS })}</p>}
    </section>
  );

  const revise = (
    <section className="flex flex-col gap-2">
      <SectionTitle>{t('progress.reviseNext')}</SectionTitle>
      {next.length === 0
        ? <div className="card py-4 px-4 text-small text-secondary">{t('progress.allFresh')}</div>
        : (
          <div className="card flex flex-col overflow-hidden">
            <PortionList rows={next} today={today} test />
            <div className="flex flex-col gap-2 p-4 border-t border-subtle">
              <Link href={`/reader/${sitting[0]}?recall=${sitting.join(',')}`} className="btn btn-primary btn-tall w-full no-underline">{t('progress.start', { pages: t(pagesKey(locale, sitting.length), { n: sitting.length }) })}</Link>
              <p className="m-0 text-small text-secondary text-center">{t(due > SITTING ? pluralKey(locale, Math.ceil(due / SITTING), 'progress.plan', { two: 'progress.planTwo', few: 'progress.planFew' }) : 'progress.reviseHint', { days: Math.ceil(due / SITTING), n: SITTING })}</p>
            </div>
          </div>
        )}
    </section>
  );

  return (
    <Frame>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 items-start">
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="lg:hidden flex flex-col gap-5">{summary}{revise}</div>
          <section className="card p-4 lg:p-6" aria-label={t('progress.map')}>
            <ol className="m-0 p-0 list-none grid grid-cols-5 sm:grid-cols-10 gap-x-2.5 gap-y-3 lg:gap-y-5">
              {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((j) => (
                <li key={j}><JuzArch juz={j} states={states} on={!isMobile && j === picked} onPick={() => setPicked(j)} /></li>
              ))}
            </ol>
          </section>
          {!isMobile && picked && <section className="flex flex-col gap-2">
            <SectionTitle>{t('reader.juz', { n: picked })}</SectionTitle>
            {detail}
          </section>}
          <WeeklyBars weeks={weeks} today={today} />
        </div>
        <div className="max-lg:hidden flex flex-col gap-5">
          {summary}
          {revise}
        </div>
      </div>
      {isMobile && picked && (
        <FormSheet title={t('reader.juz', { n: picked })} onClose={() => setPicked(null)}
               footer={<Link href={`/reader/${juzPageBounds(picked)[0]}`} className="btn btn-outline btn-tall w-full">{t('homework.openInMushaf')}</Link>}>
          {detail}
        </FormSheet>
      )}
    </Frame>
  );
}

function Frame({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <main className="w-full lg:max-w-310 mx-auto flex flex-col gap-5 px-4 lg:px-8 pt-4 pb-8 lg:pt-6">
      <h1 className="max-lg:sr-only m-0 text-heading-m font-bold text-primary">{t('nav.progress')}</h1>
      {children}
    </main>
  );
}

/** Eight weeks of revision at a glance: is it going up or down? */
function WeeklyBars({ weeks: all, today }: { weeks: number[]; today: string }) {
  const { t, locale, fmtNum } = useI18n();
  // Weeks before the first reading say nothing; four at least keep the shape of a chart.
  const weeks = all.slice(Math.max(0, Math.min(all.findIndex((n) => n > 0), all.length - 4)));
  const top = Math.max(...weeks);
  const startOf = (i: number) => new Date(Date.parse(today) - (6 + 7 * (weeks.length - 1 - i)) * 86_400_000).toISOString().slice(0, 10);
  if (top === 0) return null;
  const now = weeks.at(-1)!;
  return (
    <section className="card flex flex-col gap-3 p-4 lg:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="m-0 text-small font-semibold text-primary">{t('progress.weekly')}</h2>
        <span className="text-small text-secondary">{t('progress.thisWeek', { pages: t(pagesKey(locale, now), { n: now }) })}</span>
      </div>
      <div role="img" aria-label={`${t('progress.weekly')}: ${weeks.map((n) => fmtNum(n)).join('، ')}`} className="flex items-end gap-2 h-24">
        {weeks.map((n, i) => (
          <span key={i} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
            <span className="text-meta text-secondary leading-none">{fmtNum(n)}</span>
            {/* eslint-disable-next-line shadcn/no-inline-styles -- bar height from the count */}
            <span className={`w-full rounded-xs ${i === weeks.length - 1 ? 'bg-green-600' : 'bg-accent-border'}`} style={{ height: `${(n / top) * 60}%`, minHeight: 2 }} />
            <span className="text-meta text-secondary leading-none whitespace-nowrap">{fmtDay(startOf(i), locale)}</span>
          </span>
        ))}
      </div>
    </section>
  );
}

function PortionList({ rows, today, test }: { rows: Portion[]; today: string; /** Opens the page covered, to recite from memory. */ test?: boolean }) {
  const { t, locale } = useI18n();
  return (
    <ul className={`${test ? '' : 'card'} m-0 p-0 list-none flex flex-col divide-y divide-subtle overflow-hidden`}>
      {rows.map((p) => (
        <li key={p.start}>
          <Link href={`/reader/${p.start}${test ? `?recall=${spanPages(p.start, p.end).join(',')}` : ''}`} className="flex items-center gap-3 px-4 py-3 no-underline hover:bg-accent-muted">
            <span className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-small font-semibold text-primary">{portionName(p, locale)}</span>
              <span className="text-meta text-secondary">
              {pageRange(t, p.start, p.end)}
              {p.lastRead && <span className="block">{p.lastRead === today ? t('progress.readToday') : t('progress.lastRead', { day: fmtDay(p.lastRead, locale) })}</span>}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-meta font-semibold text-primary whitespace-nowrap"><span aria-hidden className={`size-2.5 rounded-xs ${SWATCH[p.level]}`} />{t(marksKey(locale, p.marks), { n: p.marks })}</span>
          <Chevron />
          </Link>
        </li>
      ))}
    </ul>
  );
}

function JuzDetail({ juz, states, today }: { juz: number; states: Map<number, PageState>; today: string }) {
  const { t } = useI18n();
  const [a, b] = juzPageBounds(juz);
  const rows = portions(new Map([...states].filter(([p]) => p >= a && p <= b)));
  if (rows.length === 0) return <div className="card flex items-center gap-2 py-4 px-4 text-small text-secondary"><Icon name="book" size={18} />{t('progress.juzEmpty')}</div>;
  return <PortionList rows={rows} today={today} />;
}

/** "Al-Mulk", or "An-Naba – Abasa" when the pages run into another surah. */
function portionName(p: Portion, locale: 'en' | 'ar') {
  const names = [getSurahForPage(p.start), closingRef(p.end).surah];
  return [...new Set(names)].map((s) => getSurahName(s, locale)).join(' – ');
}

// The pointed arch of the logo. The head carries the juz number, the body one cell a page.
const BOX = '0 0 48 76';
const ARCH = 'M1 75V28C1 16 13 9 24 1C35 9 47 16 47 28V75Z';

function JuzArch({ juz, states, on, onPick }: { juz: number; states: Map<number, PageState>; on: boolean; onPick: () => void }) {
  const { t, fmtNum } = useI18n();
  const [a, b] = juzPageBounds(juz);
  const pages = spanPages(a, b);
  const held = pages.filter((p) => states.has(p)).length;
  const rows = Math.ceil(pages.length / 4);
  const h = 48 / rows;
  const label = `${t('reader.juz', { n: juz })}: ${t('progress.juzHeld', { n: held, total: pages.length })}`;
  return (
    <button type="button" onClick={onPick} aria-label={label} title={label} aria-pressed={on}
            className="group block w-full p-0 border-0 bg-transparent cursor-pointer rounded-md focus-visible:outline-2 focus-visible:outline-green-600">
      <svg viewBox={BOX} aria-hidden className="block w-full transition-transform duration-150 ease-out group-hover:-translate-y-0.5">
        <defs><clipPath id={`juz-${juz}`}><path d={ARCH} /></clipPath></defs>
        <g clipPath={`url(#juz-${juz})`}>
          <rect width="48" height="76" className={held ? 'fill-accent-muted' : 'fill-neutral-50'} />
          {pages.map((p, i) => {
            // Pages run the way the mushaf does: right to left, whatever the interface language.
            const x = 3.5 + (3 - (i % 4)) * 10.5;
            return <rect key={p} x={x} y={25 + Math.floor(i / 4) * h} width="9.5" height={h - 1} rx="1" strokeWidth="1.2" className={FILL[states.get(p)?.level ?? 'none']} />;
          })}
        </g>
        <path d={ARCH} fill="none" strokeWidth={on ? 2 : 1} className={on ? 'stroke-green-600' : 'stroke-neutral-300 group-hover:stroke-green-600'} />
        <text x="24" y="20" textAnchor="middle" className={`text-micro font-bold ${held ? 'fill-green-600' : 'fill-neutral-600'}`}>{fmtNum(juz)}</text>
      </svg>
    </button>
  );
}

export function ProgressSkeleton() {
  return (
    <main className="w-full lg:max-w-310 mx-auto flex flex-col gap-5 px-4 lg:px-8 pt-4 pb-8 lg:pt-6">
      <Sk w="100%" h={128} r={16} />
      <Sk w="100%" h={420} r={16} />
    </main>
  );
}
