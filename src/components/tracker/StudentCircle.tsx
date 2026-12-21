'use client';

import { createLog, deleteLog, leaveCircle, postNote } from '@/lib/tracker/actions';
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { RowMenu } from '@/components/wird/ManageList';
import { useIsMobile } from '@/hooks/useIsMobile';
import { fmtDate, fmtDay, fmtRelativeDay, fmtTime, fmtWeekday } from '@/lib/i18n/dates';
import { useI18n } from '@/components/I18nProvider';
import type {
  Circle, Homework, LogType, Membership, ProgressLog, Recurrence, Session, StatusConfig, Exam, AgendaTask
} from '@/types';
import { type NewProgressLog } from '@/lib/services/progressLog';
import { useRouter } from 'next/navigation';
import type { NoteWithAuthor } from '@/lib/services/membershipNotes';
import { NoteCard } from './NotesThread';
import { homeworkStatus, doneLogCount, aggregateStatus, focusExamId, groupHomework, nearestFirst, homeworkEntryLabel, homeworkTarget, type HomeworkStatus } from '@/lib/homework';
import { recurringSlots, sectionSessions } from '@/lib/recurrence';
import { getSurahForPage, getAyahsOnPage, getPageForAyah, juzPageBounds } from '@/lib/quran';
import MarkedPagesList from '@/components/MarkedPagesList';
import { wholeSurahPages } from '@/lib/homework';
import { useSynced, ActionButton, SectionTitle, EmptyState, DateChip, NumberStepper, TabBar, PagedList, SegmentedControl, HOMEWORK_STATUS_STYLE, MushafLink, FormSheet, pageRange, Icon, Avatar, DateField, GradeMark, Chevron, vt, vtName } from './ui';
import { SurahPicker, ExamCard, LogTitle, StudentProfileCard, type Entry } from './TeacherStudent';
import type { RosterMember } from '@/lib/services/membership';
import type { MarkedPage } from '@/lib/markedPages';
import { displayName } from '@/lib/displayName';
import { CoveredBy } from './subs';
import { localDate } from '@/lib/localDate';

const LOG_TYPES: LogType[] = ['memorization', 'general_revision', 'targeted_revision'];
const today = () => localDate();

const STATUS_KEY = {
  open: 'homework.statusOpen',
  completed: 'homework.statusCompleted',
  missed: 'homework.statusMissed',
} as const satisfies Record<HomeworkStatus, string>;

/**
 * The student's own self-service view of a 1:1 membership (M6, D3/E2-E6/F1-F3/G2-G3).
 * Read-only on scheduling/attendance/prescriptions — RLS also enforces this; the
 * UI simply never renders teacher-only controls or other students.
 */
// Last time the Log tab (which holds notes) was opened, per membership — drives the To-do "new notes" item.
// ponytail: per-device localStorage; move to a server read-marker if cross-device matters.
const notesSeenKey = (id: string) => `hifth:notesSeen:${id}`;
const noopSubscribe = () => () => {};
function readNotesSeen(id: string): string {
  try { return localStorage.getItem(notesSeenKey(id)) ?? ''; } catch { return ''; }
}

export default function StudentCircle({
  circle,
  membership,
  initialSessions,
  initialLogs,
  initialHomework,
  initialNotes,
  initialExams,
  roster,
  selfUserId,
  memorized,
  defaultSetId,
  markedPages,
  coveredBy,
  agenda = [],
}: {
  circle: Circle;
  membership: Membership;
  initialSessions: Session[];
  initialLogs: ProgressLog[];
  initialHomework: Homework[];
  initialNotes: NoteWithAuthor[];
  initialExams: Exam[];
  roster: RosterMember[];
  selfUserId: string;
  memorized: { juz: number; surahs: number };
  defaultSetId: string | null;
  /** PRD 0009 C2: the student's own default-set marked pages, read-only. */
  markedPages: MarkedPage[];
  /** 0013 F5/D13: sub name keyed by session instant (ms) — "covered by X". */
  coveredBy?: Record<string, string>;
  /** Teacher's open agenda items for this student, read-only. */
  agenda?: AgendaTask[];
}) {
  const { t, locale, fmtNum } = useI18n();
  const [logs, setLogs] = useSynced(initialLogs);
  // Members live in the desktop sidebar; below lg they become a tab instead.
  const isMobile = useIsMobile();
  const [tab, setTab] = useState('todo');
  // Notes are a text-only log type: they share the Log tab + feed with progress logs.
  const [notes, setNotes] = useSynced(initialNotes);

  // null during SSR/hydration → no "new notes" item until the client knows.
  const storedSeen = useSyncExternalStore(noopSubscribe, () => readNotesSeen(membership.id), () => null);
  const [seenNow, setSeenNow] = useState<string | null>(null);
  const notesSeen = seenNow ?? storedSeen;
  const newNotes = notesSeen == null ? 0
    : notes.filter((n) => n.author_id !== selfUserId && n.created_at > notesSeen).length;
  function selectTab(key: string) {
    if (key === 'log') {
      const now = new Date().toISOString();
      try { localStorage.setItem(notesSeenKey(membership.id), now); } catch {}
      setSeenNow(now);
    }
    setTab(key);
  }

  const statuses = circle.student_statuses;

  // Sidebar KPIs — attendance from marked sessions. Open homework lives in To do.
  const attendance = useMemo(
    () => initialSessions.filter((s) => s.attendance_status).map((s) => ({ status: s.attendance_status! })),
    [initialSessions],
  );

  // Log feed: progress logs + notes (both authors), newest first.
  const feed = useMemo(() => [
    ...logs.map((log) => ({ kind: 'log' as const, ts: log.created_at, log })),
    ...notes.map((note) => ({ kind: 'note' as const, ts: note.created_at, note })),
  ].sort((a, b) => b.ts.localeCompare(a.ts)), [logs, notes]);

  function addLog(log: ProgressLog) {
    vt(() => setLogs((prev) => [log, ...prev]));
  }

  async function handleDelete(id: string) {
    // Deleting is decided here — drop the row now, put it back if the write fails.
    const snapshot = logs;
    vt(() => setLogs((prev) => prev.filter((l) => l.id !== id)));
    try {
      await deleteLog(id);
    } catch {
      vt(() => setLogs(snapshot));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Profile/stats col (mirrors teacher view) + feed (tabs) + schedule sidebar. */}
      <div className="grid grid-cols-1 gap-3 lg:gap-6 lg:grid-cols-[280px_minmax(0,1fr)_320px] items-start">
        <StudentProfileCard
          name={displayName(roster.find((m) => m.user_id === selfUserId) ?? { user_id: selfUserId })}
          circleName={circle.name} defaultSetId={defaultSetId}
          memorized={memorized} attendance={attendance}
          markedPages={markedPages} markedDesktopOnly
        >
          {!isMobile && <UpcomingSessions sessions={initialSessions} schedule={membership.schedule} coveredBy={coveredBy} agenda={agenda} />}
        </StudentProfileCard>

        <div className="flex flex-col gap-4 lg:gap-6 min-w-0">
          <TabBar
            tabs={[
              // Mobile only: the desktop profile annotations + members sidebar become tabs.
              { key: 'todo', label: t('todo.title') },
              ...(isMobile ? [{ key: 'annotations', label: t('reader.marked') }] : []),
              { key: 'log', label: t('log.tab') },
              ...(isMobile ? [{ key: 'members', label: t('circle.membersTitle') }] : []),
            ]}
            active={tab}
            onSelect={selectTab}
          />

          {/* Everything waiting on the student: homework (E2/E3/E4/E6), exams, today's session, new notes. */}
          {tab === 'todo' && (<>
            {isMobile && <NextSession sessions={initialSessions} schedule={membership.schedule} coveredBy={coveredBy} agenda={agenda} />}
            <TodoList hideSessions={isMobile}
              homework={initialHomework} exams={initialExams} logs={logs} statuses={statuses} teacherStatuses={circle.teacher_statuses}
              sessions={initialSessions} schedule={membership.schedule} coveredBy={coveredBy}
              newNotes={newNotes} onOpenNotes={() => selectTab('log')}
              membershipId={membership.id} onCreated={addLog}
            />
          </>)}

          {tab === 'log' && (<>
            {/* Open self-submission (F1/F2/F3) — same collapse-behind-a-button +
                surah picker pattern as the teacher's prescribe form, but it
                creates a log entry instead of homework. */}
            <LogEntryForm membershipId={membership.id} statuses={statuses} onCreated={addLog}
              onNote={(n) => vt(() => setNotes((p) => [n, ...p]))} />

            {/* My logs */}
            <div className="flex flex-col gap-2">
              <SectionTitle trailing={<span className="badge badge-muted">{fmtNum(feed.length)}</span>}>
                {t('log.mine')}
              </SectionTitle>
              {feed.length === 0 && <EmptyState>{t('log.empty')}</EmptyState>}
              <PagedList items={feed} loadMoreLabel={t('grade.loadMore')}
                render={(e) => e.kind === 'note'
                  ? <NoteCard key={`n:${e.note.id}`} note={e.note} />
                  : <LogRow key={e.log.id} log={e.log} teacherStatuses={circle.teacher_statuses} onDelete={handleDelete} />} />
            </div>
          </>)}

          {isMobile && tab === 'annotations' && (
            <div className="card flex flex-col gap-2 pt-4 px-0 pb-2">
              <div className="px-4"><SectionTitle>{t('reader.marked')}</SectionTitle></div>
              <div className="overflow-y-auto thin-scroll max-h-100">
                {/* hrefFor links single-page; the reader/share auto-redirects to spread per the
                    viewer's own spread preference (C3), so the link isn't hard-coded to a mode. */}
                <MarkedPagesList
                  rows={markedPages}
                  hrefFor={defaultSetId ? (page) => `/share/${defaultSetId}/${page}` : undefined}
                />
              </div>
            </div>
          )}

          {isMobile && tab === 'members' && <CircleMembers roster={roster} selfUserId={selfUserId} membershipId={membership.id} />}
        </div>

        {/* Desktop sidebar (hidden on mobile — members is a tab there). */}
        <aside className="hidden lg:flex lg:sticky lg:top-6 self-start min-w-0 flex-col gap-6">
          <CircleMembers roster={roster} selfUserId={selfUserId} membershipId={membership.id} />
        </aside>
      </div>
    </div>
  );
}

// --- Next session (phone): when, and what the teacher plans for it ------------

function NextSession({ sessions, schedule, coveredBy, agenda }: {
  sessions: Session[]; schedule: Recurrence | null; coveredBy?: Record<string, string>; agenda: AgendaTask[];
}) {
  const { t, locale } = useI18n();
  const [now] = useState(() => new Date());
  const at = useMemo(() => {
    const { next, upcoming } = sectionSessions(schedule, sessions, now);
    return [next, ...upcoming].find((s) => s && !s.session?.canceled)?.scheduled_at;
  }, [schedule, sessions, now]);
  const sub = at && coveredBy?.[String(new Date(at).getTime())];
  if (!at && agenda.length === 0) return null;
  return (
    <div className="card flex flex-col gap-3 py-3 px-4">
      {at && (
        <div className="flex items-center gap-3">
          <DateChip iso={at} locale={locale} />
          <div className="flex flex-col gap-0.5 min-w-0 flex-1">
            <span className="text-xs text-muted">{t('sessions.next')}</span>
            <span className="inline-block text-body font-semibold text-primary first-letter:uppercase">
              {t('sessions.whenAt', { day: fmtRelativeDay(at, locale, now), time: fmtTime(at, locale) })}
            </span>
          </div>
          {sub && <CoveredBy name={sub} />}
        </div>
      )}
      {agenda.length > 0 && (
        <div className={`flex flex-col gap-1.5 ${at ? 'border-t border-subtle pt-3' : ''}`} data-testid="student-agenda">
          <span className="text-xs text-muted">{t('agenda.title')}</span>
          <ul className="m-0 p-0 list-none flex flex-col gap-1.5">
            {agenda.map((item) => (
              <li key={item.id} className="flex items-start gap-2.5 text-small text-primary">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                <bdi className="break-words min-w-0">{item.body}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// --- Upcoming sessions (read-only, D3) ---------------------------------------

function UpcomingSessions({ sessions, schedule, coveredBy, agenda }: { sessions: Session[]; schedule: Recurrence | null; coveredBy?: Record<string, string>; agenda: AgendaTask[] }) {
  const { t, locale, fmtNum } = useI18n();
  const [now] = useState(() => Date.now());
  const subFor = (iso: string) => coveredBy?.[String(new Date(iso).getTime())];

  // Generate 1 week of virtual slots to accurately derive local days and times
  // for the schedule, automatically handling timezone boundary crossings.
  const weekSlots = useMemo(() => {
    if (!schedule || schedule.weekdays.length === 0) return null;
    const ruleCount = schedule.weekdays.length;
    // Get slots for the next 14 days to ensure we always catch the next occurrence
    // even if today's slot has passed. Then slice exactly the rule count.
    const slots = recurringSlots(schedule, new Date(), 14).slice(0, ruleCount);
    // Sort chronologically by day of week (Monday first) to maintain visual order
    // In JS, Sunday=0. We'll map it so Monday=1, Sunday=7 for sorting.
    return slots.sort((a, b) => {
      const da = new Date(a).getDay() || 7;
      const db = new Date(b).getDay() || 7;
      return da - db;
    });
  }, [schedule]);

  // Only surface the NEXT ad-hoc (soonest upcoming) — the recurring rule covers
  // the rest; a one-off is the exception worth calling out.
  const nextAdhoc = sessions
    .filter((s) => s.is_adhoc && !s.canceled && new Date(s.scheduled_at).getTime() >= now)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];

  return (
    <div className="flex flex-col gap-3">
      {/* Recurring schedule — one card per weekday, reusing the session look */}
      <div className="flex flex-col gap-2">
        <SectionTitle>{t('sessions.nextSession') ?? t('sessions.tabSessions')}</SectionTitle>
        {weekSlots && weekSlots.length > 0 ? weekSlots.map((iso) => {
          const d = new Date(iso);
          return (
            <div key={iso} className="card flex items-center gap-3 py-3 px-4">
              <span aria-hidden className="flex flex-col items-center justify-center shrink-0 w-11.5 h-11.5 rounded-md bg-accent-muted text-green-600">
                <span className="text-micro font-semibold uppercase leading-snug">
                  {fmtWeekday(iso, locale, 'short')}
                </span>
                <span className="text-small font-bold leading-none">
                  {fmtNum(d.getDate())}
                </span>
              </span>
              <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                <span className="text-sm font-semibold text-primary">
                  {fmtWeekday(iso, locale)}
                </span>
                <span className="text-xs text-muted">
                  {fmtTime(iso, locale)}
                </span>
              </div>
              {subFor(iso) && <CoveredBy name={subFor(iso)!} />}
            </div>
          );
        }) : (
          <EmptyState>{t('sessions.noSchedule')}</EmptyState>
        )}
      </div>

      {/* Teacher's open agenda items — read-only for the student */}
      {agenda.length > 0 && (
        <div className="flex flex-col gap-2" data-testid="student-agenda">
          <SectionTitle>{t('agenda.title')}</SectionTitle>
          <ul className="card flex flex-col gap-2 py-3 px-4">
            {agenda.map((item) => (
              <li key={item.id} className="text-sm text-primary break-words">{item.body}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Next ad-hoc one-off session, if any */}
      {nextAdhoc && (
        <div className="flex flex-col gap-2">
          <SectionTitle>{t('sessions.adhocTitle')}</SectionTitle>
          <div className="card flex items-center gap-3 py-3 px-4">
            <DateChip iso={nextAdhoc.scheduled_at} locale={locale} />
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="text-sm font-semibold text-primary">
                {fmtWeekday(nextAdhoc.scheduled_at, locale)} {fmtDay(nextAdhoc.scheduled_at, locale)}
              </span>
              <span className="text-xs text-muted">
                {fmtTime(nextAdhoc.scheduled_at, locale)}
              </span>
            </div>
            <span className="badge shrink-0 text-micro">{t('sessions.adhoc')}</span>
            {subFor(nextAdhoc.scheduled_at) && <CoveredBy name={subFor(nextAdhoc.scheduled_at)!} />}
          </div>
        </div>
      )}
    </div>
  );
}

// --- Circle members (roster, read-only identity) -----------------------------

function CircleMembers({ roster, selfUserId, membershipId }: {
  roster: RosterMember[]; selfUserId: string; membershipId: string;
}) {
  const { t, fmtNum } = useI18n();
  const router = useRouter();
  if (roster.length === 0) return null;

  // Leave lives under the roster, grey + confirm-gated, same treatment as the
  // teacher's Deactivate — one destructive control, never a primary button.
  async function handleLeave() {
    if (!window.confirm(t('tracker.leaveConfirm'))) return;
    await leaveCircle(membershipId);
    router.push('/tracker');
  }
  return (
    <div className="flex flex-col gap-2">
      <SectionTitle trailing={<span className="badge badge-muted">{fmtNum(roster.length)}</span>}>
        {t('circle.membersTitle')}
      </SectionTitle>
      <div className="flex flex-col gap-2">
        {roster.map((m) => {
          const name = displayName(m);
          const isSelf = m.user_id === selfUserId;
          const isTeacher = m.role === 'teacher';
          return (
            <div key={m.user_id} className="card flex items-center gap-3 px-4 py-3">
              <Avatar seed={name} size={32} />
              <div className="flex flex-col min-w-0 flex-1">
                <span className="text-sm font-semibold truncate text-primary">
                  {name}{isSelf ? ` (${t('circle.you')})` : ''}
                </span>
                {isTeacher && (
                  <span className="text-xs text-green-600">{t('circle.roleTeacher')}</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <ActionButton onClick={handleLeave} className="btn btn-outline btn-sm text-muted">
        {t('tracker.leave')}
      </ActionButton>
    </div>
  );
}

// --- To do: homework (E2/E3/E4/E6) + exams + today's session + new notes ----

type TodoItem =
  | { kind: 'homework'; key: string; date: string; items: Homework[] }
  | { kind: 'exam'; key: string; date: string; exam: Exam }
  | { kind: 'session'; key: string; date: string; at: string }
  | { kind: 'notes'; key: string; date: string };

function TodoList({
  homework, exams, logs, statuses, teacherStatuses, sessions, schedule, coveredBy, newNotes, onOpenNotes, membershipId, onCreated, hideSessions,
}: {
  /** The phone layout shows today's session in its own card above the list. */
  hideSessions?: boolean;
  homework: Homework[];
  exams: Exam[];
  logs: ProgressLog[];
  statuses: StatusConfig[];
  teacherStatuses: StatusConfig[];
  sessions: Session[];
  schedule: Recurrence | null;
  coveredBy?: Record<string, string>;
  newNotes: number;
  onOpenNotes: () => void;
  membershipId: string;
  onCreated: (log: ProgressLog) => void;
}) {
  const { t, locale, fmtNum } = useI18n();
  const [now] = useState(() => new Date());
  const linked = useMemo(() => {
    const m = new Map<string, ProgressLog[]>();
    for (const l of logs) {
      if (!l.homework_id) continue;
      const arr = m.get(l.homework_id) ?? [];
      arr.push(l);
      m.set(l.homework_id, arr);
    }
    return m;
  }, [logs]);

  const day = today();
  // One list, nearest date first: deadline (or assigned day) / exam day / today.
  const items = useMemo(() => {
    const { next, upcoming } = sectionSessions(schedule, sessions, now);
    const todays = [next, ...upcoming].filter((s) => s && !s.session?.canceled
      && localDate(null, new Date(s.scheduled_at)) === day);
    const list: TodoItem[] = [
      // Done work leaves the list: submitted homework and graded exams (they stay in Log/Exams).
      ...groupHomework(homework).filter((g) => aggregateStatus(
        g.items.map((h) => homeworkStatus(h, doneLogCount(linked.get(h.id) ?? [], teacherStatuses), day))) !== 'completed').map((g) => ({
        kind: 'homework' as const, key: `hw:${g.key}`, items: g.items,
        date: g.items[0].deadline ?? g.items[0].created_at.slice(0, 10),
      })),
      ...exams.filter((e) => e.status === 'scheduled').map((exam) => ({ kind: 'exam' as const, key: `ex:${exam.id}`, date: exam.scheduled_date, exam })),
      ...(hideSessions ? [] : todays).map((s) => ({ kind: 'session' as const, key: `s:${s!.scheduled_at}`, date: day, at: s!.scheduled_at })),
      ...(newNotes > 0 ? [{ kind: 'notes' as const, key: 'notes', date: day }] : []),
    ];
    return list.sort((a, b) => nearestFirst(a.date, b.date, day));
  }, [homework, exams, sessions, schedule, now, newNotes, day, linked, teacherStatuses, hideSessions]);
  const focusId = focusExamId(exams, day);

  return (
    <div className="flex flex-col gap-2">
      <div className="hidden lg:block"><SectionTitle>{t('todo.title')}</SectionTitle></div>
      {items.length === 0 && <EmptyState>{t('todo.empty')}</EmptyState>}
      <PagedList items={items} loadMoreLabel={t('grade.loadMore')}
        render={(item) => {
          switch (item.kind) {
            case 'homework':
              return <HomeworkCard key={item.key} items={item.items} linked={linked}
                statuses={statuses} teacherStatuses={teacherStatuses} membershipId={membershipId} onCreated={onCreated} />;
            case 'exam':
              return <ExamCard key={item.key} exam={item.exam} locale={locale} defaultOpen={item.exam.id === focusId} />;
            case 'session': {
              const sub = coveredBy?.[String(new Date(item.at).getTime())];
              return (
                <div key={item.key} className="card flex items-center gap-3 py-3 px-4">
                  <DateChip iso={item.at} locale={locale} />
                  <span className="flex flex-col gap-0.5 min-w-0 flex-1">
                    <span className="text-sm font-medium text-primary">{t('todo.sessionToday')}</span>
                    <span className="text-xs text-muted">
                      {fmtTime(item.at, locale)}
                    </span>
                  </span>
                  {sub && <CoveredBy name={sub} />}
                </div>
              );
            }
            case 'notes':
              return (
                <button key={item.key} onClick={onOpenNotes}
                  className="card flex items-center gap-3 py-3 px-4 text-start cursor-pointer">
                  <span className="text-sm font-medium text-primary flex-1">{t('todo.newNotes')}</span>
                  <span className="badge badge-muted">{fmtNum(newNotes)}</span>
                  <Chevron />
                </button>
              );
          }
        }} />
    </div>
  );
}

function HomeworkCard({
  items, linked, statuses, teacherStatuses, membershipId, onCreated,
}: {
  items: Homework[];
  linked: Map<string, ProgressLog[]>;
  statuses: StatusConfig[];
  teacherStatuses: StatusConfig[];
  membershipId: string;
  onCreated: (log: ProgressLog) => void;
}) {
  const { t, locale, fmtNum } = useI18n();
  const [attaching, setAttaching] = useState<string | null>(null); // per-entry (row) attach form
  const groupStatus = aggregateStatus(
    items.map((h) => homeworkStatus(h, doneLogCount(linked.get(h.id) ?? [], teacherStatuses), today())),
  );
  const first = items[0];
  const entryName = (h: Homework) =>
    homeworkEntryLabel(h, locale, t('homework.juz')) ?? pageRange(t, h.page_start, h.page_end);

  return (
    <div className="card flex flex-col gap-2 py-3 px-4">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-semibold text-primary">
          {`${t(first.type === 'memorization' ? 'homework.verbMemorize' : 'homework.verbReview')} ${fmtNum(homeworkTarget(items, locale, t('homework.juz')))}`}
        </span>
        {/* eslint-disable-next-line shadcn/no-inline-styles -- status colours from HOMEWORK_STATUS_STYLE map */}
        <span className="badge shrink-0 text-micro" style={HOMEWORK_STATUS_STYLE[groupStatus]}>
          {first.deadline && groupStatus !== 'completed'
            ? t(groupStatus === 'missed' ? 'homework.missedOn' : 'homework.dueOn', { date: fmtDay(first.deadline, locale) })
            : t(STATUS_KEY[groupStatus])}
        </span>
      </div>
      {first.instructions && <span dir="auto" className="text-small text-secondary">{first.instructions}</span>}

      {/* One entry (surah row) per line; linking + status stay per row (H4) */}
      {items.map((h) => {
        const linkedLogs = linked.get(h.id) ?? [];
        const open = homeworkStatus(h, doneLogCount(linkedLogs, teacherStatuses), today()) === 'open';
        return (
          <div key={h.id} className={`flex flex-col gap-2 ${items.length > 1 ? 'border-t border-subtle pt-2' : ''}`}>
            {items.length > 1 && (
              <span className="text-sm text-primary">
                {fmtNum(entryName(h))}
                {h.surah && h.ayah_start == null ? ` ${t('homework.whole')}` : ''}
              </span>
            )}
            {linkedLogs.map((l) => (
              <div key={l.id} className="text-xs flex items-center gap-1 text-secondary ps-2">
                <Icon name="check" size={13} /> {pageRange(t, l.page_start, l.page_end)} · {fmtDay(l.log_date, locale)}
                {l.student_status ? ` · ${l.student_status}` : ''}
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 max-lg:[&>.btn]:flex-1">
              <MushafLink
                page={h.page_start}
                /* Row id, not the group's — the student marks THIS entry done. */
                task={{ kind: 'homework', id: h.id, label: fmtNum(entryName(h)) }}
              />
              {open ? (
                <button onClick={() => setAttaching(h.id)} className="btn btn-primary btn-sm">
                  {t('homework.linkSubmission')}
                </button>
              ) : (
                <span className="text-xs text-muted">{t('homework.statusLocked')}</span>
              )}
            </div>
            {attaching === h.id && (
              <LogForm
                title={`${t('homework.linkSubmission')}: ${fmtNum(entryName(h))}`}
                membershipId={membershipId} statuses={statuses}
                homeworkId={h.id} lockedType={h.type}
                initialPageStart={h.page_start} initialPageEnd={h.page_end}
                onCreated={(log) => { onCreated(log); setAttaching(null); }}
                onClose={() => setAttaching(null)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

// --- Open self-submission: prescribe-style form that creates log(s) ----------

/** A picker entry → the page range + optional surah/ayah scope of a log. */
function entryToLog(e: Entry): Pick<NewProgressLog, 'page_start' | 'page_end' | 'surah' | 'ayah_start' | 'ayah_end'> {
  if (e.kind === 'juz') {
    const [ps, pe] = juzPageBounds(e.juz);
    return { page_start: ps, page_end: pe, surah: null, ayah_start: null, ayah_end: null };
  }
  const [ps, pe] = wholeSurahPages(e.surah);
  return {
    page_start: e.ayah_start ? getPageForAyah(e.surah, e.ayah_start) : ps,
    page_end: e.ayah_end ? getPageForAyah(e.surah, e.ayah_end) : pe,
    surah: e.surah,
    ayah_start: e.ayah_start,
    ayah_end: e.ayah_end,
  };
}

function LogEntryForm({
  membershipId, statuses, onCreated, onNote,
}: {
  membershipId: string;
  statuses: StatusConfig[];
  onCreated: (log: ProgressLog) => void;
  onNote: (note: NoteWithAuthor) => void;
}) {
  const { t, locale, fmtNum } = useI18n();
  // Collapsed behind a button by default, like the teacher's prescribe form.
  const [logging, setLogging] = useState(false);
  // 'note' = text-only entry, stored as a membership note (not a progress log).
  const [logType, setLogType] = useState<LogType | 'note'>('memorization');
  const isNote = logType === 'note';
  const [entries, setEntries] = useState<Entry[]>([]);
  const draft = useRef<(() => Entry[]) | null>(null);
  const [status, setStatus] = useState(statuses[0]?.label ?? '');
  const [note, setNote] = useState('');
  const [logDate, setLogDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    // Nothing added yet: the portion on screen is the log.
    const picked = entries.length ? entries : draft.current?.() ?? [];
    if (busy || (isNote ? !note.trim() : picked.length === 0)) return;
    setBusy(true);
    setError('');
    try {
      if (isNote) {
        onNote(await postNote(membershipId, note));
        setNote('');
        setLogging(false);
        return;
      }
      const type = logType as LogType;
      // One log per picked entry (mirrors prescribe writing one row per surah).
      // Written together, not one-round-trip-after-another.
      const payloads: NewProgressLog[] = picked.map((e) => ({
        membership_id: membershipId,
        homework_id: null,
        log_date: logDate,
        log_type: type,
        ...entryToLog(e),
        student_status: status,
        student_notes: note || null,
      }));
      setEntries([]);
      setNote('');
      setLogging(false);
      const logs = await Promise.all(payloads.map(createLog));
      for (const log of logs) onCreated(log);
    } catch (e) {
      // The form closed optimistically — give it back, filled in, on a failure.
      setEntries(entries);
      setNote(note);
      setLogging(true);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!logging) {
    return (
      <button onClick={() => setLogging(true)} className="btn btn-primary btn-lg self-center max-lg:w-full">
        {t('log.new')}
      </button>
    );
  }

  const labelCls = 'text-xs font-medium text-secondary';

  return (
    <FormSheet title={t('log.new')} onClose={() => setLogging(false)} footer={
      <div className="flex flex-col gap-2">
        {error && <span role="alert" className="text-xs text-danger">{error}</span>}
        <div className="flex justify-end gap-2">
          <button onClick={() => setLogging(false)} className="btn btn-outline btn-lg max-lg:hidden">
            {t('common.cancel')}
          </button>
          <ActionButton onClick={submit} disabled={busy || (isNote && !note.trim())} className="btn btn-primary btn-lg max-lg:flex-1 max-lg:min-h-13">
            {t('log.submit')}
          </ActionButton>
        </div>
      </div>
    }>
      {/* Type + Date, balanced two-up. */}
      <div className="grid grid-cols-2 gap-3">
        <label className="flex flex-col gap-1.5">
          <span className={labelCls}>{t('log.type')}</span>
          <div className="relative">
            <span aria-hidden className="absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none text-muted flex">
              <Icon name="book" size={16} />
            </span>
            <select value={logType} onChange={(e) => setLogType(e.target.value as LogType | 'note')}
                    className="input min-h-11 w-full ps-10 pe-2">
              {[...LOG_TYPES, 'note' as const].map((lt) => <option key={lt} value={lt}>{t(`logType.${lt}`)}</option>)}
            </select>
          </div>
        </label>
        {!isNote && <label className="flex flex-col gap-1.5">
          <span className={labelCls}>{t('log.date')}</span>
          <DateField value={logDate} onChange={setLogDate} />
        </label>}
      </div>

      {!isNote && <>
        <SurahPicker entries={entries} onChange={setEntries} locale={locale} draft={draft} />
        <ChipRow label={t('log.selfStatus')} options={statuses.map((s) => s.label)} value={status} onChange={setStatus} />
      </>}

      {/* Note — textarea with a live character counter. */}
      <label className="flex flex-col gap-1.5">
        <span className={labelCls}>{t('log.note')}</span>
        <div className="relative">
          <textarea value={note} maxLength={200} onChange={(e) => setNote(e.target.value)}
                    placeholder={t('log.notePlaceholder')} rows={3}
                    className="input w-full resize-y pb-6" />
          <span className="absolute end-3 bottom-2 text-meta text-muted pointer-events-none">
            {fmtNum(note.length)} / {fmtNum(200)}
          </span>
        </div>
      </label>

    </FormSheet>
  );
}

// --- Shared log form (homework-linked attach) --------------------------------

function LogForm({
  title, onClose, membershipId, statuses, onCreated, homeworkId = null, lockedType,
  initialPageStart = 1, initialPageEnd = 1,
}: {
  title: string;
  onClose: () => void;
  membershipId: string;
  statuses: StatusConfig[];
  onCreated: (log: ProgressLog) => void;
  homeworkId?: string | null;
  lockedType?: LogType;
  initialPageStart?: number;
  initialPageEnd?: number;
}) {
  const { t, fmtNum } = useI18n();
  // Prescribed homework has a scope the teacher already set — the student only
  // reports a status. Pages/ayahs are pickable only on a self-raised log.
  const hideRange = homeworkId != null;
  const [logType, setLogType] = useState<LogType>(lockedType ?? 'memorization');
  const [pageStart, setPageStart] = useState(initialPageStart);
  const [pageEnd, setPageEnd] = useState(initialPageEnd);
  const [status, setStatus] = useState(statuses[0]?.label ?? '');
  const [note, setNote] = useState('');
  const [logDate, setLogDate] = useState(today());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Optional ayah refinement (M1-7b). Surah derived from the start page; ayahs
  // bounded to those actually present on the logged range.
  const [refine, setRefine] = useState(false);
  const [ayahStart, setAyahStart] = useState(1);
  const [ayahEnd, setAyahEnd] = useState(1);
  const refineSurah = useMemo(() => getSurahForPage(pageStart), [pageStart]);
  const ayahOptions = useMemo(() => {
    const lo = Math.min(pageStart, pageEnd);
    const hi = Math.max(pageStart, pageEnd);
    const set = new Set<number>();
    for (let p = lo; p <= hi; p++) {
      for (const a of getAyahsOnPage(p)) if (a.surah === refineSurah) set.add(a.ayah);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [pageStart, pageEnd, refineSurah]);
  const effAyahStart = ayahOptions.includes(ayahStart) ? ayahStart : (ayahOptions[0] ?? 1);
  const effAyahEnd = ayahOptions.includes(ayahEnd) ? ayahEnd : (ayahOptions[ayahOptions.length - 1] ?? 1);

  async function handleSubmit() {
    if (busy || pageEnd < pageStart) return;
    setBusy(true);
    setError('');
    try {
      const payload: NewProgressLog = {
        membership_id: membershipId,
        homework_id: homeworkId,
        log_date: logDate,
        log_type: logType,
        page_start: pageStart,
        page_end: pageEnd,
        surah: refine ? refineSurah : null,
        ayah_start: refine ? Math.min(effAyahStart, effAyahEnd) : null,
        ayah_end: refine ? Math.max(effAyahStart, effAyahEnd) : null,
        student_status: status,
        student_notes: note || null,
      };
      const log = await createLog(payload);
      onCreated(log);
      setNote('');
    } catch (e) {
      // Surface the deadline hard-lock (E4) and any other rejection cleanly.
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <FormSheet title={title} onClose={onClose} footer={
      <div className="flex flex-col gap-2">
        {error && <span role="alert" className="text-xs text-danger">{error}</span>}
        <div className="flex gap-2">
          <ActionButton onClick={handleSubmit} disabled={busy || pageEnd < pageStart} className="btn btn-primary btn-lg max-lg:flex-1 max-lg:min-h-13">
            {t('log.submit')}
          </ActionButton>
          <button onClick={onClose} className="btn btn-ghost btn-lg max-lg:hidden">{t('common.cancel')}</button>
        </div>
      </div>
    }>
      {/* Type — 3 fixed enum only (F3). Hidden when linked (the card already
          names the type); the locked value still flows through via `logType`. */}
      {!lockedType && (
        <label className="flex flex-col gap-1 text-xs text-secondary">
          {t('log.type')}
          <select value={logType} onChange={(e) => setLogType(e.target.value as LogType)}
                  className="input input-sm min-h-10">
            {LOG_TYPES.map((lt) => <option key={lt} value={lt}>{t(`logType.${lt}`)}</option>)}
          </select>
        </label>
      )}

      <div className="flex items-end gap-2 flex-wrap">
        {!hideRange && (<>
          <NumberStepper label={t('log.from')} value={pageStart} min={1} max={604} onChange={setPageStart} />
          <NumberStepper label={t('log.to')} value={pageEnd} min={1} max={604} onChange={setPageEnd} />
        </>)}
        <label className="flex flex-col gap-1 text-xs text-secondary max-lg:w-full">
          {t('log.date')}
          <input type="date" value={logDate} onChange={(e) => setLogDate(e.target.value)}
                 className="input input-sm min-h-10" />
        </label>
      </div>

      {/* Optional ayah refinement — irrelevant for a whole-juz submission. */}
      {!hideRange && (
        <div className="flex flex-col gap-2">
          <label className="flex items-center gap-2 text-xs text-secondary">
            <input type="checkbox" checked={refine} onChange={(e) => setRefine(e.target.checked)} />
            {t('log.refineAyah')}
          </label>
          {refine && ayahOptions.length > 0 && (
            <div className="flex items-end gap-2">
              <span className="text-xs text-muted pb-3">
                {t('log.surah')} {fmtNum(refineSurah)}
              </span>
              <AyahSelect label={t('log.ayahFrom')} value={effAyahStart} options={ayahOptions} onChange={setAyahStart} />
              <AyahSelect label={t('log.ayahTo')} value={effAyahEnd} options={ayahOptions} onChange={setAyahEnd} />
            </div>
          )}
        </div>
      )}

      <ChipRow label={t('log.selfStatus')} options={statuses.map((s) => s.label)} value={status} onChange={setStatus} />

      <label className="flex flex-col gap-1 text-xs text-secondary">
        {t('log.note')}
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('log.notePlaceholder')} className="input" />
      </label>

    </FormSheet>
  );
}

// --- My-logs row -------------------------------------------------------------

function LogRow({ log: l, teacherStatuses, onDelete }: { log: ProgressLog; teacherStatuses: StatusConfig[]; onDelete: (id: string) => void }) {
  const { t, locale } = useI18n();
  return (
    <div className="card px-4 py-3"
      // eslint-disable-next-line shadcn/no-inline-styles -- per-log view-transition name
      style={{ viewTransitionName: vtName('log', l.id) }}>
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-semibold text-primary">
          <LogTitle log={l} />
          {l.homework_id && <span className="badge badge-muted text-micro ms-2">{t('homework.title')}</span>}
        </span>
        <span className="flex items-start gap-1 shrink-0">
          <span className="text-xs text-muted">{fmtDate(l.log_date, locale)}</span>
          {!l.reviewed_at && (
            <RowMenu label={t('common.moreActions')}>
              <button type="button" role="menuitem" className="menu-item menu-item-danger" onClick={() => onDelete(l.id)}>{t('common.delete')}</button>
            </RowMenu>
          )}
        </span>
      </div>
      <div className="text-xs mt-0.5 text-muted">{pageRange(t, l.page_start, l.page_end)}{l.student_status && <> · <bdi>{l.student_status}</bdi></>}</div>
      {l.reviewed_at ? (
        <div className="text-xs mt-1 text-green-600">
          {t('grade.reviewed')}{l.teacher_status && <> · <GradeMark label={l.teacher_status} statuses={teacherStatuses} /></>}
          {l.teacher_comment && <div dir="auto" className="mt-1 text-small text-secondary">{l.teacher_comment}</div>}
        </div>
      ) : null}
    </div>
  );
}

// --- Small inputs (reused from the old StudentHalaqah) -----------------------

function ChipRow({
  label, options, value, onChange,
}: {
  label: string; options: string[]; value: string; onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-secondary">{label}</span>
      <SegmentedControl options={options.map((o) => ({ key: o, label: o }))} value={value} onChange={onChange} />
    </div>
  );
}

function AyahSelect({
  label, value, options, onChange,
}: {
  label: string; value: number; options: number[]; onChange: (v: number) => void;
}) {
  const { fmtNum } = useI18n();
  return (
    <label className="flex flex-col gap-1 text-xs text-secondary">
      {label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}
              className="input input-sm min-h-10">
        {options.map((a) => <option key={a} value={a}>{fmtNum(a)}</option>)}
      </select>
    </label>
  );
}
