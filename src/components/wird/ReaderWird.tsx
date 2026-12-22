'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/query/useQuery';
import { createClient } from '@/lib/supabase/client';
import { loadDaily } from '@/lib/wirdRead';
import { completeWird } from '@/lib/services/wird';
import { qk } from '@/lib/query/keys';
import { useI18n } from '@/components/I18nProvider';
import { Icon } from '@/components/tracker/ui';
import { closingRef } from './ref';
import { portionEdit } from './PortionSheet';

type Daily = Awaited<ReturnType<typeof loadDaily>>;

/**
 * Today's portion, inside the mushaf it is read from (`/reader/<page>?task=wird&id=…`, linked by
 * WirdCard), so reading and marking it read are one flow. `page` given: the phone's row under
 * the page, which counts the pages and offers the button on the last one. Otherwise the desktop
 * top bar.
 */
export default function ReaderWird({ page }: { page?: number }) {
  const { t, locale } = useI18n();
  const params = useSearchParams();
  const id = params.get('task') === 'wird' ? params.get('id') : null;
  const qc = useQueryClient();
  const q = useQuery({ queryKey: qk.wirdDaily, queryFn: () => loadDaily(createClient()), enabled: !!id });
  const [failed, setFailed] = useState(false);
  const w = q.data?.wirds.find((x) => x.id === id);
  if (!id || !w) return null;

  async function markRead() {
    setFailed(false);
    // Optimistic, through the shared cache: the wird screen shows it read too.
    const setDone = (done: boolean) => qc.setQueryData<Daily>(qk.wirdDaily, (d) => d && { ...d, wirds: d.wirds.map((x) => (x.id === id ? { ...x, done_today: done } : x)) });
    await qc.cancelQueries({ queryKey: qk.wirdDaily });
    setDone(true);
    try {
      await completeWird(id!);
    } catch {
      setDone(false);
      setFailed(true);
    }
    void qc.invalidateQueries({ queryKey: qk.wird });
  }

  const button = (
    <button type="button" className="btn btn-primary btn-tall px-4 whitespace-nowrap" onClick={() => void markRead()}>
      <Icon name="check" size={18} />{t('wird.markRead')}
    </button>
  );
  const done = (
    <Link href="/wird" className="btn btn-ghost whitespace-nowrap no-underline text-green-600">
      <Icon name="check" size={18} />{t('wird.doneToday')}
    </Link>
  );

  if (page !== undefined) {
    const { passPages, startIdx, planned } = portionEdit(w);
    const at = passPages.slice(startIdx, startIdx + planned).indexOf(page);
    if (w.done_today) return done;
    if (at < 0) return null;
    return (
      <span className="flex flex-col items-center gap-1">
        {at === planned - 1 ? button : <span className="text-small font-semibold text-secondary">{t('wird.pageOf', { n: at + 1, total: planned })}</span>}
        {failed && <span role="alert" className="text-meta text-danger">{t('common.failed')}</span>}
      </span>
    );
  }

  return (
    <div data-testid="reader-wird" className="hidden lg:flex items-center gap-3 me-2">
      {!w.done_today && (
        <span className="hidden xl:flex flex-col items-end min-w-0 leading-tight">
          <span className="text-small font-semibold text-primary truncate max-w-52"><bdi>{w.name}</bdi></span>
          <span className="text-meta text-secondary whitespace-nowrap">{t('wird.readTo', { ref: closingRef(w.portion_end, locale).label })}</span>
        </span>
      )}
      {failed && <span role="alert" className="text-small text-danger">{t('common.failed')}</span>}
      {w.done_today ? done : button}
    </div>
  );
}
