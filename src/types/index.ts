import type { Locale } from '@/lib/i18n/config';
import type { CanvasJson } from '@/lib/annotationStore';

export interface AnnotationSet {
  id: string;
  user_id: string;
  name: string;
  created_at: string;
  is_default?: boolean;
}

export interface Annotation {
  id: string;
  set_id: string;
  page_number: number;
  canvas_json: CanvasJson;
  updated_at: string;
}

export interface Note {
  id: string;
  set_id: string;
  page_number: number;
  body: string;
  x: number | null;
  y: number | null;
  fabric_object_id?: string | null;
  author_id?: string | null;
  deleted_at?: string | null;
  created_at: string;
  updated_at: string;
}

// ---------------------------------------------------------------------------
// Progression Tracker (M1)
// ---------------------------------------------------------------------------

export type LogRole = 'memorize' | 'revise';
export type Polarity = 'negative' | 'positive' | 'neutral';
export type MembershipRole = 'teacher' | 'student';
export type MembershipStatus = 'pending' | 'active' | 'inactive' | 'blocked';

/** Fixed homework / log type enum (D7). Drives the hardcoded type→role map (D8). */
export type LogType = 'memorization' | 'general_revision' | 'targeted_revision';

export interface LogTypeConfig {
  label: string;
  role: LogRole;
}

export interface StatusConfig {
  label: string;
  polarity: Polarity;
}

/**
 * Weekly recurrence rule stored on membership.schedule (D4). `weekdays` are
 * 0=Sunday..6=Saturday; `time` is "HH:MM" in `timezone`. Saved rules are
 * always UTC so a DST change never moves the session instant (see shiftRule).
 * null → no recurring sessions.
 */
export interface Recurrence {
  weekdays: number[];
  time: string;
  timezone?: string;
  /** Lesson length in minutes. Absent on rules saved before it existed ⇒ 60. */
  minutes?: number;
}

/** Lesson lengths offered in the schedule editor. */
export const SESSION_LENGTHS = [15, 30, 45, 60, 90] as const;
/** What a rule with no explicit length means — every pre-existing schedule. */
export const DEFAULT_SESSION_MINUTES = 60;

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface Session {
  id: string;
  membership_id: string;
  scheduled_at: string;
  is_adhoc: boolean;
  canceled: boolean;
  // Attendance collapsed onto the row (attendance table dropped, D3). null = unmarked.
  attendance_status: AttendanceStatus | null;
  // Original recurrence instant when this row was rescheduled off its weekly slot
  // (null = never moved). Used to suppress the virtual twin at that time.
  moved_from: string | null;
  // Who set attendance (0013 E1/E3). null = student self-write or unmarked.
  marked_by?: string | null;
  created_at: string;
}

export interface Attendance {
  id: string;
  session_id: string;
  membership_id: string;
  status: AttendanceStatus;
  created_at: string;
  updated_at: string;
}

export interface Circle {
  id: string;
  teacher_id: string;
  name: string;
  invite_code: string;
  student_statuses: StatusConfig[];
  teacher_statuses: StatusConfig[];
  created_at: string;
  // ponytail: schedule/log_types columns are dropped at the DB (D4/D7); kept as
  // optional here so analytics.ts (M6) still compiles until its rework lands.
  schedule?: Recurrence | null;
  log_types?: LogTypeConfig[];
}

export interface Membership {
  id: string;
  circle_id: string;
  user_id: string;
  role: MembershipRole;
  status: MembershipStatus;
  // Per-student weekly recurrence (D4). null → no recurring lesson slot.
  schedule: Recurrence | null;
  joined_at: string;
}

/** Per-event email opt-out. Absent key ⇒ enabled; only explicit false disables. */
export interface EmailPrefs {
  invite?: boolean;
  homework?: boolean;
  session_change?: boolean;
  reminder?: boolean;
  /** Work submitted for review, and teacher reviews of it. */
  progress?: boolean;
  exam?: boolean;
}

export interface Profile {
  id: string;
  first_name: string;
  last_name: string;
  email_prefs?: EmailPrefs;
  /** Preferred UI language, persisted by the language switcher. Null = unknown. */
  locale?: Locale | null;
  /** IANA timezone, captured from the browser each session (0010). */
  timezone?: string | null;
  /** Daily wird reminder, local 'HH:MM[:SS]' in 15-min steps; null = off (0016). */
  wird_reminder_time?: string | null;
}

/** A membership enriched with the member's display name (when a profile row is
 *  readable). Used by teacher-facing roster / timeline views. */
export type MemberWithProfile = Membership & {
  first_name?: string;
  last_name?: string;
};

export interface ProgressLog {
  id: string;
  membership_id: string;
  // Open self-submission (null) vs a submission linked to a prescription (D6).
  homework_id: string | null;
  log_date: string;
  log_type: LogType;
  page_start: number;
  page_end: number;
  surah: number | null;
  ayah_start: number | null;
  ayah_end: number | null;
  student_status: string | null;
  student_notes: string | null;
  teacher_status: string | null;
  teacher_comment: string | null;
  reviewed_at: string | null;
  // Who wrote the grade fields (0013 E2/E3). null = student self-write.
  graded_by?: string | null;
  created_at: string;
  updated_at: string;
}

export type ExamStatus = 'scheduled' | 'passed' | 'failed';

/** One covered chunk of an exam — a whole/partial surah or a whole juz. */
export type ExamEntry =
  | { kind: 'surah'; surah: number; ayah_start: number | null; ayah_end: number | null }
  | { kind: 'juz'; juz: number };

export interface Exam {
  id: string;
  membership_id: string;
  scheduled_date: string;
  page_start: number;
  page_end: number;
  surah: number | null;
  ayah_start: number | null;
  ayah_end: number | null;
  // Full covered set (mix of juz + surah), preserved for display. Empty for legacy rows.
  entries: ExamEntry[];
  status: ExamStatus;
  teacher_notes: string | null;
  created_at: string;
}

/** A homework prescription for one student (D6/D9). Status is derived, not stored. */
export interface Homework {
  id: string;
  membership_id: string;
  prescribed_by: string;
  group_id: string | null; // rows from one multi-surah prescribe share this (A1); null = legacy solo row
  type: LogType;
  deadline: string | null; // date (local end-of-day)
  page_start: number;
  page_end: number;
  surah: number | null;
  ayah_start: number | null;
  ayah_end: number | null;
  instructions: string | null;
  created_at: string;
}

/** A contiguous memorized ayah span within one surah (PRD 0008). */
export interface MemorizedRange {
  surah: number;
  from: number;
  to: number;
}

/** A user's self-declared memorization + onboarding marker (PRD 0008). */
export interface UserHifth {
  user_id: string;
  memorized_ranges: MemorizedRange[];
  /** Self-declared weakest surahs (surah numbers); evolves over time. */
  weakest_surahs: number[];
  onboarded_at: string | null;
  updated_at: string;
}

/** Teacher-private agenda to-do for a membership (PRD 0014). Not a session slot —
 *  the `AgendaItem` in TeacherCircle.tsx is a different thing. */
export interface AgendaTask {
  id: string;
  membership_id: string;
  author_id: string;
  body: string;
  done_at: string | null;
  created_at: string;
  updated_at: string;
}

/** One post in a per-student teacher↔student thread (D11). */
export interface MembershipNote {
  id: string;
  membership_id: string;
  author_id: string;
  body: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Wird — the personal daily portion (PRD 0015)
// ---------------------------------------------------------------------------

/** Where a wird's page bounds come from: fixed pages, or the user's declared
 *  memorization, which is re-derived from `user_hifth` on every read (D8). */
export type WirdScopeSource = 'pages' | 'memorized' | 'surahs';

/** A recitation loop over a page range. There is no cursor column (D3):
 *  position = max(page_end) + 1 over the entries of `cycle_seq`, or
 *  `cycle_page_start` when the pass has none yet. */
export interface Wird {
  id: string;
  user_id: string;
  name: string;
  /** Live scope. For 'memorized' these are resolved from `user_hifth` on read. */
  page_start: number;
  page_end: number;
  scope_source: WirdScopeSource;
  /** 'surahs' scope only: the surahs read, ascending; page_* are their envelope. Null otherwise. */
  surahs?: number[] | null;
  /** Rate is the pair; the daily portion is derived, never stored (C1/C2). */
  pages_per_period: number;
  period_days: number;
  /** Which pass through the scope. Increments silently at the wrap (D7). */
  cycle_seq: number;
  /** Bounds frozen at the start of this pass, so the bar cannot run backwards
   *  when the live scope grows mid-pass (D8). */
  cycle_page_start: number;
  cycle_page_end: number;
  created_at: string;
  updated_at: string;
  /** Soft delete (D19). Entries survive. */
  deleted_at: string | null;
}

/** One completed portion. No partial or amount column — Done writes exactly
 *  the computed portion (D4). */
export interface WirdEntry {
  id: string;
  wird_id: string;
  /** Local-midnight day (D20), same boundary as `progress_log.log_date`. */
  entry_date: string;
  page_start: number;
  page_end: number;
  /** The wird's `cycle_seq` at write time, so a wrap does not restate history. */
  cycle_seq: number;
  created_at: string;
}
