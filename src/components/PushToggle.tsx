'use client';

import { useEffect, useState } from 'react';
import { useI18n } from '@/components/I18nProvider';
import { Icon } from '@/components/tracker/ui';
import { AMBER } from '@/components/wird/WirdCard';
import { deleteSubscription } from '@/lib/push/subscriptions';
import { iosNotInstalled, PUSH_CHANGED, pushSupported, subscribeToPush } from '@/lib/push/client';

export default function PushToggle() {
  const { t } = useI18n();
  const [supported, setSupported] = useState(false);
  const [showIosHint, setShowIosHint] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;

  useEffect(() => {
    // Wrapped in an async IIFE: the lint rule (and React) want state updates to
    // land after the effect body, not synchronously inside it.
    void (async () => {
      if (!pushSupported()) {
        setShowIosHint(iosNotInstalled());
        return;
      }
      setSupported(true);
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          setEnabled(true);
          return;
        }
        // Permission still granted but the subscription is gone: iOS drops it
        // when PWA storage is evicted, and the push service can expire one at
        // any time. Silently re-subscribe so notifications don't die quietly.
        if (Notification.permission === 'granted' && vapidKey) {
          await subscribeToPush(vapidKey!);
          setEnabled(true);
          window.dispatchEvent(new Event(PUSH_CHANGED));
        }
      } catch {
        // Best effort — a failed probe just leaves the toggle showing "enable".
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (showIosHint) {
    return (
      <span className="text-muted text-small">
        {t('push.iosHint')}
      </span>
    );
  }

  // Render nothing where push can't work or no key is configured.
  if (!supported || !vapidKey) return null;

  async function enable() {
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setError(t('push.denied'));
        window.dispatchEvent(new Event(PUSH_CHANGED));
        return;
      }
      await subscribeToPush(vapidKey!);
      setEnabled(true);
      window.dispatchEvent(new Event(PUSH_CHANGED));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await deleteSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setEnabled(false);
      window.dispatchEvent(new Event(PUSH_CHANGED));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!enabled && Notification.permission === 'denied') {
    return (
      <div className="flex flex-col gap-2 pb-3 mb-1 border-b border-subtle">
        <span className="text-sm font-medium text-primary">{t('push.label')}</span>
        <span role="status" className={`px-3 py-2 rounded-sm text-caption font-medium flex items-start gap-2 ${AMBER}`}>
          <Icon name="alert" size={16} />
          <span>{t('push.blockedHelp')}</span>
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 pb-3 mb-1 border-b border-subtle">
      <span className="text-sm font-medium text-primary">{t('push.label')}</span>
      <button
        onClick={enabled ? disable : enable}
        disabled={busy} data-busy={busy || undefined}
        className="btn btn-outline btn-lg self-start"
      >
        {enabled ? t('push.disable') : t('push.enable')}
      </button>
      {error && (
        <span className="text-danger text-caption">{error}</span>
      )}
    </div>
  );
}
