'use client';

import { useI18n } from '@/components/I18nProvider';
import type { MemberWithProfile } from '@/types';
import type { RosterSignals } from '@/lib/tracker/reads';
import { displayName } from '@/lib/displayName';
import { fmtTime, fmtWeekday } from '@/lib/i18n/dates';
import { sessionCue } from '@/lib/agenda';
import { Avatar, StatusDot } from './ui';

export const needsAttention = (s: RosterSignals, id: string) => !!(s.toReview[id] || s.overdue[id]);

/** One student as a teacher scans them: who, when next, and what is waiting. */
export function StudentSummary({ member: m, signals, now, circleName }: {
  member: MemberWithProfile;
  signals: RosterSignals;
  /** null until mounted, so the first render matches the server's. */
  now: Date | null;
  /** Named only where students of several circles are listed together. */
  circleName?: string;
}) {
  const { t, locale, fmtNum } = useI18n();
  const active = m.status === 'active';
  // Active students only: "in N min" the hour before, "Now" during the
  // block, then it moves on to their next slot.
  const next = signals.nextSlots[m.id];
  const cue = active && next && now ? sessionCue(next.slots, next.minutes, now) : null;
  const upcoming = !cue && active && next?.slots.find((s) => !s.canceled && (!now || new Date(s.scheduled_at) > now))?.scheduled_at;
  const review = signals.toReview[m.id] ?? 0;
  const overdue = signals.overdue[m.id] ?? 0;
  return (
    <div className="flex items-center gap-3 min-w-0 flex-1">
      <Avatar seed={displayName(m)} size={40} />
      <div className={`flex flex-col gap-0.5 min-w-0 flex-1`}>
        <span className="text-sm font-semibold truncate text-primary">
          <bdi>{displayName(m)}</bdi>
        </span>
        <span className="flex items-center gap-x-1.5 min-w-0 text-xs text-secondary [&>*:not(bdi)]:shrink-0">
        {circleName && <><bdi className="truncate">{circleName}</bdi>{!(upcoming && overdue > 0) && m.status === 'active' && <span aria-hidden>·</span>}</>}
        {/* The overdue mark takes the room of the time, so the circle's name stays whole. */}
        {upcoming && !(circleName && overdue > 0) && (
          <span className="text-xs text-secondary">
            {circleName ? `${fmtWeekday(upcoming, locale, 'short')} ${fmtTime(upcoming, locale)}` : t('tracker.nextAt', { when: `${fmtWeekday(upcoming, locale, 'short')} ${fmtTime(upcoming, locale)}` })}
          </span>
        )}
        {active && !next && <span className="text-xs text-secondary">{t('tracker.noSession')}</span>}
        {/* Active is the default/expected state — no dot needed. Only flag
            pending/blocked, which need teacher attention. */}
        {cue && (
          <span className="flex items-center gap-1.5 text-xs text-green-600">
            <StatusDot color="var(--accent)" />
            {cue.kind === 'now' ? t('agenda.now') : t('agenda.inMinutes', { n: fmtNum(cue.minutes) })}
          </span>
        )}
        {m.status !== 'active' && (
          <span className="text-xs text-secondary">
            {t(m.status === 'pending' ? 'tracker.invitePending' : `tracker.${m.status}`)}
          </span>
        )}
        </span>
      </div>
      <span className="flex flex-col lg:flex-row items-end lg:justify-end gap-1 lg:gap-2 shrink-0">
          {review > 0 && <span className="badge text-micro bg-warning-muted text-warning-strong">{t('tracker.toReview', { n: review })}</span>}
          {overdue > 0 && <span className="badge text-micro bg-danger-muted text-danger">{t('tracker.overdueCount', { n: overdue })}</span>}
      </span>
    </div>
  );
}
