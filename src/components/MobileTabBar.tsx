'use client';

/**
 * MobileTabBar — the four main places, one thumb-tap away below `lg` (where NavRail is
 * hidden). Same items and targets as the rail, on every signed-in screen including the reader.
 */

import { useState } from 'react';
import Link from 'next/link';
import { usePathname } from '@/lib/i18n/usePathname';
import { useI18n } from './I18nProvider';
import { LABEL_KEYS, SHORT_LABELS, RAIL_ITEMS, isRailItemActive, useRailHref, useRailPath } from './NavRail';

export default function MobileTabBar() {
  const { t } = useI18n();
  const pathname = usePathname();
  const hrefFor = useRailHref();
  // Highlight the tapped tab at once; the route catches up.
  const [pending, setPending] = useState<string | null>(null);
  const [pendingPath, setPendingPath] = useState(pathname);
  if (pendingPath !== pathname) { setPendingPath(pathname); setPending(null); }
  const railPath = useRailPath(pathname);
  const activeId = pending ?? RAIL_ITEMS.find((i) => isRailItemActive(i, railPath))?.id;

  return (
    <>
      {/* In flow: reserves the bar's height so it never covers the end of a page. */}
      <div aria-hidden data-chrome="extra" className="lg:hidden flex-none h-(--tab-bar-h)" />
      <nav
        aria-label={t('nav.mainNavigation')}
        data-chrome="bottom"
        data-reading-only
        className="lg:hidden fixed inset-x-0 bottom-0 z-40 h-(--tab-bar-h) pb-[calc(0px+env(safe-area-inset-bottom,0px))] bg-surface-main border-t border-subtle"
      >
        <ul role="list" className="m-0 p-0 list-none flex h-full">
          {RAIL_ITEMS.map((item) => {
            const active = item.id === activeId;
            return (
              <li key={item.id} className="flex-1 min-w-0">
                <Link
                  href={hrefFor(item) ?? item.href!}
                  onClick={() => setPending(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex h-full flex-col items-center justify-center gap-0.5 no-underline text-meta leading-tight ${active ? 'text-green-600 font-bold' : 'text-secondary font-medium'}`}
                >
                  <span className={`flex items-center justify-center rounded-full px-4 py-0.5 ${active ? 'bg-accent-muted' : ''}`}>{item.icon(active)}</span>
                  {t(SHORT_LABELS[item.id as keyof typeof SHORT_LABELS] ?? LABEL_KEYS[item.id])}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
