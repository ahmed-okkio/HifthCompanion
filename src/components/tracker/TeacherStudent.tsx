'use client';

import { RowMenu } from '@/components/wird/ManageList';
import { setMembershipStatus, createAdhocSession, materializeSession, rescheduleSession, setSchedule, setSessionAttendance, setSessionCanceled, prescribeHomework, editDeadline, deleteHomework, gradeLog, logAndReview, assignSubstitutes, removeSubstitution, scheduleExam, gradeExam, deleteExam, rescheduleExam } from '@/lib/tracker/actions';
import { Fragment, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNow } from '@/hooks/useNow';
import { useIsMobile } from '@/hooks/useIsMobile';
import { fmtDate, fmtDay, fmtRelativeDay, fmtTime, fmtWeekday } from '@/lib/i18n/dates';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/components/I18nProvider';
import type {
  AgendaTask, AttendanceStatus, Circle, Exam, ExamStatus, Homework, LogType, MemberWithProfile,
  ProgressLog, Recurrence, Session, StatusConfig,
} from '@/types';
import { DEFAULT_SESSION_MINUTES, SESSION_LENGTHS } from '@/types';
import { displayName } from '@/lib/displayName';
import { sectionSessions, floatingNow, nextSessionDate, shiftRule, type SessionSlot } from '@/lib/recurrence';
import { SubAssignForm, CoveredBy, AttributionProvider, Attribution } from './subs';
import type { NoteWithAuthor } from '@/lib/services/membershipNotes';
import NotesThread from './NotesThread';
import {
  homeworkStatus, doneLogCount, aggregateStatus, groupHomework, homeworkEntryLabel, homeworkTarget, type HomeworkStatus,
} from '@/lib/homework';
import { AYAH_COUNTS, TOTAL_JUZ, TOTAL_PAGES, TOTAL_SURAHS, getSurahName, getSurahForPage, spreadUrl } from '@/lib/quran';
import { useSynced,
  SectionTitle, EmptyState, Avatar, StatCard, Ring, StatusDot, DateChip, TabBar, RowActions, DateField,
  SurahCombobox, SegmentedControl, HOMEWORK_STATUS_STYLE, MushafLink, Chevron, Icon, TimeSelect, GradeButtons, GradeMark, gradePair,
  ActionButton, FormSheet, pageRange, isPending, vt, vtName,
} from './ui';
import StudentSwitcher from './StudentSwitcher';
import { attendanceStats } from '@/lib/analytics';
import { isLive } from '@/lib/agenda';
import AgendaPanel from './AgendaPanel';
import MarkedPagesList from '@/components/MarkedPagesList';
import type { MarkedPage } from '@/lib/markedPages';
import type { StudentWirdSummary } from '@/lib/services/wird';
import { localDate } from '@/lib/localDate';

const LOG_TYPES: LogType[] = ['memorization', 'general_revision'];
const ATT_STATUSES: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];
const today = () => localDate();

/** Postgres and recurringSlots format the same instant differently — compare by
 *  epoch ms, the way sectionSessions dedups (T6). */
const instantKey = (iso: string) => String(new Date(iso).getTime());

/** Stand-in row for a slot that is still virtual, so an optimistic cancel/mark
 *  has something to render before the real row exists. Replaced by the stored
 *  row as soon as the write returns. */
export function placeholderRow(membershipId: string, scheduledAt: string): Session {
  return {
    id: `pending-${instantKey(scheduledAt)}`,
    membership_id: membershipId,
    scheduled_at: scheduledAt,
    is_adhoc: false,
    canceled: false,
    attendance_status: null,
    moved_from: null,
    created_at: new Date().toISOString(),
  };
}

/** Replace the row at `row`'s instant (or the one it was moved from), else add
 *  it. Keyed by instant, not id, so a placeholder swaps cleanly for the real row. */
export function upsertByInstant(rows: Session[], row: Session): Session[] {
  const targets = new Set([instantKey(row.scheduled_at), ...(row.moved_from ? [instantKey(row.moved_from)] : [])]);
  // Exactly one row is replaced: the same id if we have it, else the first at a
  // matching instant. Never both, so rescheduling onto an occupied instant can't
  // swallow the session already sitting there.
  const i = rows.findIndex((r) => r.id === row.id);
  const at = i >= 0 ? i : rows.findIndex((r) => targets.has(instantKey(r.scheduled_at)));
  const next = at >= 0
    ? rows.map((r, j) => (j === at ? { ...r, ...row } : r))
    : [...rows, row];
  return next.sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
}

/**
 * The teacher's control surface for ONE active student (D1/D4/D5, E1/E5, G1, H1-H3).
 * Everything here is per-membership; the student's own self-service view is M6.
 */
export default function TeacherStudent({
  circle,
  member,
  initialSessions,
  defaultSetId,
  initialHomework,
  logs,
  memorized,
  initialNotes,
  initialExams,
  markedPages,
  subByInstant,
  actorNames,
  initialAgenda,
  wirdSummary,
}: {
  circle: Circle;
  member: MemberWithProfile;
  initialSessions: Session[];
  defaultSetId: string | null;
  initialHomework: Homework[];
  logs: ProgressLog[];
  /** Juz/surah totals from the student's persistent user_hifth profile. */
  memorized: { pages: number; surahs: number };
  initialNotes: NoteWithAuthor[];
  initialExams: Exam[];
  /** PRD 0009 C1: default-set marked pages, read-only here. */
  markedPages: MarkedPage[];
  /** 0013 F5: sub name keyed by session instant (ms). */
  subByInstant?: Record<string, string>;
  /** 0013 E4/E5: actor id → name for attendance/grade attribution. */
  actorNames?: Record<string, string>;
  /** 0014 E5/E6: teacher-private agenda rows, already sectioned by the service. */
  initialAgenda?: AgendaTask[];
  /** 0015 L1/D17: read-only merged wird summary; null when the student has no wirds (L4). */
  wirdSummary?: StudentWirdSummary | null;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  // 0014 D5/E1: Agenda is the landing tab, and it never depends on the clock.
  const [tab, setTab] = useState(useSearchParams().get('tab') ?? 'agenda');
  // 0014 I1: shared by both StudentSessions mounts — see useSessionsState.
  const sessionsState = useSessionsState(initialSessions, member.schedule);
  // Homework/logs live here too, so the KPI + Agenda counts move with them.
  const homeworkState = useHomeworkState(initialHomework, logs, circle.teacher_statuses);
  // Annotations live in the desktop profile column; below lg they become a tab.
  const isMobile = useIsMobile();
  const hasExtras = !isMobile && (!!wirdSummary || markedPages.length > 0);

  // Deactivate lives here (student profile) only, grey + confirm-gated, so it
  // can't be hit by accident from the roster. Redirects back to the circle.
  async function handleDeactivate() {
    if (!window.confirm(t('tracker.deactivateConfirm'))) return;
    await setMembershipStatus(member.id, 'blocked');
    router.push(`/tracker/${circle.id}`);
  }
  // Attendance rows for analytics live on the session row now (D3) — derive them.
  const attendance = useMemo(
    () => sessionsState.sessions.filter((s) => s.attendance_status).map((s) => ({ status: s.attendance_status! })),
    [sessionsState.sessions],
  );


  return (
    <AttributionProvider teacherId={circle.teacher_id} names={actorNames ?? {}}>
    <div className="grid grid-cols-1 xl:grid-cols-[210px_minmax(0,1fr)] gap-3 lg:gap-5 lg:w-full lg:max-w-310 lg:mx-auto">
      <Link href={`/tracker/${circle.id}`} className="hidden lg:inline-flex xl:col-span-2 justify-self-start btn btn-ghost btn-sm -ms-3 -mb-2 no-underline">
        <span className="inline-flex rtl:-scale-x-100"><Icon name="back" size={16} /></span><bdi>{circle.name}</bdi>
      </Link>
      <StudentSwitcher circleId={circle.id} current={member.id} />
      {/* Left sidebar — profile identity + KPIs + Mushaf (Pr1); stacks on top on mobile (Pr2) */}
      <div className="flex flex-col gap-3 lg:gap-5 min-w-0">
      <StudentProfileCard
        name={displayName(member)} circleName={circle.name} defaultSetId={defaultSetId}
        memorized={memorized} attendance={attendance}
        wirdSummary={wirdSummary}
        menu={member.status === 'active' && (
          <RowMenu label={t('annot.moreActions')}>
            <button type="button" role="menuitem" className="menu-item menu-item-danger" onClick={handleDeactivate}>{t('tracker.deactivate')}</button>
          </RowMenu>
        )}
      />

      <div className={hasExtras ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-5 items-start' : 'contents'}>
      {/* The feed: tabs + panels */}
      <div className="flex flex-col gap-4 lg:gap-5 min-w-0">
        <TabBar
          tabs={[
            { key: 'agenda', label: t('agenda.tab') },
            { key: 'sessions', label: t('sessions.tabSessions') },
            { key: 'homework', label: t('homework.title') },
            { key: 'notes', label: t('thread.title') },
            ...(isMobile ? [] : [{ key: 'settings', label: t('common.settings') }]),
          ]}
          active={tab}
          onSelect={setTab}
        />

        {tab === 'agenda' && (
          <AgendaPanel
            membershipId={member.id}
            initial={initialAgenda ?? []}
            /* H2: live rule, so clearing the schedule swaps the card for the link. */
            beside={!isMobile && !hasExtras}
            hasSchedule={sessionsState.weekdays.length > 0}
            /* F7: already-loaded props, no extra fetch. */
            context={{ homework: homeworkState.items, logs: homeworkState.logRows, sessions: sessionsState.sessions, exams: initialExams, teacherStatuses: circle.teacher_statuses }}
            onNavigate={setTab}
            /* E2/E3: the same StudentSessions component, rendering only its Next
               card — not a second copy of it. */
            sessionCard={
              <StudentSessions
                part="next"
                membershipId={member.id}
                state={sessionsState}
                subByInstant={subByInstant}
              />
            }
          />
        )}
        {tab === 'sessions' && (
          <StudentSessions
            part="rest"
            membershipId={member.id}
            state={sessionsState}
            subByInstant={subByInstant}
          />
        )}
        {tab === 'homework' && (
          <div className={hasExtras ? 'contents' : 'contents lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:gap-6 lg:items-start'}>
          <HomeworkPanel
            membershipId={member.id} state={homeworkState} teacherStatuses={circle.teacher_statuses}
            setId={defaultSetId}
            /* Work set today is due at the next lesson (the form still overrides). */
            defaultDeadline={nextSessionDate(sessionsState.rule, sessionsState.sessions) ?? ''}
          />
          <ExamsPanel membershipId={member.id} initial={initialExams} locale={locale} setId={defaultSetId} />
          </div>
        )}
        {tab === 'notes' && <NotesThread membershipId={member.id} initial={initialNotes} />}
        {isMobile && tab === 'notes' && (
          <div className="card flex flex-col gap-2 pt-4 px-0 pb-2">
            <div className="px-4"><SectionTitle>{t('reader.marked')}</SectionTitle></div>
            <div className="overflow-y-auto thin-scroll max-h-100">
              <MarkedPagesList
                rows={markedPages}
                hrefFor={defaultSetId ? (page) => `/share/${defaultSetId}/${spreadUrl(page)}` : undefined}
              />
            </div>
          </div>
        )}
        {tab === 'settings' && (
          <div className="card flex flex-col gap-3 py-4 px-5">
            <SectionTitle>{t('common.settings')}</SectionTitle>
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="text-sm font-semibold text-primary">
                  {t('tracker.deactivate')}
                </span>
                <span className="text-xs text-muted">
                  {t('tracker.deactivateHint')}
                </span>
              </div>
              {member.status === 'active' ? (
                <ActionButton onClick={handleDeactivate} className="btn btn-ghost btn-sm shrink-0 text-muted">
                  {t('tracker.deactivate')}
                </ActionButton>
              ) : (
                <span className="badge badge-muted shrink-0">{t(`tracker.${member.status}`)}</span>
              )}
            </div>
          </div>
        )}
      </div>
      {hasExtras && <StudentExtras defaultSetId={defaultSetId} markedPages={markedPages} wirdSummary={wirdSummary} />}
      </div>
      </div>
    </div>
    </AttributionProvider>
  );
}

// --- Profile stat block: compact ring tile + colored attendance line ---------

/**
 * Profile identity + KPIs + Mushaf sidebar. Shared by the teacher's student
 * detail view and the student's own self-service view (same three cards).
 */
export function StudentProfileCard({
  name, circleName, defaultSetId, memorized, attendance, openHomework, wirdSummary, menu, self, children,
}: {
  /** Phone header ⋯ menu (teacher: Deactivate). */
  menu?: ReactNode;
  /** The student's own view: a phone drops the name row (their circle is already picked above). */
  self?: boolean;
  name: string;
  circleName: string;
  defaultSetId: string | null;
  /** Omit where the viewer can't read the student's hifth profile (a covering
   *  sub): the juz/surah rings are then hidden rather than shown as zeros. */
  memorized?: { pages: number; surahs: number };
  attendance: { status: AttendanceStatus }[];
  /** Omit to hide the Homework-due card (the student's own view). */
  openHomework?: number;
  /** Extra card in the KPI slot (student view: Next session). */
  children?: ReactNode;
  /** 0015 L1/L3: teacher-only read-only wird summary; omitted for self-view and subs.
   *  Null (no wirds) renders no card (L4). */
  wirdSummary?: StudentWirdSummary | null;
}) {
  const { t, fmtNum } = useI18n();
  const att = useMemo(() => attendanceStats(attendance), [attendance]);
  const isMobile = useIsMobile();

  // Phone: who this is on one line and the numbers on the next, so the work starts on the first screen.
  if (isMobile) {
    const since = wirdSummary?.days_since_last;
    const stats: [label: string, value: string][] = [];
    if (memorized) {
      stats.push([t('stats.pages'), t('analytics.ofTotal', { n: fmtNum(memorized.pages), total: fmtNum(TOTAL_PAGES) })]);
      if (!wirdSummary) stats.push([t('analytics.surahs'), fmtNum(memorized.surahs)]);
    }
    stats.push([t('stats.attendance'), att.marked === 0 ? '–' : `${fmtNum(Math.round(att.rate * 100))}${t('analytics.percent')}`]);
    if (wirdSummary) stats.push([t('stats.lastWird'), since == null ? t('wird.summaryNever')
      : since === 0 ? t('wird.summaryToday') : since === 1 ? t('wird.summaryYesterday') : t('wird.summaryDaysAgo', { n: since })]);
    return (
      <aside className={`card flex p-0 ${self ? '' : 'order-first flex-col'}`}>
        {self ? <h1 className="sr-only">{name}</h1> : (
        <div className="flex items-center gap-3 py-3 px-4">
          <Avatar seed={name} size={44} />
          <div className="flex flex-col min-w-0 flex-1">
            {/* The app bar already shows the name. */}
            <h1 className="sr-only">{name}</h1>
            <span className="text-small font-medium text-secondary truncate"><bdi>{circleName}</bdi></span>
          </div>
          <MushafButton setId={defaultSetId} />
          {menu}
        </div>
        )}
        <dl className={`m-0 flex flex-1 ${self ? '' : 'border-t border-subtle'}`}>
          {stats.map(([label, value], i) => (
            <div key={label} className={`flex flex-1 flex-col-reverse items-center justify-end min-w-0 py-2 px-1 text-center ${i > 0 ? 'border-s border-subtle' : ''}`}>
              <dt className="text-meta text-secondary">{label}</dt>
              <dd className="m-0 text-small font-bold text-primary whitespace-nowrap">{value}</dd>
            </div>
          ))}
        </dl>
      </aside>
    );
  }

  if (!self) {
    const stats: [label: string, value: string][] = [
      ...(memorized ? [[t('stats.pages'), t('analytics.ofTotal', { n: fmtNum(memorized.pages), total: fmtNum(TOTAL_PAGES) })], [t('analytics.surahs'), fmtNum(memorized.surahs)]] as [string, string][] : []),
      [t('stats.attendance'), att.marked === 0 ? '–' : `${fmtNum(Math.round(att.rate * 100))}${t('analytics.percent')}`],
      ...(openHomework !== undefined ? [[t('homework.openHomework'), fmtNum(openHomework)]] as [string, string][] : []),
    ];
    return (
      <header className="card flex items-center gap-4 px-5 py-4">
        <Avatar seed={name} size={48} />
        <div className="flex flex-col min-w-0 flex-1">
          <h1 className="m-0 font-bold tracking-tight break-words text-primary text-heading-m">{name}</h1>
          <span className="text-small text-secondary truncate"><bdi>{circleName}</bdi></span>
        </div>
        <dl className="m-0 flex shrink-0 divide-x rtl:divide-x-reverse divide-subtle">
          {stats.map(([label, value]) => (
            <div key={label} className="flex flex-col-reverse justify-end px-5">
              <dt className="text-meta text-secondary">{label}</dt>
              <dd className="m-0 text-body font-bold text-primary whitespace-nowrap tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <MushafButton setId={defaultSetId} />
      </header>
    );
  }

  return (
    <aside className="flex flex-col gap-3 self-start">
      {/* Your own page: what is coming up leads, not your own name; the circle's header is above. */}
      {children}
      <div className="card flex flex-col gap-3 p-4">
        {memorized && (<>
          <div className="grid grid-cols-2 gap-2">
            <RingTile value={memorized.pages} max={TOTAL_PAGES} label={t('stats.pages')} />
            <RingTile value={memorized.surahs} max={TOTAL_SURAHS} label={t('analytics.surahs')} />
          </div>
          <div className="h-px bg-subtle" />
        </>)}
        <AttendanceLine marked={att.marked} rate={att.rate} />
      </div>
    </aside>
  );
}

/** Beside the feed on desktop, when there is something to show: the student's wirds and marked pages. */
function StudentExtras({ defaultSetId, markedPages, wirdSummary }: { defaultSetId: string | null; markedPages: MarkedPage[]; wirdSummary?: StudentWirdSummary | null }) {
  const { t } = useI18n();
  return (
    <aside className="flex flex-col gap-3">
      {/* 0015 L1–L4: read-only merged wird summary, only present for a teacher of an
          active membership (page passes it on that branch alone). Null → no card (L4). */}
      {wirdSummary && (
        <div className="card flex flex-col gap-3 p-4">
          <SectionTitle>{t('wird.summaryTitle')}</SectionTitle>
          {wirdSummary.wirds.map((w) => (
            <div key={w.id} className="flex items-center gap-3">
              <span className="flex-1 min-w-0 truncate text-xs font-semibold text-secondary">{w.name}</span>
              <div className="flex gap-1">
                {w.week.map((done, i) => (
                  <span
                    key={i}
                    data-done={done || undefined}
                    className={`size-4 rounded-xs ${done ? 'bg-green-600' : 'bg-neutral-200'}`}
                  />
                ))}
              </div>
            </div>
          ))}
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-secondary">{t('wird.summaryLastActive')}</span>
            <span className="text-muted">
              {wirdSummary.days_since_last === null ? t('wird.summaryNever')
                : wirdSummary.days_since_last === 0 ? t('wird.summaryToday')
                : wirdSummary.days_since_last === 1 ? t('wird.summaryYesterday')
                : t('wird.summaryDaysAgo', { n: wirdSummary.days_since_last })}
            </span>
          </div>
        </div>
      )}

      {/* PRD 0009 C1/C3: default-set marked pages, read-only. Empty set → no card. */}
      {markedPages && markedPages.length > 0 && (
        <div className={`card flex-col gap-2 flex pt-4 px-0 pb-2`}>
          <div className="px-4"><SectionTitle>{t('reader.marked')}</SectionTitle></div>
          <div className="overflow-y-auto thin-scroll max-h-80">
            <MarkedPagesList
              rows={markedPages}
              hrefFor={defaultSetId ? (page) => `/share/${defaultSetId}/${spreadUrl(page)}` : undefined}
            />
          </div>
        </div>
      )}
    </aside>
  );
}

/** Ring above value/label, centered — the side-by-side variant. */
function RingTile({ value, max, label }: { value: number; max: number; label: string }) {
  const { fmtNum } = useI18n();
  return (
    <div className="flex flex-col items-center text-center gap-1.5 py-1 px-0">
      <Ring value={value} max={max} size={52} />
      <span className="font-bold leading-tight text-primary text-body">
        {fmtNum(value)} / {fmtNum(max)}
      </span>
      <span className="text-xs text-muted">{label}</span>
    </div>
  );
}

/** "Attendance: Good" with a color keyed to the rate. */
function AttendanceLine({ marked, rate }: { marked: number; rate: number }) {
  const { t, fmtNum } = useI18n();
  if (marked === 0) {
    return (
      <div className="flex items-center justify-between text-xs text-muted">
        <span className="font-semibold text-secondary">{t('analytics.attendance')}</span>
        <span>{t('analytics.attNone')}</span>
      </div>
    );
  }
  const [key, color] =
    rate >= 0.85 ? ['analytics.attGood', 'var(--success)'] as const
    : rate >= 0.6 ? ['analytics.attFair', 'var(--warning-strong)'] as const
    : ['analytics.attLow', 'var(--danger)'] as const;
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="font-semibold text-secondary">{t('analytics.attendance')}</span>
      {/* eslint-disable-next-line shadcn/no-inline-styles -- colour from status data */}
      <span className="flex items-center gap-1.5 font-semibold" style={{ color }}>
        <StatusDot color={color} />
        <span className="sr-only">{t(key)}</span>{fmtNum(Math.round(rate * 100))}{t('analytics.percent')}
      </span>
    </div>
  );
}

// --- Mushaf button (H1/H2/H3) -------------------------------------------------

// Exported for SubStudent (0013 C5) — same read-only /share entry point.
export function MushafButton({ setId }: { setId: string | null }) {
  const { t } = useI18n();
  // No default set → disabled, no crash (H3). Resolved per render so it follows
  // the student's current default (H2).
  if (!setId) {
    return (
      <span className="btn btn-ghost btn-sm opacity-50 cursor-default">
        {t('tracker.noDefaultSet')}
      </span>
    );
  }
  return (
    <a href={`/share/${setId}`} title={t('tracker.mushaf')} className="btn btn-outline btn-sm max-lg:flex-col max-lg:gap-0.5 max-lg:px-2">
      {/* Open-book glyph reused from NavRail's IconSurahs (M1). */}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
        <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
      </svg>
      {/* Phone: label under the icon, so the name keeps its room beside the ⋯. */}
      <span className="max-lg:text-micro max-lg:leading-none">{t('tracker.mushaf')}</span>
    </a>
  );
}

// --- Sessions: weekly slot + attendance + ad-hoc (D1/D4/D5) -------------------

/**
 * 0014 I1: session state lives in the parent, not in `StudentSessions`, because
 * that component now mounts twice (Agenda's Next card + the Sessions tab) and a
 * tab switch unmounts one of them. Anything a mutation writes — rows, substitute
 * overrides, the post-resolve hold, the schedule draft — has to outlive that unmount or
 * the other mount rebuilds from the stale server props.
 * ponytail: local component state, not router.refresh() — refresh would discard
 * the optimistic update and fight the 3s hold.
 */
type SessionsState = ReturnType<typeof useSessionsState>;

function useSessionsState(
  initial: Session[],
  initialSchedule: Recurrence | null,
) {
  const [sessions, setSessions] = useSynced(initial);
  const [subOverride, setSubOverride] = useState<Record<string, string | null>>({});
  // Instants (epoch ms) that just became resolved — marked or cancelled — and
  // are being kept in place for a beat so the change is visible before the row
  // reflows into History (T5 linger). Keyed by instant, not row id, so it
  // survives an optimistic row being swapped for the stored one mid-hold.
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const hold = useCallback((key: string) => {
    setHeld((p) => new Set(p).add(key));
    setTimeout(() => vt(() => setHeld((p) => {
      const next = new Set(p);
      next.delete(key);
      return next;
    })), HOLD_MS);
  }, []);
  // Saved rules are UTC (fixed instant); the editor shows the teacher's own clock.
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [local] = useState(() => initialSchedule && shiftRule(initialSchedule, tz));
  const [weekdays, setWeekdays] = useState<number[]>(local?.weekdays ?? []);
  const [time, setTime] = useState(local?.time ?? '17:00');
  const [minutes, setMinutes] = useState(initialSchedule?.minutes ?? DEFAULT_SESSION_MINUTES);
  const rule = weekdays.length ? shiftRule({ weekdays, time, timezone: tz, minutes }, 'UTC') : null;
  return {
    sessions, setSessions, subOverride, setSubOverride, held, hold,
    weekdays, setWeekdays, time, setTime, minutes, setMinutes, rule,
  };
}

/** How long a just-resolved row stays put before it reflows into History. */
const HOLD_MS = 3000;

/**
 * 0014 D6/E2/E3: one component, two mount points. `part="next"` renders only the
 * Next-session card (it lives in the Agenda tab now); `part="rest"` renders the
 * schedule editor plus the Upcoming/History sub-tabs. All the behavior —
 * `ensureRow`/`materializeSession`, the post-resolve hold, reschedule, cancel,
 * substitute assignment — is shared, so there is exactly one code path for it.
 */
function StudentSessions({
  membershipId, state, subByInstant, part = 'rest',
}: {
  membershipId: string;
  /** 0014 I1: owned by TeacherStudent so a tab switch (unmount) never resets it. */
  state: SessionsState;
  subByInstant?: Record<string, string>;
  part?: 'next' | 'rest';
}) {
  const { t, locale, fmtNum } = useI18n();
  const {
    sessions, setSessions, subOverride, setSubOverride, held, hold,
    weekdays, setWeekdays, time, setTime, minutes, setMinutes, rule,
  } = state;
  // 0013 per-session sub controls (F3/F4/F5): inline assign form key + local
  // name overrides (undefined = server value, null = just reclaimed).
  const [assignKey, setAssignKey] = useState<string | null>(null);
  const subForSlot = (iso: string): string | null => {
    const k = String(new Date(iso).getTime());
    return k in subOverride ? subOverride[k] : subByInstant?.[k] ?? null;
  };
  async function assignSub(scheduledAt: string, userId: string, email: string) {
    await assignSubstitutes([{ membershipId, scheduledAt, substituteUserId: userId }]);
    setSubOverride((p) => ({ ...p, [String(new Date(scheduledAt).getTime())]: email }));
    setAssignKey(null);
  }
  async function reclaimSub(scheduledAt: string) {
    await removeSubstitution(membershipId, scheduledAt);
    setSubOverride((p) => ({ ...p, [String(new Date(scheduledAt).getTime())]: null }));
  }
  const [sessTab, setSessTab] = useState<'upcoming' | 'history'>('upcoming');
  // Schedule editor is collapsed behind a button (set once, tweaked rarely).
  const [showSchedule, setShowSchedule] = useState(false);
  const [adhocDate, setAdhocDate] = useState('');
  const [adhocTime, setAdhocTime] = useState('17:00');
  const [err, setErr] = useState<string | null>(null);
  // Slot currently being rescheduled (keyed by its scheduled_at) + draft fields.
  const [reschedKey, setReschedKey] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState('');
  const [reschedTime, setReschedTime] = useState('');
  // overflow:hidden clips the slide-down while it grows; the clock popup needs
  // overflow:visible, so lift the clip once the open animation finishes.
  const [reschedOpen, setReschedOpen] = useState(false);
  // 0014 D7/E4: live styling is client-side and purely presentational — it never
  // decides which tab is selected or what loads. Null until mounted so the first
  // render matches the server's.
  const now = useNow(30_000, part === 'next');

  // Localized weekday short labels (2023-01-01 is a Sunday → index 0 = Sun).
  const dayLabels = useMemo(
    () => Array.from({ length: 7 }, (_, d) =>
      new Date(Date.UTC(2023, 0, 1 + d)).toLocaleDateString(locale, { weekday: 'short', timeZone: 'UTC' })),
    [locale],
  );

  function toggleDay(d: number) {
    setWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  }

  // Sections re-derive from the rule + real rows on every schedule/state change
  // (T1). `held` keeps a just-marked or just-cancelled row where it is for a
  // beat instead of dropping it straight into History.
  const sections = useMemo(
    () => sectionSessions(rule, sessions, floatingNow(), 28, held),
    [rule, sessions, held],
  );
  // Save the schedule; the list re-derives from `rule` (no Generate button, T1).
  async function handleSave() {
    await setSchedule(membershipId, rule);
  }

  async function handleAdhoc() {
    if (!adhocDate) return;
    const iso = new Date(`${adhocDate}T${adhocTime}`).toISOString(); // teacher's local time, like reschedule
    const snapshot = sessions;
    const pending = { ...placeholderRow(membershipId, iso), is_adhoc: true };
    vt(() => setSessions((p) => upsertByInstant(p, pending)));
    setAdhocDate('');
    try {
      const s = await createAdhocSession(membershipId, iso);
      setSessions((p) => upsertByInstant(p, s));
    } catch (e) {
      vt(() => setSessions(snapshot));
      setErr((e as Error).message);
    }
  }

  /** Real row now, materializing the virtual slot on first touch (T5). A row we
   *  put there ourselves (optimistic ad-hoc, placeholder) doesn't count — the
   *  server has never heard of its id. */
  async function ensureRow(slot: SessionSlot): Promise<Session> {
    if (slot.session && !isPending(slot.session.id)) return slot.session;
    return materializeSession(membershipId, slot.scheduled_at);
  }

  /**
   * Show the change, *then* write it. Nothing here needs a value back from the
   * server — cancel, attendance and reschedule are all decided on the client —
   * so waiting on the round trip only delays feedback the user already earned.
   * The row (real or a stand-in for a still-virtual slot) is patched into local
   * state immediately, reconciled with the stored row when the write lands, and
   * rolled back to the pre-click list if it fails.
   * ponytail: rollback restores the whole snapshot, so a *concurrent* edit to
   * another row would be lost with it. Writes are per-click and failures are
   * rare; per-row rollback if that stops being true.
   */
  async function optimistic(
    slot: SessionSlot,
    patch: Partial<Session>,
    write: (row: Session) => Promise<void>,
  ) {
    const snapshot = sessions;
    const local: Session = { ...(slot.session ?? placeholderRow(membershipId, slot.scheduled_at)), ...patch };
    vt(() => setSessions((p) => upsertByInstant(p, local)));
    try {
      const row = await ensureRow(slot);
      await write(row);
      setSessions((p) => upsertByInstant(p, { ...row, ...patch }));
    } catch (e) {
      vt(() => setSessions(snapshot));
      setErr((e as Error).message);
    }
  }

  function handleCancel(slot: SessionSlot) {
    const canceled = !(slot.session?.canceled ?? false);
    // Cancelling resolves the row, which would otherwise whip it into History
    // the instant it was clicked. Hold it so the cancelled state is legible
    // where the click happened, then let it reflow.
    if (canceled) hold(instantKey(slot.scheduled_at));
    return optimistic(slot, { canceled }, (row) => setSessionCanceled(row.id, canceled));
  }

  // Open the inline editor pre-filled with the slot's current local date/time.
  function openReschedule(slot: SessionSlot) {
    const d = new Date(slot.scheduled_at);
    const pad = (n: number) => String(n).padStart(2, '0');
    setReschedDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setReschedTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
    setReschedOpen(false);
    setReschedKey(slot.scheduled_at);
  }

  function handleReschedule(slot: SessionSlot) {
    if (!reschedDate || !reschedTime) return;
    const newIso = new Date(`${reschedDate}T${reschedTime}`).toISOString();
    // Keep pointing at the FIRST recurrence slot if this row was already moved.
    const movedFrom = slot.session?.moved_from ?? slot.scheduled_at;
    setReschedKey(null);
    return optimistic(
      slot,
      { scheduled_at: newIso, moved_from: movedFrom },
      (row) => rescheduleSession(row.id, newIso, movedFrom),
    );
  }

  function handleAttendance(slot: SessionSlot, status: AttendanceStatus) {
    const next = slot.session?.attendance_status === status ? null : status;
    // Hold it in place showing the selection, then let it *animate* out to
    // History — the reflow is the part that needs to be legible (vt). Clearing a
    // mark needs no hold: an unresolved row belongs where it already is.
    if (next) hold(instantKey(slot.scheduled_at));
    return optimistic(slot, { attendance_status: next }, (row) => setSessionAttendance(row.id, next));
  }

  // One card renderer for all three sections; flags gate attendance/cancel.
  // A render helper, not a component: it closes over this component's state and handlers.
  function renderSlotCard({ slot, attendance, cancelable, reschedulable, live }: {
    slot: SessionSlot; attendance: boolean; cancelable: boolean; reschedulable?: boolean;
    /** 0014 E4: inside the ±60min window — accent border + ring, nothing else. */
    live?: boolean;
  }) {
    const s = slot.session;
    const canceled = s?.canceled ?? false;
    const moved = !!s?.moved_from;
    const editing = reschedKey === slot.scheduled_at;
    return (
      <div className={`card flex flex-col gap-2 py-3 px-4 ${canceled ? 'opacity-50' : ''} ${live ? 'border-accent ring-2 ring-accent-muted' : ''}`}
        // eslint-disable-next-line shadcn/no-inline-styles -- per-row view-transition name; animates this row, not the page
        style={{ viewTransitionName: vtName(`slot${part}`, slot.scheduled_at) }}>
        {/* Wraps on narrow screens: the action group drops to its own line
            instead of overflowing the card. */}
        <div className="flex flex-wrap items-center gap-2">
          <DateChip iso={slot.scheduled_at} locale={locale} />
          <div className="flex flex-col gap-0.5 flex-1 min-w-35">
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-primary">
              {now && part === 'next' ? <span className="inline-block first-letter:uppercase">{t('sessions.whenAt', { day: fmtRelativeDay(slot.scheduled_at, locale, now), time: fmtTime(slot.scheduled_at, locale) })}</span> : fmtWeekday(slot.scheduled_at, locale)}
              {s?.is_adhoc && <span className="badge text-micro">{t('sessions.adhoc')}</span>}
              {moved && <span className="badge badge-muted text-micro">{t('sessions.rescheduled')}</span>}
              {canceled && <span className="badge badge-muted text-micro">{t('sessions.canceled')}</span>}
              {!canceled && s?.attendance_status && (
                <span className="badge text-micro">{t(`att.${s.attendance_status}`)}</span>
              )}
              {/* Canceled rows have no controls, so the chip stays informational here. */}
              {canceled && subForSlot(slot.scheduled_at) && <CoveredBy name={subForSlot(slot.scheduled_at)!} />}
            </span>
            <span className="flex items-center gap-2 text-xs text-muted">
              {now && part === 'next' ? `${fmtWeekday(slot.scheduled_at, locale)} ${fmtDay(slot.scheduled_at, locale)}` : `${fmtDay(slot.scheduled_at, locale)} · ${fmtTime(slot.scheduled_at, locale)}`}
              {/* E4/E5: who marked attendance (student self-write → null → nothing). */}
              {s?.attendance_status && <Attribution actorId={s.marked_by} />}
            </span>
          </div>
          {/* One sub per instant: chip + ✕ to clear, assign (in the menu) when empty. */}
          {!canceled && subForSlot(slot.scheduled_at) && (
            <CoveredBy name={subForSlot(slot.scheduled_at)!} onRemove={() => reclaimSub(slot.scheduled_at)} />
          )}
          <RowActions>
          {!canceled && !subForSlot(slot.scheduled_at) && (
            <button onClick={() => setAssignKey(assignKey === slot.scheduled_at ? null : slot.scheduled_at)} className="btn btn-ghost btn-xs shrink-0">
              {t('subs.assign')}
              <Chevron open={assignKey === slot.scheduled_at} />
            </button>
          )}
          {reschedulable && !canceled && (
            <button onClick={() => (editing ? setReschedKey(null) : openReschedule(slot))} className="btn btn-ghost btn-xs shrink-0">
              {t('sessions.reschedule')}
              <Chevron open={editing} />
            </button>
          )}
          {cancelable && (
            <ActionButton onClick={() => handleCancel(slot)} className={`btn btn-ghost btn-xs shrink-0 ${canceled ? '' : 'text-danger'}`}>
              {canceled ? t('sessions.reinstate') : t('sessions.cancelSession')}
            </ActionButton>
          )}
          </RowActions>
        </div>
        {assignKey === slot.scheduled_at && !canceled && !subForSlot(slot.scheduled_at) && (
          <div className="border-t border-subtle pt-2">
            <SubAssignForm autoFocus onAssign={(uid, name) => assignSub(slot.scheduled_at, uid, name)} onCancel={() => setAssignKey(null)} />
          </div>
        )}
        {editing && (
          <div className={`flex gap-2 items-end flex-wrap border-t border-subtle animate-slide-down ${reschedOpen ? 'overflow-visible' : 'overflow-hidden'}`} onAnimationEnd={() => setReschedOpen(true)}>
            <input type="date" value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} className="input min-h-9" />
            {/* eslint-disable-next-line shadcn/no-inline-styles -- TimeSelect takes style, not className */}
            <TimeSelect style={{ minHeight: 36, width: 132 }} value={reschedTime} onChange={setReschedTime} />
            <ActionButton onClick={() => handleReschedule(slot)} className="btn btn-primary btn-sm">
              {t('common.save')}
            </ActionButton>
            <button onClick={() => setReschedKey(null)} className="btn btn-ghost btn-sm">
              {t('common.cancel')}
            </button>
          </div>
        )}
        {attendance && !canceled && (
          <div className="flex flex-wrap gap-1 max-lg:grid max-lg:grid-cols-4 max-lg:gap-2 max-lg:border-t max-lg:border-subtle max-lg:pt-3">
            {ATT_STATUSES.map((st) => {
              const on = s?.attendance_status === st;
              return (
                <ActionButton key={st} onClick={() => handleAttendance(slot, st)} aria-pressed={on} className={`btn btn-xs max-lg:px-1 ${on ? 'btn-primary' : 'btn-outline'}`}>
                  {t(`att.${st}`)}
                </ActionButton>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  const empty = !sections.next && sections.upcoming.length === 0 && sections.history.length === 0;
  const live = !!(
    sections.next && now && isLive(sections.next.scheduled_at, now, sections.next.session?.canceled ?? false)
  );
  // Whole minutes to (or since) the instant — only read while `live`.
  const liveMinutes = sections.next && now
    ? Math.round((new Date(sections.next.scheduled_at).getTime() - now.getTime()) / 60_000)
    : 0;

  return (
    <div className="flex flex-col gap-3">
      {err && (
        <div className="card py-3 px-4 text-danger bg-danger-muted border-danger-muted text-small" role="alert">
          {err}
        </div>
      )}
      {part === 'rest' && (<>
      {/* Schedule + ad-hoc collapsed behind a button (set once, tweaked rarely). */}
      <button onClick={() => setShowSchedule((v) => !v)} className={`${weekdays.length ? 'btn btn-outline' : 'btn btn-primary'} self-start`}>
        <Icon name="calendar" size={16} />
        {weekdays.length ? t('sessions.editSchedule') : t('sessions.setSchedule')}
        <Chevron open={showSchedule} color={weekdays.length ? 'var(--text-muted)' : 'var(--accent-contrast)'} />
      </button>

      {showSchedule && (
      <div className="card flex flex-col gap-3 p-4">
        <SectionTitle>{t('tracker.tabSchedule')}</SectionTitle>
        <div className="flex flex-wrap gap-2">
          {dayLabels.map((label, d) => {
            const on = weekdays.includes(d);
            return (
              <button key={d} onClick={() => toggleDay(d)} aria-pressed={on} className={`btn btn-sm min-w-13 rounded-full px-4 ${on ? 'btn-primary' : 'btn-outline'}`}>
                {label}
              </button>
            );
          })}
        </div>
        <div className="flex gap-2 items-end flex-wrap">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">{t('sessions.time')}</span>
            <TimeSelect value={time} onChange={setTime} className="min-h-10 w-35" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">{t('sessions.length')}</span>
            <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="input min-h-10 w-27.5">
              {SESSION_LENGTHS.map((m) => (
                <option key={m} value={m}>{t('sessions.minutes', { n: m })}</option>
              ))}
            </select>
          </label>
          <ActionButton onClick={handleSave} className="btn btn-primary">
            {t('sessions.saveSchedule')}
          </ActionButton>
        </div>

        {/* Ad-hoc */}
        <div className="flex gap-2 items-end flex-wrap border-t border-subtle pt-3">
          <label className="flex flex-col gap-1 flex-2 min-w-30">
            <span className="text-xs text-muted">{t('sessions.adhocTitle')}</span>
            <input type="date" value={adhocDate} onChange={(e) => setAdhocDate(e.target.value)} className="input min-h-10" />
          </label>
          <label className="flex flex-col gap-1 flex-1 min-w-22.5">
            <span className="text-xs text-muted">{t('sessions.time')}</span>
            <TimeSelect value={adhocTime} onChange={setAdhocTime} className="min-h-10" />
          </label>
          <ActionButton onClick={handleAdhoc} disabled={!adhocDate} className="btn btn-outline">
            {t('sessions.addAdhoc')}
          </ActionButton>
        </div>
      </div>
      )}

      {empty && (
        <div className="flex flex-col gap-2">
          <SectionTitle>{t('sessions.title')}</SectionTitle>
          <EmptyState>{t('sessions.none')}</EmptyState>
        </div>
      )}
      </>)}

      {/* Next session — the only attendance-editable slot (T2/T3/T4). Lives in
          the Agenda tab now (0014 D6/E3). */}
      {part === 'next' && sections.next && (
        <div className="flex flex-col gap-2">
          <SectionTitle
            trailing={live ? (
              <span className="badge flex items-center gap-1.5 text-micro bg-accent-muted text-accent">
                <StatusDot color="var(--accent)" />
                {liveMinutes > 0 ? t('agenda.startsIn', { n: liveMinutes })
                  : liveMinutes < 0 ? t('agenda.startedAgo', { n: -liveMinutes })
                  : t('agenda.startingNow')}
              </span>
            ) : undefined}
          >
            {now && new Date(sections.next.scheduled_at).getTime() <= now.getTime()
              ? t('sessions.awaitingAttendance')
              : t('sessions.next')}
          </SectionTitle>
          {renderSlotCard({ slot: sections.next, attendance: sections.nextEditable, cancelable: true, reschedulable: true, live })}
        </div>
      )}

      {/* Upcoming + History share a sub-tab so only one list is on the page at a
          time — keeps the Sessions tab from growing very tall (T2/T3). */}
      {part === 'rest' && (sections.upcoming.length > 0 || sections.history.length > 0) && (
        <div className="flex flex-col gap-2">
          <TabBar
            tabs={[
              { key: 'upcoming', label: `${t('sessions.upcoming')} (${fmtNum(sections.upcoming.length)})` },
              { key: 'history', label: `${t('sessions.history')} (${fmtNum(sections.history.length)})` },
            ]}
            active={sessTab}
            onSelect={(k) => setSessTab(k as 'upcoming' | 'history')}
          />
          {sessTab === 'upcoming' &&
            (sections.upcoming.length > 0 ? (
              sections.upcoming.map((slot) => (
                <Fragment key={slot.scheduled_at}>{renderSlotCard({ slot, attendance: false, cancelable: true, reschedulable: true })}</Fragment>
              ))
            ) : (
              <EmptyState>{t('sessions.none')}</EmptyState>
            ))}
          {sessTab === 'history' &&
            (sections.history.length > 0 ? (
              <PagedHistory
                slots={sections.history}
                render={(slot) => (
                  // Back-fillable: a session the teacher never marked is otherwise
                  // stuck unmarked forever, and the agenda's waiting-on-you row
                  // would nag about something with no way to fix it. The owning
                  // teacher's session policy has no time bound (the 12h limit in
                  // 20260723000001_substitution.sql is substitutes-only).
                  <Fragment key={slot.scheduled_at}>{renderSlotCard({ slot, attendance: true, cancelable: true })}</Fragment>
                )}
              />
            ) : (
              <EmptyState>{t('sessions.none')}</EmptyState>
            ))}
        </div>
      )}
    </div>
  );
}

// --- History pager: show only as many rows as fit without scrolling ----------
// Measures the gap between the list's top and the scroll container's bottom and
// divides by an approximate card height to pick a page size, so History never
// pushes the page into a scroll. ponytail: CARD_H is a fixed estimate; if slot
// cards change height materially, bump it.
function PagedHistory({
  slots, render,
}: {
  slots: SessionSlot[];
  render: (slot: SessionSlot) => React.ReactNode;
}) {
  const { fmtNum } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [perPage, setPerPage] = useState(4);
  const [page, setPage] = useState(0);

  useEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const scroller = el.closest('main');
      const top = el.getBoundingClientRect().top;
      // Below lg the page itself scrolls: <main> has no fixed bottom to fill, so show a set number.
      if (window.matchMedia('(max-width: 1023px)').matches) return setPerPage(6);
      const bottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight;
      const CARD_H = 88; // approx slot card + gap
      const avail = bottom - top - 44; // reserve room for the pager row
      setPerPage(Math.max(1, Math.floor(avail / CARD_H)));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [slots.length]);

  const pages = Math.max(1, Math.ceil(slots.length / perPage));
  const cur = Math.min(page, pages - 1);
  const shown = slots.slice(cur * perPage, cur * perPage + perPage);

  return (
    <div ref={ref} className="flex flex-col gap-2">
      {shown.map(render)}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button className="btn btn-ghost btn-icon btn-sm text-body" disabled={cur === 0}
                  onClick={() => setPage(cur - 1)} aria-label="Previous">
            <span className="rtl:-scale-x-100">‹</span>
          </button>
          <span className="text-xs text-muted">{fmtNum(cur + 1)} / {fmtNum(pages)}</span>
          <button className="btn btn-ghost btn-icon btn-sm text-body" disabled={cur >= pages - 1}
                  onClick={() => setPage(cur + 1)} aria-label="Next">
            <span className="rtl:-scale-x-100">›</span>
          </button>
        </div>
      )}
    </div>
  );
}

// --- Homework prescription (E1/E5) -------------------------------------------

const STATUS_KEY = {
  open: 'homework.statusOpen',
  completed: 'homework.statusCompleted',
  missed: 'homework.statusMissed',
} as const satisfies Record<HomeworkStatus, string>;

const FEED_SECTIONS = [
  ['review', 'homework.groupReview'],
  ['open', 'homework.groupOpen'],
  ['past', 'homework.groupPast'],
] as const;
type FeedSection = (typeof FEED_SECTIONS)[number][0];

export type Entry =
  | { kind: 'surah'; surah: number; ayah_start: number | null; ayah_end: number | null }
  | { kind: 'juz'; juz: number };

/**
 * Homework + log rows for one membership, owned by the *page* rather than by the
 * panel, so prescribing/grading/submitting also updates the KPIs and the Agenda
 * tab live — no page refresh, and no reset when a tab switch unmounts the panel.
 */
export function useHomeworkState(initialHomework: Homework[], initialLogs: ProgressLog[], teacherStatuses: StatusConfig[]) {
  const [items, setItems] = useSynced(initialHomework);
  const [logRows, setLogRows] = useSynced(initialLogs);
  const onGraded = (id: string, grade: { teacher_status: string | null; teacher_comment: string | null }) =>
    setLogRows((p) => p.map((l) => (l.id === id ? { ...l, ...grade, reviewed_at: new Date().toISOString() } : l)));
  // Linked-log count per prescription drives derived status (D10/B4); failed grades don't count.
  const linkedCount = useMemo(() => {
    const byHw = new Map<string, ProgressLog[]>();
    for (const l of logRows) if (l.homework_id) (byHw.get(l.homework_id) ?? byHw.set(l.homework_id, []).get(l.homework_id)!).push(l);
    return new Map([...byHw].map(([id, ls]) => [id, doneLogCount(ls, teacherStatuses)]));
  }, [logRows, teacherStatuses]);
  const openCount = useMemo(
    () => items.filter((h) => homeworkStatus(h, linkedCount.get(h.id) ?? 0, today()) === 'open').length,
    [items, linkedCount],
  );
  return { items, setItems, logRows, setLogRows, onGraded, linkedCount, openCount };
}

export type HomeworkState = ReturnType<typeof useHomeworkState>;

export function HomeworkPanel({
  membershipId, state, teacherStatuses, setId = null, canPrescribe = true, defaultDeadline = '',
}: {
  membershipId: string;
  state: HomeworkState;
  teacherStatuses: StatusConfig[];
  /** Student's default set — the Mushaf links open their mushaf, not the viewer's. */
  setId?: string | null;
  /** Pre-filled deadline for a new prescription — the next session's day. */
  defaultDeadline?: string;
  /** False for a covering substitute: they mark the work, they don't set it —
   *  prescribe, deadline edit and delete are all teacher-only (RLS agrees). */
  canPrescribe?: boolean;
}) {
  const { t, locale } = useI18n();
  const { items, setItems, logRows, setLogRows, onGraded, linkedCount } = state;

  // Logs linked to a prescription (nested under its card) vs open self-submissions.
  const logsByHomework = useMemo(() => {
    const m = new Map<string, ProgressLog[]>();
    for (const l of logRows) if (l.homework_id) (m.get(l.homework_id) ?? m.set(l.homework_id, []).get(l.homework_id)!).push(l);
    return m;
  }, [logRows]);
  const selfSubmissions = useMemo(() => logRows.filter((l) => !l.homework_id), [logRows]);
  // A new assignment starts where the student's latest one is.
  const lastPortion = items.filter((h) => h.surah).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
  const [type, setType] = useState<LogType>('memorization');
  const [entries, setEntries] = useState<Entry[]>([]);
  const draft = useRef<(() => Entry[]) | null>(null);
  const [deadline, setDeadline] = useState(defaultDeadline);
  const [instructions, setInstructions] = useState('');
  const [busy, setBusy] = useState(false);
  // Prescribe form is collapsed by default; the tab opens on the review surface (P6).
  const [prescribing, setPrescribing] = useState(false);
  // Review feed is paginated client-side (recency order); reveal more on demand.
  const PER_PAGE = 8;
  const [shown, setShown] = useState(PER_PAGE);

  async function handlePrescribe() {
    // Nothing added yet: the portion on screen is the prescription.
    const picked = entries.length ? entries : draft.current?.() ?? [];
    if (busy || picked.length === 0) return;
    setBusy(true);
    const sent = { membershipId, type, entries: picked, deadline: deadline || null, instructions: instructions || null };
    // Collapse now (P7) — the prescription rows can't be faked (their ids drive
    // grading), but nothing about closing the form needs the server's answer.
    setEntries([]);
    setInstructions('');
    setDeadline(defaultDeadline);
    setPrescribing(false);
    try {
      const rows = await prescribeHomework(sent);
      vt(() => setItems((p) => [...rows, ...p]));
    } catch (e) {
      setEntries(sent.entries);
      setInstructions(sent.instructions ?? '');
      setDeadline(sent.deadline ?? '');
      setPrescribing(true);
      // Rethrow: the form is back, but ActionButton still owes the teacher the
      // truth. Swallowing here is what let a refused write flash "Saved".
      throw e;
    } finally {
      setBusy(false);
    }
  }

  // Deadline applies to the whole group → update every row in it (H2).
  async function handleEditDeadline(ids: string[], value: string) {
    const next = value || null;
    const snapshot = items;
    setItems((p) => p.map((h) => (ids.includes(h.id) ? { ...h, deadline: next } : h)));
    try {
      await Promise.all(ids.map((id) => editDeadline(id, next)));
    } catch {
      setItems(snapshot);
    }
  }

  // Delete a whole prescription group; linked logs survive (FK set null).
  async function handleDeleteHomework(ids: string[]) {
    const snapshot = items;
    vt(() => setItems((p) => p.filter((h) => !ids.includes(h.id))));
    try {
      await deleteHomework(ids);
    } catch {
      vt(() => setItems(snapshot));
    }
  }

  // Teacher marks a homework directly (no student submission): the graded log
  // shows at once and is swapped for the server row, or removed if the write fails.
  async function handleMark(h: Homework, grade: { teacher_status: string; teacher_comment: string | null }) {
    const now = new Date().toISOString();
    const draft = {
      membership_id: membershipId, homework_id: h.id, log_date: today(), log_type: h.type,
      page_start: h.page_start, page_end: h.page_end, surah: h.surah, ayah_start: h.ayah_start, ayah_end: h.ayah_end,
      student_status: null, student_notes: null,
    };
    const tmpId = `pending-${h.id}-${now}`;
    vt(() => setLogRows((p) => [{ ...draft, ...grade, id: tmpId, reviewed_at: now, created_at: now, updated_at: now }, ...p]));
    try {
      const log = await logAndReview({ ...draft, ...grade });
      setLogRows((p) => p.map((l) => (l.id === tmpId ? log : l)));
    } catch (e) {
      vt(() => setLogRows((p) => p.filter((l) => l.id !== tmpId)));
      throw e;
    }
  }

  // Unified review feed: prescription groups + self-submissions in one list, what
  // waits on the teacher first, then work still out, then the rest; newest first in each. Each entry carries a sort timestamp (a group uses its newest
  // row's created_at). Self-submissions are no longer a separate section.
  const feed = useMemo(() => {
    const sectionOf = (hs: Homework[]): FeedSection =>
      hs.some((h) => logsByHomework.get(h.id)?.some((l) => !l.reviewed_at)) ? 'review'
        : aggregateStatus(hs.map((h) => homeworkStatus(h, linkedCount.get(h.id) ?? 0, today()))) === 'completed' ? 'past'
        : 'open';
    const groups = groupHomework(items).map((group) => ({
      kind: 'rx' as const,
      section: sectionOf(group.items),
      key: `rx-${group.key}`,
      ts: group.items.reduce((m, h) => (h.created_at > m ? h.created_at : m), group.items[0].created_at),
      group,
    }));
    const subs = selfSubmissions.map((l) => ({ kind: 'sub' as const, section: (l.reviewed_at ? 'past' : 'review') as FeedSection, key: `sub-${l.id}`, ts: l.created_at, log: l }));
    // Open work: soonest due first (so overdue leads), undated last.
    const dueOf = (e: (typeof groups)[number] | (typeof subs)[number]) => (e.kind === 'rx' && e.section === 'open' ? e.group.items[0].deadline ?? '9999' : '');
    const rank = (s: FeedSection) => FEED_SECTIONS.findIndex(([k]) => k === s);
    return [...groups, ...subs].sort((a, b) => rank(a.section) - rank(b.section) || dueOf(a).localeCompare(dueOf(b)) || b.ts.localeCompare(a.ts));
  }, [items, selfSubmissions, logsByHomework, linkedCount]);

  return (
    <div className="flex flex-col gap-2">
      {/* Prescribe form collapsed behind a button; review is the default surface (P6/P7). */}
      {canPrescribe && !prescribing && (
        <button onClick={() => setPrescribing(true)} className="btn btn-primary btn-lg self-start max-lg:w-full">
          {t('homework.prescribe')}
        </button>
      )}
      {canPrescribe && prescribing && (
      <FormSheet title={t('homework.prescribe')} onClose={() => setPrescribing(false)} footer={
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <ActionButton onClick={handlePrescribe} disabled={busy} className="btn btn-primary btn-lg max-lg:flex-1 max-lg:min-h-13">
              {t('homework.prescribe')}
            </ActionButton>
            <button onClick={() => setPrescribing(false)} className="btn btn-ghost btn-lg max-lg:hidden">
              {t('common.cancel')}
            </button>
          </div>
        </div>
      }>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-secondary">{t('log.type')}</span>
            <select value={type} onChange={(e) => setType(e.target.value as LogType)} className="input min-h-11 w-full">
              {LOG_TYPES.map((lt) => <option key={lt} value={lt}>{t(`logType.${lt}`)}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-secondary">{t('homework.deadline')}</span>
            <DateField value={deadline} onChange={setDeadline} />
          </label>
        </div>

        {/* Surah picker — one or more surahs, each whole or narrowed to an ayah range (H1) */}
        <SurahPicker entries={entries} onChange={setEntries} locale={locale} draft={draft} initial={lastPortion} />

        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-secondary">{t('homework.instructionsOptional')}</span>
          <input value={instructions} onChange={(e) => setInstructions(e.target.value)}
                 placeholder={t('homework.instructionsPlaceholder')} className="input" />
        </label>
      </FormSheet>
      )}

      {/* Unified review feed — prescriptions + self-submissions, newest first,
          paginated. Every entry is collapsed until selected (H3/H4/G2). */}
      {feed.length === 0 && <EmptyState>{t('grade.noSubmissions')}</EmptyState>}
      {FEED_SECTIONS.map(([section, titleKey]) => {
        const rows = feed.slice(0, shown).filter((e) => e.section === section);
        return rows.length > 0 && (
          <div key={section} className="flex flex-col gap-2 mt-2">
            <SectionTitle>{t(titleKey)}</SectionTitle>
            <div className="row-list flex flex-col gap-2">
            {rows.map((entry) =>
              entry.kind === 'rx' ? (
                <PrescriptionCard
                  key={entry.key} group={entry.group} locale={locale}
                  linkedCount={linkedCount} logsByHomework={logsByHomework}
                  teacherStatuses={teacherStatuses} onGraded={onGraded} onEditDeadline={handleEditDeadline}
                  onDelete={handleDeleteHomework} onMark={handleMark}
                  canPrescribe={canPrescribe} setId={setId}
                />
              ) : (
                <div key={entry.key} className="card py-3 px-4">
                  <GradeableLog log={entry.log} statuses={teacherStatuses} onGraded={onGraded} inReview />
                </div>
              ),
            )}
            </div>
          </div>
        );
      })}
      {feed.length > shown && (
        <button onClick={() => setShown((n) => n + PER_PAGE)} className="btn btn-ghost self-center">
          {t('grade.loadMore')}
        </button>
      )}
    </div>
  );
}

// --- One prescription group as a collapsed card (H3/H4) -----------------------
// Header (type + status) is always shown; instructions, deadline editor, entries
// and their gradeable logs appear only once the card is selected.
function PrescriptionCard({
  group, locale, linkedCount, logsByHomework, teacherStatuses, onGraded, onEditDeadline, onDelete, onMark, canPrescribe, setId,
}: {
  canPrescribe: boolean;
  setId: string | null;
  group: { key: string; items: Homework[] };
  locale: 'en' | 'ar';
  linkedCount: Map<string, number>;
  logsByHomework: Map<string, ProgressLog[]>;
  teacherStatuses: StatusConfig[];
  onGraded: (id: string, grade: { teacher_status: string | null; teacher_comment: string | null }) => void;
  onEditDeadline: (ids: string[], value: string) => void;
  onDelete: (ids: string[]) => void;
  onMark: (h: Homework, grade: { teacher_status: string; teacher_comment: string | null }) => Promise<void>;
}) {
  const { t, fmtNum } = useI18n();
  const [open, setOpen] = useState(false);
  const status = aggregateStatus(group.items.map((h) => homeworkStatus(h, linkedCount.get(h.id) ?? 0, today())));
  const ids = group.items.map((h) => h.id);
  const entryName = (h: Homework) =>
    fmtNum(homeworkEntryLabel(h, locale, t('homework.juz')) ?? pageRange(t, h.page_start, h.page_end));
  const instr = group.items.find((h) => h.instructions)?.instructions;
  // A review over several surahs is one piece of work: one ✓/✗ for all of it.
  const oneMark = group.items[0].type !== 'memorization' && group.items.length > 1;
  const groupLogs = oneMark ? group.items.flatMap((h) => logsByHomework.get(h.id) ?? []) : [];
  const unmarked = group.items.filter((h) => (linkedCount.get(h.id) ?? 0) === 0);
  // The same verdict lands on every surah's log; say it once. Logs the student wrote on stay whole.
  const isBare = (l: ProgressLog) => !!l.reviewed_at && !l.student_status && !l.student_notes;
  const verdicts = [...new Map(groupLogs.filter(isBare).map((l) => [`${l.teacher_status}|${l.teacher_comment}`, l])).values()];
  const written = groupLogs.filter((l) => !isBare(l));

  return (
        <div className="card flex flex-col gap-2 py-3 px-4"
      // eslint-disable-next-line shadcn/no-inline-styles -- per-group view-transition name
      style={{ viewTransitionName: vtName('hw', group.key) }}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center justify-between gap-2 text-start bg-transparent border-none cursor-pointer p-0 min-h-8 max-lg:min-h-11">
        <span className="text-sm font-medium text-primary">
          {`${t(group.items[0].type === 'memorization' ? 'homework.verbMemorize' : 'homework.verbReview')} ${fmtNum(homeworkTarget(group.items, locale, t('homework.juz')))}`}
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {/* eslint-disable-next-line shadcn/no-inline-styles -- status colours from data map */}
          <span className="badge text-micro" style={{ ...HOMEWORK_STATUS_STYLE[status] }}>
            {group.items[0].deadline && status !== 'completed'
              ? t(status === 'missed' ? 'homework.missedOn' : 'homework.dueOn', { date: fmtDay(group.items[0].deadline, locale) })
              : t(STATUS_KEY[status])}
          </span>
          <Chevron open={open} />
        </span>
      </button>
      {open && (<>
        {instr && <span dir="auto" className="text-small text-secondary">{instr}</span>}
        {canPrescribe ? (
          <label className="flex items-center gap-2 text-xs text-muted">
            {t('homework.deadline')}
            <input type="date" defaultValue={group.items[0].deadline ?? ''} onChange={(e) => onEditDeadline(ids, e.target.value)}
                   className="input input-sm min-h-8" />
          </label>
        ) : group.items[0].deadline && (
          <span className="text-xs text-muted">
            {t('homework.deadline')}: {fmtDate(group.items[0].deadline, locale)}
          </span>
        )}
        {group.items.map((h) => {
          const subs = logsByHomework.get(h.id) ?? [];
          return (
            <div key={h.id} className="flex flex-col gap-2 border-t border-subtle pt-2">
              {/* The prescription target */}
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {t('homework.prescribedLabel')}
                </span>
                <span className="text-sm font-medium text-primary">
                  {entryName(h)}
                  {h.surah && h.ayah_start == null ? ` ${t('homework.whole')}` : ''}
                </span>
                <MushafLink
                  page={h.page_start}
                  setId={setId}
                  /* The ROW id, not the group's: marking copies this entry's own scope.
                     gradeable — a teacher or covering sub marks the work from the mushaf. */
                  task={{ kind: 'homework', id: h.id, gradeable: true,
                          label: entryName(h) }}
                />
              </div>
              {/* Student submissions logged against it — indented under a subhead */}
              {!oneMark && <div className="flex flex-col gap-1 ms-3 ps-3 border-s-2 border-subtle">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                  {t('homework.submissions')}
                </span>
                {subs.length === 0
                  ? <span className="text-xs text-muted">{t('homework.noSubmissionsYet')}</span>
                  : subs.map((l, i) => <GradeableLog key={l.id} log={l} statuses={teacherStatuses} onGraded={onGraded} divided={i > 0} />)}
                {(linkedCount.get(h.id) ?? 0) === 0 && (
                  <TeacherMark statuses={teacherStatuses} onMark={(grade) => onMark(h, grade)} />
                )}
              </div>}
            </div>
          );
        })}
        {oneMark && (
          <div className="flex flex-col gap-1 border-t border-subtle pt-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              {t('homework.submissions')}
            </span>
            {groupLogs.length === 0 && <span className="text-xs text-muted">{t('homework.noSubmissionsYet')}</span>}
            {written.map((l, i) => <GradeableLog key={l.id} log={l} statuses={teacherStatuses} onGraded={onGraded} divided={i > 0} />)}
            {verdicts.map((l) => (
              <div key={l.id} className="flex flex-col gap-0.5">
                <div className="text-xs text-accent">
                  {l.teacher_status ? <GradeMark label={l.teacher_status} statuses={teacherStatuses} /> : t('grade.reviewed')}
                  {l.teacher_comment ? ` — ${l.teacher_comment}` : ''}
                </div>
                <Attribution actorId={l.graded_by} />
              </div>
            ))}
            {unmarked.length > 0 && (
              <TeacherMark statuses={teacherStatuses} onMark={async (grade) => { await Promise.all(unmarked.map((h) => onMark(h, grade))); }} />
            )}
          </div>
        )}
        {canPrescribe && (
          <ActionButton
            onClick={() => { if (confirm(t('homework.deleteConfirm'))) onDelete(ids); }}
            className="btn btn-danger-ghost btn-sm self-start"
          >
            {t('homework.delete')}
          </ActionButton>
        )}
      </>)}
    </div>
  );
}

// --- Teacher marks a homework entry ✓/✗ straight from the card ---------------
// Shown while the entry isn't done (no submission, or only failed ones).
function TeacherMark({ statuses, onMark }: {
  statuses: StatusConfig[];
  onMark: (grade: { teacher_status: string; teacher_comment: string | null }) => Promise<void>;
}) {
  const { t } = useI18n();
  const [status, setStatus] = useState<string | null>(null);
  const [comment, setComment] = useState('');

  async function mark() {
    if (!status) return;
    const draft = { teacher_status: status, teacher_comment: comment || null };
    setStatus(null);
    setComment('');
    try {
      await onMark(draft);
    } catch (e) {
      setStatus(draft.teacher_status);
      setComment(draft.teacher_comment ?? '');
      throw e;
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2 mt-1">
      <GradeButtons statuses={statuses} value={status} onPick={setStatus} />
      <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('grade.comment')}
             className="input input-sm min-h-8 flex-1 min-w-32" />
      <ActionButton onClick={mark} disabled={!status} className="btn btn-primary btn-sm">
        {t('grade.markReviewed')}
      </ActionButton>
    </div>
  );
}

// --- Surah picker: build the list of surah entries for a prescription (H1) ----

/** A surah, whole or an ayah range: what a homework or a log covers. */
export type Portion = Pick<Homework, 'surah' | 'ayah_start' | 'ayah_end'>;

export function SurahPicker({
  entries, onChange, locale, draft, initial,
}: {
  /** The portion the form opens on, instead of Al-Faatiha. */
  initial?: Portion;
  entries: Entry[];
  onChange: (e: Entry[]) => void;
  locale: 'en' | 'ar';
  /** Filled with a reader of the portion on screen, so a form can submit it without an Add tap. */
  draft?: React.RefObject<(() => Entry[]) | null>;
}) {
  const { t, fmtNum } = useI18n();
  const [mode, setMode] = useState<'surah' | 'juz'>('surah');
  // shortcut: range UI removed (several portions instead); drop the isRange branches when next touched.
  const isRange = false;
  const [juz, setJuz] = useState(1);
  const [juzEnd, setJuzEnd] = useState(2);
  const [surah, setSurah] = useState(initial?.surah ?? 1);
  const [surahStart, setSurahStart] = useState(1);
  const [surahEnd, setSurahEnd] = useState(1);
  const max = AYAH_COUNTS[surah] ?? 1;
  const clamp = (n: number) => Math.max(1, Math.min(max, n));
  // Ayah fields held as raw text so they can be cleared / mid-edited; coerced
  // and clamped only on blur and on Add (P1/P2). Default is the full 1..max.
  const [startText, setStartText] = useState(String(initial?.ayah_start ?? 1));
  const [endText, setEndText] = useState(String(initial?.ayah_end ?? max));

  // coerce a draft field to a valid ayah; empty/NaN falls back to its bound.
  const coerce = (text: string, fallback: number) => {
    const n = Number(text);
    return text.trim() === '' || Number.isNaN(n) ? fallback : clamp(n);
  };

  // When the surah changes, reset the range to the new full surah.
  const pickSurah = (s: number) => {
    setSurah(s);
    setStartText('1');
    setEndText(String(AYAH_COUNTS[s] ?? 1));
  };

  function add(): Entry[] {
    const a = coerce(startText, 1);
    const b = coerce(endText, max);
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    // Full range → store null (whole surah) so cards/chips render "whole" (P5).
    const whole = lo === 1 && hi === max;
    return [whole
      ? { kind: 'surah', surah, ayah_start: null, ayah_end: null }
      : { kind: 'surah', surah, ayah_start: lo, ayah_end: hi }];
  }

  function addSurahRange(): Entry[] {
    const lo = Math.min(surahStart, surahEnd);
    const hi = Math.max(surahStart, surahEnd);
    const rangeEntries: Entry[] = [];
    for (let s = lo; s <= hi; s++) {
      rangeEntries.push({ kind: 'surah', surah: s, ayah_start: null, ayah_end: null });
    }
    return rangeEntries;
  }

  function addJuzRange(): Entry[] {
    const lo = Math.min(juz, juzEnd);
    const hi = Math.max(juz, juzEnd);
    const rangeEntries: Entry[] = [];
    for (let j = lo; j <= hi; j++) {
      rangeEntries.push({ kind: 'juz', juz: j });
    }
    return rangeEntries;
  }
  const build = mode === 'juz' ? (isRange ? addJuzRange : (): Entry[] => [{ kind: 'juz', juz }]) : (isRange ? addSurahRange : add);
  const addEntry = () => onChange([...entries, ...build()]);
  useImperativeHandle(draft, () => build);
  const addLabel = t('homework.addPortion');

  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        options={[
          { key: 'surah', label: t('homework.modeSurah'), icon: <Icon name="book" size={16} /> },
          { key: 'juz', label: t('homework.modeJuz'), icon: <Icon name="list" size={16} /> },
        ]}
        value={mode}
        onChange={(k) => setMode(k as 'surah' | 'juz')}
      />

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-3 items-end max-lg:grid max-lg:grid-cols-2">
          {mode === 'juz' ? (isRange ? (<>
            <label className="flex flex-col gap-1.5 w-22.5 max-lg:w-full">
              <span className="text-xs font-medium text-secondary">{t('homework.fromJuz')}</span>
              <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juz}
                     onChange={(e) => setJuz(Math.max(1, Math.min(TOTAL_JUZ, Number(e.target.value) || 1)))}
                     className="input min-h-11 w-full" />
            </label>
            <label className="flex flex-col gap-1.5 w-22.5 max-lg:w-full">
              <span className="text-xs font-medium text-secondary">{t('homework.toJuz')}</span>
              <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juzEnd}
                     onChange={(e) => setJuzEnd(Math.max(1, Math.min(TOTAL_JUZ, Number(e.target.value) || 1)))}
                     className="input min-h-11 w-full" />
            </label>
          </>) : (
            <label className="flex flex-col gap-1.5 w-30 max-lg:w-full max-lg:col-span-2">
              <span className="text-xs font-medium text-secondary">{t('homework.juz')}</span>
              <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juz}
                     onChange={(e) => setJuz(Math.max(1, Math.min(TOTAL_JUZ, Number(e.target.value) || 1)))}
                     className="input min-h-11 w-full" />
            </label>
          )) : (isRange ? (<>
            <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
              <span className="text-xs font-medium text-secondary">{t('homework.fromSurah')}</span>
              <SurahCombobox fluid value={surahStart} onChange={setSurahStart} locale={locale} placeholder={t('homework.searchSurah')} />
            </label>
            <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
              <span className="text-xs font-medium text-secondary">{t('homework.toSurah')}</span>
              <SurahCombobox fluid value={surahEnd} onChange={setSurahEnd} locale={locale} placeholder={t('homework.searchSurah')} />
            </label>
          </>) : (<>
            <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
              <span className="text-xs font-medium text-secondary">{t('homework.modeSurah')}</span>
              <SurahCombobox fluid value={surah} onChange={pickSurah} locale={locale} placeholder={t('homework.searchSurah')} />
            </label>
            <label className="flex flex-col gap-1.5 w-19 max-lg:w-full">
              <span className="text-xs font-medium text-secondary">{t('log.ayahFrom')}</span>
              <input type="number" inputMode="numeric" min={1} max={max} value={startText}
                     onChange={(e) => setStartText(e.target.value)}
                     onBlur={() => setStartText(String(coerce(startText, 1)))}
                     className="input min-h-11 w-full" />
            </label>
            <label className="flex flex-col gap-1.5 w-19 max-lg:w-full">
              <span className="text-xs font-medium text-secondary">{t('log.ayahTo')}</span>
              <input type="number" inputMode="numeric" min={1} max={max} value={endText}
                     onChange={(e) => setEndText(e.target.value)}
                     onBlur={() => setEndText(String(coerce(endText, max)))}
                     className="input min-h-11 w-full" />
            </label>
          </>))}
        </div>
        <button type="button" onClick={addEntry} className="btn btn-dashed w-full gap-2 font-semibold text-green-600">
          <Icon name="plus" size={18} />
          {addLabel}
        </button>
      </div>

      {entries.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {entries.map((e, i) => (
            <span key={i} className="flex items-center gap-2 ps-3 max-lg:min-h-11 rounded-full bg-accent-muted text-green-600 text-small font-medium">
              {e.kind === 'juz'
                ? `${t('homework.juz')} ${fmtNum(e.juz)}`
                : `${getSurahName(e.surah, locale)}${e.ayah_start ? ` ${fmtNum(e.ayah_start)}–${fmtNum(e.ayah_end!)}` : ` ${t('homework.whole')}`}`}
              <button onClick={() => onChange(entries.filter((_, j) => j !== i))} aria-label={t('memorization.remove')}
                      className="flex items-center justify-center size-8 max-lg:size-11 rounded-full border-0 bg-transparent cursor-pointer">
                <Icon name="x" size={16} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

// --- Exams: schedule + grade per student -------------------------------------

const EXAM_STATUS_KEY = {
  scheduled: 'exam.statusScheduled',
  passed: 'exam.statusPassed',
  failed: 'exam.statusFailed',
} as const satisfies Record<ExamStatus, string>;
const EXAM_STATUS_STYLE: Record<ExamStatus, React.CSSProperties> = {
  scheduled: { background: 'var(--accent-muted)', color: 'var(--text-accent)' },
  passed: { background: 'var(--success-muted)', color: 'var(--success)' },
  failed: { background: 'var(--danger-muted)', color: 'var(--danger)' },
};

function ExamsPanel({
  membershipId, initial, locale, setId,
}: {
  membershipId: string;
  initial: Exam[];
  locale: 'en' | 'ar';
  setId: string | null;
}) {
  const { t } = useI18n();
  const [items, setItems] = useSynced(initial);
  const [scheduling, setScheduling] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [date, setDate] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSchedule() {
    if (busy || !date || entries.length === 0) return;
    setBusy(true);
    const draft = { date, entries };
    setEntries([]);
    setDate('');
    setScheduling(false);
    try {
      const row = await scheduleExam(membershipId, draft.date, draft.entries);
      vt(() => setItems((p) => [row, ...p]));
    } catch (e) {
      setEntries(draft.entries);
      setDate(draft.date);
      setScheduling(true);
      throw e; // same as prescribe: never let a failed insert report "Saved".
    } finally {
      setBusy(false);
    }
  }

  // Grade, delete and move all show first and write after: the new value is
  // known here, and the returned row only reconciles server-stamped fields.
  const byDate = (a: Exam, b: Exam) => b.scheduled_date.localeCompare(a.scheduled_date);

  async function patch(id: string, local: Partial<Exam>, write: () => Promise<Exam>) {
    const snapshot = items;
    vt(() => setItems((p) => p.map((e) => (e.id === id ? { ...e, ...local } : e)).sort(byDate)));
    try {
      const row = await write();
      setItems((p) => p.map((e) => (e.id === id ? row : e)).sort(byDate));
    } catch {
      vt(() => setItems(snapshot));
    }
  }

  function handleGrade(id: string, status: ExamStatus, notes: string | null) {
    return patch(id, { status, teacher_notes: notes }, () => gradeExam(id, status, notes));
  }

  async function handleDelete(id: string) {
    const snapshot = items;
    vt(() => setItems((p) => p.filter((e) => e.id !== id)));
    try {
      await deleteExam(id);
    } catch {
      vt(() => setItems(snapshot));
    }
  }


  // The list is ordered by date, so a moved exam has to re-sort (newest first).
  function handleReschedule(id: string, newDate: string) {
    return patch(id, { scheduled_date: newDate }, () => rescheduleExam(id, newDate));
  }

  return (
    <div className="flex flex-col gap-2">
      {scheduling && (
        <FormSheet title={t('exam.schedule')} onClose={() => setScheduling(false)} footer={
          <div className="flex gap-2">
            <ActionButton onClick={handleSchedule} disabled={busy || !date || entries.length === 0} className="btn btn-primary btn-lg max-lg:flex-1 max-lg:min-h-13">
              {t('exam.schedule')}
            </ActionButton>
            <button onClick={() => setScheduling(false)} className="btn btn-ghost btn-lg max-lg:hidden">
              {t('common.cancel')}
            </button>
          </div>
        }>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-secondary">{t('exam.date')}</span>
            <DateField value={date} onChange={setDate} />
          </label>
          <ExamCoveragePicker onChange={setEntries} locale={locale} />
        </FormSheet>
      )}

      <SectionTitle trailing={!scheduling && (
        <button onClick={() => setScheduling(true)} className="btn btn-outline btn-sm ms-auto">
          <Icon name="plus" size={16} />
          {t('exam.schedule')}
        </button>
      )}>{t('exam.title')}</SectionTitle>
      {items.length === 0 && <EmptyState>{t('exam.noExams')}</EmptyState>}
      {items.map((exam) => (
        <ExamCard key={exam.id} exam={exam} locale={locale} setId={setId} onGrade={handleGrade} onDelete={handleDelete}
                  onReschedule={handleReschedule} />
      ))}
    </div>
  );
}

/**
 * Single-shape exam coverage picker (one of: a juz, a juz range, a surah with an
 * ayah range, or a consecutive surah range — never a mix). Emits the coverage as
 * an entries[] (a juz/surah range expands to consecutive entries) on every edit.
 */
function ExamCoveragePicker({
  onChange, locale,
}: {
  onChange: (e: Entry[]) => void;
  locale: 'en' | 'ar';
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'surah' | 'juz'>('surah');
  // shortcut: range UI removed (several portions instead); drop the isRange branches when next touched.
  const isRange = false;
  const [juz, setJuz] = useState(1);
  const [juzEnd, setJuzEnd] = useState(1);
  const [surah, setSurah] = useState(1);
  const [surahEnd, setSurahEnd] = useState(1);
  const max = AYAH_COUNTS[surah] ?? 1;
  const [startText, setStartText] = useState('1');
  const [endText, setEndText] = useState(String(max));
  const clampJuz = (n: number) => Math.max(1, Math.min(TOTAL_JUZ, n || 1));
  const coerce = (text: string, fallback: number) => {
    const n = Number(text);
    return text.trim() === '' || Number.isNaN(n) ? fallback : Math.max(1, Math.min(max, n));
  };

  // Recompute coverage → entries whenever any input changes.
  useEffect(() => {
    let entries: Entry[] = [];
    if (mode === 'juz') {
      const lo = isRange ? Math.min(juz, juzEnd) : juz, hi = isRange ? Math.max(juz, juzEnd) : juz;
      for (let j = lo; j <= hi; j++) entries.push({ kind: 'juz', juz: j });
    } else if (isRange) {
      const lo = Math.min(surah, surahEnd), hi = Math.max(surah, surahEnd);
      for (let s = lo; s <= hi; s++) entries.push({ kind: 'surah', surah: s, ayah_start: null, ayah_end: null });
    } else {
      const a = coerce(startText, 1), b = coerce(endText, max);
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const whole = lo === 1 && hi === max;
      entries = [{ kind: 'surah', surah, ayah_start: whole ? null : lo, ayah_end: whole ? null : hi }];
    }
    onChange(entries);
    // onChange is a stable setState; other deps drive recompute.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, isRange, juz, juzEnd, surah, surahEnd, startText, endText]);

  const pickSurah = (s: number) => {
    setSurah(s);
    setStartText('1');
    setEndText(String(AYAH_COUNTS[s] ?? 1));
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="flex-1 min-w-0">
          <SegmentedControl
            options={[
              { key: 'surah', label: t('homework.modeSurah'), icon: <Icon name="book" size={16} /> },
              { key: 'juz', label: t('homework.modeJuz'), icon: <Icon name="list" size={16} /> },
            ]}
            value={mode}
            onChange={(k) => setMode(k as 'surah' | 'juz')}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-3 items-end max-lg:grid max-lg:grid-cols-2">
        {mode === 'juz' ? (isRange ? (<>
          <label className="flex flex-col gap-1.5 w-22.5 max-lg:w-full">
            <span className="text-xs font-medium text-secondary">{t('homework.fromJuz')}</span>
            <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juz}
                   onChange={(e) => setJuz(clampJuz(Number(e.target.value)))} className="input min-h-11 w-full" />
          </label>
          <label className="flex flex-col gap-1.5 w-22.5 max-lg:w-full">
            <span className="text-xs font-medium text-secondary">{t('homework.toJuz')}</span>
            <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juzEnd}
                   onChange={(e) => setJuzEnd(clampJuz(Number(e.target.value)))} className="input min-h-11 w-full" />
          </label>
        </>) : (
          <label className="flex flex-col gap-1.5 w-30 max-lg:w-full max-lg:col-span-2">
            <span className="text-xs font-medium text-secondary">{t('homework.juz')}</span>
            <input type="number" inputMode="numeric" min={1} max={TOTAL_JUZ} value={juz}
                   onChange={(e) => setJuz(clampJuz(Number(e.target.value)))} className="input min-h-11 w-full" />
          </label>
        )) : (isRange ? (<>
          <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
            <span className="text-xs font-medium text-secondary">{t('homework.fromSurah')}</span>
            <SurahCombobox fluid value={surah} onChange={setSurah} locale={locale} placeholder={t('homework.searchSurah')} />
          </label>
          <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
            <span className="text-xs font-medium text-secondary">{t('homework.toSurah')}</span>
            <SurahCombobox fluid value={surahEnd} onChange={setSurahEnd} locale={locale} placeholder={t('homework.searchSurah')} />
          </label>
        </>) : (<>
          <label className="flex flex-col gap-1.5 flex-1 min-w-40 max-lg:col-span-2">
            <span className="text-xs font-medium text-secondary">{t('homework.modeSurah')}</span>
            <SurahCombobox fluid value={surah} onChange={pickSurah} locale={locale} placeholder={t('homework.searchSurah')} />
          </label>
          <label className="flex flex-col gap-1.5 w-19 max-lg:w-full">
            <span className="text-xs font-medium text-secondary">{t('log.ayahFrom')}</span>
            <input type="number" inputMode="numeric" min={1} max={max} value={startText}
                   onChange={(e) => setStartText(e.target.value)}
                   onBlur={() => setStartText(String(coerce(startText, 1)))}
                   className="input min-h-11 w-full" />
          </label>
          <label className="flex flex-col gap-1.5 w-19 max-lg:w-full">
            <span className="text-xs font-medium text-secondary">{t('log.ayahTo')}</span>
            <input type="number" inputMode="numeric" min={1} max={max} value={endText}
                   onChange={(e) => setEndText(e.target.value)}
                   onBlur={() => setEndText(String(coerce(endText, max)))}
                   className="input min-h-11 w-full" />
          </label>
        </>))}
      </div>
    </div>
  );
}

/**
 * Human label for an exam's coverage. Renders the stored entries (mix of juz +
 * surah) in order, collapsing consecutive juz and consecutive whole surahs into
 * ranges ("Juz 1–3", "Al-Fatiha – Al-Baqarah") to avoid bloat. Legacy rows with
 * no entries fall back to the surah span derived from the page bounds.
 */
function examTarget(exam: Exam, locale: 'en' | 'ar', juzWord: string, fmtNum: (v: string | number) => string): string {
  if (!exam.entries || exam.entries.length === 0) {
    if (exam.surah) return getSurahName(exam.surah, locale);
    const first = getSurahForPage(exam.page_start);
    const last = getSurahForPage(exam.page_end);
    return first === last ? getSurahName(first, locale)
      : `${getSurahName(first, locale)} – ${getSurahName(last, locale)}`;
  }

  const es = exam.entries;
  const parts: string[] = [];
  let i = 0;
  while (i < es.length) {
    const e = es[i];
    if (e.kind === 'juz') {
      let j = i;
      while (j + 1 < es.length && es[j + 1].kind === 'juz'
             && (es[j + 1] as { juz: number }).juz === (es[j] as { juz: number }).juz + 1) j++;
      const lo = (es[i] as { juz: number }).juz, hi = (es[j] as { juz: number }).juz;
      parts.push(lo === hi ? `${juzWord} ${fmtNum(lo)}` : `${juzWord} ${fmtNum(lo)}–${fmtNum(hi)}`);
      i = j + 1;
    } else if (e.ayah_start == null) {
      // Run of consecutive whole surahs → collapse to a name range.
      let j = i;
      while (j + 1 < es.length && es[j + 1].kind === 'surah'
             && (es[j + 1] as { ayah_start: number | null }).ayah_start == null
             && (es[j + 1] as { surah: number }).surah === (es[j] as { surah: number }).surah + 1) j++;
      const lo = (es[i] as { surah: number }).surah, hi = (es[j] as { surah: number }).surah;
      parts.push(lo === hi ? getSurahName(lo, locale) : `${getSurahName(lo, locale)} – ${getSurahName(hi, locale)}`);
      i = j + 1;
    } else {
      parts.push(`${getSurahName(e.surah, locale)} ${fmtNum(e.ayah_start)}–${fmtNum(e.ayah_end!)}`);
      i++;
    }
  }
  return parts.join(locale === 'ar' ? '، ' : ', ');
}

/**
 * One exam as a flat card. Shared by teacher and student surfaces: pass
 * onGrade/onDelete for the teacher's editable view (inline notes + grade
 * controls); omit them for the student's read-only view (notes shown if present).
 */
export function ExamCard({
  exam, locale, setId, onGrade, onDelete, onReschedule, defaultOpen = false, named = false,
}: {
  /** Say "Exam" in the title, where it sits among homework. */
  named?: boolean;
  exam: Exam;
  locale: 'en' | 'ar';
  /** Student's default set — set on the teacher's surface so the Mushaf link opens
   *  THEIR mushaf. Omitted on the student's own view (their own reader). */
  setId?: string | null;
  onGrade?: (id: string, status: ExamStatus, notes: string | null) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onReschedule?: (id: string, date: string) => Promise<void>;
  /** Only the nearest still-scheduled exam starts expanded; the rest are history. */
  defaultOpen?: boolean;
}) {
  const { t, fmtNum } = useI18n();
  const [notes, setNotes] = useState(exam.teacher_notes ?? '');
  const [open, setOpen] = useState(defaultOpen);
  const target = examTarget(exam, locale, t('homework.juz'), fmtNum);

  return (
        <div className="card flex flex-col gap-2 py-3 px-4"
      // eslint-disable-next-line shadcn/no-inline-styles -- per-exam view-transition name
      style={{ viewTransitionName: vtName('exam', exam.id) }}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-3 text-start bg-transparent border-none cursor-pointer p-0">
        <DateChip iso={`${exam.scheduled_date}T00:00`} locale={locale} />
        <span className="flex flex-col gap-0.5 min-w-0 flex-1">
          <span className="text-sm font-medium break-words text-primary">{named ? `${t('exam.one')} · ${target}` : target}</span>
          <span className="text-xs text-muted">
            {fmtWeekday(exam.scheduled_date, locale)} {fmtDay(exam.scheduled_date, locale)}
          </span>
        </span>
        {/* eslint-disable-next-line shadcn/no-inline-styles -- status colours from data map */}
        <span className="badge shrink-0 text-micro" style={{ ...EXAM_STATUS_STYLE[exam.status] }}>{t(EXAM_STATUS_KEY[exam.status])}</span>
        <Chevron open={open} />
      </button>

      {open && (<>
      {/* Straight to the first page of the exam's coverage, with the reason in tow. */}
      <MushafLink page={exam.page_start} setId={setId} task={{ kind: 'exam', id: exam.id, label: target, gradeable: !!onGrade }} />

      {onGrade ? (
        // Teacher: editable notes + grade controls.
        <div className="flex flex-col gap-2 border-t border-subtle pt-2">
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('exam.notes')} className="input input-sm min-h-8" />
          {onReschedule && (
            // ponytail: the native date input IS the reschedule control — no
            // reveal button, no modal. Changing it moves the exam.
            <label className="flex items-center gap-2 text-xs text-muted">
              {t('exam.date')}
              <span className="max-w-48 flex-1"><DateField value={exam.scheduled_date} onChange={(v) => { if (v) onReschedule(exam.id, v); }} /></span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <ActionButton onClick={() => onGrade(exam.id, 'passed', notes || null)} className={exam.status === 'passed' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}>
              {t('exam.statusPassed')}
            </ActionButton>
            <ActionButton onClick={() => onGrade(exam.id, 'failed', notes || null)} className={exam.status === 'failed' ? 'btn btn-primary btn-sm' : 'btn btn-outline btn-sm'}>
              {t('exam.statusFailed')}
            </ActionButton>
            {exam.status !== 'scheduled' && (
              <ActionButton onClick={() => onGrade(exam.id, 'scheduled', notes || null)} className="btn btn-ghost btn-sm">
                {t('exam.statusScheduled')}
              </ActionButton>
            )}
            {onDelete && (
              <ActionButton onClick={() => onDelete(exam.id)} className="btn btn-ghost btn-sm text-danger ms-auto">
                {t('common.delete')}
              </ActionButton>
            )}
          </div>
        </div>
      ) : (
        // Student: read-only teacher notes, when present.
        exam.teacher_notes && (
          <div className="text-xs border-t border-subtle pt-2 text-secondary">
            {exam.teacher_notes}
          </div>
        )
      )}
      </>)}
    </div>
  );
}

// --- A single student log with an inline grader (G1-G4) -----------------------

/** "Memorization · Al-Mulk 1–30": what a log covers, by name when the surah is known. */
export function LogTitle({ log: l }: { log: ProgressLog }) {
  const { t, locale, fmtNum } = useI18n();
  const ayahs = l.ayah_start ? ` ${fmtNum(l.ayah_start)}${l.ayah_end && l.ayah_end !== l.ayah_start ? `–${fmtNum(l.ayah_end)}` : ''}` : '';
  return <>{t(`logType.${l.log_type}`)} · {l.surah ? `${getSurahName(l.surah, locale)}${ayahs}` : pageRange(t, l.page_start, l.page_end)}</>;
}

// Exported for SubStudent (0013 C4): it already takes the grade labels as a
// prop, so the covering sub can render the identical control from the RPC's
// teacher_statuses without ever reading `circle`.
export function GradeableLog({
  log: l, statuses, onGraded, divided = false, inReview = false,
}: {
  log: ProgressLog;
  statuses: StatusConfig[];
  onGraded: (id: string, grade: { teacher_status: string | null; teacher_comment: string | null }) => void;
  /** Already under a "To review" heading: no chip saying it again. */
  inReview?: boolean;
  // Top divider only when stacked among sibling logs; standalone cards omit it.
  divided?: boolean;
}) {
  const { t, locale } = useI18n();
  const [status, setStatus] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  // Collapsed by default — details + grade controls only appear once selected.
  const [open, setOpen] = useState(false);

  async function handleGrade() {
    if (busy || !status) return;
    setBusy(true);
    try {
      const grade = { teacher_status: status, teacher_comment: comment || null };
      await gradeLog(l.id, grade);
      onGraded(l.id, grade);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`flex flex-col gap-1 ${divided ? 'border-t border-subtle pt-2' : ''}`}>
      <button onClick={() => setOpen((o) => !o)} className="flex items-center justify-between gap-2 text-start bg-transparent border-none cursor-pointer p-0 min-h-8 max-lg:min-h-11">
        <span className="text-sm font-medium text-primary">
          <LogTitle log={l} />
          <span className="block text-xs font-normal text-muted">{pageRange(t, l.page_start, l.page_end)} · {fmtDay(l.log_date, locale)}</span>
        </span>
        <span className="flex items-center gap-2 shrink-0">
          {!l.reviewed_at && !inReview && <span className="badge text-micro bg-warning-muted text-warning-strong">{t('grade.needsReview')}</span>}
          {l.reviewed_at && l.teacher_status && !open && <span className="text-xs"><GradeMark label={l.teacher_status} statuses={statuses} /></span>}
          <Chevron open={open} />
        </span>
      </button>

      {inReview && !open && !l.reviewed_at && (
        <div className="flex gap-2">
          {(['fail', 'pass'] as const).map((kind) => {
            const value = gradePair(statuses)[kind];
            return value && <button key={kind} type="button" className="btn btn-outline btn-sm max-lg:flex-1" onClick={() => { setStatus(value); setOpen(true); }}>{t(`grade.${kind}`)}</button>;
          })}
        </div>
      )}
      {open && (<>
      {l.student_status && <div dir="auto" className="text-xs text-secondary">{l.student_status}</div>}
      {l.student_notes && <div dir="auto" className="text-xs text-secondary">{l.student_notes}</div>}

      {l.reviewed_at ? (
        // Locked/graded — mirrors the student-side treatment (G4).
        <div className="flex flex-col gap-0.5 mt-1">
          <div className="text-xs text-accent">
            {l.teacher_status ? <GradeMark label={l.teacher_status} statuses={statuses} /> : t('grade.reviewed')}
            {l.teacher_comment ? ` — ${l.teacher_comment}` : ''}
          </div>
          {/* E4/E5: who graded — teacher vs "· sub". */}
          <Attribution actorId={l.graded_by} />
        </div>
      ) : (
        <div className="flex flex-col gap-2 mt-1">
          <GradeButtons statuses={statuses} value={status} onPick={setStatus} disabled={busy} />
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('grade.comment')} className="input input-sm min-h-8" />
          <ActionButton onClick={handleGrade} disabled={busy || !status} className="btn btn-primary btn-sm self-start max-lg:self-stretch">
            {t('grade.markReviewed')}
          </ActionButton>
        </div>
      )}
      </>)}
    </div>
  );
}

