// Not a 'use server' file: it can write with the service role, so it must not be callable from the client.
import { createClient as createAdmin, type SupabaseClient } from '@supabase/supabase-js';

import { pushDeadlines } from '@/lib/homework';
import { redoDueDate } from '@/lib/recurrence';
import type { Homework, Recurrence, Session, StatusConfig } from '@/types';

/**
 * Work graded "needs work" is due again at the next session. `logs` must be the rows the
 * caller's own write returned: that is the authorization, because a covering substitute
 * may grade but RLS lets only the teacher edit homework.
 */
export async function pushRedoDeadlines(
  supabase: SupabaseClient,
  logs: { membership_id: string; homework_id?: string | null }[],
  status: string,
  timezone: () => Promise<string | null | undefined>,
): Promise<void> {
  const linked = logs.filter((l) => l.homework_id);
  if (linked.length === 0) return;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const db = process.env.PLAYWRIGHT_TEST !== 'true' && url && key
    ? createAdmin(url, key, { auth: { persistSession: false } })
    : supabase;

  for (const id of new Set(linked.map((l) => l.membership_id))) {
    const { data: member } = await db.from('membership').select('*').eq('id', id).single();
    if (!member) continue;
    const { data: circle } = await db.from('circle').select('teacher_statuses').eq('id', member.circle_id).single();
    const statuses = (circle?.teacher_statuses ?? []) as StatusConfig[];
    if (statuses.find((s) => s.label === status)?.polarity !== 'negative') continue;

    const { data: sessions } = await db.from('session').select('*').eq('membership_id', id);
    const due = redoDueDate(member.schedule as Recurrence | null, (sessions ?? []) as Session[], new Date(), await timezone());
    const { data: homework } = await db.from('homework').select('*').eq('membership_id', id);
    const before = (homework ?? []) as Homework[];
    const failed = linked.filter((l) => l.membership_id === id).map((l) => l.homework_id!);
    const moved = pushDeadlines(before, failed, due).filter((h, i) => h !== before[i]).map((h) => h.id);
    if (moved.length === 0) continue;
    const { error } = await db.from('homework').update({ deadline: due }).in('id', moved);
    if (error) throw error;
  }
}
