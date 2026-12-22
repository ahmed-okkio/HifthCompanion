'use client';

import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import { useNow } from '@/hooks/useNow';
import type { OverviewStudent, RosterSignals } from '@/lib/tracker/reads';
import { displayName } from '@/lib/displayName';
import { Chevron, EmptyState, SectionTitle } from './ui';
import ReviewQueue from './ReviewQueue';
import ComingUp from './ComingUp';
import { StudentSummary, needsAttention } from './StudentSummary';

/** All of a teacher's students in one list: who needs something first, then by next session. */
export default function TeacherOverview({ students, signals: all }: { students: OverviewStudent[]; signals: RosterSignals }) {
  const { t } = useI18n();
  const now = useNow(30_000);
  // The queue shows what to review, so the rows below only flag the rest.
  const signals = { ...all, toReview: {} };
  const nextAt = (s: OverviewStudent) => signals.nextSlots[s.id]?.slots.find((x) => !x.canceled)?.scheduled_at;
  const sorted = [...students].sort((a, b) => {
    const [x, y] = [nextAt(a), nextAt(b)].map((iso) => (iso ? Date.parse(iso) : Infinity));
    return x === y ? displayName(a).localeCompare(displayName(b)) : x - y;
  });
  const waiting = sorted.filter((s) => needsAttention(signals, s.id));
  const rest = sorted.filter((s) => !needsAttention(signals, s.id));
  const group = (title: string | null, list: OverviewStudent[]) => list.length > 0 && (
    <section className="flex flex-col gap-2">
      {title && <SectionTitle>{title}</SectionTitle>}
      <div className="row-list grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {list.map((s) => (
          <Link key={s.id} href={`/tracker/${s.circle_id}/student/${s.id}`} className="card flex items-center gap-2 min-w-0 p-4 max-lg:py-3">
            <StudentSummary member={s} signals={signals} now={now} circleName={s.circleName} />
            <Chevron />
          </Link>
        ))}
      </div>
    </section>
  );
  return (
    <div className="flex flex-col gap-5 lg:gap-6 w-full lg:max-w-310 lg:mx-auto">
      {/* On a phone the switcher already names this list. */}
      <h1 className="max-lg:sr-only font-bold tracking-tight text-primary text-heading-m">{t('tracker.allStudents')}</h1>
      {students.length === 0 && <EmptyState>{t('tracker.noStudents')}</EmptyState>}
      <div className="flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6 lg:items-start">
      <div className="flex flex-col gap-5 lg:gap-6 min-w-0">
      <ReviewQueue logs={all.reviews ?? []} students={students} statusesOf={(id) => students.find((s) => s.circle_id === id)?.statuses ?? []} />
      {group(t('waiting.title'), waiting)}
      {group(waiting.length > 0 ? t('tracker.everyoneElse') : all.reviews?.length ? t('tracker.allStudents') : null, rest)}
      </div>
      <ComingUp students={students} signals={all} now={now} />
      </div>
    </div>
  );
}
