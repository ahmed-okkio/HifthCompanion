'use client';

// Page chrome for /settings. Client-side because every string is translated.
// Reuses the tracker's SectionTitle vocabulary so Settings reads as
// part of the same app rather than a one-off screen.

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useI18n } from '@/components/I18nProvider';
import { Icon, SectionTitle } from '@/components/tracker/ui';
import type { MessageKey } from '@/lib/i18n/dictionaries';

export default function SettingsHeader() {
  const { t } = useI18n();
  // The phone app bar already says "Settings".
  return (
    <div className="hidden lg:flex items-center gap-1">
      <Link href="/wird" aria-label={t('wird.back')} className="btn btn-ghost btn-icon -ms-3"><span className="inline-flex rtl:-scale-x-100"><Icon name="back" size={22} /></span></Link>
      <h1 className="m-0 text-heading-m font-bold text-primary">{t('common.settings')}</h1>
    </div>
  );
}

/** An uppercase section label above a card. */
export function SettingsSection({ labelKey, children }: { labelKey: MessageKey; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle>{t(labelKey)}</SectionTitle>
      <div className="card p-4">
        {children}
      </div>
    </section>
  );
}
