'use client';

/**
 * ProfileMenu — avatar trigger + dropdown, replaces the old red LogoutButton.
 *
 * Like a typical site account menu: the avatar opens a panel with the user's
 * name + email, the language switcher, an (inert) Settings entry, and Log out.
 * Closes on outside-click and Escape.
 *
 * Logged-out callers should render a Login link instead of this component.
 */

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { qk } from '@/lib/query/keys';
import { displayName } from '@/lib/displayName';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { queryClient } from '@/lib/query/Provider';
import { clearLocalBookmarks } from '@/lib/bookmark';
import { clearQueryCache } from '@/lib/query/persist';
import { AnchoredPopup, Avatar } from '@/components/tracker/ui';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useI18n } from '@/components/I18nProvider';

export default function ProfileMenu({ name, email }: { name: string; email: string }) {
  const router = useRouter();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  async function logout() {
    const supabase = createClient();
    await supabase.auth.signOut();
    await clearQueryCache(queryClient); // PRD 0016 E6: wipe before the next screen renders
    clearLocalBookmarks();
    document.cookie = 'hc-onboarded=; Max-Age=0; path=/'; // next user re-checks onboarding (A8)
    setOpen(false);
    router.push('/login');
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('menu.account')}
        className="flex items-center justify-center rounded-full border-none bg-transparent cursor-pointer p-0 min-h-11 min-w-11"
      >
        <Avatar seed={name} size={36} />
      </button>

      {/* Portalled (AnchoredPopup) so a stacking context anywhere up the header/shell tree
          can't bury the menu — the same fix the tracker dropdowns needed. */}
      <AnchoredPopup
        open={open}
        anchorRef={rootRef}
        className="thin-scroll bg-surface-main border border-subtle rounded-lg shadow-e3"
        width={248}
        align="end"
        maxHeight={Math.min(520, typeof window === 'undefined' ? 520 : window.innerHeight - 24)}
      >
        <div role="menu" aria-label={t('menu.account')}>
          {/* Header — name + email */}
          <div className="flex items-center gap-3 p-3 border-b border-subtle">
            <Avatar seed={name} size={40} />
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold truncate text-primary">{name}</span>
              {email && <span className="text-xs truncate text-muted">{email}</span>}
            </div>
          </div>

          {/* Language switcher */}
          <div className="flex items-center justify-between px-3 py-2">
            <span className="text-xs font-medium text-secondary">{t('lang.label')}</span>
            <LanguageSwitcher />
          </div>

          {/* Settings — memorization editor + notification prefs */}
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); router.push('/settings'); }}
            className="menu-item rounded-none"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
            <span>{t('common.settings')}</span>
          </button>

          {/* Log out */}
          <button
            type="button"
            role="menuitem"
            onClick={logout}
            className="menu-item menu-item-danger rounded-none font-semibold border-t border-subtle"
          >
            <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span>{t('menu.logout')}</span>
          </button>
        </div>
      </AnchoredPopup>
    </div>
  );
}

/** Signed-in user's id + chrome summary (browser read, RLS boundary); null when logged out. */
export async function fetchMe() {
  const sb = createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return null;
  const { data: p } = await sb.from('profiles').select('first_name, last_name').eq('id', user.id).maybeSingle();
  return { id: user.id, name: displayName({ user_id: user.id, first_name: p?.first_name, last_name: p?.last_name }), email: user.email ?? '' };
}

/**
 * ProfileMenu fed client-side (PRD 0016 E1), so a layout using it stays a static
 * shell. Same name/email as the server getMyChrome; avatar shimmer until known.
 */
export function ProfileMenuLive() {
  const q = useQuery({ queryKey: qk.me, queryFn: fetchMe });
  if (q.data === null) return null;
  if (!q.data) return <div aria-hidden className="size-9 rounded-full skeleton" />;
  return <ProfileMenu name={q.data.name} email={q.data.email} />;
}
