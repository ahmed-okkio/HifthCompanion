'use client';

/**
 * WirdCard — one wird, one card (H7). The 72px Done disc is the primary control
 * (H8/H10), a full-width "Mark as read" button below lg; a small pen beside "Start at" opens PortionSheet to log a different
 * range (read more, started elsewhere) or a past day the user forgot. The card
 * has two layouts:
 *   - outstanding: name, scope, the portion's opening ref as the largest
 *     element, its closing ref, the portion page range, the progress bar,
 *     "N pages to go", and the disc resting unfilled (H9).
 *   - done-today (I2): the completed state — filled disc, not re-tappable. The
 *     service advances position to the *next* portion once done, so a done card
 *     never renders those next-portion values as an outstanding task (I2 note).
 *
 * Completing calls the M3 server action then refreshes the route: the refreshed
 * data carries done_today, which clears any stale marker in the same
 * interaction (I6) and advances the position. A failed save shows what happened
 * and how to retry, and never advances (I11). Motion (the disc squash, the card
 * exit) is M6 — this milestone only changes state.
 */

import { pluralKey } from '@/lib/i18n/plural';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/query/keys';
import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/tracker/ui';
import { useI18n } from '@/components/I18nProvider';
import { completeWird } from '@/lib/services/wird';
import { openingRef, closingRef } from './ref';
import PortionSheet, { shiftDay, type PortionChoice } from './PortionSheet';
import type { WirdCardData } from './WirdPager';

// Amber derived from --warning via color-mix — no new colour token (M5/I4).
export const AMBER = 'bg-warning-muted text-warning-strong';

function CheckGlyph() {
  return (
    <svg className="wird-tick" width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

// onExit lets WirdPager orchestrate the M6 card exit (J2–J7): WirdCard owns the
// server write and the disc bounce, then hands off so the pager can slide the
// slide out, close the gap, and refresh once travel ends.
export default function WirdCard({ card, onStart, onExit }: { card: WirdCardData; onStart?: (card: WirdCardData) => void; onExit?: (id: string, nextRef: string | undefined, saved: Promise<unknown>) => void }) {
  const { t, fmtNum, locale } = useI18n();
  const qc = useQueryClient();
  const [error, setError] = useState(false);
  const [bouncing, setBouncing] = useState(false);
  const [justDone, setJustDone] = useState(false);
  const [editing, setEditing] = useState(false);
  const [nextRef, setNextRef] = useState<string>();
  // "I read it" on the waiting bar logs missed days oldest-first. Shown at once
  // (optimistic) until the refetch carries them; dropped with an error on failure.
  const [caught, setCaught] = useState<string[]>([]);
  const [logError, setLogError] = useState(false);
  // Writes run in order: each default portion starts where the previous ended.
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const write = (opts?: Parameters<typeof completeWird>[1]) =>
    (chain.current = chain.current.catch(() => {}).then(() => completeWird(card.id, opts)));

  const done = card.doneToday || justDone;

  function onDone(opts?: { start: number; count: number }) {
    if (done) return;
    // Optimistic: flip the disc and fire the server write now — no spinner, no
    // await. The card exit is handed to the pager only once the disc bounce has
    // played (onAnimationEnd below), so the nice tap animation isn't cut off by
    // the slide. On failure we refetch to restore the true state (I11).
    onStart?.(card);
    setBouncing(true); // J1: disc squash-and-stretch on the tap
    setError(false);
    setJustDone(true);
    // Sync once the write lands (the pager's post-slide refetch may beat it).
    write(opts).then(() => qc.invalidateQueries({ queryKey: qk.wird }), () => {
      setJustDone(false);
      setError(true);
      void qc.invalidateQueries({ queryKey: qk.wird });
    });
  }

  function onSave(c: PortionChoice) {
    setEditing(false);
    setNextRef(openingRef(c.next, locale).label);
    onDone({ start: c.start, count: c.count });
  }

  // Days missed, not days since the last Done: done yesterday means today's
  // portion is simply due, not waiting. Done 2 days ago = yesterday was missed.
  // Days caught up but not yet in the fetched data count as logged.
  const pending = caught.filter((d) => !card.edit.loggedDates.includes(d)).length;
  const missed = (card.daysSinceLastDone == null ? 0 : card.daysSinceLastDone - 1) - pending;
  const stale = !card.doneToday && missed >= 1;
  const staleText =
    missed === 1 ? t('wird.staleYesterday') : t('wird.staleDays', { n: missed });

  function onReadIt() {
    const date = shiftDay(card.edit.today, -missed); // the oldest day still waiting
    setLogError(false);
    setCaught((c) => [...c, date]);
    write({ date }).then(() => qc.invalidateQueries({ queryKey: qk.wird }), () => {
      setCaught((c) => c.filter((d) => d !== date));
      setLogError(true);
      void qc.invalidateQueries({ queryKey: qk.wird });
    });
  }

  // The portion as shown: the fetched one, or moved on by the caught-up days.
  const view = pending === 0
    ? { ...card, startPage: [...card.edit.passPages, ...card.edit.nextPassPages][card.edit.startIdx] }
    : advance(card, pending, locale);

  const total = card.edit.passPages.length;
  const share = total === 0 || view.pagesToGo > total ? 0 : (total - view.pagesToGo) / total;

  return (
    <div
      className="wird-card h-full flex flex-col bg-surface-main border border-subtle rounded-xl shadow-e2 overflow-hidden"
    >
      {/* I4/I5: amber stale bar across the top — informational, never blocks the disc. */}
      {stale && (
        <div className={`flex-none flex items-center justify-center gap-3 py-1.5 px-5 text-caption font-semibold ${AMBER}`}>
          {staleText}
          <button type="button" className="btn btn-sm btn-outline bg-surface-main" onClick={onReadIt}>
            {t('wird.edit.iReadIt')}
          </button>
        </div>
      )}

      <div className="wird-fit-body flex-1 min-h-0 flex flex-col">
        {/* Header: name + scope */}
        <div className="flex-none">
          <div className="wird-fit-name font-bold truncate max-w-full">{card.name}</div>
          {/* Phone: the week sits with the name, so the card reads header · portion · button. */}
          <div className="mt-4"><Week edit={card.edit} doneNow={done} /></div>
        </div>

        <div className="flex-1 min-h-0 flex flex-col justify-center mt-5">
        {card.doneToday ? (
          /* I2: completed state. No next-portion task shown. */
          <div className="min-h-0 flex flex-col items-center justify-center gap-4">
            <span className="wird-fit-done font-extrabold text-accent text-center">
              {t('wird.doneToday')}
            </span>
          </div>
        ) : (
          // Re-keyed per caught-up day so the next portion slides in.
          <div key={pending} className={`relative flex-1 min-h-0 flex flex-col items-center justify-center text-center px-4 pt-14 max-lg:pt-24${caught.length ? ' wird-alldone-enter' : ''}`}>
            <Arch share={share} />
            <button
              type="button"
              className="relative flex flex-col items-center max-w-full min-w-0 rounded-lg px-3 py-2 cursor-pointer bg-transparent border-0 text-inherit hover:bg-neutral-100 disabled:cursor-default disabled:hover:bg-transparent"
              aria-label={`${t('wird.edit.open')}: ${fmtNum(view.opening)}`}
              disabled={pending > 0}
              onClick={() => setEditing(true)}
            >
            <span className="flex items-center gap-1.5 text-caption font-semibold uppercase tracking-label text-muted">
              {t('wird.startAt')}
              <svg className="text-accent" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </span>
            {/* Opening reference — the largest element (H7). */}
            <span className="wird-fit-hero block font-extrabold mt-1 truncate max-w-full">
              {fmtNum(view.opening)}
            </span>
            <span className="block mt-1 text-small max-lg:text-body font-semibold text-secondary truncate max-w-full">
              {t('wird.readTo', { ref: view.closing })}
            </span>
            <span className="block mt-1 text-caption font-medium text-muted truncate max-w-full max-lg:hidden">
              {view.portionSinglePage
                ? t('wird.pageRangeOne', { range: view.portionRange })
                : t('wird.pageRange', { range: view.portionRange })}
            </span>
            </button>
            {view.startPage && (
              <Link href={`/reader/${view.startPage}?task=wird&id=${card.id}`} className="relative wird-fit-open btn btn-outline mt-4 no-underline">
                <Icon name="book" size={18} />
                {t('homework.openInMushaf')}
              </Link>
            )}
            <span className="relative mt-4 text-meta text-secondary">
              <span className="font-semibold text-primary">{fmtNum(Math.round(share * 100))}{t('analytics.percent')}</span>
              {' · '}
              <span>
              {t(pluralKey(locale, view.pagesToGo, 'wird.pagesToGo', { one: 'wird.pagesToGoOne', two: 'wird.pagesToGoTwo', few: 'wird.pagesToGoFew' }), { n: view.pagesToGo })}
              </span>
            </span>
          </div>
        )}
        </div>

        {/* Footer: pages-to-go, then the button in the thumb zone (H7/I8). */}
        <div className="wird-fit-footer flex-none flex flex-col">

          {logError && (
            <div role="alert" className="bg-danger-muted text-danger rounded-md py-2 px-3 text-small font-semibold leading-snug text-center">
              {t('wird.edit.logFailed')}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="bg-danger-muted text-danger rounded-md py-2 px-3 text-small font-semibold leading-snug text-center"
            >
              {t('wird.completeFailed')}
            </div>
          )}

          <div className="flex justify-center">
            <div className="relative inline-flex w-full">
            {/* Radial burst lines, mounted only during the tap bounce so the
                animation replays on every completion. */}
            {bouncing && (
              <span className="wird-rays" aria-hidden>
                {Array.from({ length: 8 }, (_, i) => (
                  // eslint-disable-next-line shadcn/no-inline-styles -- per-ray angle
                  <span key={i} style={{ ['--a' as string]: `${i * 45}deg` }} />
                ))}
              </span>
            )}
            <button
              type="button"
              className={`btn btn-circle${bouncing ? ' wird-bounce' : ''}`}
              aria-label={t('wird.markRead')}
              data-done={done ? 'true' : undefined}
              disabled={done}
              onClick={() => onDone()}
              onAnimationEnd={(e) => {
                if (e.animationName === 'wird-disc-bounce') {
                  setBouncing(false);
                  // Bounce done — now hand the exit to the pager so the card
                  // slides away after the tap animation has played (J1→J2).
                  if (onExit) onExit(card.id, nextRef, chain.current);
                }
              }}
            >
              <CheckGlyph />
              <span>{t(done ? 'wird.marked' : 'wird.markRead')}</span>
            </button>
            </div>
          </div>
        </div>
      </div>
      {editing && <PortionSheet edit={card.edit} onSave={onSave} onClose={() => setEditing(false)} />}
    </div>
  );
}

/**
 * The card moved on by `n` caught-up days, before the refetch lands: each day
 * takes a planned-size portion, spilling into the next pass at the end. An
 * estimate (portion sizes can vary by a page); the refetch replaces it.
 */
function advance(card: WirdCardData, n: number, locale: 'en' | 'ar') {
  const { passPages, nextPassPages, startIdx, planned } = card.edit;
  const all = [...passPages, ...nextPassPages];
  const s = Math.min(startIdx + n * planned, all.length - 1);
  const e = Math.min(s + planned - 1, all.length - 1);
  const inNext = s >= passPages.length;
  const pagesToGo = inNext ? all.length - s : passPages.length - s;
  return {
    startPage: all[s],
    opening: openingRef(all[s], locale).label,
    closing: closingRef(all[e], locale).label,
    portionRange: s === e ? `${all[s]}` : `${all[s]}–${all[e]}`,
    portionSinglePage: s === e,
    pagesToGo,
  };
}

/** The logo's arch around the portion. The gold rises up both sides as this round is read and meets at the point. */
export function Arch({ share }: { share: number }) {
  const d = 'M1 99V48C1 28 13 20 29 14C40 10 47 6 50 1C53 6 60 10 71 14C87 20 99 28 99 48V99Z';
  const clip = useId();
  return (
    <svg className="wird-arch" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none" aria-hidden>
      <path d={d} strokeWidth={2} className="fill-green-soft stroke-neutral-200" />
      <clipPath id={clip}><rect x="-5" width="110" height="105" transform={`translate(0 ${100 * (1 - share)})`} /></clipPath>
      <path d={d} strokeWidth={3} clipPath={`url(#${clip})`} className="stroke-brand-gold" />
    </svg>
  );
}

/** The last seven days, read or not: between the name and the portion. */
function Week({ edit, doneNow }: { edit: WirdCardData['edit']; doneNow: boolean }) {
  const { t, locale } = useI18n();
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(edit.today, i - 6));
  const initial = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const read = (d: string) => edit.loggedDates.includes(d) || (doneNow && d === edit.today);
  return (
    <div className="wird-week flex flex-col gap-1.5">
      <ol aria-label={t('wird.lastWeek', { n: days.filter(read).length })} className="m-0 p-0 list-none grid grid-cols-7 gap-1.5">
        {days.map((d) => (
          <li key={d} className="flex flex-col items-center gap-1">
            <span aria-hidden className={`flex items-center justify-center w-full max-w-8 aspect-square rounded-full ${read(d) ? 'bg-green-600 text-accent-contrast' : 'bg-neutral-100 text-secondary border border-strong'}${d === edit.today && !read(d) ? ' ring-2 ring-inset ring-green-600' : ''}${d === edit.today && read(d) ? ' ring-2 ring-home-gold ring-offset-2' : ''}`}>
              {read(d) && <Icon name="check" size={14} />}
            </span>
            <span className={`text-meta ${d === edit.today ? 'font-bold text-primary' : 'font-medium text-secondary'}`} title={d === edit.today ? t('wird.entryToday') : undefined}>
              {locale === 'ar' ? initial.format(new Date(`${d}T00:00:00Z`)).replace(/^ال/, '') : initial.format(new Date(`${d}T00:00:00Z`)).slice(0, 2)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
