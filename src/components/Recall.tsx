'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/components/I18nProvider';
import { Icon } from '@/components/tracker/ui';
import { useGoToPage } from '@/hooks/useGoToPage';
import { saveSelfTest } from '@/lib/selfTests';
import { qk } from '@/lib/query/keys';
import { TOTAL_PAGES } from '@/lib/quran';
import { pluralKey } from '@/lib/i18n/plural';

/** Every page after the two opening ones is printed on the same grid: 15 lines in one frame. */
const LINES = 15;
const TOP = 4.45;
const LINE = 5.72;
/** Pages 1 and 2 are ornamental: no lines to cover. */
const FIRST = 3;

type Rating = 'positive' | 'negative';
type Recall = {
  on: boolean;
  /** The page being recited; the other page of a spread waits, or is done. */
  active: number;
  shown: number;
  /** Where the test is in a chosen list of pages; null when it simply follows the mushaf. */
  step: { n: number; total: number } | null;
  results: { page: number; rating: Rating }[];
  finished: boolean;
  failed: boolean;
  start: (pages?: number[]) => void;
  stop: () => void;
  reveal: () => void;
  revealAll: () => void;
  rate: (rating: Rating) => void;
};

const Ctx = createContext<Recall | null>(null);
/** Null outside the reader's own mushaf (a shared one has nothing of yours to test). */
export const useRecall = () => useContext(Ctx);

/**
 * Self-test: the page is covered and opened line by line, then the student says how it went,
 * which the Progress map reads. The mode lives in the URL: `?recall=1` goes on page by page,
 * `?recall=562,563,440` works through those pages and ends with a result.
 */
export function RecallProvider({ pages, isSpread, children }: { pages: number[]; isSpread: boolean; children: ReactNode }) {
  const param = useSearchParams().get('recall');
  const qc = useQueryClient();
  const { goToPage } = useGoToPage({ isSpread });
  const queue = (param ?? '').split(',').map(Number).filter((p) => p >= FIRST && p <= TOTAL_PAGES);
  const [cursor, setCursor] = useState<number | null>(null);
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState({ page: 0, lines: 1 });
  const [results, setResults] = useState<Recall['results']>([]);
  const [finished, setFinished] = useState(false);
  const [failed, setFailed] = useState(false);
  // A new test starts clean.
  const [seen, setSeen] = useState(param);
  if (seen !== param) { setSeen(param); setCursor(null); setStep(0); setOpen({ page: 0, lines: 1 }); setResults([]); setFinished(false); setFailed(false); }

  const on = param !== null && pages.some((p) => p >= FIRST);
  const wanted = queue.length ? queue[step] : cursor;
  const active = wanted && pages.includes(wanted) ? wanted : pages.find((p) => p >= FIRST) ?? pages[0];
  const shown = open.page === active ? open.lines : 1;

  const setParam = (value: string | null) => {
    const p = new URLSearchParams(window.location.search);
    if (value) p.set('recall', value); else p.delete('recall');
    window.history.replaceState(null, '', `${window.location.pathname}${p.size ? `?${p}` : ''}`);
  };

  function rate(rating: Rating) {
    setFailed(!saveSelfTest(active, rating));
    void qc.invalidateQueries({ queryKey: qk.wirdProgress });
    setResults((r) => [...r.filter((x) => x.page !== active), { page: active, rating }]);
    const next = queue.length ? queue[step + 1] : active + 1;
    if (!next || next > TOTAL_PAGES) { setFinished(true); return; }
    if (queue.length) setStep(step + 1); else setCursor(next);
    setOpen({ page: next, lines: 1 });
    if (!pages.includes(next)) void goToPage(next);
  }

  return (
    <Ctx.Provider value={{
      on, active, shown, results, finished, failed, rate,
      step: queue.length ? { n: step + 1, total: queue.length } : null,
      start: (list) => {
        setParam(list?.join(',') ?? '1');
        if (list?.length && !pages.includes(list[0])) window.location.assign(`/reader/${list[0]}?recall=${list.join(',')}`);
      },
      stop: () => setParam(null),
      reveal: () => setOpen({ page: active, lines: shown + 1 }),
      revealAll: () => setOpen({ page: active, lines: LINES }),
    }}>
      {children}
    </Ctx.Provider>
  );
}

/** Lies over a page and hides the lines not recited yet. The first line starts open, as the cue a teacher would give. */
export function RecallCover({ page }: { page: number }) {
  const { t } = useI18n();
  const r = useRecall();
  if (!r?.on || page < FIRST) return null;
  const isActive = page === r.active && !r.finished;
  const shown = isActive ? r.shown : r.finished || page < r.active || r.results.some((x) => x.page === page) ? LINES : 0;
  const side = page % 2 ? 'left-[3.7%] right-[17.2%]' : 'left-[16.5%] right-[4.7%]';
  return (
    // Above the marks and note badges, which would give the text away; and it keeps the pen off the page.
    <div data-testid="recall" className="absolute inset-0 z-4" onClick={(e) => e.stopPropagation()}>
      {Array.from({ length: LINES }, (_, i) => {
        // The first cover reaches up a little: tall letters stand above their own line.
        const lift = i === shown ? 0.9 : 0;
        return (
          <span key={i} aria-hidden data-covered={i >= shown || undefined}
                className={`absolute ${side} flex items-center bg-surface-main px-[2%] transition-opacity duration-200 ease-out ${i < shown ? 'opacity-0' : ''}`}
                // eslint-disable-next-line shadcn/no-inline-styles -- line position on the printed page
                style={{ top: `${TOP + i * LINE - lift}%`, height: `${LINE + 0.1 + lift}%` }}>
            <span className={`h-3/5 w-full rounded-sm ${isActive && i === shown ? 'bg-accent-border' : 'bg-accent-muted'}`} />
          </span>
        );
      })}
      {isActive && shown < LINES && (
        <button type="button" tabIndex={-1} aria-label={t('recall.nextLine', { n: shown, total: LINES })} onClick={r.reveal}
                className="absolute inset-0 w-full h-full cursor-pointer border-0 bg-transparent rounded-page" />
      )}
    </div>
  );
}

/** The one set of controls: in place of the drawing tools on desktop, of the page arrows on a phone. */
export function RecallBar() {
  const { t, locale, fmtNum } = useI18n();
  const r = useRecall();
  if (!r?.on) return null;
  const weak = r.results.filter((x) => x.rating === 'negative').map((x) => x.page);
  const close = (
    <button type="button" className="btn btn-ghost btn-icon -me-2" aria-label={t('recall.stop')} title={t('recall.stop')} onClick={r.stop}><Icon name="x" size={18} /></button>
  );

  if (r.finished) {
    const pages = (n: number) => t(pluralKey(locale, n, 'progress.pages', { one: 'progress.pagesOne', two: 'progress.pagesTwo', few: 'progress.pagesFew' }), { n });
    return (
      <div dir="auto" data-testid="recall-bar" className="card flex flex-col lg:flex-row lg:items-center gap-3 px-4 py-3">
        <div className="flex items-center gap-3 flex-1 min-w-0" role="status">
          <span className="flex items-center justify-center size-10 shrink-0 rounded-full bg-accent-muted text-green-600 text-small font-bold">{weak.length ? `${fmtNum(r.results.length - weak.length)}/${fmtNum(r.results.length)}` : <Icon name="check" size={20} />}</span>
          <span className="flex flex-col flex-1 min-w-0">
            <span className="text-body font-bold text-primary">{t('recall.done', { pages: pages(r.results.length) })}</span>
            <span className="text-small text-secondary">{weak.length === 0 ? t('recall.allKnown') : t('recall.score', { n: r.results.length - weak.length, weak: weak.slice(0, 5).join('، ') + (weak.length > 5 ? '…' : '') })}</span>
          </span>
          <span className="lg:hidden">{close}</span>
        </div>
        <div className="flex gap-2">
          {weak.length > 0 && <button type="button" className="btn btn-primary btn-tall max-lg:flex-1" onClick={() => r.start(weak)}>{t('recall.again', { pages: pages(weak.length) })}</button>}
          <Link href="/progress" className={`btn ${weak.length ? 'btn-outline' : 'btn-primary'} btn-tall max-lg:flex-1 no-underline`}>{t('recall.see')}</Link>
        </div>
        <span className="max-lg:hidden">{close}</span>
      </div>
    );
  }

  const all = r.shown >= LINES;
  return (
    <div dir="auto" data-testid="recall-bar" className="card flex flex-col lg:flex-row lg:items-center gap-3 px-4 py-3">
      <div className="flex items-center gap-3 flex-1 min-w-0">
        <span className="flex flex-col flex-1 min-w-0">
          <span className="text-body font-bold text-primary">{t(all ? 'recall.howWasIt' : 'recall.title')}</span>
          <span className="text-small text-secondary">
            {t('reader.pageNum', { n: r.active })}{r.step && r.step.total > 1 && <> · {t('recall.step', r.step)}</>}
            {r.failed ? <span role="alert" className="text-danger"> · {t('common.failed')}</span>
              : r.results.length > 0 && !r.step && <span role="status" className="text-green-600"> · {t('recall.saved')}</span>}
          </span>
        </span>
        <span className="lg:hidden">{close}</span>
      </div>
      <div className="flex gap-2">
        {all ? (<>
          <button type="button" className="btn btn-outline btn-tall max-lg:flex-1" onClick={() => r.rate('negative')}>{t('grade.fail')}</button>
          <button type="button" className="btn btn-primary btn-tall max-lg:flex-1" onClick={() => r.rate('positive')}><Icon name="check" size={18} />{t('recall.knew')}</button>
        </>) : (<>
          <button type="button" className="btn btn-outline btn-tall max-lg:flex-1" onClick={r.revealAll}>{t('recall.showAll')}</button>
          <button type="button" autoFocus className="btn btn-primary btn-tall max-lg:flex-1" onClick={r.reveal}>{t('recall.next')}</button>
        </>)}
      </div>
      <span className="max-lg:hidden">{close}</span>
    </div>
  );
}

export function RecallIcon() {
  return (
    <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 5h16M4 10h9" /><path d="M4 15h16M4 20h16" strokeDasharray="3 3.5" />
    </svg>
  );
}

/** Desktop side column. */
export function RecallButton({ page }: { page: number }) {
  const { t } = useI18n();
  const r = useRecall();
  if (!r || page < FIRST) return null;
  return (
    <button type="button" onClick={() => r.start()}
            className="flex flex-1 flex-col items-center justify-center gap-1 py-3 px-1 rounded-md border-0 bg-transparent cursor-pointer text-center text-meta leading-tight text-secondary hover:bg-accent-muted hover:text-green-600">
      <RecallIcon />
      {t('recall.title')}
    </button>
  );
}
