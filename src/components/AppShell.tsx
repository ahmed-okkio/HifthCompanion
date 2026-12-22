'use client';

/**
 * AppShell — shared chrome for the non-reader pages (tracker, sets).
 *
 * Gives those pages the same cross-app navigation as the reader, in the same
 * stacking order: AppHeader full-width on top, then a 72px NavRail BELOW it on
 * the left (sticky), with content to its right. Mirrors ReaderShell so the rail
 * never overlaps the header.
 *   - mobile: MobileTabBar at the bottom, and the header names the page
 *
 * The reader keeps its own ReaderShell layout; this is only for the simpler
 * scrolling pages.
 */

import type { ReactNode } from 'react';
import AppHeader, { type Crumb } from './AppHeader';
import NavRail from './NavRail';
import MobileTabBar from './MobileTabBar';
import InstallBanner from './InstallBanner';
import NotifyBanner from './NotifyBanner';

export default function AppShell({
  breadcrumb,
  actions,
  profile,
  secondRail,
  children,
}: {
  breadcrumb?: string | Crumb[];
  /** Page-specific header actions, shown left of the profile menu. */
  actions?: ReactNode;
  /** Profile-menu slot (streamed via Suspense by the layout so chrome doesn't block
      the page's loading.tsx). */
  profile?: ReactNode;
  /** Optional secondary rail (e.g. the tracker circle picker), shown right of NavRail. */
  secondRail?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="app-shell flex flex-col min-h-dvh overflow-x-clip bg-surface-app">
      {/* Header on top, full width (sticky) */}
      <AppHeader
        breadcrumb={breadcrumb}
        right={
          <>
            {actions}
            {profile}
          </>
        }
      />

      <InstallBanner />
      <NotifyBanner />

      <div className="flex flex-col lg:flex-row flex-1 min-h-0">
        {/* Rail BELOW the header, stretched to the full content height so it
            grows with the page (align-stretch is the flex default). */}
        {/* z above the circle rail (z-20) so the right-edge shadow casts over it,
            reading as a separator between the two rails. */}
        <div className="hidden lg:block flex-shrink-0 relative w-24 z-30 shadow-edge bg-surface-main">
          <div className="sticky top-18 h-[calc(100dvh-73px)]"><NavRail /></div>
        </div>
        {/* Secondary rail: left column on desktop, full-width strip on mobile
            (CircleRail is responsive — its own classes flip orientation).
            Relative + raised z so its hover tooltips paint over the content column. */}
        {secondRail && <div className="flex-shrink-0 relative z-20">{secondRail}</div>}
        {/* flex-col so a full-height page child (h-full / flex-1) resolves its
            height on mobile, where the shell's height comes from flex-growth in
            a min-h-dvh column, not a definite height. clip, not hidden, on mobile:
            hidden would make a scroll container and kill the pages' sticky tabs. */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-clip lg:overflow-hidden">{children}</div>
      </div>

      <MobileTabBar />
    </div>
  );
}
