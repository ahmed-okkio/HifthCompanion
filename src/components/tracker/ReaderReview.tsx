'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { loadOverview } from '@/lib/tracker/reads';
import { gradeLog } from '@/lib/tracker/actions';
import { qk } from '@/lib/query/keys';
import { displayName } from '@/lib/displayName';
import { fmtDay } from '@/lib/i18n/dates';
import type { ProgressLog } from '@/types';
import { useI18n } from '@/components/I18nProvider';
import { LogTitle } from './TeacherStudent';
import { Avatar, Icon, gradePair, pageRange } from './ui';

type Overview = Awaited<ReturnType<typeof loadOverview>>;

/** The student's own mushaf, opened at the submission, with the verdict beside it. */
export const reviewHref = (setId: string, l: ProgressLog) => `/share/${setId}/${l.page_start}?task=review&id=${l.id}`;

/**
 * Teacher: one pass through everything waiting for a grade. Each verdict opens the next
 * submission on that student's pages, marks and notes included.
 */
export default function ReaderReview({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const back = useSearchParams().get('from') ?? 'overview';
  const { data } = useQuery({ queryKey: qk.trackerOverview, queryFn: () => loadOverview(createClient()) });
  const [comment, setComment] = useState({ id, text: '' });
  const [done, setDone] = useState(false);
  if (!data) return null;

  const sets = data.signals.sets ?? {};
  const queue = (data.signals.reviews ?? []).filter((l) => sets[l.membership_id]);
  const log = queue.find((l) => l.id === id);
  const student = data.students.find((s) => s.id === log?.membership_id);
  if (!log || !student) {
    return (
      <div data-testid="reader-review" className="card flex flex-col gap-3 px-4 py-4 mb-4 max-lg:-mt-4">
        <span role="status" className="flex items-center gap-2 text-body font-bold text-primary"><span className="text-green-600"><Icon name="check" size={20} /></span>{t(done ? 'review.allDone' : 'review.gone')}</span>
        <Link href={`/tracker/${back}`} className="btn btn-primary no-underline">{t('review.back')}</Link>
      </div>
    );
  }
  const text = comment.id === id ? comment.text : '';
  const pair = gradePair(student.statuses);
  const at = queue.indexOf(log);

  function grade(status: string) {
    const next = queue[at + 1] ?? queue[at - 1];
    const patch = (reviews: (r: ProgressLog[]) => ProgressLog[]) => qc.setQueryData<Overview>(qk.trackerOverview,
      (d) => d && { ...d, signals: { ...d.signals, reviews: reviews(d.signals.reviews ?? []) } });
    // Optimistic: the next submission opens at once; a failed grade comes back to the list and says so.
    patch((r) => r.filter((x) => x.id !== log!.id));
    if (next) router.push(`${reviewHref(sets[next.membership_id], next)}&from=${back}`); else setDone(true);
    gradeLog(log!.id, { teacher_status: status, teacher_comment: text.trim() || null }).then(
      () => qc.invalidateQueries({ queryKey: ['tracker'] }),
      () => {
        patch((r) => [log!, ...r]);
        setDone(false);
        window.alert(t('review.failed', { name: displayName(student!) }));
      },
    );
  }

  return (
    <div data-testid="reader-review" className="card flex flex-col gap-3 px-4 py-4 mb-4 max-lg:-mt-4">
      <div className="flex items-center gap-3">
        <Avatar seed={displayName(student)} size={40} />
        <span className="flex flex-col min-w-0 flex-1">
          <span className="text-body font-bold text-primary truncate"><bdi>{displayName(student)}</bdi></span>
          <span className="text-meta text-secondary truncate"><bdi>{student.circleName}</bdi></span>
        </span>
        {queue.length > 1 && <span className="text-meta text-secondary whitespace-nowrap">{t('review.left', { n: queue.length })}</span>}
      </div>
      <div className="max-lg:order-1 flex flex-col gap-1 border-t border-subtle pt-3">
        <span className="text-small font-semibold text-primary"><LogTitle log={log} /></span>
        <span className="text-meta text-secondary">{pageRange(t, log.page_start, log.page_end)} · {fmtDay(log.log_date, locale)}</span>
        {log.student_status && <span className="text-small text-secondary">{t('review.selfRated')} <bdi className="font-semibold text-primary">{log.student_status}</bdi></span>}
        {log.student_notes && <p dir="auto" className="m-0 mt-1 rounded-md bg-neutral-50 px-3 py-2 text-small text-primary">{log.student_notes}</p>}
      </div>
      <input value={text} onChange={(e) => setComment({ id, text: e.target.value })} aria-label={t('grade.comment')} placeholder={t('grade.comment')} className="input max-lg:order-1" />
      <div className="flex gap-2">
        {pair.fail && <button type="button" className="btn btn-outline flex-1" onClick={() => grade(pair.fail!)}>{t('grade.fail')}</button>}
        {pair.pass && <button type="button" className="btn btn-primary flex-1" onClick={() => grade(pair.pass!)}><Icon name="check" size={16} />{t('grade.pass')}</button>}
      </div>
    </div>
  );
}
