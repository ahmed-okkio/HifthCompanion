'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePathname } from '@/lib/i18n/usePathname';
import { useGoToPage } from '@/hooks/useGoToPage';
import { TOTAL_PAGES } from '@/lib/quran';
import PageNavArrow from '@/components/PageNavArrow';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/query/useQuery';
import { createClient } from '@/lib/supabase/client';
import { loadOverview } from '@/lib/tracker/reads';
import { gradeLog } from '@/lib/tracker/actions';
import { qk } from '@/lib/query/keys';
import { displayName } from '@/lib/displayName';
import { fmtDay } from '@/lib/i18n/dates';
import type { ProgressLog } from '@/types';
import { useI18n } from '@/components/I18nProvider';
import { LogTitle } from './TeacherStudent';
import { mergeLogs } from '@/lib/homework';
import { Avatar, Chevron, Icon, gradePair, pageRange } from './ui';

type Overview = Awaited<ReturnType<typeof loadOverview>>;

/** The student's own mushaf, opened at the submission, with the verdict beside it. */
export const reviewHref = (setId: string, l: ProgressLog) => `/share/${setId}/${l.page_start}?task=review&id=${l.id}`;

/** Back to the list the review was opened from; nothing outside a review. */
export function ReviewBack({ className, withLabel }: { className: string; withLabel?: boolean }) {
  const { t } = useI18n();
  const params = useSearchParams();
  if (params.get('task') !== 'review') return null;
  return (
    <Link href={`/tracker/${params.get('from') ?? 'overview'}`} aria-label={withLabel ? undefined : t('review.back')} className={className}>
      <span className="rotate-180"><Chevron /></span>{withLabel && t('review.back')}
    </Link>
  );
}

/**
 * Teacher: one pass through everything waiting for a grade. Each verdict opens the next
 * submission on that student's pages, marks and notes included.
 */
export default function ReaderReview({ id }: { id: string }) {
  const { t, locale } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const back = useSearchParams().get('from') ?? 'overview';
  const [, , setId, segment] = usePathname().split('/');
  const page = parseInt(segment, 10);
  const { goToPage } = useGoToPage({ basePath: `/share/${setId}` });
  const { data } = useQuery({ queryKey: qk.trackerOverview, queryFn: () => loadOverview(createClient()) });
  const [comment, setComment] = useState({ id, text: '' });
  const [done, setDone] = useState(false);
  if (!data) return null;

  const sets = data.signals.sets ?? {};
  const queue = mergeLogs(data.signals.reviews ?? []).filter((l) => sets[l.membership_id]);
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
    const ids = log!.parts.map((p) => p.id);
    patch((r) => r.filter((x) => !ids.includes(x.id)));
    if (next) router.push(`${reviewHref(sets[next.membership_id], next)}&from=${back}`); else setDone(true);
    gradeLog(ids, { teacher_status: status, teacher_comment: text.trim() || null }).then(
      () => qc.invalidateQueries({ queryKey: ['tracker'] }),
      () => {
        patch((r) => [...log!.parts, ...r]);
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
          <span className="text-meta text-secondary lg:hidden"><LogTitle log={log} /></span>
          {log.student_status && <span className="text-meta text-secondary lg:hidden">{t('review.selfRated')} <bdi className="font-semibold text-primary">{log.student_status}</bdi></span>}
          <span className="text-meta text-secondary truncate max-lg:hidden"><bdi>{student.circleName}</bdi>{queue.length > 1 && <> · {t('review.left', { n: queue.length })}</>}</span>
        </span>
        <span dir="ltr" className="flex lg:hidden -me-2">
          <PageNavArrow direction="left" className="size-11" disabled={page >= TOTAL_PAGES} aria-label={t('reader.nextPage')} onClick={() => void goToPage(page + 1)} />
          <PageNavArrow direction="right" className="size-11" disabled={page <= 1} aria-label={t('reader.prevPage')} onClick={() => void goToPage(page - 1)} />
        </span>
      </div>
      <div className="max-lg:order-1 flex flex-col gap-1 border-t border-subtle pt-3">
        <span className="max-lg:hidden text-small font-semibold text-primary"><LogTitle log={log} /></span>
        <span className="text-meta text-secondary">{pageRange(t, log.page_start, log.page_end)} · {fmtDay(log.log_date, locale)}</span>
        {log.student_status && <span className="max-lg:hidden text-small text-secondary">{t('review.selfRated')} <bdi className="font-semibold text-primary">{log.student_status}</bdi></span>}
        {log.student_notes && <p dir="auto" className="m-0 mt-1 rounded-md bg-neutral-50 px-3 py-2 text-small text-primary">{log.student_notes}</p>}
      </div>
      <input value={text} onChange={(e) => setComment({ id, text: e.target.value })} aria-label={t('review.comment')} placeholder={t('review.comment')} className="input max-lg:order-1" />
      <div className="flex gap-2">
        {pair.fail && <button type="button" className="btn btn-outline flex-1" onClick={() => grade(pair.fail!)}>{t('grade.fail')}</button>}
        {pair.pass && <button type="button" className="btn btn-primary flex-1" onClick={() => grade(pair.pass!)}><Icon name="check" size={16} />{t('grade.pass')}</button>}
      </div>
    </div>
  );
}
