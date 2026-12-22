'use client';

import { useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/components/I18nProvider';
import { Icon } from '@/components/tracker/ui';
import { saveSelfTest } from '@/lib/selfTests';
import { qk } from '@/lib/query/keys';

/** Every page after the two opening ones is printed on the same grid: 15 lines in one frame. */
export const LINES = 15;
const TOP = 4.45;
const LINE = 5.72;

/** Self-test mode lives in the URL (`?recall=1`), so turning the page stays in it. */
export function useRecall() {
  const path = usePathname();
  const params = useSearchParams();
  const on = params.get('recall') === '1';
  const set = (next: boolean) => {
    const p = new URLSearchParams(params.toString());
    if (next) p.set('recall', '1'); else p.delete('recall');
    window.history.replaceState(null, '', `${window.location.pathname.replace(/\/$/, '') || path}${p.size ? `?${p}` : ''}`);
  };
  return { on, set };
}

/**
 * Covers the page so it can be recited from memory: each tap uncovers the next line, and at the
 * end the student says how it went, which the Progress map reads. The first line starts open, as
 * the cue a teacher would give.
 */
export default function RecallCover({ page, onNext }: { page: number; /** Absent when the next page is already beside this one. */ onNext?: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { set } = useRecall();
  const [shown, setShown] = useState(1);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);
  const done = shown >= LINES;
  const rate = (rating: 'positive' | 'negative') => {
    setResult(saveSelfTest(page, rating) ? 'saved' : 'failed');
    void qc.invalidateQueries({ queryKey: qk.wirdProgress });
  };
  const side = page % 2 ? 'left-[3.7%] right-[17.2%]' : 'left-[16.5%] right-[4.7%]';

  return (
    // z above the marks and note badges: they would give the text away.
    <div data-testid="recall" className="absolute inset-0 z-4" onClick={(e) => e.stopPropagation()}>
      {Array.from({ length: LINES }, (_, i) => (
        <span key={i} aria-hidden data-covered={i >= shown || undefined}
              className={`absolute ${side} flex items-center bg-surface-main px-[2%] transition-opacity duration-200 ease-out ${i < shown ? 'opacity-0' : ''}`}
              // eslint-disable-next-line shadcn/no-inline-styles -- line position on the printed page
              style={{ top: `${TOP + i * LINE}%`, height: `${LINE + 0.1}%` }}>
          <span className={`h-3/5 w-full rounded-sm ${i === shown ? 'bg-accent-border' : 'bg-accent-muted'}`} />
        </span>
      ))}
      {!done && (
        <button type="button" onClick={() => setShown((n) => n + 1)} aria-label={t('recall.nextLine', { n: shown, total: LINES })}
                className="absolute inset-0 w-full h-full cursor-pointer border-0 bg-transparent rounded-page focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-600" />
      )}
      <div dir="auto" className="absolute inset-x-0 bottom-1.5 flex justify-center">
        <div className="flex items-center gap-1 rounded-full bg-surface-main border border-subtle shadow-e2 p-1 ps-4 text-small text-secondary whitespace-nowrap">
          {result ? (<>
            <span role="status" className={`font-semibold ${result === 'saved' ? 'text-green-600' : 'text-danger'}`}>{t(result === 'saved' ? 'recall.saved' : 'common.failed')}</span>
            {onNext && <button type="button" className="btn btn-primary rounded-full" onClick={onNext}>{t('reader.nextPage')}</button>}
          </>) : done ? (<>
            <button type="button" className="btn btn-ghost rounded-full -ms-3" onClick={() => rate('negative')}>{t('grade.fail')}</button>
            <button type="button" className="btn btn-primary rounded-full" onClick={() => rate('positive')}><Icon name="check" size={16} />{t('recall.knew')}</button>
          </>) : (<>
            <button type="button" tabIndex={-1} className="btn btn-primary rounded-full -ms-3" onClick={() => setShown((n) => n + 1)}>{t('recall.next')}</button>
            <button type="button" className="btn btn-ghost rounded-full" onClick={() => setShown(LINES)}>{t('recall.showAll')}</button>
          </>)}
          <button type="button" className="btn btn-ghost btn-icon rounded-full" aria-label={t('recall.stop')} title={t('recall.stop')} onClick={() => set(false)}><Icon name="x" size={16} /></button>
        </div>
      </div>
    </div>
  );
}

/** Entry points: the desktop side column and the phone's More menu. */
export function RecallIcon() {
  return (
    <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden>
      <path d="M4 5h16M4 10h9" /><path d="M4 15h16M4 20h16" strokeDasharray="3 3.5" />
    </svg>
  );
}

export function RecallButton({ page }: { page: number }) {
  const { t } = useI18n();
  const { on, set } = useRecall();
  if (page < 3) return null;
  return (
    <button type="button" aria-pressed={on} onClick={() => set(!on)}
            className={`flex flex-1 flex-col items-center justify-center gap-1 py-3 px-1 rounded-md border-0 cursor-pointer text-center text-meta leading-tight hover:bg-accent-muted hover:text-green-600 ${on ? 'bg-accent-muted text-green-600' : 'bg-transparent text-secondary'}`}>
      <RecallIcon />
      {t('recall.title')}
    </button>
  );
}
