'use client';

/**
 * PRD 0014 — the Agenda tab (E1, E4–E10).
 *
 * Layout is: the Next-session card (passed in as `sessionCard`, so the Agenda tab
 * and the Sessions tab share one component rather than two copies), then the
 * teacher's item list (open items are read-only visible to the student). The "waiting on you" block is M4 and lands below.
 */

import { addItem, setDone, updateBody } from '@/lib/tracker/actions';
import { useState, type ReactNode } from 'react';
import { useClientValue } from '@/hooks/useClientValue';
import { useI18n } from '@/components/I18nProvider';
import type { AgendaTask, Exam, Homework, ProgressLog, Session, StatusConfig } from '@/types';
import { fmtDay, fmtWeekday } from '@/lib/i18n/dates';
import { isStale, waitingOnYou } from '@/lib/agenda';
import { homeworkTarget } from '@/lib/homework';
import { localDate } from '@/lib/localDate';
import { useSynced, ActionButton, SectionTitle, EmptyState, Chevron, Icon, isPending, tempId, vt, vtName } from './ui';

const DAY = 24 * 60 * 60_000;

/** "Mon 21 Jul" for the attendance row. */
const dayLabel = (iso: string, locale: string) => `${fmtWeekday(iso, locale, 'short')} ${fmtDay(iso, locale)}`;

export default function AgendaPanel({
  membershipId, initial, sessionCard, context, onNavigate, hasSchedule, beside,
}: {
  membershipId: string;
  /** Already sectioned by `listAgenda` — open oldest-first, then recent done. */
  initial: AgendaTask[];
  sessionCard?: ReactNode;
  /** H2: false + no session rows means there is no Next card to render at all. */
  hasSchedule?: boolean;
  /** Room for two columns: the plan, and what is coming beside it. */
  beside?: boolean;
  /** Props the page already loaded; the waiting-on-you block derives from these (F7). */
  context?: { homework: Homework[]; logs: ProgressLog[]; sessions: Session[]; exams: Exam[]; teacherStatuses: StatusConfig[] };
  /** Switches the parent's tab — the block links into the existing surfaces (F2). */
  onNavigate?: (tab: string) => void;
}) {
  const { t, fmtNum, locale } = useI18n();
  const [items, setItems] = useSynced(initial);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  const [showDone, setShowDone] = useState(false);
  // Client-side clock for the staleness treatment only (E7). Null until mounted
  // so the first render matches the server's.
  const [clock] = useState(() => new Date());
  const now = useClientValue(() => clock, null);

  const open = items.filter((i) => i.done_at === null);
  const done = items.filter((i) => i.done_at !== null);

  /** Tick, untick and dismiss are all this one call (C5/E10). Stays fire-and-
   *  forget: the optimistic move *is* the feedback, and the toggle is a 20px box
   *  with no room for a spinner. */
  function toggle(item: AgendaTask, next: boolean) {
    if (isPending(item.id)) return; // still being stored — nothing to toggle yet
    // Optimistic: strike it through now, reconcile with the stored row after (E5).
    vt(() => setItems((p) => p.map((i) => (i.id === item.id ? { ...i, done_at: next ? new Date().toISOString() : null } : i))));
    void setDone(item.id, next).then(
      (row) => setItems((p) => p.map((i) => (i.id === row.id ? row : i))),
      () => vt(() => setItems((p) => p.map((i) => (i.id === item.id ? item : i)))),
    );
  }

  async function submit() {
    const body = draft.trim();
    if (!body) return;
    setDraft('');
    setAdding(false);
    // The row is fully known here bar its id — show it, then store it (E10).
    const pending: AgendaTask = {
      id: tempId(), membership_id: membershipId, author_id: '', body,
      done_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    vt(() => setItems((p) => [...p, pending]));
    try {
      const row = await addItem(membershipId, body);
      setItems((p) => p.map((i) => (i.id === pending.id ? row : i)));
    } catch {
      // Give the teacher their text back rather than swallowing it (E10).
      vt(() => setItems((p) => p.filter((i) => i.id !== pending.id)));
      setDraft(body);
      setAdding(true);
    }
  }

  function save(item: AgendaTask, body: string) {
    if (body.trim() === item.body || !body.trim() || isPending(item.id)) return;
    setItems((p) => p.map((i) => (i.id === item.id ? { ...i, body: body.trim() } : i)));
    // Same shape as toggle(): optimistic, roll back to the stored row on failure.
    void updateBody(item.id, body).catch(
      () => setItems((p) => p.map((i) => (i.id === item.id ? item : i))),
    );
  }

  // H2: no rule and no rows → there is no Next card, so a link to set one takes
  // its place. H3: with nothing anywhere that link IS the single empty state —
  // the agenda prompt and the waiting block both stand down rather than stacking.
  const noSessions = !hasSchedule && (context?.sessions.length ?? 0) === 0;
  const waiting = context && now ? waitingOnYou(context, now) : null;
  const allEmpty = noSessions && items.length === 0 && now !== null && !waiting;

  const scheduleLink = (
    <button
      onClick={() => onNavigate?.('sessions')} disabled={!onNavigate}
      className={`card flex items-center gap-3 text-start p-4 text-body w-full ${onNavigate ? 'cursor-pointer' : 'cursor-default'}`}
    >
      <Icon name="calendar" size={15} />
      <span className="flex-1 min-w-0">{t('agenda.noSchedule')}</span>
      <Chevron />
    </button>
  );

  return (
    <div className={beside ? 'grid grid-cols-[minmax(0,1fr)_340px] gap-6 items-start' : 'flex flex-col gap-4'}>
      <div className={beside ? 'order-last flex flex-col gap-4' : 'contents'}>
      {/* M4: derived from props already on the page — no fetch of its own (F7). What needs the teacher comes first. */}
      {waiting && now && <WaitingBlock w={waiting} now={now} onNavigate={onNavigate} />}

      {noSessions ? scheduleLink : sessionCard}

      {waiting && now && waiting.openHomework.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionTitle>{t('homework.title')}</SectionTitle>
          {waiting.openHomework.map(({ key, items: rows }) => {
            const { deadline, type } = rows[0];
            return (
              <WaitingRow key={key} icon="list" onClick={onNavigate && (() => onNavigate('homework'))}>
                <span className="block">{`${t(type === 'memorization' ? 'homework.verbMemorize' : 'homework.verbReview')} ${fmtNum(homeworkTarget(rows, locale, t('homework.juz')))}`}</span>
                {deadline && (
                  <span className={`block text-caption ${deadline === localDate(undefined, now) ? 'text-warning-strong font-semibold' : 'text-muted'}`}>
                    {deadline === localDate(undefined, now) ? t('homework.dueToday') : t('homework.dueOn', { date: fmtDay(deadline, locale) })}
                  </span>
                )}
              </WaitingRow>
            );
          })}
        </div>
      )}

      {waiting?.exam && now && examDaysAway(waiting.exam, now) > 0 && (
        <WaitingRow icon="cap" onClick={onNavigate && (() => onNavigate('homework'))}>
          {t('waiting.exam', { n: fmtNum(examDaysAway(waiting.exam, now)) })}
        </WaitingRow>
      )}

      </div>

      <div className="flex flex-col gap-2">
        <SectionTitle>{t('agenda.title')}</SectionTitle>
        <p className="text-xs text-muted max-lg:hidden">{t('agenda.studentVisible')}</p>

        {open.length === 0 && !allEmpty && <EmptyState>{t('agenda.empty')}</EmptyState>}
        <div className="row-list flex flex-col gap-2 empty:hidden">
          {open.map((item) => (
            <Row key={item.id} item={item} now={now} onToggle={toggle} onSave={save} />
          ))}
        </div>

        {adding ? (
          <input
            autoFocus className="input min-h-10"
            value={draft} placeholder={t('agenda.placeholder')}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
              if (e.key === 'Escape') { setDraft(''); setAdding(false); }
            }}
            onBlur={() => void submit()}
          />
        ) : (
          <button onClick={() => setAdding(true)} className="btn btn-ghost btn-sm self-start">
            <Icon name="plus" size={15} />
            {t('agenda.add')}
          </button>
        )}

        {done.length > 0 && (
          <div className="flex flex-col gap-2">
            <button onClick={() => setShowDone((v) => !v)} className="btn btn-ghost btn-sm self-start">
              {t('agenda.done')} ({fmtNum(done.length)})
              <Chevron open={showDone} />
            </button>
            {showDone && done.map((item) => (
              <Row key={item.id} item={item} now={now} onToggle={toggle} onSave={save} />
            ))}
          </div>
        )}
      </div>

    </div>
  );
}

const examDaysAway = (exam: { scheduled_date: string }, now: Date) =>
  Math.round((Date.parse(exam.scheduled_date) - Date.parse(localDate(undefined, now))) / DAY);

/** "Needs attention" (F1–F4). Renders nothing when there is nothing to do (F6);
 *  an exam still ahead sits under the next session instead. */
function WaitingBlock({
  w, now, onNavigate,
}: {
  w: NonNullable<ReturnType<typeof waitingOnYou>>;
  now: Date;
  onNavigate?: (tab: string) => void;
}) {
  const { t, fmtNum, locale } = useI18n();
  const examDays = w.exam ? examDaysAway(w.exam, now) : 1;
  if (!w.dueHomework.length && !w.ungraded.length && !w.attendance && examDays > 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <SectionTitle>{t('waiting.title')}</SectionTitle>

      {w.dueHomework.length > 0 && (
        <WaitingRow icon="alert" warn onClick={onNavigate && (() => onNavigate('homework'))}>
          {t('waiting.homework', { n: fmtNum(w.dueHomework.length) })}
        </WaitingRow>
      )}

      {w.ungraded.length > 0 && (
        <WaitingRow icon="list" onClick={onNavigate && (() => onNavigate('homework'))}>
          {t(w.ungraded.length === 1 ? 'waiting.ungradedOne' : 'waiting.ungraded', { n: fmtNum(w.ungraded.length) })}
        </WaitingRow>
      )}

      {w.attendance && (
        <WaitingRow icon="check" warn onClick={onNavigate && (() => onNavigate('sessions'))}>
          {/* The date is part of the sentence: this is the most recent session that
              still has a real row, which is not always the one the teacher thinks
              of as "last" — a canceled slot in between is skipped. */}
          {t('waiting.attendanceUnmarked', { d: dayLabel(w.attendance.session.scheduled_at, locale) })}
        </WaitingRow>
      )}

      {examDays <= 0 && (
        <WaitingRow icon="cap" warn onClick={onNavigate && (() => onNavigate('homework'))}>
          {t(examDays < 0 ? 'waiting.examOverdue' : 'waiting.examToday')}
        </WaitingRow>
      )}
    </div>
  );
}

function WaitingRow({
  icon, warn, onClick, children,
}: {
  icon: 'alert' | 'list' | 'check' | 'cap';
  warn?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick} disabled={!onClick}
      className={`card flex items-center gap-3 text-start px-4 py-3 text-body w-full ${onClick ? 'cursor-pointer' : 'cursor-default'} ${warn ? 'text-warning-strong' : 'text-primary'}`}
    >
      <Icon name={icon} size={18} />
      <span className="flex-1 min-w-0">{children}</span>
      {onClick && <Chevron />}
    </button>
  );
}

/** One item: tick box, editable body, age, dismiss. */
function Row({
  item, now, onToggle, onSave,
}: {
  item: AgendaTask;
  now: Date | null;
  onToggle: (item: AgendaTask, next: boolean) => void;
  onSave: (item: AgendaTask, body: string) => void;
}) {
  const { t, fmtNum } = useI18n();
  const [editing, setEditing] = useState(false);
  const isDone = item.done_at !== null;
  const stale = !isDone && now !== null && isStale(item.created_at, now);
  const days = now ? Math.floor((now.getTime() - new Date(item.created_at).getTime()) / DAY) : 0;

  return (
    <div className={`card flex items-center gap-3 px-4 py-3 max-lg:py-1${isDone || isPending(item.id) ? ' opacity-60' : ''}`}
         // eslint-disable-next-line shadcn/no-inline-styles -- per-item view-transition name
         style={{ viewTransitionName: vtName('agenda', item.id) }}>
      <ActionButton onClick={() => onToggle(item, !isDone)} aria-pressed={isDone} aria-label={t('agenda.toggle')}
              className="flex items-center justify-center shrink-0 size-6 max-lg:size-11 max-lg:-ms-3 border-0 bg-transparent p-0 cursor-pointer">
        <span className={`flex items-center justify-center size-5 max-lg:size-6 rounded-sm border-2 text-accent-contrast ${isDone ? 'border-accent bg-accent' : 'border-strong bg-transparent'}`}>
          {isDone && <Icon name="check" size={13} />}
        </span>
      </ActionButton>

      {editing ? (
        <input
          autoFocus className="input min-h-8 flex-1" defaultValue={item.body}
          onBlur={(e) => { onSave(item, e.target.value); setEditing(false); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button dir="auto" onClick={() => setEditing(true)} className={`flex flex-col justify-center text-start max-lg:min-h-11 flex-1 min-w-0 bg-transparent border-0 p-0 cursor-text text-body text-primary${isDone ? ' line-through' : ''}`}>
          {item.body}
          {!isDone && days > 0 && (
            <span className={`text-caption ${stale ? 'text-warning-strong font-semibold' : 'text-muted font-normal'}`}>
              {days === 1 ? t('agenda.ageOne') : t('agenda.ageDays', { n: fmtNum(days) })}
            </span>
          )}
        </button>
      )}

      <ActionButton onClick={() => onToggle(item, true)} aria-label={t('agenda.dismiss')} className="btn btn-ghost btn-icon btn-sm shrink-0 text-muted max-lg:hidden">
        <Icon name="x" size={16} />
      </ActionButton>
    </div>
  );
}
