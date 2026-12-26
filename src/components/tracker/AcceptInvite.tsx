'use client';

import { acceptMembership } from '@/lib/tracker/actions';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/components/I18nProvider';
import { ActionButton, PageHeader } from './ui';

/**
 * Consent gate (D12/D13, C3/C4): shown in front of a student's *pending*
 * membership. Naming the teacher + stating the default-mushaf visibility is the
 * explicit consent; accepting flips the row to 'active'. This is UX only — the
 * real gate is RLS (self-only accept trigger + pending-excluded teacher reads).
 */
export default function AcceptInvite({
  membershipId,
  circleName,
  teacherName,
}: {
  membershipId: string;
  circleName: string;
  teacherName: string;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleAccept() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await acceptMembership(membershipId);
      // pending→active: the action invalidates qk.tracker, so the circle query refetches
      // and the page swaps to the student view (this component unmounts).
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('accept.title')} subtitle={circleName} />

      {error && (
        <div
          className="card py-3 px-4 text-danger bg-danger-muted border-danger-muted text-small"
          role="alert"
        >
          {error}
        </div>
      )}

      <div className="card flex flex-col gap-5 py-5 px-4">
        <p className="text-sm text-secondary leading-relaxed">
          {t('accept.body', { teacher: teacherName })}
        </p>
        <div className="flex gap-2 flex-wrap">
          <ActionButton
            onClick={handleAccept}
            disabled={busy}
            className="btn btn-primary btn-lg"
          >
            {t('accept.accept')}
          </ActionButton>
          <button
            onClick={() => router.push('/tracker')}
            disabled={busy} data-busy={busy || undefined}
            className="btn btn-outline btn-lg"
          >
            {t('accept.decline')}
          </button>
        </div>
      </div>
    </div>
  );
}
