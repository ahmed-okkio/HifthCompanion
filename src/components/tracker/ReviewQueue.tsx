'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import { gradeLog } from '@/lib/tracker/actions';
import { displayName } from '@/lib/displayName';
import { fmtDay } from '@/lib/i18n/dates';
import type { MemberWithProfile, ProgressLog, StatusConfig } from '@/types';
import { reviewHref } from './ReaderReview';
import { LogTitle } from './TeacherStudent';
import { mergeLogs } from '@/lib/homework';
import { Avatar, Chevron, Icon, SectionTitle, gradePair } from './ui';

const SHOWN = 4;

/**
 * Every submission waiting on the teacher, graded in place: mark as many rows as you like, then
 * save them together. Nothing is written before Save, so a slipped tap costs nothing.
 */
export default function ReviewQueue({ logs, students, statusesOf, sets = {}, from }: {
  /** Whose mushaf to open for a row; without one the row leads to the student's homework. */
  sets?: Record<string, string>;
  /** The tracker page to come back to. */
  from: string;
  logs: ProgressLog[];
  students: MemberWithProfile[];
  statusesOf: (circleId: string) => StatusConfig[];
}) {
  const { t, locale } = useI18n();
  const [picks, setPicks] = useState<Record<string, string>>({});
  /** Saved, or being saved: gone from the list at once, back with an error if it fails. */
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);

  const waiting = mergeLogs(logs).filter((l) => !sent.has(l.id));
  if (waiting.length === 0) return null;
  const first = waiting.find((l) => sets[l.membership_id]);
  const hrefOf = (l: ProgressLog) => `${reviewHref(sets[l.membership_id], l)}&from=${from}`;
  const picked = waiting.filter((l) => picks[l.id]);

  async function save() {
    const batch = picked.map((l) => l.id);
    setFailed(false);
    setSent((s) => new Set([...s, ...batch]));
    const results = await Promise.allSettled(picked.map((l) => gradeLog(l.parts.map((p) => p.id), { teacher_status: picks[l.id] })));
    const lost = batch.filter((_, i) => results[i].status === 'rejected');
    if (lost.length === 0) return;
    setSent((s) => new Set([...s].filter((id) => !lost.includes(id))));
    setFailed(true);
  }

  return (
    <section className="flex flex-col gap-2 mb-2" data-testid="review-queue">
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>{t('review.title')}</SectionTitle>
        {first && <Link href={hrefOf(first)} className="btn btn-ghost btn-sm -me-2 -my-2 text-green-600 no-underline"><Icon name="book" size={16} />{t('review.start')}</Link>}
      </div>
      <div className="card overflow-hidden">
        <ul className="m-0 p-0 list-none divide-y divide-subtle">
          {(all ? waiting : waiting.slice(0, SHOWN)).map((l) => {
            const m = students.find((s) => s.id === l.membership_id);
            if (!m) return null;
            return (
              <li key={l.id} className="flex max-lg:flex-wrap items-center gap-3 px-4 py-3">
                <Avatar seed={displayName(m)} size={40} />
                <Link href={sets[m.id] ? hrefOf(l) : `/tracker/${m.circle_id}/student/${m.id}?tab=homework`} className="flex flex-col gap-0.5 min-w-0 flex-1 no-underline">
                  <span className="flex items-center gap-1 text-sm font-semibold text-primary"><bdi className="truncate">{displayName(m)}</bdi><Chevron /></span>
                  <span className="text-xs text-secondary"><LogTitle log={l} />{' '}<span className="whitespace-nowrap">· {fmtDay(l.log_date, locale)}</span></span>
                  {l.student_status && <span className="text-xs text-secondary">{t('review.selfRated')} <bdi className="font-semibold text-primary">{l.student_status}</bdi></span>}
                  {l.student_notes && <span dir="auto" className="text-xs text-secondary line-clamp-2">{l.student_notes}</span>}
                </Link>
                <div className="flex gap-2 max-lg:basis-full">
                  {([['fail', 'grade.fail', 'border-danger bg-danger-muted text-danger'], ['pass', 'grade.pass', 'btn-primary']] as const).map(([kind, label, on]) => {
                    const value = gradePair(statusesOf(m.circle_id))[kind];
                    const picked = !!value && picks[l.id] === value;
                    return value && (
                      <button key={kind} type="button" aria-pressed={picked} className={`btn max-lg:flex-1 ${picked ? on : 'btn-outline'}`}
                              onClick={() => setPicks(({ [l.id]: was, ...rest }) => (was === value ? rest : { ...rest, [l.id]: value }))}>
                        {picked && <Icon name={kind === 'pass' ? 'check' : 'x'} size={16} />}{t(label)}
                      </button>
                    );
                  })}
                </div>
              </li>
            );
          })}
        </ul>
        {!all && waiting.length > SHOWN && (
          <button type="button" className="btn btn-ghost w-full rounded-none border-t border-subtle" onClick={() => setAll(true)}>
            {t('review.showAll', { n: waiting.length })}
          </button>
        )}
        {(picked.length > 0 || failed) && (
          <div className="flex items-center justify-end gap-3 border-t border-subtle px-4 py-3">
            {failed && <span role="alert" className="text-small text-danger me-auto">{t('common.failed')}</span>}
            <button type="button" className="btn btn-primary max-lg:w-full" disabled={picked.length === 0} onClick={() => void save()}>
              {t('review.save', { n: picked.length })}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
