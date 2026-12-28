'use server';

import { after } from 'next/server';

import { createClientAction } from '@/lib/supabase/server';
import { notifyProgressLogged, notifyLogGraded } from '@/lib/email/notify';
import type { LogType, Polarity, ProgressLog, StatusConfig } from '@/types';
import { logToMemorizedRanges } from '@/lib/analytics';
import { pushRedoDeadlines } from '@/lib/services/redo';
import { getMyProfile } from '@/lib/services/profile';

export type NewProgressLog = {
  membership_id: string;
  // null = open self-submission; set = linked to a homework prescription (D6).
  homework_id?: string | null;
  log_date?: string;
  log_type: LogType;
  page_start: number;
  page_end: number;
  surah?: number | null;
  ayah_start?: number | null;
  ayah_end?: number | null;
  student_status?: string | null;
  student_notes?: string | null;
};

export async function createLog(log: NewProgressLog): Promise<ProgressLog> {
  return (await createLogs([log]))[0];
}

/** One insert for a whole submission: the rows share `created_at`, and the teacher hears once. */
export async function createLogs(logs: NewProgressLog[]): Promise<ProgressLog[]> {
  const supabase = await createClientAction();
  const { data, error } = await supabase
    .from('progress_log')
    .insert(logs)
    .select();

  if (error) {
    // Deadline hard-lock (guard_homework_deadline trigger, D10) — surface cleanly.
    if (/past-deadline/i.test(error.message)) {
      throw new Error('This homework is past its deadline and can no longer be submitted.');
    }
    throw error;
  }

  // Tell the teacher something is waiting for review — the only student→teacher
  // signal in the app. `after` keeps it off the response path.
  const actor = (await supabase.auth.getUser()).data.user?.id ?? null;
  after(() => notifyProgressLogged(data!.map((l) => l.id), actor));

  return data!;
}

/** Teacher logs a homework submission on the student's behalf AND reviews it in
 *  one shot: inserts the logs with student fields + teacher grade + reviewed_at,
 *  then credits hifth like a normal grade. Teacher INSERT RLS + deadline exemption
 *  (migration 20260705000006) permit this. */
export async function logAndReview(inputs: (NewProgressLog & {
  teacher_status?: string | null;
  teacher_comment?: string | null;
})[]): Promise<ProgressLog[]> {
  const supabase = await createClientAction();
  const reviewed_at = new Date().toISOString();
  const { data, error } = await supabase
    .from('progress_log')
    .insert(inputs.map((input) => ({
      ...input,
      log_date: input.log_date ?? reviewed_at.slice(0, 10),
      teacher_status: input.teacher_status ?? null,
      teacher_comment: input.teacher_comment ?? null,
      reviewed_at,
    })))
    .select();
  if (error) throw error;

  for (const log of data!) {
    if (!log.teacher_status) continue;
    try {
      await creditHifthFromLog(supabase, log.id, log.teacher_status);
    } catch {
      /* non-fatal — the grade already landed */
    }
  }
  if (data![0]?.teacher_status) await redo(supabase, data!, data![0].teacher_status);
  return data!;
}

/** Student edits own log (blocked by RLS once reviewed). */
export async function updateLog(
  id: string,
  patch: Partial<NewProgressLog>,
): Promise<void> {
  const supabase = await createClientAction();
  const { error } = await supabase
    .from('progress_log')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;

  const actor = (await supabase.auth.getUser()).data.user?.id ?? null;
  after(() => notifyLogGraded([id], actor));
}

export async function deleteLog(ids: string[]): Promise<void> {
  const supabase = await createClientAction();
  const { error } = await supabase.from('progress_log').delete().in('id', ids);
  if (error) throw error;
}

/** Teacher grade + check-off (M1-9). Stamps reviewed_at, which locks the log. */
export async function gradeLog(
  ids: string[],
  grade: { teacher_status?: string | null; teacher_comment?: string | null },
): Promise<void> {
  const supabase = await createClientAction();
  const { data, error } = await supabase
    .from('progress_log')
    .update({ ...grade, reviewed_at: new Date().toISOString() })
    .in('id', ids)
    .select('membership_id, homework_id');
  if (error) throw error;

  // Approving a memorization submission (positive-polarity status) folds the
  // log's ayah range into the student's persistent hifth profile. Best-effort:
  // a credit failure must not fail the grade itself.
  if (grade.teacher_status) {
    for (const id of ids) {
      try {
        await creditHifthFromLog(supabase, id, grade.teacher_status);
      } catch {
        /* non-fatal — the grade already landed */
      }
    }
    await redo(supabase, data ?? [], grade.teacher_status);
  }
}

/** Best-effort, like the hifth credit: the grade has landed either way. */
async function redo(
  supabase: Awaited<ReturnType<typeof createClientAction>>,
  logs: Parameters<typeof pushRedoDeadlines>[1],
  status: string,
): Promise<void> {
  try {
    await pushRedoDeadlines(supabase, logs, status, async () => (await getMyProfile())?.timezone);
  } catch (e) {
    console.error('[redo] deadline not moved', e);
  }
}

/** Credit a positively-graded memorization log into the student's user_hifth,
 *  via the teaches_user-guarded RPC. Resolves membership → student + circle
 *  polarity server-side so the client is never trusted for it. */
async function creditHifthFromLog(
  supabase: Awaited<ReturnType<typeof createClientAction>>,
  logId: string,
  status: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('progress_log')
    .select('log_type, page_start, page_end, surah, ayah_start, ayah_end, membership:membership_id(user_id, circle:circle_id(teacher_statuses))')
    .eq('id', logId)
    .single();
  if (error || !data) return;

  // supabase types the embedded relations as arrays; narrow to the single row.
  const membership = (Array.isArray(data.membership) ? data.membership[0] : data.membership) as
    | { user_id: string; circle: { teacher_statuses: StatusConfig[] } | { teacher_statuses: StatusConfig[] }[] }
    | null;
  if (data.log_type !== 'memorization' || !membership) return;

  const circle = Array.isArray(membership.circle) ? membership.circle[0] : membership.circle;
  const polarity: Polarity | undefined =
    circle?.teacher_statuses.find((s) => s.label === status)?.polarity;
  if (polarity !== 'positive') return;

  const ranges = logToMemorizedRanges(data);
  if (ranges.length === 0) return;
  await supabase.rpc('teacher_add_hifth', { _student: membership.user_id, _ranges: ranges });
}
