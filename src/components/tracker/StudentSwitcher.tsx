'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { loadCircle } from '@/lib/tracker/reads';
import { qk } from '@/lib/query/keys';
import { displayName } from '@/lib/displayName';
import { useI18n } from '@/components/I18nProvider';
import { needsAttention } from './StudentSummary';
import { Avatar } from './ui';

/** Wide screens: the circle's students beside the open one, so a teacher moves through them without going back. */
export default function StudentSwitcher({ circleId, current }: { circleId: string; current: string }) {
  const { t } = useI18n();
  const { data } = useQuery({ queryKey: qk.trackerCircle(circleId), queryFn: () => loadCircle(createClient(), circleId) });
  const students = data?.kind === 'teacher' ? data.students.filter((m) => m.status === 'active') : [];
  return (
    <nav aria-label={t('tracker.roster')} className="hidden xl:flex flex-col gap-1 self-start sticky top-0 max-h-[calc(100dvh-160px)] overflow-y-auto thin-scroll">
      {students.map((m) => {
        const on = m.id === current;
        return (
          <Link key={m.id} href={`/tracker/${circleId}/student/${m.id}`} aria-current={on ? 'page' : undefined}
                className={`flex items-center gap-2.5 min-h-12 px-2.5 py-1.5 rounded-lg no-underline text-small ${on ? 'bg-accent-muted font-semibold text-green-600' : 'text-primary hover:bg-neutral-100'}`}>
            <Avatar seed={displayName(m)} size={32} />
            <span className="min-w-0 flex-1 line-clamp-2 leading-tight"><bdi>{displayName(m)}</bdi></span>
            {data?.kind === 'teacher' && needsAttention(data.signals, m.id) && (
              <span role="img" aria-label={t('waiting.title')} title={t('waiting.title')} className="size-2 shrink-0 rounded-full bg-warning" />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
