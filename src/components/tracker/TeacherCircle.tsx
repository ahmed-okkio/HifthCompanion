'use client';

import { rotateInviteCode, deleteCircle, inviteByEmail, setMembershipStatus, materializeSession, setSessionCanceled, rescheduleSession, assignSubstitutes, removeSubstitution } from '@/lib/tracker/actions';
import { useState, useMemo } from 'react';
import { CircleHeader, RowActions } from './ui';
import { useQuery } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import { qk } from '@/lib/query/keys';
import QueryFallback from '@/components/QueryFallback';
import { useClientValue } from '@/hooks/useClientValue';
import { useNow } from '@/hooks/useNow';
import { useIsMobile } from '@/hooks/useIsMobile';
import { fmtDay, fmtRelativeDay, fmtTime, fmtWeekday } from '@/lib/i18n/dates';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/components/I18nProvider';
import type { Circle, Membership, MemberWithProfile, Session } from '@/types';
import { displayName } from '@/lib/displayName';
import { getManageSlots, type RosterSignals } from '@/lib/tracker/reads';
import { StudentSummary, needsAttention } from './StudentSummary';
import ReviewQueue from './ReviewQueue';
import ComingUp from './ComingUp';
import { useSynced, ActionButton, EmptyState, SectionTitle, Icon, Chevron, DateChip, TabBar, TimeSelect, vt, vtName } from './ui';
import { SubAssignForm, CoveredBy } from './subs';

interface AgendaItem {
  key: string;
  membershipId: string;
  /** null until the virtual slot is materialized (on first cancel/reschedule). */
  sessionId: string | null;
  scheduled_at: string;
  isAdhoc: boolean;
  canceled: boolean;
  movedFrom: string | null;
  student: string;
  /** 0013 F5: sub name if this instant is already covered (server load). */
  substituteName?: string | null;
}

/** A session's actions: in the row on desktop, behind a "…" button on a phone so each row stays one line. */
/**
 * Teacher's circle dashboard (D2/D5). Roster of 1:1 students (pending vs active).
 * Sessions live in the Manage-sessions tab, fetched a week at a time.
 */
export default function TeacherCircle({
  circle,
  teacher,
  initialStudents,
  signals: allSignals,
}: {
  circle: Circle;
  teacher?: MemberWithProfile;
  initialStudents: MemberWithProfile[];
  signals: RosterSignals;
}) {
  const { t, locale } = useI18n();
  const router = useRouter();
  // The queue shows what to review, so the roster only flags the rest.
  const signals = { ...allSignals, toReview: {} };
  const [code, setCode] = useState(circle.invite_code);
  const [copied, setCopied] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  // Origin resolved after mount to avoid an SSR/hydration mismatch on location.
  const origin = useClientValue(() => process.env.NEXT_PUBLIC_SITE_URL || location.origin, '');
  // 0014 G1: live is purely presentational and client-side — null until mounted
  // so the first render matches the server's.
  const now = useNow(30_000);
  const inviteLink = `${origin}/tracker/join/${code}`;
  const [students, setStudents] = useSynced(initialStudents);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState('roster');
  const [reschedKey, setReschedKey] = useState<string | null>(null);
  const [reschedDate, setReschedDate] = useState('');
  const [reschedTime, setReschedTime] = useState('');
  // Lift overflow:hidden once the slide-down finishes so the clock popup isn't clipped.
  const [reschedOpen, setReschedOpen] = useState(false);

  // 0013 Substitutes. Multi-select of slot keys for the bulk assign (F1) plus
  // local sub-name overrides after an assign/reclaim so the covered-by badge
  // updates without a reload (undefined = server value, null = just reclaimed).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manageKey, setManageKey] = useState<string | null>(null);
  const [subOverride, setSubOverride] = useState<Record<string, string | null>>({});
  // Manage-sessions tab: pick the substitute FIRST (inline under the button),
  // then the checkboxes appear. selectMode is derived — no separate flag.
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingSub, setPendingSub] = useState<{ userId: string; name: string } | null>(null);
  const selectMode = pendingSub !== null;
  // Manage-sessions paging: one week at a time. Recurring slots are virtual, so
  // a "page" is just a slice of the expansion — fetch one week past the current
  // one so the → arrow knows whether anything follows.
  const DAY_MS = 86400000;
  // Fixed at mount so week boundaries (and the label) don't drift between renders.
  // Midnight, so a week is seven whole days (one column each on desktop); past slots are never returned.
  const [weekAnchor] = useState(() => new Date().setHours(0, 0, 0, 0));
  // Desktop week grid: the session whose row, with its actions, is open below it.
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [popAt, setPopAt] = useState({ top: 0, left: 0 });
  const [manageWeek, setManageWeek] = useState(0);
  // PRD 0016 E1: browser read under qk.tracker, so every tracker write (tracked()) invalidates it.
  const horizon = (manageWeek + 2) * 7;
  const manageQ = useQuery({
    queryKey: qk.trackerManage(circle.id, horizon),
    queryFn: () => getManageSlots(createClient(), circle.id, horizon),
    enabled: tab === 'manage',
  });
  // Slice relative to the mount anchor; the list starts at "now".
  const { weekRows, hasNextWeek } = useMemo(() => {
    const start = weekAnchor + manageWeek * 7 * DAY_MS;
    const end = start + 7 * DAY_MS;
    const at = (r: AgendaItem) => new Date(r.scheduled_at).getTime();
    const rows = manageQ.data ?? [];
    return { weekRows: rows.filter((r) => at(r) >= start && at(r) < end), hasNextWeek: rows.some((r) => at(r) >= end) };
  }, [manageQ.data, weekAnchor, manageWeek, DAY_MS]);
  const [manageRows, setManageRows] = useSynced<AgendaItem[]>(weekRows);
  const loadingWeek = tab === 'manage' && !manageQ.data;

  const weekLabel = fmtDay(new Date(weekAnchor + manageWeek * 7 * DAY_MS).toISOString(), locale);
  function exitSelectMode() {
    setPickerOpen(false);
    setPendingSub(null);
    setSelected(new Set());
  }
  const subName = (item: AgendaItem): string | null =>
    item.key in subOverride ? subOverride[item.key] : item.substituteName ?? null;

  function toggleSelected(key: string) {
    setSelected((p) => {
      const n = new Set(p);
      if (n.has(key)) n.delete(key); else n.add(key);
      return n;
    });
  }

  // Every write below shows its result first and sends after: the outcome is
  // decided here, so the round trip only delays feedback the click already
  // earned. On failure the pre-click state goes back and the error surfaces.
  async function optimistic(apply: () => void, revert: () => void, write: () => Promise<unknown>) {
    vt(apply);
    try {
      await write();
    } catch (e) {
      vt(revert);
      setError((e as Error).message);
    }
  }

  // Bulk assign (F1): one substitution row per selected instant, same sub.
  async function handleBulkAssign() {
    if (!pendingSub) return;
    const { userId, name } = pendingSub;
    // Selection only ever happens in the Manage-sessions list.
    const items = manageRows.filter((a) => selected.has(a.key));
    const snapshot = subOverride;
    setSelected(new Set());
    await optimistic(
      () => setSubOverride((p) => ({ ...p, ...Object.fromEntries(items.map((i) => [i.key, name])) })),
      () => setSubOverride(snapshot),
      () => assignSubstitutes(items.map((i) => ({ membershipId: i.membershipId, scheduledAt: i.scheduled_at, substituteUserId: userId }))),
    );
  }

  // Manage-sub panel (F3) — set/replace the sub on exactly one instant.
  async function handleAssignOne(item: AgendaItem, userId: string, name: string) {
    const snapshot = subOverride;
    setManageKey(null);
    await optimistic(
      () => setSubOverride((p) => ({ ...p, [item.key]: name })),
      () => setSubOverride(snapshot),
      () => assignSubstitutes([{ membershipId: item.membershipId, scheduledAt: item.scheduled_at, substituteUserId: userId }]),
    );
  }

  // Reclaim (F4): delete exactly this instant's row. Clearing the sub and
  // leaving it empty is how the teacher takes the session back.
  async function handleReclaim(item: AgendaItem) {
    const snapshot = subOverride;
    await optimistic(
      () => setSubOverride((p) => ({ ...p, [item.key]: null })),
      () => setSubOverride(snapshot),
      () => removeSubstitution(item.membershipId, item.scheduled_at),
    );
  }

  // Real row for an agenda item, materializing the virtual slot on first touch.
  async function ensureSessionId(item: AgendaItem): Promise<string> {
    if (item.sessionId) return item.sessionId;
    const s = await materializeSession(item.membershipId, item.scheduled_at);
    setManageRows((p) => p.map((a) => (a.key === item.key ? { ...a, sessionId: s.id } : a)));
    return s.id;
  }

  async function handleCancelAgenda(item: AgendaItem) {
    const snapshot = manageRows;
    const canceled = !item.canceled;
    await optimistic(
      () => setManageRows((p) => p.map((a) => (a.key === item.key ? { ...a, canceled } : a))),
      () => setManageRows(snapshot),
      async () => setSessionCanceled(await ensureSessionId(item), canceled),
    );
  }

  function openReschedule(item: AgendaItem) {
    const d = new Date(item.scheduled_at);
    const pad = (n: number) => String(n).padStart(2, '0');
    setReschedDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
    setReschedTime(`${pad(d.getHours())}:${pad(d.getMinutes())}`);
    setReschedOpen(false);
    setReschedKey(item.key);
  }

  async function handleRescheduleAgenda(item: AgendaItem) {
    if (!reschedDate || !reschedTime) return;
    const snapshot = manageRows;
    const newIso = new Date(`${reschedDate}T${reschedTime}`).toISOString();
    const movedFrom = item.movedFrom ?? item.scheduled_at;
    setReschedKey(null);
    await optimistic(
      () => setManageRows((p) =>
        p.map((a) => (a.key === item.key ? { ...a, scheduled_at: newIso, movedFrom } : a))
          .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))),
      () => setManageRows(snapshot),
      async () => rescheduleSession(await ensureSessionId(item), newIso, movedFrom),
    );
  }
  const isMobile = useIsMobile();

  async function handleRotate() {
    setCode(await rotateInviteCode(circle.id));
    setCopied(false);
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(inviteLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function handleInvite() {
    if (!email.trim()) return;
    setError(null);
    try {
      const m = await inviteByEmail(circle.id, email);
      vt(() => setStudents((prev) => [...prev, m]));
      setEmail('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDelete() {
    if (!window.confirm(t('tracker.deleteCircleConfirm'))) return;
    setError(null);
    try {
      await deleteCircle(circle.id);
      router.push('/tracker');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // Deactivate / reinstate — the new status is right there in the argument.
  async function handleStatus(id: string, status: Membership['status']) {
    const snapshot = students;
    await optimistic(
      () => setStudents((prev) => prev.map((m) => (m.id === id ? { ...m, status } : m))),
      () => setStudents(snapshot),
      () => setMembershipStatus(id, status),
    );
  }

  // Invite panel: the left column on desktop, under the roster on a phone.
  const invitePanel = (
    <div className={`flex flex-col ${inviteOpen ? 'card p-4 gap-4' : ''}`}>
      {/* One green CTA for the whole invite component — expands link + email. */}
      <button onClick={() => setInviteOpen((o) => !o)}
              className="btn btn-primary btn-lg flex max-lg:hidden items-center justify-center gap-2"
              aria-expanded={inviteOpen}>
        {t('tracker.invite')}
      </button>
      {/* CSS-only expand: grid-rows 0fr→1fr animates height with no JS measuring. */}
      <div className={`grid transition-all duration-250 ease-in-out ${inviteOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="flex flex-col gap-4 overflow-hidden min-h-0">
          <div className="flex flex-col gap-2 mt-1">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              {t('tracker.inviteLink')}
            </span>
            <code dir="ltr" className="text-xs font-mono break-all text-green-600 bg-accent-muted py-3 px-3 rounded-md border border-dashed border-accent-border">
              {inviteLink}
            </code>
            <div className="flex gap-2">
              <ActionButton onClick={handleCopy} className="btn btn-outline flex-1">
                {t(copied ? 'common.copied' : 'common.copy')}
              </ActionButton>
              <ActionButton onClick={handleRotate} className="btn btn-ghost flex-1">
                {t('tracker.rotateCode')}
              </ActionButton>
            </div>
          </div>
          <div className="h-px bg-subtle" />
          <div className="flex flex-col gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted">
              {t('tracker.inviteByEmail')}
            </span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email"
                   onKeyDown={(e) => e.key === 'Enter' && handleInvite()}
                   aria-label={t('tracker.inviteByEmail')} placeholder="student@example.com" dir="ltr" className="input" />
            <ActionButton onClick={handleInvite} disabled={!email.trim()} className="btn btn-outline">
              {t('tracker.sendInvite')}
            </ActionButton>
          </div>
        </div>
      </div>
    </div>
  );

  // Students who need the teacher come first; the rest keep the order they joined in.
  const roster = [...students].sort((a, b) => Number(needsAttention(signals, b.id)) - Number(needsAttention(signals, a.id)));

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div className="card px-4 py-3 text-danger bg-danger-muted border-danger-muted text-small" role="alert">
          {error}
        </div>
      )}

      <div className="flex flex-col gap-3 lg:gap-5 lg:w-full lg:max-w-310 lg:mx-auto">
        {/* On a phone the app bar and switcher already name the circle, and the invite follows the roster. */}
        {!isMobile && (
          <CircleHeader name={circle.name} teacher={teacher && displayName(teacher)}
            action={tab === 'roster' && <div className={inviteOpen ? 'w-90' : 'w-45'}>{invitePanel}</div>} />
        )}

        {/* Main column */}
        <div className="flex flex-col gap-4 lg:gap-6 min-w-0">
          <TabBar
            tabs={[
              { key: 'roster', label: t('tracker.roster') },
              { key: 'manage', label: t('subs.manageTitle') },
              ...(isMobile ? [] : [{ key: 'settings', label: t('common.settings') }]),
            ]}
            active={tab}
            onSelect={(k) => { if (k !== 'manage') exitSelectMode(); setTab(k); }}
          />

          {/* Roster + agenda share the main tab (sessions stay inline, not their own tab) */}
          {tab === 'roster' && (
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6 lg:items-start">
          <div className="flex flex-col gap-2 min-w-0">
            {students.length === 0 && <EmptyState>{t('tracker.noStudents')}</EmptyState>}
            <ReviewQueue logs={allSignals.reviews ?? []} students={students} statusesOf={() => circle.teacher_statuses} />
            <div className="flex items-center justify-between gap-3 max-lg:min-h-11">
              <SectionTitle>{t('tracker.roster')}</SectionTitle>
              {isMobile && (
                <button type="button" aria-expanded={inviteOpen} aria-label={t('tracker.invite')} onClick={() => setInviteOpen((o) => !o)} className="btn btn-ghost text-green-600 -me-2">
                  <Icon name="plus" size={16} />{t('tracker.inviteShort')}
                </button>
              )}
            </div>
            {isMobile && inviteOpen && invitePanel}
            <div className="row-list grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-1">
              {roster.map((m) => {
                const active = m.status === 'active';
                const header = <StudentSummary member={m} signals={signals} now={now} />;
                return (
                  <div key={m.id} className={`card flex flex-col gap-3 px-4 py-3 lg:py-2.5${m.status === 'blocked' ? ' opacity-75' : ''}`}
                       // eslint-disable-next-line shadcn/no-inline-styles -- per-member view-transition name
                       style={{ viewTransitionName: vtName('member', m.id) }}>
                    {active ? (
                      <Link href={`/tracker/${circle.id}/student/${m.id}`} className="flex items-center gap-2 min-w-0">
                        {header}
                        <Chevron />
                      </Link>
                    ) : (
                      // Pending: not clickable into data — teacher sees nothing until active (C1/S1).
                      // The hidden chevron keeps its columns in line with the rows above.
                      <div className="flex items-center gap-2 min-w-0">{header}<span className="invisible"><Chevron /></span></div>
                    )}
                    {/* Deactivate lives on the student's profile page (grey, confirm-gated)
                        to avoid accidental clicks. Roster only offers reactivate for blocked. */}
                    {m.status === 'blocked' && (
                      <>
                        <div className="h-px bg-subtle" />
                        <div className="flex gap-1">
                          <ActionButton onClick={() => handleStatus(m.id, 'active')} className="btn btn-outline btn-sm">
                            {t('tracker.reactivate')}
                          </ActionButton>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sessions themselves live in the Manage-sessions tab (reschedule,
              cancel, substitute) — the roster tab is roster only. */}
          <ComingUp students={students} signals={allSignals} now={now} />
          </div>)}

          {/* Manage sessions (F1) — bulk substitute assignment, gated behind the
              "Substitute teacher" button. Default: plain paginated list. */}
          {tab === 'manage' && (
            <div className="flex flex-col gap-2 lg:gap-4">
              <div className="flex flex-col gap-2 lg:flex-row-reverse lg:items-center lg:justify-between">
              {/* The button lives on the title row and morphs in place: its slot
                  animates wide and the email picker cross-fades in where it was. */}
              <div className="flex flex-wrap items-center gap-2 lg:flex-1">
                <div className={`flex justify-end min-w-0 ms-auto max-lg:w-full max-lg:max-w-none transition-all duration-480 ease-out ${pickerOpen ? 'flex-auto max-w-105' : 'flex-none max-w-50'}`}>
                  {!pickerOpen ? (
                    <button onClick={() => setPickerOpen(true)} className="btn btn-outline btn-sm shrink-0 max-lg:w-full animate-fade-in-scale">
                      {t('subs.selectMode')}
                    </button>
                  ) : !pendingSub ? (
                    <div className="w-full animate-fade-in-scale">
                      <SubAssignForm autoFocus grow onAssign={(userId, name) => setPendingSub({ userId, name })} onCancel={exitSelectMode} />
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 flex-wrap justify-end w-full animate-fade-in-scale">
                      <span className="text-xs truncate text-secondary">
                        {t('subs.coveredBy', { name: pendingSub.name })} · {t('subs.selected', { count: selected.size })}
                      </span>
                      <ActionButton onClick={handleBulkAssign} disabled={selected.size === 0}
                              className="btn btn-primary btn-sm shrink-0">
                        {t('subs.confirmAssign')}
                      </ActionButton>
                      <button onClick={exitSelectMode} className="btn btn-ghost btn-sm shrink-0">
                        {t('common.cancel')}
                      </button>
                    </div>
                  )}
                </div>
              </div>
              {/* Week pager. Chevrons already mirror themselves in RTL, so prev
                  is always the leading arrow whichever way the page reads. */}
              <div className="flex items-center justify-between lg:justify-center gap-3">
                <button onClick={() => setManageWeek((w) => Math.max(0, w - 1))}
                        disabled={manageWeek === 0 || loadingWeek}
                        aria-label={t('subs.prevWeek')} className="btn btn-ghost btn-icon btn-sm">
                  <span className="flex rotate-180"><Chevron /></span>
                </button>
                <span className="text-small font-semibold text-primary min-w-24 text-center">
                  {t('subs.weekOf', { date: weekLabel })}
                </span>
                <button onClick={() => setManageWeek((w) => w + 1)}
                        disabled={!hasNextWeek || loadingWeek}
                        aria-label={t('subs.nextWeek')} className="btn btn-ghost btn-icon btn-sm">
                  <Chevron />
                </button>
              </div>
              </div>
              {!manageQ.data ? (
                <QueryFallback q={manageQ} skeleton={<div aria-busy className="flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-18 rounded-lg bg-neutral-100 animate-pulse" />)}</div>} />
              ) : manageRows.length === 0 ? (
                <EmptyState>{t('sessions.none')}</EmptyState>
              ) : (<>
                <div className="relative flex flex-col gap-2">
                {!isMobile && (
                  <WeekGrid start={weekAnchor + manageWeek * 7 * DAY_MS} rows={manageRows} subName={subName}
                    isOn={(key) => (selectMode ? selected.has(key) : pickedKey === key)} selecting={selectMode}
                    onPick={(key, el) => {
                      if (selectMode) { toggleSelected(key); return; }
                      const grid = el.closest('[data-week]')!;
                      const [a, b] = [el.getBoundingClientRect(), grid.getBoundingClientRect()];
                      setPopAt({ top: a.bottom - b.top + 6, left: Math.max(0, Math.min(a.left - b.left, b.width - POP_WIDTH)) });
                      setPickedKey((k) => (k === key ? null : key));
                    }} />
                )}
                {(isMobile ? manageRows : manageRows.filter((r) => !selectMode && r.key === pickedKey)).map((item) => {
                  const editing = reschedKey === item.key;
                  return (
                  <div key={item.key} className={`card flex flex-col gap-2 px-4 py-3${isMobile ? '' : ' absolute z-10 w-110 shadow-e3'}${item.canceled && isMobile ? ' opacity-50' : ''}`}
                       // eslint-disable-next-line shadcn/no-inline-styles -- under the session it belongs to
                       style={isMobile ? undefined : popAt} onKeyDown={(e) => { if (e.key === 'Escape') setPickedKey(null); }}>
                    {/* Wraps on narrow screens: the action group drops to its own
                        line instead of overflowing the card. */}
                    <div className="flex flex-wrap items-center gap-2">
                      {selectMode && !item.canceled && (
                        <input type="checkbox" checked={selected.has(item.key)} onChange={() => toggleSelected(item.key)}
                               aria-label={t('subs.assign')} className="size-4 max-lg:size-6 accent-accent" />
                      )}
                      <DateChip iso={item.scheduled_at} locale={locale} />
                      <div className="flex flex-col gap-0.5 flex-1 min-w-35">
                        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-primary">
                          <bdi>{item.student}</bdi>
                          {item.movedFrom && <span className="badge badge-muted text-micro">{t('sessions.rescheduled')}</span>}
                          {item.canceled && <span className="badge badge-muted text-micro">{t('sessions.canceled')}</span>}
                        </span>
                        <span className="text-xs text-secondary first-letter:uppercase">{fmtRelativeDay(item.scheduled_at, locale, now ?? new Date(item.scheduled_at))} · {fmtTime(item.scheduled_at, locale)}</span>
                      </div>
                      {item.isAdhoc && <span className="badge shrink-0 text-micro">{t('sessions.adhoc')}</span>}
                      {/* One sub per instant: the chip IS the control — ✕ clears
                          it (the reclaim), and an empty row offers assign in the menu. */}
                      {!item.canceled && subName(item) && (
                        <CoveredBy name={subName(item)!} onRemove={() => handleReclaim(item)} />
                      )}
                      <RowActions always={!isMobile}>
                      {!item.canceled && !subName(item) && (
                        <button onClick={() => setManageKey(manageKey === item.key ? null : item.key)} className="btn btn-ghost btn-xs shrink-0">
                          {t('subs.assign')}
                          <Chevron open={manageKey === item.key} />
                        </button>
                      )}
                      {!item.canceled && (
                        <button onClick={() => (editing ? setReschedKey(null) : openReschedule(item))} className="btn btn-ghost btn-xs shrink-0">
                          {t('sessions.reschedule')}
                          <Chevron open={editing} />
                        </button>
                      )}
                      <ActionButton onClick={() => handleCancelAgenda(item)} className={`btn btn-ghost btn-xs shrink-0 ${item.canceled ? '' : 'text-danger'}`}>
                        {item.canceled ? t('sessions.reinstate') : t('sessions.cancelSession')}
                      </ActionButton>
                      </RowActions>
                    </div>
                    {manageKey === item.key && !item.canceled && !subName(item) && (
                      <div className="border-t border-subtle pt-2">
                        <SubAssignForm autoFocus onAssign={(uid, name) => handleAssignOne(item, uid, name)} onCancel={() => setManageKey(null)} />
                      </div>
                    )}
                    {editing && (
                      <div className={`flex gap-2 items-end flex-wrap border-t border-subtle animate-slide-down ${reschedOpen ? 'overflow-visible' : 'overflow-hidden'}`} onAnimationEnd={() => setReschedOpen(true)}>
                        <input type="date" value={reschedDate} onChange={(e) => setReschedDate(e.target.value)} className="input min-h-9" />
                        {/* eslint-disable-next-line shadcn/no-inline-styles -- TimeSelect exposes style, not className */}
                        <TimeSelect value={reschedTime} onChange={setReschedTime} style={{ minHeight: 36, width: 130 }} />
                        <ActionButton onClick={() => handleRescheduleAgenda(item)} className="btn btn-primary btn-sm">
                          {t('common.save')}
                        </ActionButton>
                        <button onClick={() => setReschedKey(null)} className="btn btn-ghost btn-sm">
                          {t('common.cancel')}
                        </button>
                      </div>
                    )}
                  </div>
                  );
                })}
                </div>
              </>)}
            </div>
          )}

          {tab === 'settings' && (<>
            <div className="card flex flex-col gap-3 p-4">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-sm font-semibold text-primary">
                    {t('tracker.deleteCircle')}
                  </span>
                  <span className="text-xs text-muted">
                    {t('tracker.deleteCircleConfirm')}
                  </span>
                </div>
                <ActionButton onClick={handleDelete} className="btn btn-outline btn-sm shrink-0 text-danger border-danger max-lg:w-full max-lg:min-h-11">
                  {t('tracker.deleteCircle')}
                </ActionButton>
              </div>
            </div>
          </>)}
        </div>

      </div>

    </div>
  );
}

/** The popover's width in px (`w-110`). */
const POP_WIDTH = 440;

/** Desktop: the week as seven days, so its shape shows at a glance. A session opens beside itself. */
function WeekGrid({ start, rows, subName, isOn, selecting, onPick }: {
  start: number;
  rows: AgendaItem[];
  subName: (item: AgendaItem) => string | null;
  isOn: (key: string) => boolean;
  /** Picking sessions for a substitute: a cancelled one can't be covered. */
  selecting: boolean;
  onPick: (key: string, el: HTMLElement) => void;
}) {
  const { t, locale } = useI18n();
  const first = new Date(start);
  const days = Array.from({ length: 7 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  return (
    <div data-week className="card grid grid-cols-7 divide-x rtl:divide-x-reverse divide-subtle overflow-hidden min-h-120">
      {days.map((d) => (
        <div key={d.getTime()} className="flex flex-col gap-2 min-w-0 p-2">
          <span className="flex flex-col items-center py-1 text-meta text-secondary">
            {fmtWeekday(d.toISOString(), locale, 'short')}
            <span className={`text-body font-semibold ${d.toDateString() === new Date().toDateString() ? 'rounded-full px-2.5 bg-accent text-accent-contrast' : 'text-primary'}`}>{fmtDay(d.toISOString(), locale)}</span>
          </span>
          {rows.filter((r) => new Date(r.scheduled_at).toDateString() === d.toDateString()).map((r) => (
            <button key={r.key} type="button" aria-pressed={isOn(r.key)} disabled={selecting && r.canceled} onClick={(e) => onPick(r.key, e.currentTarget)}
                    className={`flex flex-col gap-0.5 w-full p-2 rounded-md border text-start cursor-pointer transition-colors duration-150 ${isOn(r.key) ? 'border-green-600 bg-accent-muted' : 'border-transparent bg-green-soft hover:border-green-600'} ${r.canceled ? 'opacity-50' : ''}`}>
              <span className="text-meta text-secondary">{fmtTime(r.scheduled_at, locale)}</span>
              <span className={`text-small font-semibold text-primary break-words ${r.canceled ? 'line-through' : ''}`}><bdi>{r.student}</bdi></span>
              {subName(r) && <span className="text-meta text-secondary break-words">{t('subs.coveredBy', { name: subName(r)! })}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
