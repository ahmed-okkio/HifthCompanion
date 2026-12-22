'use client';

import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import type { MemberWithProfile } from '@/types';
import type { RosterSignals } from '@/lib/tracker/reads';
import { displayName } from '@/lib/displayName';
import { fmtRelativeDay, fmtTime } from '@/lib/i18n/dates';
import { DateChip, SectionTitle } from './ui';

/** Desktop, beside the roster: the next lessons across these students, soonest first. */
export default function ComingUp({ students, signals, now }: { students: MemberWithProfile[]; signals: RosterSignals; now: Date | null }) {
  const { t, locale } = useI18n();
  if (!now) return null;
  const next = students.flatMap((m) => (signals.nextSlots[m.id]?.slots ?? [])
    .filter((s) => !s.canceled && new Date(s.scheduled_at) > now)
    .map((s) => ({ m, at: s.scheduled_at })))
    .sort((a, b) => a.at.localeCompare(b.at)).slice(0, 5);
  if (next.length === 0) return null;
  return (
    <aside className="max-lg:hidden flex flex-col gap-2">
      <SectionTitle>{t('sessions.upcomingWeek')}</SectionTitle>
      <ul className="card m-0 p-0 list-none divide-y divide-subtle overflow-hidden">
        {next.map(({ m, at }) => (
          <li key={m.id + at}>
            <Link href={`/tracker/${m.circle_id}/student/${m.id}`} className="flex items-center gap-3 px-3 py-2.5 no-underline hover:bg-accent-muted">
              <DateChip iso={at} locale={locale} />
              <span className="flex flex-col min-w-0">
                <span className="text-small font-semibold text-primary truncate"><bdi>{displayName(m)}</bdi></span>
                <span className="text-meta text-secondary first-letter:uppercase">{fmtRelativeDay(at, locale, now)} · {fmtTime(at, locale)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </aside>
  );
}
