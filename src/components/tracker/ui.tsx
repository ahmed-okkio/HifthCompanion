'use client';

/**
 * Shared presentational primitives for the tracker module. Logic-free — these
 * exist purely to give the tracker pages the same calm, card-driven hierarchy
 * as the reader (design tokens only, no bare hex/px palette values).
 */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import type { HomeworkStatus } from '@/lib/homework';
import type { StatusConfig } from '@/types';
import { TOTAL_SURAHS, getSurahName } from '@/lib/quran';
import { useI18n } from '@/components/I18nProvider';
import { localizeDigits, isLocale } from '@/lib/i18n/config';
import type { MessageKey } from '@/lib/i18n/dictionaries';
import { fmtDate, fmtWeekday } from '@/lib/i18n/dates';
import { useIsMobile } from '@/hooks/useIsMobile';
import Link from 'next/link';

// Promoted to the shared ui/ folder (first reused outside tracker); re-exported
// here so existing `from './ui'` / `@/components/tracker/ui` imports still resolve.
export { NumberStepper, SegmentedControl } from '@/components/ui';

/**
 * Jump straight to a homework/exam row's first page. `task` carries the reason into
 * the reader's banner (label included, so the reader needs no fetch); `gradeable`
 * adds the teacher's pass/fail control there.
 *
 * `setId` is the mushaf to open. A teacher or substitute looking at a student's work
 * must land on THAT student's mushaf (`/share/{set}/{page}`) — without it the link
 * opened the viewer's own reader, showing the right page of the wrong person's book.
 * So the three states are distinct: omitted = the viewer's own reader (the student's
 * own views), a set = that student's mushaf, and null = a student with no default set,
 * where there is no mushaf to open and the link hides rather than falling back to the
 * viewer's own book.
 */
export function MushafLink({ page, setId, task, quiet }: {
  /** A text link, where the button beside it is the one that matters. */
  quiet?: boolean;
  page: number;
  setId?: string | null;
  task?: { kind: 'homework' | 'exam'; id: string; label: string; gradeable?: boolean };
}) {
  const { t } = useI18n();
  if (setId === null) return null;
  const query = task
    ? `?task=${task.kind}&id=${task.id}&t=${encodeURIComponent(task.label)}${task.gradeable ? '&g=1' : ''}`
    : '';
  return (
    <Link
      href={`${setId ? `/share/${setId}` : '/reader'}/${page}${query}`}
      className={`btn btn-sm self-start no-underline ${quiet ? 'btn-ghost -ms-3 text-green-600' : 'btn-outline'}`}
    >
      <Icon name="book" size={16} />
      {t('homework.openInMushaf')}
    </Link>
  );
}

/** Badge palette per homework status — open/completed/missed at a glance. */
export const HOMEWORK_STATUS_STYLE: Record<HomeworkStatus, CSSProperties> = {
  // Neutral, not accent: a green "Due" was being read as a clickable "Open" button.
  open: { background: 'var(--neutral-hover)', color: 'var(--text-secondary)' },
  completed: { background: 'rgba(16,185,129,0.12)', color: 'var(--success)' },
  missed: { background: 'var(--danger-muted)', color: 'var(--danger)' },
};

/** "page 17" / "pages 17–20", digits localized by `t`. */
export function pageRange(t: (k: MessageKey, v?: Record<string, string | number>) => string, start: number, end: number) {
  return start === end ? t('wird.pageRangeOne', { range: start }) : t('wird.pageRange', { range: `${start}–${end}` });
}

/**
 * A form that interrupts a list: a card in place on desktop; below `lg` a bottom sheet with
 * its own title, close button and a submit row that stays reachable while the fields scroll.
 */
export function FormSheet({ title, onClose, footer, children }: {
  title: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const isMobile = useIsMobile();
  const sheet = useRef<HTMLDivElement>(null);
  // Focus moves into the sheet when it opens and returns to what opened it.
  useEffect(() => {
    if (!isMobile) return;
    const opener = document.activeElement as HTMLElement | null;
    sheet.current?.focus();
    return () => opener?.focus?.();
  }, [isMobile]);

  if (!isMobile) {
    return (
      <div className="card flex flex-col gap-4 p-4 animate-fade-in-scale origin-top">
        {children}
        {footer}
      </div>
    );
  }
  return createPortal(
    <div
      className="fixed inset-0 z-100 flex flex-col justify-end"
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        if (e.key !== 'Tab' || !sheet.current) return;
        const els = sheet.current.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"]), input, select, textarea, a[href]');
        const edge = e.shiftKey ? els[0] : els[els.length - 1];
        if (document.activeElement === edge || document.activeElement === sheet.current && e.shiftKey) {
          e.preventDefault();
          (e.shiftKey ? els[els.length - 1] : els[0])?.focus();
        }
      }}
    >
      <div aria-hidden className="absolute inset-0 bg-overlay touch-none" onClick={onClose} />
      <div
        ref={sheet} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title}
        className="relative flex flex-col max-h-[92dvh] bg-surface-main rounded-t-xl shadow-e3 outline-none animate-sheet-up"
      >
        <div className="flex items-center justify-between gap-3 ps-4 pe-2 py-2 border-b border-subtle">
          <h2 className="m-0 text-heading-m font-bold text-primary">{title}</h2>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="btn btn-ghost btn-icon"><Icon name="x" size={20} /></button>
        </div>
        <div className="flex flex-col gap-4 p-4 pb-8 overflow-y-auto overscroll-contain">{children}</div>
        <div className="flex-none p-4 pb-[calc(16px+env(safe-area-inset-bottom,0px))] border-t border-subtle">{footer}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Page hero: large title + optional subtitle, the same altitude the reader
 *  uses for section intros. */
export function PageHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1
          className="font-bold tracking-tight text-primary text-heading-l"
        >
          {title}
        </h1>
        {subtitle && (
          <p className="text-sm text-muted">
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

/** Desktop: which circle this is and who teaches it. */
export function CircleHeader({ name, teacher, action }: { name: string; teacher?: string; action?: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex items-start gap-4">
      <Avatar seed={name} size={48} />
      <div className="flex flex-col min-w-0 flex-1">
        <h1 className="font-bold tracking-tight truncate text-primary text-heading-m">{name}</h1>
        {teacher && <span className="text-small truncate text-secondary">{t('tracker.roleTeacher')}: <bdi>{teacher}</bdi></span>}
      </div>
      {action}
    </div>
  );
}

/** Uppercase section label, optionally trailed by a count pill or other node. */
export function SectionTitle({
  children,
  trailing,
}: {
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <h2
        className="text-body font-semibold text-primary"
      >
        {children}
      </h2>
      {trailing}
    </div>
  );
}

/** Dashed, centered placeholder shown when a list is empty. */
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex flex-col items-center justify-center text-center gap-1 py-8 px-6 border border-default border-dashed rounded-lg text-muted text-small"
    >
      {children}
    </div>
  );
}

/** Deterministic initial/colour avatar derived from an id or name. Gives the
 *  roster real visual identity without inventing profile data. */
export function Avatar({ seed, size = 36 }: { seed: string; size?: number }) {
  const hues = [160, 200, 260, 320, 20, 95];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const hue = hues[h % hues.length];
  const initial = (seed.trim()[0] ?? '?').toUpperCase();
  return (
    <span
      aria-hidden
      className="flex items-center justify-center font-semibold shrink-0 rounded-full"
      // eslint-disable-next-line shadcn/no-inline-styles -- size and hue come from props
      style={{ width: size, height: size, fontSize: size * 0.4, color: `hsl(${hue} 55% 26%)`, background: `hsl(${hue} 70% 92%)` }}
    >
      {initial}
    </span>
  );
}

/** KPI tile: icon chip + big value over a small label. */
export function StatCard({
  value,
  label,
  icon,
}: {
  value: ReactNode;
  label: string;
  icon?: ReactNode;
}) {
  return (
    <div className="card flex items-center gap-3 p-4">
      {icon && (
        <span
          aria-hidden
          className="flex items-center justify-center shrink-0 w-10 h-10 rounded-md bg-accent-muted text-heading-m"
        >
          {icon}
        </span>
      )}
      <div className="flex flex-col min-w-0">
        <span
          className="font-bold leading-tight truncate text-primary text-heading-l"
        >
          {value}
        </span>
        <span className="text-xs text-muted">
          {label}
        </span>
      </div>
    </div>
  );
}

/** Bare circular progress ring: `value`/`max` fills the arc. SVG only. */
export function Ring({ value, max, size = 44 }: { value: number; max: number; size?: number }) {
  const r = size / 2 - 4;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90" aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent-muted)" strokeWidth="4" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth="4"
              strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)}
              className="transition-all duration-400 ease-out" />
    </svg>
  );
}

/** KPI tile: ring on the left, big value over a small label on the right. */
export function RingStatCard({ value, max, label, size = 44 }: {
  value: number; max: number; label: string; size?: number;
}) {
  const { fmtNum } = useI18n();
  return (
    <div className="card flex items-center gap-3 p-4">
      <Ring value={value} max={max} size={size} />
      <div className="flex flex-col min-w-0">
        <span className="font-bold leading-tight truncate text-primary text-heading-l">
          {fmtNum(value)} / {fmtNum(max)}
        </span>
        <span className="text-xs truncate text-muted">{label}</span>
      </div>
    </div>
  );
}

/** Calendar-style date block for agenda rows: weekday over day-of-month. */
export function DateChip({ iso, locale }: { iso: string; locale: string }) {
  const d = new Date(iso);
  return (
    <span
      aria-hidden
      className="flex flex-col items-center justify-center shrink-0 min-w-14 px-1.5 h-13 rounded-md bg-accent-muted text-green-600"
    >
      <span className="text-micro font-semibold uppercase leading-snug">
        {fmtWeekday(iso, locale, 'short')}
      </span>
      <span className="text-heading-m font-bold leading-none">{localizeDigits(d.getDate(), isLocale(locale) ? locale : 'en')}</span>
    </span>
  );
}

/**
 * Anchored dropdown surface, rendered into <body>.
 *
 * An in-flow `position: absolute` popup can only stack inside its nearest ancestor stacking
 * context, and the tracker is full of them — a prescribe card animating with `fade-in-scale`
 * (transform), a graded ExamCard carrying `viewTransitionName`. A later sibling that makes its
 * own context paints over the popup no matter how high the popup's z-index goes, which is why
 * the exam surah list came up behind the cards below it. Portalling to <body> takes the popup
 * out of every one of those contexts; `position: fixed` + a measured anchor rect keeps it glued
 * to its field, and it flips above the field when there isn't room below.
 *
 * `onMouseDown` is stopped here so a consumer's document-level outside-click listener doesn't
 * treat its own (now out-of-tree) menu as "outside" and unmount it before the click lands.
 */
export function AnchoredPopup({
  open, anchorRef, maxHeight = 240, className = 'card', width, align = 'start', style, children,
}: {
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  maxHeight?: number;
  className?: string;
  /** Fixed popup width. Default: match the anchor. */
  width?: number;
  /** Which edge of the anchor a narrower/wider popup lines up with. */
  align?: 'start' | 'end';
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!open) return;
    const measure = () => {
      const el = anchorRef.current;
      if (el) setRect(el.getBoundingClientRect());
    };
    measure();
    window.addEventListener('resize', measure);
    // Capture: the tracker scrolls in inner panels, not (only) the document.
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      setRect(null);
    };
  }, [open, anchorRef]);

  if (!open || !rect || typeof document === 'undefined') return null;

  const GAP = 4;
  const below = window.innerHeight - rect.bottom - GAP;
  const above = rect.top - GAP;
  const flip = below < Math.min(maxHeight, 160) && above > below;
  const height = Math.min(maxHeight, flip ? above : below);
  // Right-aligned menus (a narrower panel hanging off a small avatar button) line up with the
  // anchor's end edge; everything else fills the field. Clamped to the viewport either way.
  const w = width ?? rect.width;
  const rawLeft = align === 'end' ? rect.right - w : rect.left;
  const left = Math.max(8, Math.min(rawLeft, window.innerWidth - w - 8));

  return createPortal(
    <div
      className={`overflow-y-auto ${className}`}
      onMouseDown={(e) => e.stopPropagation()}
      // eslint-disable-next-line shadcn/no-inline-styles -- position measured from the anchor at runtime
      style={{ position: 'fixed', zIndex: 9999, left, width: w, top: flip ? undefined : rect.bottom + GAP, bottom: flip ? window.innerHeight - rect.top + GAP : undefined, maxHeight: height, ...style }}
    >
      {children}
    </div>,
    document.body,
  );
}

/** Searchable surah picker: styled text input filtering the 114 surahs by
 *  number or name (en/ar), with a styled dropdown listbox. Reusable — click or
 *  Enter selects, Escape / click-outside closes. Written for the prescribe
 *  picker; drops in anywhere a full-surah selection is needed. */
export function SurahCombobox({
  value,
  onChange,
  locale,
  placeholder,
  surahs,
  fluid,
}: {
  value: number;
  onChange: (surah: number) => void;
  locale: 'en' | 'ar';
  placeholder?: string;
  /** Restrict the list to these surah numbers (default: all 114). */
  surahs?: number[];
  /** Stretch to fill the container instead of the default 200px field width. */
  fluid?: boolean;
}) {
  const { fmtNum } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const all = surahs ?? Array.from({ length: TOTAL_SURAHS }, (_, i) => i + 1);
  const q = query.trim().toLowerCase();
  const matches = q
    ? all.filter(
        (s) =>
          String(s).startsWith(q) ||
          getSurahName(s, 'en').toLowerCase().includes(q) ||
          getSurahName(s, 'ar').includes(query.trim()),
      )
    : all;

  const select = (s: number) => {
    onChange(s);
    setQuery('');
    setOpen(false);
  };

  return (
    <div ref={wrap} className={`relative max-w-full ${fluid ? 'w-full' : 'w-50'}`}>
      <input
        className={`input ${fluid ? '' : 'input-sm'} min-h-11 w-full pe-8`}
        value={open ? query : value ? `${fmtNum(value)}. ${getSurahName(value, locale)}` : ''}
        placeholder={placeholder}
        onFocus={() => {
          setOpen(true);
          setQuery('');
        }}
        // Reopen when the input is clicked while already focused (after a pick,
        // focus stays put so onFocus won't refire).
        onClick={() => {
          setOpen(true);
          setQuery('');
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && matches.length > 0) {
            e.preventDefault();
            select(matches[0]);
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
      />
      <span
        aria-hidden
        className="absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none flex"
      >
        <Chevron open={open} />
      </span>
      <AnchoredPopup open={open && matches.length > 0} anchorRef={wrap}>
        <ul
          role="listbox"
          className="p-1 m-0 list-none"
        >
          {matches.map((s) => (
            <li key={s}>
              <button
                type="button"
                role="option"
                aria-selected={s === value}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => select(s)}
                className={`btn btn-ghost btn-sm w-full justify-start text-start ${s === value ? 'font-semibold bg-accent-muted text-green-600' : 'font-normal text-primary'}`}
              >
                {fmtNum(s)}. {getSurahName(s, locale)}
              </button>
            </li>
          ))}
        </ul>
      </AnchoredPopup>
    </div>
  );
}

/** Renders the first `pageSize` items with a "Load more" button that reveals
 *  the next page. Keeps long lists (homework, logs, notes) from burying the
 *  page. `render` supplies the key; `loadMoreLabel` is passed in so this stays
 *  i18n-agnostic. */
export function PagedList<T>({
  items,
  render,
  loadMoreLabel,
  pageSize = 8,
}: {
  items: T[];
  render: (item: T) => ReactNode;
  loadMoreLabel: string;
  pageSize?: number;
}) {
  const [shown, setShown] = useState(pageSize);
  return (
    <>
      {items.slice(0, shown).map(render)}
      {items.length > shown && (
        <button
          onClick={() => setShown((n) => n + pageSize)}
          className="btn btn-ghost self-center"
        >
          {loadMoreLabel}
        </button>
      )}
    </>
  );
}

/** Icon-only back button. Place as the first child of a `position:relative`
 *  centered container: on wide screens it floats in the left gutter beside the
 *  column; on narrow screens (no gutter) it falls back to an in-flow row above. */
export function BackButton({ href }: { href: string }) {
  const { t, locale } = useI18n();
  // Back arrow points toward the start edge; mirror the glyph in RTL.
  const box = `size-9 rounded-md border border-default text-secondary items-center justify-center${locale === 'ar' ? ' -scale-x-100' : ''}`;
  return (
    <>
      <a href={href} aria-label={t('common.back')}
         className={`hidden lg:inline-flex absolute top-0 end-full me-4 ${box}`}>
        <Icon name="arrow-left" size={18} />
      </a>
      <a href={href} aria-label={t('common.back')}
         className={`inline-flex lg:hidden mb-4 ${box}`}>
        <Icon name="arrow-left" size={18} />
      </a>
    </>
  );
}

/** Small status dot (active/pending/…). */
export function StatusDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="shrink-0 size-2 rounded-full"
      // eslint-disable-next-line shadcn/no-inline-styles -- colour comes from props
      style={{ background: color }}
    />
  );
}

/** Right-pointing chevron used to mark a row as navigable. Flips under RTL (not while open:
 *  a mirrored quarter turn would point it up).
 *  Pass `open` to rotate it down as a collapse/expand affordance. */
export function Chevron({ open, color = 'var(--text-muted)' }: { open?: boolean; color?: string } = {}) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 transition-transform duration-150 ease-out ${open ? 'rotate-90' : 'rtl:-scale-x-100'}`}
      // eslint-disable-next-line shadcn/no-inline-styles -- colour comes from props
      style={{ color }}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

/**
 * Native time field: tapping/clicking anywhere on it opens the platform picker
 * (iOS/Android wheel, desktop Chrome/Edge dropdown). `value`/`onChange` are
 * 24h "HH:mm". `step` is seconds (900 = 15-min); mobile pickers ignore it, so
 * callers that need a grid snap in onChange.
 */
export function TimeSelect({
  value, onChange, style, className = '', step, id, 'aria-label': ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  style?: React.CSSProperties;
  className?: string;
  step?: number;
  id?: string;
  'aria-label'?: string;
}) {
  return (
    <input
      type="time" id={id} aria-label={ariaLabel} value={value} step={step}
      className={`input ${className}`} style={style}
      onChange={(e) => { if (e.target.value) onChange(e.target.value); }}
      // showPicker throws without a user gesture / in cross-origin iframes; the field still works by typing.
      onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* typing still works */ } }}
    />
  );
}

/** Inline stroke icons (feather/lucide geometry) replacing emoji so glyphs stay
 *  on-brand, currentColor-tinted, and consistent across platforms. */
const ICON_PATHS: Record<string, ReactNode> = {
  sparkles: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />,
  'circle-people': (
    <>
      <circle cx="19" cy="12" r="2.1" />
      <circle cx="15.5" cy="5.94" r="2.1" />
      <circle cx="8.5" cy="5.94" r="2.1" />
      <circle cx="5" cy="12" r="2.1" />
      <circle cx="8.5" cy="18.06" r="2.1" />
      <circle cx="15.5" cy="18.06" r="2.1" />
    </>
  ),
  key: (
    <>
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="m10.7 12.3 9.3-9.3M15.5 7.5l3 3 3-3-3-3" />
    </>
  ),
  users: (
    <>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <path d="M16 2v4M8 2v4M3 10h18" />
    </>
  ),
  flame: <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z" />,
  book: (
    <>
      <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
      <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <path d="M3 6h.01M3 12h.01M3 18h.01" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  trending: <path d="M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6" />,
  hourglass: <path d="M5 22h14M5 2h14M17 22v-4.17a2 2 0 0 0-.59-1.41L12 12l-4.41 4.41A2 2 0 0 0 7 17.83V22M7 2v4.17a2 2 0 0 0 .59 1.41L12 12l4.41-4.41A2 2 0 0 0 17 6.17V2" />,
  alert: (
    <>
      <path d="m21.7 18-8-14a2 2 0 0 0-3.4 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.7-3z" />
      <path d="M12 9v4M12 17h.01" />
    </>
  ),
  'arrow-left': <path d="M19 12H5m7 7-7-7 7-7" />,
  lock: (
    <>
      <rect x="3" y="11" width="18" height="11" rx="2" />
      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
    </>
  ),
  folder: <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.55 6a2 2 0 0 1-1.94 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />,
  plus: <path d="M12 5v14M5 12h14" />,
  back: <path d="m15 18-6-6 6-6" />,
  more: <path strokeWidth="3" d="M5 12h.01M12 12h.01M19 12h.01" />,
  gear: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </>
  ),
  cap: (
    <>
      <path d="M21.42 10.42 12 15 2.58 10.42 12 5.83z" />
      <path d="M6 12v4c0 1.66 2.69 3 6 3s6-1.34 6-3v-4" />
      <path d="M21.42 10.42V16" />
    </>
  ),
};

export function Icon({ name, size = 18 }: { name: keyof typeof ICON_PATHS; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

/** Tab bar for switching between views. Minimal — just a row of buttons. */
export function TabBar({
  tabs,
  active,
  onSelect,
}: {
  tabs: { key: string; label: string }[];
  active: string;
  onSelect: (key: string) => void;
}) {
  // Scrollable tabs (Material pattern): when tabs overflow, the clipped edge fades and gets a
  // chevron that pages the rail, and the selected tab is kept in view. Math.abs: RTL scrollLeft is ≤ 0.
  const railRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  const measure = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const pos = Math.abs(el.scrollLeft);
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ start: pos > 1, end: pos < max - 1 });
  }, []);
  useEffect(() => {
    const el = railRef.current;
    if (!el) return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure, tabs.length]);
  const mounted = useRef(false);
  useEffect(() => {
    // Not on mount: block:'nearest' would scroll the page to a below-the-fold rail.
    if (!mounted.current) { mounted.current = true; return; }
    railRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  }, [active]);
  const page = (dir: 1 | -1) => {
    const el = railRef.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === 'rtl' ? -1 : 1;
    el.scrollBy({ left: dir * rtl * el.clientWidth * 0.7, behavior: 'smooth' });
  };
  const edgeBtn = 'absolute top-0 bottom-0.5 z-10 flex w-10 items-center cursor-pointer text-muted from-surface-app from-40% to-transparent';
  return (
    // Below lg the page itself scrolls, so the tabs stick to the top of the screen.
    <div className="relative max-lg:sticky max-lg:top-0 max-lg:z-20 max-lg:-mx-4 max-lg:px-4 max-lg:bg-surface-app">
      <div ref={railRef} onScroll={measure} className="flex gap-0 overflow-x-auto overflow-y-hidden shadow-tab-rail no-scrollbar" role="tablist">
        {tabs.map((t) => {
          const isActive = t.key === active;
          return (
            <button
              key={t.key}
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(t.key)}
              className={`btn btn-ghost shrink-0 min-h-10.5 max-lg:min-h-12 max-lg:grow max-lg:hover:bg-transparent text-body border-b-2 rounded-none py-2 px-5 max-lg:px-2.5 whitespace-nowrap ${isActive ? 'font-semibold text-green-600 border-b-accent' : 'font-normal text-secondary border-b-transparent'}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {edges.start && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => page(-1)} data-testid="tabs-scroll-start"
          className={`${edgeBtn} start-0 justify-start bg-linear-to-r rtl:bg-linear-to-l`}>
          <span className="-scale-x-100"><Chevron /></span>
        </button>
      )}
      {edges.end && (
        <button type="button" tabIndex={-1} aria-hidden onClick={() => page(1)} data-testid="tabs-scroll-end"
          className={`${edgeBtn} end-0 justify-end bg-linear-to-l rtl:bg-linear-to-r`}>
          <Chevron />
        </button>
      )}
    </div>
  );
}

/**
 * Local state seeded from a prop that also follows the prop when it changes: the screen's data
 * is restored from the persisted cache first, then refetched (PRD 0016 E2/E3), and refetched
 * again after each mutation (E9). Structural sharing keeps the reference while nothing changed.
 */
export function useSynced<T>(prop: T) {
  const [value, setValue] = useState(prop);
  const [seen, setSeen] = useState(prop);
  if (seen !== prop) { setSeen(prop); setValue(prop); }
  return [value, setValue] as const;
}

/** Short, friendly label for a member that has no profile name yet. */
export function shortId(id: string) {
  return id.slice(0, 6);
}

/**
 * Confirmation for a write that has already been applied optimistically. The
 * button that started it is usually gone by the time the write lands — cancel a
 * session and its controls unmount with the row — so the confirmation cannot
 * live on the button. It surfaces here instead, above the whole tracker, and
 * outlives whatever triggered it.
 */
type Tone = 'ok' | 'error';
const ActionFeedbackCtx = createContext<(message: string, tone?: Tone) => void>(() => {});

export function ActionFeedbackProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<{ text: string; tone: Tone } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const announce = useCallback((next: string, tone: Tone = 'ok') => {
    setMessage({ text: next, tone });
    if (timer.current) clearTimeout(timer.current);
    // A failure has to stay up long enough to read — it names what went wrong.
    timer.current = setTimeout(() => setMessage(null), tone === 'error' ? ERROR_TOAST_MS : TOAST_MS);
  }, []);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return (
    <ActionFeedbackCtx.Provider value={announce}>
      {children}
      {/* Always mounted so screen readers announce into a live region that
          already exists, rather than one that appears with the text. */}
      <div
        className="action-toast"
        role="status"
        aria-live={message?.tone === 'error' ? 'assertive' : 'polite'}
        data-shown={message ? 'true' : undefined}
        data-tone={message?.tone === 'error' ? 'error' : undefined}
      >
        {message && (<><Icon name={message.tone === 'error' ? 'alert' : 'check'} size={14} />{message.text}</>)}
      </div>
    </ActionFeedbackCtx.Provider>
  );
}

/** How long the confirmation pill stays up. */
const TOAST_MS = 1800;
/** Longer for a failure: it carries the server's message, which has to be readable. */
const ERROR_TOAST_MS = 6000;

/**
 * Button whose onClick may be async: while the promise is in flight the button
 * is disabled and shows a spinner, so a slow server action can't be spam-clicked
 * and doesn't look like a dead click. When the write lands it flashes a
 * checkmark — and announces it through ActionFeedbackProvider too, because most
 * of these buttons have unmounted by then (their row moved or went away).
 * Drop-in for `<button>`.
 */
export function ActionButton({
  onClick, children, disabled, compact, success, ...rest
}: Omit<React.ComponentProps<'button'>, 'onClick'> & {
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void | Promise<unknown>;
  /** Icon-sized button: the indicator *replaces* the label instead of sitting
   *  next to it, so a 22px ✕ doesn't overflow while it's working. */
  compact?: boolean;
  /** What the confirmation says. Defaults to a plain "Saved". */
  success?: string;
}) {
  const { t } = useI18n();
  const announce = useContext(ActionFeedbackCtx);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  async function handle(e: React.MouseEvent<HTMLButtonElement>) {
    if (state === 'busy' || !onClick) return;
    const r = onClick(e);
    if (!(r instanceof Promise)) return;
    setState('busy');
    try {
      await r;
      announce(success ?? t('common.saved'));
      if (!alive.current) return;
      setState('done');
      setTimeout(() => { if (alive.current) setState('idle'); }, DONE_MS);
    } catch (err) {
      // A write that failed must never leave a "Saved" behind: the row is gone on the
      // next load and nothing said so. Surface the server's own message — that is the
      // only thing that tells the user (or us) WHY the write was refused.
      console.error(err);
      announce(err instanceof Error && err.message ? err.message : t('common.failed'), 'error');
      if (alive.current) setState('idle');
    }
  }

  const busy = state === 'busy';
  const indicator = busy ? <span className="spinner" aria-hidden />
    : state === 'done' ? <Icon name="check" size={compact ? 12 : 14} />
    : null;
  return (
    <button {...rest} onClick={handle} disabled={disabled || busy}
            data-busy={busy || undefined} data-done={state === 'done' || undefined}>
      {indicator}
      {compact && indicator ? null : children}
    </button>
  );
}

/** How long the success checkmark lingers. */
const DONE_MS = 1200;

/**
 * Client-side id for a row that has been shown but not yet stored, so a create
 * can render immediately and be reconciled with the real row when it lands.
 * Anything that acts on a row by id must refuse a pending one — the server has
 * never heard of it — hence `isPending`.
 */
const PENDING = 'pending-';
export const tempId = () => `${PENDING}${Math.random().toString(36).slice(2)}`;
export const isPending = (id: string) => id.startsWith(PENDING);

/**
 * Stable per-row `view-transition-name`, so the browser can animate *this* row
 * leaving and its neighbours sliding up, instead of cross-fading the whole page.
 * Must be a CSS custom-ident: strip everything that isn't alphanumeric.
 */
export function vtName(prefix: string, id: string) {
  return `${prefix}-${id.replace(/[^a-zA-Z0-9]/g, '')}`;
}

/**
 * Run a state update inside a View Transition, so rows that leave, arrive or
 * slide up are animated by the browser instead of popping — the reflow after a
 * cancel/delete is otherwise indistinguishable from the button resetting.
 * Unsupported browsers (and reduced-motion, via CSS) just get the plain update.
 */
export function vt(update: () => void) {
  const doc = typeof document === 'undefined' ? null : (document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  });
  if (!doc?.startViewTransition) return update();
  doc.startViewTransition(() => flushSync(update));
}

/**
 * Two-way grading. Circles still store their labelled teacher_statuses (old
 * grades and analytics resolve through them), but the teacher only picks
 * pass (the first positive label) or fail (the first negative one).
 */
export function gradePair(statuses: StatusConfig[]) {
  return {
    pass: statuses.find((s) => s.polarity === 'positive')?.label ?? null,
    fail: statuses.find((s) => s.polarity === 'negative')?.label ?? null,
  };
}

/** A stored teacher_status as a check / cross by its polarity; anything else shows its label. */
export function GradeMark({ label, statuses }: { label: string; statuses: StatusConfig[] }) {
  const { t } = useI18n();
  const p = statuses.find((s) => s.label === label)?.polarity;
  const mark = (name: string, icon: 'check' | 'x', color: string) => (
    <span role="img" aria-label={name} className={`inline-flex items-center gap-0.5 align-middle font-medium ${color}`}>
      <Icon name={icon} size={14} />{name}
    </span>
  );
  if (p === 'positive') return mark(t('grade.pass'), 'check', 'text-green-600');
  if (p === 'negative') return mark(t('grade.fail'), 'x', 'text-danger');
  return <>{label}</>;
}

/** ✓ / ✗ pick buttons. `value` is the selected label (or null). */
export function GradeButtons({ statuses, value, onPick, disabled }: {
  statuses: StatusConfig[];
  value: string | null;
  onPick: (label: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  const { pass, fail } = gradePair(statuses);
  const btn = (label: string | null, icon: 'check' | 'x', name: string, on: string) => label && (
    <button type="button" aria-label={name} aria-pressed={value === label} disabled={disabled}
            onClick={() => onPick(label)}
            className={`btn btn-icon ${value === label ? on : 'btn-outline'}`}>
      <Icon name={icon} size={18} />
    </button>
  );
  return (
    <div className="flex gap-2">
      {btn(pass, 'check', t('grade.pass'), 'btn-primary')}
      {btn(fail, 'x', t('grade.fail'), 'btn-outline border-danger bg-danger-muted text-danger')}
    </div>
  );
}

/** Row actions, behind a "…" button. */
export function RowActions({ children, always = false }: { children: React.ReactNode; /** No ⋯: the actions simply show. */ always?: boolean }) {
  const { t } = useI18n();
  const [toggled, setOpen] = useState(false);
  const open = always || toggled;
  return (<>
    {!always && (
      <button type="button" aria-label={t('subs.rowActions')} aria-expanded={open} onClick={() => setOpen((o) => !o)}
              className="btn btn-ghost btn-icon -me-2">
        <Icon name="more" size={20} />
      </button>
    )}
    <div className={`${open ? 'flex' : 'hidden'} ${always ? 'flex-col [&>button]:justify-start' : 'flex-wrap items-center gap-2'} w-full border-t border-subtle pt-2`}>
      {children}
    </div>
  </>);
}

/** A native date input that shows its value the way the rest of the app writes dates.
 *  shortcut: phone only (desktop keeps the native segments for keyboard editing). */
export function DateField({ value, onChange, className = '' }: { value: string; onChange: (v: string) => void; className?: string }) {
  const { locale } = useI18n();
  return (
    <span className="relative block">
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)}
             className={`input min-h-11 w-full ${value ? 'max-lg:text-transparent' : ''} ${className}`} />
      {value && (
        <span aria-hidden className="lg:hidden absolute inset-y-0 start-3.5 flex items-center pointer-events-none text-body text-primary">
          {fmtDate(value, locale)}
        </span>
      )}
    </span>
  );
}
