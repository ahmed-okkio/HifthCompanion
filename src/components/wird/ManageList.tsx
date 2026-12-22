'use client';

/**
 * ManageList — the /wird/manage rows: edit, delete, and per-wird history of the
 * current pass with an Undo on each logged day. Undo hard-deletes the entry
 * (position derives from what's left, so the day re-opens). "Add a day" logs a
 * day the user read but forgot to mark, through the past-day PortionSheet.
 */

import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/lib/query/keys';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import {
  completeWird,
  deleteWird,
  deleteWirdEntry,
  listCycleEntries,
  type WirdEntryRow,
} from '@/lib/services/wird';
import WirdForm, { type WirdEdit } from './WirdForm';
import WirdHeatmap from './WirdHeatmap';
import PortionSheet, { type PortionChoice, type PortionEdit } from './PortionSheet';
import type { WirdScopeSource } from '@/types';
import { localDate } from '@/lib/localDate';
import { getSurahName } from '@/lib/quran';
import { fmtDay } from '@/lib/i18n/dates';
import { Icon, Chevron } from '@/components/tracker/ui';

export interface ManageRow extends WirdEdit {
  scope_source: WirdScopeSource;
  /** Every date this wird was completed, for the consistency heatmap. */
  doneDates: string[];
  /** The past-day editor's inputs. */
  edit: PortionEdit;
}

const todayISO = () => localDate();

export default function ManageList({ rows, memorizedPages }: { rows: ManageRow[]; memorizedPages: number[] }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<WirdEdit | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <main className="w-full max-w-140 lg:max-w-310 mx-auto pt-5 px-4 lg:px-8 pb-8">
      <div className="flex items-center justify-between gap-2 mb-5 max-lg:mb-4">
        <div className="hidden lg:flex items-center gap-1">
          <Link href="/wird" aria-label={t('wird.back')} className="btn btn-ghost btn-icon -ms-3"><span className="inline-flex rtl:-scale-x-100"><Icon name="back" size={22} /></span></Link>
          <h1 className="m-0 text-heading-m font-bold text-primary">{t('wird.manageTitle')}</h1>
        </div>
        <div className="flex gap-2 max-lg:w-full">
          <button type="button" onClick={() => setCreating(true)} className="btn btn-primary btn-lg max-lg:w-full">
            <Icon name="plus" size={18} />{t('wird.newWird')}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="text-muted text-small">{t('wird.manageEmpty')}</p>
      ) : (
        <ul className="list-none m-0 p-0 flex flex-col gap-3 lg:grid lg:grid-cols-2 xl:grid-cols-3 lg:items-start">
          {rows.map((r) => (
            <Row key={r.id} row={r} onEdit={() => setEditing(r)} onChanged={() => void qc.invalidateQueries({ queryKey: qk.wird })} />
          ))}
        </ul>
      )}

      {creating && (
        <WirdForm
          open
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); void qc.invalidateQueries({ queryKey: qk.wird }); }}
          canUseMemorized={memorizedPages.length > 0}
          memorizedPages={memorizedPages}
        />
      )}
      {editing && (
        <WirdForm
          key={editing.id}
          open
          wird={editing}
          onClose={() => setEditing(null)}
          onCreated={() => { setEditing(null); void qc.invalidateQueries({ queryKey: qk.wird }); }}
          canUseMemorized={memorizedPages.length > 0}
          memorizedPages={memorizedPages}
        />
      )}
    </main>
  );
}

/** Edit and delete behind a "…" button, so a stray tap can't reach Delete. */
export function RowMenu({ label, icon = 'more', start, children }: { label: string; icon?: 'more' | 'gear'; /** Sits at the start of its row, so the menu opens inward from there. */ start?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); window.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <div ref={ref} className={`relative ${start ? '-ms-2' : '-me-2 -mt-2'}`}>
      <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open}
              onClick={() => setOpen((o) => !o)} className="btn btn-ghost btn-icon">
        <Icon name={icon} size={20} />
      </button>
      {open && (
        <div role="menu" onClick={() => setOpen(false)}
             className={`absolute ${start ? 'start-0' : 'end-0'} top-full min-w-40 p-1 bg-surface-main border border-default rounded-md shadow-e3 z-(--z-popover)`}>
          {children}
        </div>
      )}
    </div>
  );
}

function Row({ row, onEdit, onChanged }: { row: ManageRow; onEdit: () => void; onChanged: () => void }) {
  const { t, fmtNum, locale } = useI18n();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<WirdEntryRow[] | null>(null);
  const [adding, setAdding] = useState(false);
  // A just-added day, shown at once (optimistic) and dropped if the write fails.
  const [added, setAdded] = useState<PortionChoice | null>(null);

  const scopeText =
    row.scope_source === 'memorized'
      ? t('wird.scopeMemorized')
      : row.scope_source === 'surahs'
        ? (row.surahs ?? []).map((s) => getSurahName(s, locale)).join(' · ')
        : t('wird.scopePages', { range: `${fmtNum(row.page_start)}–${fmtNum(row.page_end)}` });
  const rateText = `${t(row.pages_per_period === 1 ? 'wird.ratePageOne' : 'wird.ratePageCount', { n: row.pages_per_period })} ${t(`wird.per${row.period_days}` as 'wird.per1')}`;

  async function loadHistory() {
    setEntries(await listCycleEntries(row.id));
  }

  async function toggleHistory() {
    const next = !open;
    setOpen(next);
    if (next && entries === null) {
      try { await loadHistory(); } catch { setError(t('wird.undoFailed')); }
    }
  }

  async function onDelete() {
    if (!window.confirm(t('wird.deleteConfirm', { name: row.name }))) return;
    setBusy(true); setError('');
    try { await deleteWird(row.id); onChanged(); }
    catch { setError(t('wird.deleteFailed')); setBusy(false); }
  }

  async function onUndo(e: WirdEntryRow) {
    if (!window.confirm(t('wird.undoConfirm'))) return;
    setBusy(true); setError('');
    try {
      await deleteWirdEntry(e.id);
      await loadHistory();
      void qc.invalidateQueries({ queryKey: qk.wird }); // reflect the re-opened day on /wird
    } catch { setError(t('wird.undoFailed')); }
    finally { setBusy(false); }
  }

  function onAdd(c: PortionChoice) {
    setAdding(false);
    setError('');
    setAdded(c);
    completeWird(row.id, { date: c.date, start: c.start, count: c.count }).then(
      async () => {
        if (open) await loadHistory().catch(() => {});
        await qc.invalidateQueries({ queryKey: qk.wird });
        setAdded(null);
      },
      () => { setAdded(null); setError(t('wird.edit.logFailed')); },
    );
  }

  const fmtDate = (iso: string) =>
    iso === todayISO()
      ? t('wird.entryToday')
      : fmtDay(iso, locale);

  return (
    <li className="card p-4">
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0">
          <div dir="auto" className="text-body font-bold text-primary truncate">
            {row.name}
          </div>
          <div className="mt-1 text-small text-secondary">{scopeText} · {rateText}</div>
        </div>
        <RowMenu label={`${t('common.moreActions')}: ${row.name}`}>
          <button type="button" role="menuitem" className="menu-item" disabled={added !== null} onClick={() => setAdding(true)}>{t('wird.addDay')}</button>
          <button type="button" role="menuitem" className="menu-item" onClick={onEdit}>{t('wird.editAction')}</button>
          <button type="button" role="menuitem" className="menu-item menu-item-danger" disabled={busy} onClick={onDelete}>
            {t('wird.deleteAction')}
          </button>
        </RowMenu>
      </div>

      <div className="mt-3">
        <WirdHeatmap weeks={5} grid={open} doneDates={added ? [...row.doneDates, added.date] : row.doneDates} />
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={toggleHistory}
          aria-expanded={open}
          className="btn btn-ghost btn-sm -ms-3 gap-2"
        >
          <Chevron open={open} />{t('wird.history')}
        </button>
      </div>

      {added && (
        <p role="status" className="mt-2 text-small font-semibold text-accent">
          {t('wird.dayLogged', {
            date: fmtDate(added.date),
            range: added.first === added.last ? fmtNum(added.first) : `${fmtNum(added.first)}–${fmtNum(added.last)}`,
          })}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-danger mt-2">{error}</p>}
      {adding && <PortionSheet edit={row.edit} past onSave={onAdd} onClose={() => setAdding(false)} />}

      {open && (
        entries === null ? (
          <p className="mt-2 text-small text-muted">{t('common.loading')}</p>
        ) : entries.length === 0 ? (
          <p className="mt-2 text-small text-muted">{t('wird.historyEmpty')}</p>
        ) : (
          <ul className="list-none mt-2 mb-0 mx-0 p-0 flex flex-col gap-1">
            {entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2 border-t border-subtle">
                <span className="flex-none text-small font-semibold text-secondary min-w-14">{fmtDate(e.entry_date)}</span>
                <span className="flex-1 text-small text-muted">
                  {t('wird.scopePages', { range: e.page_start === e.page_end ? `${fmtNum(e.page_start)}` : `${fmtNum(e.page_start)}–${fmtNum(e.page_end)}` })}
                </span>
                <button type="button" className="btn btn-danger-ghost btn-sm" disabled={busy} onClick={() => onUndo(e)}>
                  {t('wird.undo')}
                </button>
              </li>
            ))}
          </ul>
        )
      )}
    </li>
  );
}
