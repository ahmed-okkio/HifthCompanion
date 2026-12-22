'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@/lib/query/useQuery';
import { createClient } from '@/lib/supabase/client';
import { qk } from '@/lib/query/keys';
import { loadProgress } from '@/lib/progressRead';
import { FRESH_DAYS, duePages, pageStates, weeklyPages, portions, reviseNext, type Level, type PageState, type Portion } from '@/lib/strength';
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

const FILL: Record<Level | 'none', string> = { clear: 'fill-green-600', few: 'fill-home-gold', many: 'fill-warning-strong', none: 'fill-neutral-200' };
const SWATCH: Record<Level | 'none', string> = { clear: 'bg-green-600', few: 'bg-home-gold', many: 'bg-warning-strong', none: 'bg-neutral-200' };
/** Unread pages offered as one self-test. */
const SITTING = 10;
const KEY = ['clear', 'few', 'many', 'none'] as const;

const pagesKey = (locale: string, n: number) => pluralKey(locale, n, 'progress.pages', { one: 'progress.pagesOne', two: 'progress.pagesTwo', few: 'progress.pagesFew' });
const marksKey = (locale: string, n: number) => (n === 0 ? 'progress.clear' : pluralKey(locale, n, 'progress.marks', { one: 'progress.marksOne', two: 'progress.marksTwo', few: 'progress.marksFew' }));

export default function ProgressScreen() {
  const { t, locale } = useI18n();
  const isMobile = useIsMobile();
  const q = useQuery({ queryKey: qk.wirdProgress, queryFn: () => loadProgress(createClient()) });
  const states = useMemo(() => (q.data ? pageStates(q.data) : new Map<number, PageState>()), [q.data]);
  const [picked, setPicked] = useState<number | null>(null);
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

  const next = reviseNext(states, today);
  const duePagesNow = duePages(states, today);
  const due = duePagesNow.length;
  const sitting = next.flatMap((p) => spanPages(p.start, p.end));
  const weeks = weeklyPages(q.data.reads, today);
  const detail = picked !== null && <JuzDetail juz={picked} states={states} today={today} />;

  const openJuz = picked !== null && <Link href={`/reader/${juzPageBounds(picked)[0]}`} className="btn btn-outline btn-tall w-full">{t('progress.openJuz', { n: picked })}</Link>;

  const summary = (
    <section className="card flex flex-col gap-4 p-4 lg:p-5">
      <p className="m-0 flex items-baseline gap-2">
        <span className="text-xl font-extrabold text-primary leading-none">{t(pagesKey(locale, states.size), { n: states.size })}</span>
        <span className="text-small text-secondary">{t('progress.ofPages', { total: TOTAL_PAGES })}</span>
      </p>
      <div aria-hidden className="h-2.5 overflow-hidden rounded-full bg-neutral-200">
        {/* eslint-disable-next-line shadcn/no-inline-styles -- share of the mushaf */}
        <div className="h-full rounded-full bg-green-600" style={{ width: `${(states.size / TOTAL_PAGES) * 100}%`, minWidth: 4 }} />
      </div>
      {due > 0 && <p className="m-0 text-small text-secondary">
        {t('progress.due', { due, total: states.size, n: FRESH_DAYS })}
        <Link href={`/reader/${duePagesNow[0]}?recall=${duePagesNow.slice(0, SITTING).join(',')}`} className="flex items-center gap-1 min-h-11 -mb-3 font-semibold text-green-600 no-underline hover:underline">{t('progress.dueStart')}<Chevron /></Link>
      </p>}
    </section>
  );

  const revise = (
    <section className="card flex flex-col overflow-hidden">
      <div className={`p-4 ${next.length > 0 ? 'border-b border-subtle' : ''}`}>
        <h2 className="m-0 text-body font-semibold text-primary">{t('progress.reviseNext')}</h2>
        <p className="m-0 text-small text-secondary">{t(next.length > 0 ? 'progress.reviseWhy' : 'progress.allFresh')}</p>
      </div>
      {next.length > 0 && <>
        <PortionList rows={next} today={today} test />
        <div className="flex flex-col gap-2 p-4 border-t border-subtle">
          <Link href={`/reader/${sitting[0]}?recall=${sitting.join(',')}`} className="btn btn-primary btn-tall w-full no-underline">{t('progress.start')}</Link>
          <p className="m-0 text-small text-secondary text-center">{t('progress.reviseHint')}</p>
        </div>
      </>}
    </section>
  );

  return (
    <Frame>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-6 items-start">
        <div className="max-lg:hidden flex flex-col gap-5">
          {summary}
          {picked ? (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <SectionTitle>{t('reader.juz', { n: picked })}</SectionTitle>
                <button type="button" onClick={() => setPicked(null)} aria-label={t('common.close')} className="btn btn-ghost btn-icon"><Icon name="x" size={18} /></button>
              </div>
              {detail}
              {openJuz}
            </section>
          ) : revise}
        </div>
        <div className="contents lg:flex lg:flex-col lg:gap-5">
          <div className="lg:hidden flex flex-col gap-5">{summary}{revise}</div>
          <section className="card flex flex-col gap-4 p-4 lg:p-6">
            <div>
              <h2 className="m-0 text-body font-semibold text-primary">{t('progress.map')}</h2>
              <p className="m-0 text-small text-secondary">{t('progress.mapHint')}</p>
            </div>
            <ul className="m-0 p-0 list-none grid grid-cols-2 sm:flex gap-x-6 gap-y-2">
              {KEY.map((k) => <li key={k} className="flex items-center gap-2 text-small text-primary"><Swatch level={k} />{t(k === 'none' ? 'progress.notMemorized' : `progress.${k}`)}</li>)}
            </ul>
            <ol className="m-0 p-0 list-none grid grid-cols-5 sm:grid-cols-10 gap-x-2.5 gap-y-3 lg:gap-y-5">
              {Array.from({ length: TOTAL_JUZ }, (_, i) => i + 1).map((j) => (
                <li key={j}><JuzArch juz={j} states={states} on={!isMobile && j === picked} onPick={() => setPicked(j)} /></li>
              ))}
            </ol>
          </section>
          <WeeklyBars weeks={weeks} today={today} />
        </div>
      </div>
      {isMobile && picked && (
        <FormSheet title={t('reader.juz', { n: picked })} onClose={() => setPicked(null)}
               footer={openJuz}>
          {detail}
        </FormSheet>
      )}
    </Frame>
  );
}

function Swatch({ level }: { level: Level | 'none' }) {
  return <span aria-hidden className={`grid place-items-center size-3 shrink-0 rounded-xs ${SWATCH[level]}`}>{level === 'many' && <span className="size-1 rounded-full bg-white" />}</span>;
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
  return (
    <section className="card flex flex-col gap-3 p-4 lg:px-6">
      <h2 className="m-0 text-body font-semibold text-primary">{t('progress.weekly')}</h2>
      <div role="img" aria-label={`${t('progress.weekly')}: ${weeks.map((n) => fmtNum(n)).join('، ')}`} className="flex items-end gap-2 h-24">
        {weeks.map((n, i) => (
          <span key={i} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
            <span className="text-meta text-secondary leading-none">{fmtNum(n)}</span>
            {/* eslint-disable-next-line shadcn/no-inline-styles -- bar height from the count */}
            <span className={`w-full rounded-xs ${i === weeks.length - 1 ? 'bg-green-600' : 'bg-accent-border'}`} style={{ height: `${(n / top) * 60}%`, minHeight: 2 }} />
          </span>
        ))}
      </div>
      <p aria-hidden className="m-0 -mt-1 flex justify-between text-meta text-secondary"><span>{fmtDay(startOf(0), locale)}</span><span>{t('progress.thisWeek')}</span></p>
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
              <span className="text-small font-semibold text-primary">{pageRange(t, p.start, p.end)}</span>
              <span className="text-meta text-secondary">
              {portionName(p, locale)} · {!p.lastRead ? t('progress.neverRead') : p.lastRead === today ? t('progress.readToday') : t('progress.lastRead', { day: fmtDay(p.lastRead, locale) })}
            </span>
          </span>
          <span className="flex items-center gap-1.5 text-meta font-semibold text-primary whitespace-nowrap"><Swatch level={p.level} />{t(marksKey(locale, p.marks), { n: p.marks })}</span>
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
            const y = 25 + Math.floor(i / 4) * h;
            const level = states.get(p)?.level ?? 'none';
            return (
              <g key={p}>
                <rect x={x} y={y} width="9.5" height={h - 1} rx="1" className={FILL[level]} />
                {level === 'many' && <circle cx={x + 4.75} cy={y + (h - 1) / 2} r="1.5" className="fill-white" />}
              </g>
            );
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
