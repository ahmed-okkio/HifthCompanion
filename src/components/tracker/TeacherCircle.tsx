'use client';

import { RowMenu } from '@/components/wird/ManageList';
import { rotateInviteCode, deleteCircle, inviteByEmail, setMembershipStatus, materializeSession, setSessionCanceled, rescheduleSession, assignSubstitutes, removeSubstitution } from '@/lib/tracker/actions';
import { useState, useMemo } from 'react';
import { RowActions } from './ui';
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
import { getManageSlots } from '@/lib/tracker/reads';
import { useSynced, ActionButton, SectionTitle, EmptyState, Avatar, Icon, Chevron, DateChip, StatusDot, TabBar, TimeSelect, vt, vtName } from './ui';
import { SubAssignForm, CoveredBy } from './subs';
import { sessionCue } from '@/lib/agenda';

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
  nextSlots,
  toReview,
}: {
  circle: Circle;
  teacher?: MemberWithProfile;
  initialStudents: MemberWithProfile[];
  /** 0014 G1: each active student's next instant, computed server-side in one query (G3). */
  /** Logs waiting for the teacher's review, by membership id. */
  toReview?: Record<string, number>;
  nextSlots?: Record<string, { slots: { scheduled_at: string; canceled: boolean }[]; minutes: number }>;
}) {
  const { t, locale, fmtNum } = useI18n();
  const router = useRouter();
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
  const [weekAnchor] = useState(() => Date.now());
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
    <div className={`card flex flex-col p-4 ${inviteOpen ? 'gap-4' : ''}`}>
      {/* One green CTA for the whole invite component — expands link + email. */}
      <button onClick={() => setInviteOpen((o) => !o)}
              className="btn btn-primary btn-lg flex items-center justify-center gap-2"
              aria-expanded={inviteOpen}>
        {t('tracker.invite')}
        <Chevron open={inviteOpen} color="currentColor" />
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

  // Students with work to review come first; the rest keep the order they joined in.
  const roster = [...students].sort((a, b) => Math.sign(toReview?.[b.id] ?? 0) - Math.sign(toReview?.[a.id] ?? 0));

  return (
    <div className="flex flex-col gap-6">
      {error && (
        <div className="card px-4 py-3 text-danger bg-danger-muted border-danger-muted text-small" role="alert">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 lg:gap-5 lg:grid-cols-[280px_minmax(0,1fr)_280px] items-start">
        {/* Left: circle identity + KPIs (mirrors the student profile column) */}
        <aside className="hidden lg:flex flex-col gap-3 self-start">
          <div className="card hidden lg:flex flex-col items-center text-center gap-2 p-4">
            <Avatar seed={circle.name} size={64} />
            <h1 className="font-bold tracking-tight truncate max-w-full text-primary text-heading-m">
              {circle.name}
            </h1>
            {teacher && (
              <span className="text-xs truncate max-w-full text-muted">
                {t('tracker.roleTeacher')}: <bdi>{displayName(teacher)}</bdi>
              </span>
            )}
          </div>

          {/* On a phone the app bar and switcher already name the circle, and the invite follows the roster. */}
          {!isMobile && invitePanel}
        </aside>

        {/* Main column */}
        <div className="flex flex-col gap-4 lg:gap-6 min-w-0">
          <div className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
          <TabBar
            tabs={[
              { key: 'roster', label: t('tracker.roster') },
              { key: 'manage', label: t('subs.manageTitle') },
              ...(isMobile ? [] : [{ key: 'settings', label: t('common.settings') }]),
            ]}
            active={tab}
            onSelect={(k) => { if (k !== 'manage') exitSelectMode(); setTab(k); }}
          />
          </div>
          {isMobile && (
            <div className="mt-2"><RowMenu label={t('annot.moreActions')}>
              <button type="button" role="menuitem" className="menu-item menu-item-danger" onClick={handleDelete}>{t('tracker.deleteCircle')}</button>
            </RowMenu></div>
          )}
          </div>

          {/* Roster + agenda share the main tab (sessions stay inline, not their own tab) */}
          {tab === 'roster' && (<>
          <div className="flex flex-col gap-2">
            <div className="hidden lg:block">
              <SectionTitle trailing={<span className="badge badge-muted">{fmtNum(students.length)}</span>}>
                {t('tracker.roster')}
              </SectionTitle>
            </div>
            {students.length === 0 && <EmptyState>{t('tracker.noStudents')}</EmptyState>}
            <div className="grid gap-2 lg:gap-3 sm:grid-cols-2">
              {roster.map((m) => {
                const active = m.status === 'active';
                // Active students only: "in N min" the hour before, "Now" during the
                // block, then it moves on to their next slot.
                const next = nextSlots?.[m.id];
                const cue = active && next && now ? sessionCue(next.slots, next.minutes, now) : null;
                const upcoming = !cue && active && next?.slots.find((s) => !s.canceled && (!now || new Date(s.scheduled_at) > now))?.scheduled_at;
                const review = toReview?.[m.id] ?? 0;
                const header = (
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <Avatar seed={displayName(m)} size={40} />
                    <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                      <span className="text-sm font-semibold truncate text-primary">
                        <bdi>{displayName(m)}</bdi>
                      </span>
                      {upcoming && (
                        <span className="text-xs text-secondary">
                          {t('tracker.nextAt', { when: `${fmtWeekday(upcoming, locale, 'short')} ${fmtTime(upcoming, locale)}` })}
                        </span>
                      )}
                      {/* Active is the default/expected state — no dot needed. Only flag
                          pending/blocked, which need teacher attention. */}
                      {cue && (
                        <span className="flex items-center gap-1.5 text-xs text-green-600">
                          <StatusDot color="var(--accent)" />
                          {cue.kind === 'now' ? t('agenda.now') : t('agenda.inMinutes', { n: fmtNum(cue.minutes) })}
                        </span>
                      )}
                      {m.status !== 'active' && (
                        <span className="text-xs text-secondary">
                          {t(m.status === 'pending' ? 'tracker.invitePending' : `tracker.${m.status}`)}
                        </span>
                      )}
                    </div>
                    {review > 0 && (
                      <span className="badge shrink-0 text-micro bg-warning-muted text-warning-strong">{t('tracker.toReview', { n: review })}</span>
                    )}
                  </div>
                );
                return (
                  <div key={m.id} className={`card flex flex-col gap-3 p-4 max-lg:py-3${m.status === 'blocked' ? ' opacity-75' : ''}`}
                       // eslint-disable-next-line shadcn/no-inline-styles -- per-member view-transition name
                       style={{ viewTransitionName: vtName('member', m.id) }}>
                    {active ? (
                      <Link href={`/tracker/${circle.id}/student/${m.id}`} className="flex items-center gap-2 min-w-0">
                        {header}
                        <Chevron />
                      </Link>
                    ) : (
                      // Pending: not clickable into data — teacher sees nothing until active (C1/S1).
                      header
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

          {isMobile && invitePanel}

          {/* Sessions themselves live in the Manage-sessions tab (reschedule,
              cancel, substitute) — the roster tab is roster only. */}
          </>)}

          {/* Manage sessions (F1) — bulk substitute assignment, gated behind the
              "Substitute teacher" button. Default: plain paginated list. */}
          {tab === 'manage' && (
            <div className="flex flex-col gap-2">
              {/* The button lives on the title row and morphs in place: its slot
                  animates wide and the email picker cross-fades in where it was. */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="hidden lg:block"><SectionTitle>{t('subs.manageTitle')}</SectionTitle></div>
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
              {!manageQ.data ? (
                <QueryFallback q={manageQ} skeleton={<div aria-busy className="flex flex-col gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-18 rounded-lg bg-neutral-100 animate-pulse" />)}</div>} />
              ) : manageRows.length === 0 ? (
                <EmptyState>{t('sessions.none')}</EmptyState>
              ) : (<>
                {manageRows.map((item) => {
                  const editing = reschedKey === item.key;
                  return (
                  <div key={item.key} className={`card flex flex-col gap-2 px-4 py-3${item.canceled ? ' opacity-50' : ''}`}>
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
                      <RowActions>
                      {item.isAdhoc && <span className="badge shrink-0 text-micro">{t('sessions.adhoc')}</span>}
                      {/* One sub per instant: the chip IS the control — ✕ clears
                          it (the reclaim), and an empty row offers assign. */}
                      {!item.canceled && (subName(item) ? (
                        <CoveredBy name={subName(item)!} onRemove={() => handleReclaim(item)} />
                      ) : (
                        <button onClick={() => setManageKey(manageKey === item.key ? null : item.key)} className="btn btn-ghost btn-xs shrink-0">
                          {t('subs.assign')}
                          <Chevron open={manageKey === item.key} />
                        </button>
                      ))}
                      {!item.canceled && (
                        <button onClick={() => (editing ? setReschedKey(null) : openReschedule(item))} className="btn btn-ghost btn-xs shrink-0">
                          {t('sessions.reschedule')}
                          <Chevron open={editing} />
                        </button>
                      )}
                      <ActionButton onClick={() => handleCancelAgenda(item)} className="btn btn-ghost btn-xs shrink-0">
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

        {/* Empty right spacer mirrors the student-detail layout so the middle
            column has the same width across both teacher screens. */}
        <div className="hidden lg:block" aria-hidden />
      </div>

    </div>
  );
}
