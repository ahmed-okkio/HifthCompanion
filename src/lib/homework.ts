import type { Exam, Homework, ProgressLog, StatusConfig } from '@/types';
import { AYAH_COUNTS, SURAH_FIRST_PAGES, TOTAL_PAGES, TOTAL_SURAHS, getJuzForPage, getSurahName } from '@/lib/quran';

// Pure homework logic — no supabase import so B4 unit tests can import it freely.

export type HomeworkStatus = 'open' | 'completed' | 'missed';

/**
 * Derived homework status (D10). Status is never stored — computed from how many
 * progress_log rows link to the prescription, then the deadline:
 *   - ≥1 linked log                            → 'completed' (submitted is done)
 *   - no deadline, or deadline today/future    → 'open' (still submittable)
 *   - deadline past & 0 linked logs            → 'missed'
 * `today` is a date-only "YYYY-MM-DD"; homework.deadline is the same shape.
 */
export function homeworkStatus(
  homework: Pick<Homework, 'deadline'>,
  linkedLogCount: number,
  today: string,
): HomeworkStatus {
  if (linkedLogCount >= 1) return 'completed';
  if (!homework.deadline || homework.deadline >= today) return 'open';
  return 'missed';
}

/**
 * Linked logs that count toward homeworkStatus: a submission the teacher graded
 * as a fail (negative polarity) doesn't complete the homework — it stays open
 * for a redo. Ungraded and passed submissions count.
 */
export function doneLogCount(
  logs: Pick<ProgressLog, 'teacher_status'>[],
  teacherStatuses: Pick<StatusConfig, 'label' | 'polarity'>[],
): number {
  const failed = new Set(teacherStatuses.filter((s) => s.polarity === 'negative').map((s) => s.label));
  return logs.filter((l) => !l.teacher_status || !failed.has(l.teacher_status)).length;
}

/**
 * Moves the deadline of each failed prescription (its whole group) out to `to`. Never pulls
 * one earlier, and undated work stays undated. Untouched rows keep their identity.
 */
export function pushDeadlines<T extends Pick<Homework, 'id' | 'group_id' | 'deadline'>>(
  items: T[],
  failedIds: string[],
  to: string | null,
): T[] {
  const failed = new Set(items.filter((h) => failedIds.includes(h.id)).map((h) => h.group_id ?? h.id));
  return items.map((h) => (to && h.deadline && h.deadline < to && failed.has(h.group_id ?? h.id) ? { ...h, deadline: to } : h));
}

/**
 * Best-effort page bounds for a whole surah (H6). Surah S spans from its first
 * page to the page before the next surah's first page; the last surah ends 604.
 * Kept only for reader-linking / back-compat — grading is by surah/ayah, not page.
 */
export function wholeSurahPages(surah: number): [number, number] {
  const start = SURAH_FIRST_PAGES[surah];
  // Short surahs share a page with the next one, so next-first-page - 1 can fall
  // below `start`. Floor at `start` (surah lives entirely on that one page).
  const end = surah >= TOTAL_SURAHS ? TOTAL_PAGES : Math.max(start, SURAH_FIRST_PAGES[surah + 1] - 1);
  return [start, end];
}

/**
 * Group status = aggregate of its rows (H4): open until all entries completed.
 * Empty → 'completed' (never happens; groups always have ≥1 row).
 */
export function aggregateStatus(statuses: HomeworkStatus[]): HomeworkStatus {
  if (statuses.some((s) => s === 'open')) return 'open';
  if (statuses.every((s) => s === 'completed')) return 'completed';
  return 'missed';
}

export type HomeworkGroup = { key: string; items: Homework[] };

/**
 * Bucket rows into cards (H3): rows sharing a group_id render together; a legacy
 * null-group_id row (H5) is its own solo card. Input order is preserved.
 */
export function groupHomework(items: Homework[]): HomeworkGroup[] {
  const byKey = new Map<string, Homework[]>();
  const order: string[] = [];
  for (const h of items) {
    const key = h.group_id ?? `solo:${h.id}`;
    if (!byKey.has(key)) { byKey.set(key, []); order.push(key); }
    byKey.get(key)!.push(h);
  }
  return order.map((key) => ({ key, items: byKey.get(key)! }));
}

/**
 * Display label for one homework row (H3): surah name + ayah range, e.g.
 * "Al-Baqara 1–20", or just the name for a whole surah. Null for a legacy
 * page-only row (no surah) — caller falls back to a page range.
 */
export function homeworkEntryLabel(
  h: Pick<Homework, 'surah' | 'ayah_start' | 'ayah_end' | 'page_start'>,
  locale: 'en' | 'ar' = 'en',
  juzWord = 'Juz',
): string | null {
  if (!h.surah) return `${juzWord} ${getJuzForPage(h.page_start)}`;
  const name = getSurahName(h.surah, locale);
  if (h.ayah_start == null) return name;
  const end = h.ayah_end && h.ayah_end !== h.ayah_start ? `–${h.ayah_end}` : '';
  return `${name} ${h.ayah_start}${end}`;
}

type PreviewRow = Pick<Homework, 'surah' | 'ayah_start' | 'ayah_end' | 'page_start' | 'page_end'>;

/**
 * Human "action target" for a whole prescription group, e.g.
 *   - single surah:  "Al-Baqara 1-20"  (whole surah → "1-286")
 *   - several:       "Al-Hujuraat - Al-Hadid" for a consecutive run of whole surahs,
 *                    otherwise listed: "Al-Faatiha, Al-Mulk, Al-Jinn 1-5"
 *   - page-only rows: "Juz 30" / "Juz 28-30"
 * The caller prepends the verb (Memorize / Review) and supplies the localized
 * word for "Juz". Pure — no i18n dependency.
 */
export function homeworkTarget(
  items: PreviewRow[],
  locale: 'en' | 'ar',
  juzWord: string,
): string {
  const withSurah = items.filter((h) => h.surah).sort((a, b) => a.surah! - b.surah!);
  const paged = items.filter((h) => !h.surah);
  const parts: string[] = [];

  if (paged.length > 0) {
    const js = getJuzForPage(Math.min(...paged.map((h) => h.page_start)));
    const je = getJuzForPage(Math.max(...paged.map((h) => h.page_end)));
    parts.push(js === je ? `${juzWord} ${js}` : `${juzWord} ${js}-${je}`);
  }

  const span = (h: PreviewRow) => {
    const name = getSurahName(h.surah!, locale);
    const start = h.ayah_start ?? 1;
    const end = h.ayah_end ?? AYAH_COUNTS[h.surah!] ?? start;
    return end !== start ? `${name} ${start}-${end}` : `${name} ${start}`;
  };
  if (items.length === 1 && withSurah.length === 1) return span(withSurah[0]);

  for (let i = 0; i < withSurah.length; i++) {
    const h = withSurah[i];
    if (h.ayah_start != null) { parts.push(span(h)); continue; }
    let last = h.surah!;
    while (withSurah[i + 1]?.ayah_start === null && withSurah[i + 1].surah === last + 1) { last++; i++; }
    const name = getSurahName(h.surah!, locale);
    parts.push(last === h.surah ? name : `${name} - ${getSurahName(last, locale)}`);
  }
  return parts.join(locale === 'ar' ? '، ' : ', ');
}

export type MergedLog = ProgressLog & { parts: ProgressLog[] };

/**
 * A multi-surah homework is one submission, stored as one log per surah (so coverage and
 * hifth stay exact). Its logs are inserted together, so they share `created_at`.
 */
export function mergeLogs(logs: ProgressLog[]): MergedLog[] {
  const byKey = new Map<string, ProgressLog[]>();
  for (const l of logs) {
    const key = l.homework_id ? `${l.membership_id}|${l.created_at}|${l.teacher_status}` : l.id;
    const parts = byKey.get(key);
    if (parts) parts.push(l); else byKey.set(key, [l]);
  }
  return [...byKey.values()].map((parts) => ({
    ...parts[0],
    page_start: Math.min(...parts.map((l) => l.page_start)),
    page_end: Math.max(...parts.map((l) => l.page_end)),
    parts,
  }));
}

/**
 * The one exam card that starts expanded: the soonest still-scheduled exam that
 * hasn't happened yet, else the most recent scheduled one (a past exam still
 * waiting on a grade). Null when every exam is already graded.
 * `today` is a date-only "YYYY-MM-DD", like exam.scheduled_date.
 */
export function focusExamId(exams: Pick<Exam, 'id' | 'status' | 'scheduled_date'>[], today: string): string | null {
  const scheduled = exams.filter((e) => e.status === 'scheduled');
  const soonest = scheduled
    .filter((e) => e.scheduled_date >= today)
    .sort((a, b) => a.scheduled_date.localeCompare(b.scheduled_date))[0];
  const lastPast = scheduled
    .filter((e) => e.scheduled_date < today)
    .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))[0];
  return (soonest ?? lastPast)?.id ?? null;
}

/**
 * To-do ordering: today/upcoming first (soonest on top), then the past
 * (most recent on top) — so a months-old completed task never outranks
 * tomorrow's exam. Dates are local "YYYY-MM-DD".
 */
export function nearestFirst(a: string, b: string, today: string): number {
  const fa = a >= today, fb = b >= today;
  if (fa !== fb) return fa ? -1 : 1;
  return fa ? a.localeCompare(b) : b.localeCompare(a);
}
