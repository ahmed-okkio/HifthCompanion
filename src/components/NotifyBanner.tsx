'use client';

/**
 * NotifyBanner — in-app nudge to turn on notifications.
 *
 * Notifications are meant to be ON: a student who misses the reminder misses
 * the lesson. But no platform lets a site enable them unilaterally — the
 * permission prompt needs a real tap — so this asks for that tap somewhere
 * people actually look, instead of leaving it buried in Settings.
 *
 * Deliberately a SOFT prompt: tapping our button is what triggers the native
 * dialog. Firing the native prompt on page load is what gets a site muted by
 * Chrome, and a denied permission is close to unrecoverable (the user has to
 * dig through browser site settings), so we only spend the one shot when
 * someone opts in.
 */

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { PUSH_CHANGED, pushSupported, subscribeToPush } from '@/lib/push/client';
import { isStandalone } from '@/components/InstallBanner';

const DISMISS_KEY = 'hifth:notifyDismissed';

export default function NotifyBanner() {
  const { t } = useI18n();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    // Installed app only: in a browser tab the install banner is the nudge; Settings keeps the toggle.
    if (!isStandalone() || !pushSupported() || !vapidKey) return;
    // 'granted' → already on (PushToggle re-subscribes if the sub was lost).
    // 'denied'  → the prompt is spent; nagging cannot undo it.
    if (Notification.permission !== 'default') return;
    try {
      if (localStorage.getItem(DISMISS_KEY)) return;
    } catch {
      // Blocked storage: show it rather than crash.
    }
    queueMicrotask(() => setShow(true));
  }, [vapidKey]);

  if (!show) return null;

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Nothing to persist to — it returns next load.
    }
    setShow(false);
  }

  async function enable() {
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') await subscribeToPush(vapidKey!);
      window.dispatchEvent(new Event(PUSH_CHANGED));
      // Denied or dismissed: hide either way. The prompt is one-shot, and
      // Settings still has the toggle for anyone who changes their mind.
      setShow(false);
    } catch {
      setShow(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="notify-banner flex items-center gap-3 px-4 py-3 bg-surface-main border-b border-subtle"
    >
      <div className="flex flex-col flex-1 min-w-0">
        <span className="font-semibold text-body">{t('notify.title')}</span>
        <span className="text-muted text-small">{t('notify.body')}</span>
      </div>
      <button onClick={enable} disabled={busy} data-busy={busy || undefined} className="btn btn-primary">
        {t('notify.action')}
      </button>
      <button
        onClick={dismiss}
        aria-label={t('install.dismiss')}
        className="btn btn-ghost btn-icon"
      >
        ✕
      </button>
    </div>
  );
}
