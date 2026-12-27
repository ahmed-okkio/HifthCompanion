import type { AgendaTask, AttendanceStatus, Exam, Homework, ProgressLog, Session, StatusConfig } from '@/types';
import { aggregateStatus, doneLogCount, mergeLogs, groupHomework, homeworkStatus, type HomeworkGroup } from '@/lib/homework';
import { addDays, localDate } from '@/lib/localDate';

/** Half-width of the live window around a session's scheduled time, in minutes (D1). */
export const LIVE_WINDOW_MINUTES = 60;
/** An open item older than this reads as stale (E7). */
export const STALE_DAYS = 14;
/** Done items older than this drop out of the agenda listing (C1). */
export const DONE_RETENTION_DAYS = 30;

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/**
 * A session instant is live when `now` sits within ±60 minutes of it, inclusive
 * of both boundaries (D1, D2). Canceled sessions are never live (D3).
 * Pure: `now` is always passed in, like `sectionSessions` (D4).
 */
export function isLive(scheduledAt: string | Date, now: Date, canceled: boolean): boolean {
  if (canceled) return false;
  const at = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  return Math.abs(now.getTime() - at.getTime()) <= LIVE_WINDOW_MINUTES * MINUTE;
}

/** Roster session cue: "Now" inside a block, "in N min" within the hour before it. */
export type SessionCue = { kind: 'now' } | { kind: 'soon'; minutes: number };

/**
 * The first slot whose block hasn't ended (canceled ones skipped) decides the
 * cue. Inside the block → now; starting in under an hour → minutes to go,
 * floored (an hour out reads 59), never 0. Pure: `now` passed in.
 */
export function sessionCue(
  slots: { scheduled_at: string; canceled: boolean }[],
  lengthMinutes: number,
  now: Date,
): SessionCue | null {
  const t = now.getTime();
  const slot = slots
    .filter((s) => !s.canceled && new Date(s.scheduled_at).getTime() + lengthMinutes * MINUTE > t)
    .sort((a, b) => new Date(a.scheduled_at).getTime() - new Date(b.scheduled_at).getTime())[0];
  if (!slot) return null;
  const until = new Date(slot.scheduled_at).getTime() - t;
  if (until <= 0) return { kind: 'now' };
  if (until < LIVE_WINDOW_MINUTES * MINUTE) return { kind: 'soon', minutes: Math.max(1, Math.floor(until / MINUTE)) };
  return null;
}

/** True once an item has been open for more than 14 days (E7). */
export function isStale(createdAt: string | Date, now: Date): boolean {
  const at = createdAt instanceof Date ? createdAt : new Date(createdAt);
  return now.getTime() - at.getTime() > STALE_DAYS * DAY;
}

/** Trimmed body, or null when there is nothing to save (C3). */
export function normalizeBody(body: string): string | null {
  const trimmed = body.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Open items oldest-first, then done items (last 30 days) newest-done-first
 * (C1, C2). Pure so the ordering is testable without a database.
 */
export function sectionAgenda(rows: AgendaTask[], now: Date): AgendaTask[] {
  const cutoff = now.getTime() - DONE_RETENTION_DAYS * DAY;
  const open = rows.filter((r) => r.done_at === null);
  const done = rows.filter((r) => r.done_at !== null && new Date(r.done_at).getTime() >= cutoff);
  open.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  done.sort((a, b) => new Date(b.done_at!).getTime() - new Date(a.done_at!).getTime());
  return [...open, ...done];
}

/** How far ahead an exam still counts as "coming up" (F4). */
export const EXAM_HORIZON_DAYS = 14;

/** The four derived parts of the waiting-on-you block (F1–F4). */
export interface WaitingOnYou {
  /** Homework cards whose deadline day has fully passed, not done (F1). */
  dueHomework: HomeworkGroup[];
  /** Homework cards still to be done, soonest deadline first, undated last. */
  openHomework: HomeworkGroup[];
  /** Submissions not yet graded (F2). */
  ungraded: ProgressLog[];
  /** Most recent past session ONLY when its attendance is still unmarked (F3). */
  attendance: { session: Session } | null;
  /** Nearest scheduled exam within 14 days, else null (F4). */
  exam: Exam | null;
}

/**
 * Everything the teacher still owes before this session, derived from props the
 * page already loaded — no query of its own (F7). Returns null when all four
 * parts and the open homework are empty so the caller renders nothing at all (F6).
 *
 * Deliberately does not touch `weakestSurahs` (F5). `now` is a parameter, never
 * the clock, same convention as `isLive` / `sectionSessions`.
 */
export function waitingOnYou(
  input: { homework: Homework[]; logs: ProgressLog[]; sessions: Session[]; exams: Exam[]; teacherStatuses?: StatusConfig[] },
  now: Date,
): WaitingOnYou | null {
  // The caller's calendar day, not UTC: homework due today isn't overdue until local midnight.
  const today = localDate(undefined, now);

  // Same status rules as the homework panel, so a failed submission stays open.
  const statusOf = (h: Homework) =>
    homeworkStatus(h, doneLogCount(input.logs.filter((l) => l.homework_id === h.id), input.teacherStatuses ?? []), today);
  const cards = groupHomework(input.homework).map((group) => ({ group, status: aggregateStatus(group.items.map(statusOf)) }));
  const dueHomework = cards.filter((c) => c.status === 'missed').map((c) => c.group);
  const dueDay = (g: HomeworkGroup) => g.items[0].deadline ?? '9999';
  const openHomework = cards.filter((c) => c.status === 'open').map((c) => c.group)
    .sort((a, b) => dueDay(a).localeCompare(dueDay(b)));

  const ungraded = mergeLogs(input.logs.filter((l) => l.reviewed_at === null));

  const past = input.sessions
    .filter((s) => !s.canceled && new Date(s.scheduled_at).getTime() <= now.getTime())
    .sort((a, b) => new Date(b.scheduled_at).getTime() - new Date(a.scheduled_at).getTime());
  // Only an UNMARKED session is waiting on the teacher — present/late/absent/
  // excused are all settled, and surfacing them made the block nag about work
  // that was already done (F3, amended after PRD 0014 shipped).
  const attendance = past.length > 0 && past[0].attendance_status === null ? { session: past[0] } : null;

  const horizon = addDays(today, EXAM_HORIZON_DAYS);
  const exam = input.exams
    .filter((e) => e.status === 'scheduled' && e.scheduled_date <= horizon)
    .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0] ?? null;

  if (dueHomework.length === 0 && openHomework.length === 0 && ungraded.length === 0 && !attendance && !exam) return null;
  return { dueHomework, openHomework, ungraded, attendance, exam };
}
