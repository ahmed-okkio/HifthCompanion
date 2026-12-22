'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import { gradeLog } from '@/lib/tracker/actions';
import { displayName } from '@/lib/displayName';
import { fmtDay } from '@/lib/i18n/dates';
import type { MemberWithProfile, ProgressLog, StatusConfig } from '@/types';
import { LogTitle } from './TeacherStudent';
import { Avatar, GradeButtons, SectionTitle } from './ui';

const SHOWN = 4;

/**
 * Every submission waiting on the teacher, graded in place: mark as many rows as you like, then
 * save them together. Nothing is written before Save, so a slipped tap costs nothing.
 */
export default function ReviewQueue({ logs, students, statusesOf }: {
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

  const waiting = logs.filter((l) => !sent.has(l.id));
  if (waiting.length === 0) return null;
  const picked = waiting.filter((l) => picks[l.id]);

  async function save() {
    const batch = picked.map((l) => l.id);
    setFailed(false);
    setSent((s) => new Set([...s, ...batch]));
    const results = await Promise.allSettled(batch.map((id) => gradeLog(id, { teacher_status: picks[id] })));
    const lost = batch.filter((_, i) => results[i].status === 'rejected');
    if (lost.length === 0) return;
    setSent((s) => new Set([...s].filter((id) => !lost.includes(id))));
    setFailed(true);
  }

  return (
    <section className="flex flex-col gap-2 mb-2" data-testid="review-queue">
      <SectionTitle>{t('review.title')}</SectionTitle>
      <div className="card overflow-hidden">
        <ul className="m-0 p-0 list-none divide-y divide-subtle">
          {(all ? waiting : waiting.slice(0, SHOWN)).map((l) => {
            const m = students.find((s) => s.id === l.membership_id);
            if (!m) return null;
            return (
              <li key={l.id} className="flex items-center gap-3 px-4 py-3">
                <Avatar seed={displayName(m)} size={40} />
                <Link href={`/tracker/${m.circle_id}/student/${m.id}`} className="flex flex-col gap-0.5 min-w-0 flex-1 no-underline">
                  <span className="text-sm font-semibold text-primary truncate"><bdi>{displayName(m)}</bdi></span>
                  <span className="text-xs text-secondary"><LogTitle log={l} /> · {fmtDay(l.log_date, locale)}</span>
                  {l.student_notes && <span dir="auto" className="text-xs text-secondary line-clamp-2">{l.student_notes}</span>}
                </Link>
                <GradeButtons statuses={statusesOf(m.circle_id)} value={picks[l.id] ?? null}
                              onPick={(label) => setPicks(({ [l.id]: was, ...rest }) => (was === label ? rest : { ...rest, [l.id]: label }))} />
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
