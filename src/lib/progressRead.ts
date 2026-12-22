import type { SupabaseClient } from '@supabase/supabase-js';
import { me, memorizedPages, surahPages, todayLocal } from '@/lib/wirdRead';
import { getMyMembershipsWithCircle } from '@/lib/tracker/reads';
import { spanPages } from '@/lib/wirdRate';
import { selfTests } from '@/lib/selfTests';
import type { Read } from '@/lib/strength';
import type { Circle, ProgressLog, UserHifth, Wird, WirdEntry } from '@/types';

export type ProgressData = { memorized: number[]; weakest: number[]; reads: Read[]; today: string };

/** Everything the Progress screen derives page strength from. Plain JSON: the query cache is persisted. */
export async function loadProgress(sb: SupabaseClient): Promise<ProgressData> {
  const uid = await me(sb);
  const run = async <T,>(q: PromiseLike<{ data: unknown; error: unknown }>) => {
    const { data, error } = await q;
    if (error) throw error;
    return data as T | null;
  };
  const [hifth, wirds, memberships, today] = await Promise.all([
    run<Pick<UserHifth, 'memorized_ranges' | 'weakest_surahs'>>(sb.from('user_hifth').select('memorized_ranges, weakest_surahs').eq('user_id', uid).maybeSingle()),
    // Deleted wirds too: the pages were still read.
    run<Pick<Wird, 'id' | 'scope_source' | 'surahs'>[]>(sb.from('wird').select('id, scope_source, surahs').eq('user_id', uid)),
    getMyMembershipsWithCircle(sb, uid),
    todayLocal(sb),
  ]);
  const student = memberships.filter((m) => m.role === 'student' && m.status !== 'pending');
  // shortcut: the API caps a response at 1000 rows; newest first keeps what strength depends on.
  const [entries, logs] = await Promise.all([
    wirds?.length ? run<Pick<WirdEntry, 'wird_id' | 'entry_date' | 'page_start' | 'page_end'>[]>(sb.from('wird_entry').select('wird_id, entry_date, page_start, page_end').in('wird_id', wirds.map((w) => w.id))
      .order('entry_date', { ascending: false })) : [],
    student.length ? run<ProgressLog[]>(sb.from('progress_log').select('*').in('membership_id', student.map((m) => m.id))
      .order('log_date', { ascending: false })) : [],
  ]);
  const memorized = memorizedPages(hifth?.memorized_ranges ?? []);
  // A wird over chosen surahs skips the pages between them.
  const scope = new Map((wirds ?? []).filter((w) => w.scope_source === 'surahs').map((w) => [w.id, new Set(surahPages(w.surahs ?? []))]));
  const circles = new Map<string, Circle>(student.map((m) => [m.id, m.circle]));
  const rating = (l: ProgressLog) => {
    const c = circles.get(l.membership_id);
    const of = (list: Circle['teacher_statuses'] | undefined, label: string | null) => list?.find((s) => s.label === label)?.polarity;
    return of(c?.teacher_statuses, l.teacher_status) ?? of(c?.student_statuses, l.student_status) ?? null;
  };
  return {
    memorized, weakest: hifth?.weakest_surahs ?? [], today,
    reads: [
      ...(entries ?? []).map((e) => ({ date: e.entry_date, pages: spanPages(e.page_start, e.page_end).filter((p) => scope.get(e.wird_id)?.has(p) ?? true) })),
      ...(logs ?? []).map((l) => ({ date: l.log_date, pages: spanPages(l.page_start, l.page_end), rating: rating(l) })),
      ...selfTests(),
    ],
  };
}
