'use client';

/**
 * Shared top bar for the non-reader app routes (tracker, sets, …).
 *
 * Mirrors ReaderNav's brand exactly — the same /logo.png mark and Outfit
 * "Hifth Companion" wordmark — so the chrome is identical on every route. The
 * reader's bar additionally carries page-navigation controls; this one keeps
 * the brand + an optional breadcrumb on the left and a free-form actions slot
 * on the right. Below `lg` it is a compact app bar: the page's title, with a back
 * arrow on the screens that sit under another one (MobileTabBar does the rest).
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { skipToken } from '@tanstack/react-query';
import { useQuery } from '@/lib/query/useQuery';
import { qk } from '@/lib/query/keys';
import { displayName } from '@/lib/displayName';
import type { StudentView } from '@/lib/tracker/reads';
import Brand from './Brand';
import { useI18n } from './I18nProvider';
import { usePathname } from '@/lib/i18n/usePathname';
import type { MessageKey } from '@/lib/i18n/dictionaries';

export type Crumb = { label: string; href?: string };

/** The app-bar title for a route, and where its back arrow leads. */
function screenOf(path: string): { title: MessageKey; back?: string } | null {
  const student = path.match(/^(\/tracker\/[^/]+)\/student\//);
  if (student) return { title: 'tracker.roleStudent', back: student[1] };
  if (path.startsWith('/wird/manage')) return { title: 'wird.manageTitle', back: '/wird' };
  if (path.startsWith('/wird')) return { title: 'nav.wird' };
  if (path.startsWith('/progress')) return { title: 'nav.progress' };
  if (path.startsWith('/tracker')) return { title: 'nav.circles' };
  if (path.startsWith('/settings')) return { title: 'common.settings', back: '/wird' };
  if (path.startsWith('/sets')) return { title: 'nav.sets' };
  if (path.startsWith('/shared')) return { title: 'nav.sharedMushafs' };
  return null;
}

/** The open student's name, from the page's own cached query (never fetched here). */
function useStudentName(path: string) {
  const [, circleId, id] = path.match(/^\/tracker\/([^/]+)\/student\/([^/]+)/) ?? [];
  const { data } = useQuery<StudentView>({ queryKey: qk.trackerStudent(circleId ?? '', id ?? ''), queryFn: skipToken });
  if (!data || data.kind === 'notFound') return null;
  return data.kind === 'sub' ? data.rows[0].student_name : displayName(data.member);
}

export default function AppHeader({
  breadcrumb,
  right,
}: {
  /** Context after the brand: a single label, or a crumb path ("Circles › Test").
   *  Crumbs with an href render as links. */
  breadcrumb?: string | Crumb[];
  /** Right-aligned actions (language switcher, nav links, …). */
  right?: ReactNode;
}) {
  const { t } = useI18n();
  const path = usePathname();
  const screen = screenOf(path);
  const studentName = useStudentName(path);
  return (
    <header
      className="relative lg:sticky lg:top-0 z-50 w-full border-b bg-surface-main border-subtle lg:shadow-e1"
    >
      <div
        className="flex items-center justify-between gap-4 w-full h-14 lg:h-18 px-4"
      >
        <div className="flex items-center gap-3 min-w-0">
          {screen && (
            <span className="lg:hidden flex items-center gap-1 min-w-0">
              {screen.back && (
                <Link href={screen.back} aria-label={t('common.back')} className="btn btn-ghost btn-icon shrink-0 -ms-3 text-primary">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="rtl:-scale-x-100" aria-hidden>
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </Link>
              )}
              <span data-testid="app-bar-title" className="text-heading-m font-bold text-primary truncate">{studentName ? <bdi>{studentName}</bdi> : t(screen.title)}</span>
            </span>
          )}
          {/* Below lg the page title takes the brand's place. */}
          <span className="hidden lg:flex min-w-0"><Brand /></span>

          {breadcrumb && (() => {
            const crumbs: Crumb[] = typeof breadcrumb === 'string' ? [{ label: breadcrumb }] : breadcrumb;
            const sep = (
              <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
                   className="shrink-0 rtl:-scale-x-100 text-muted">
                <path d="m9 18 6-6-6-6" />
              </svg>
            );
            return (
              // Extra left margin = the SPACE between the brand and the path.
              <span className="flex items-center gap-2 min-w-0 ms-2">
                {crumbs.map((c, i) => {
                  const last = i === crumbs.length - 1;
                  return (
                    <span key={i} className="flex items-center gap-2 min-w-0">
                      {c.href && !last ? (
                        <Link href={c.href} className="text-sm font-semibold truncate text-muted">{c.label}</Link>
                      ) : (
                        <span className="text-sm font-semibold truncate text-secondary">{c.label}</span>
                      )}
                      {!last && sep}
                    </span>
                  );
                })}
              </span>
            );
          })()}
        </div>

        {right && <div className="flex items-center gap-3 shrink-0">{right}</div>}
      </div>
    </header>
  );
}
