'use client';
import { getSurahName } from '@/lib/quran';
import { MEANINGS } from '@/lib/meanings';
import type { PageCrop } from '@/lib/pageCrop';
import { useI18n } from './I18nProvider';
import { CloseButton, Sheet } from './MobileSurahDrawer';

function Words({ page }: { page: number }) {
  const { locale } = useI18n();
  return (
    <div className="flex flex-col gap-5 px-5 pt-2 pb-8 lg:px-4 lg:pb-4">
      {(MEANINGS[page] ?? []).map(([surah, words]) => (
        <section key={surah}>
          <h3 className="m-0 text-small font-bold text-green-600">{getSurahName(surah, locale)}</h3>
          <dl lang="ar" dir="rtl" className="m-0 divide-y divide-subtle">
            {words.map(([word, meaning]) => (
              <div key={word} className="grid grid-cols-[2fr_3fr] items-baseline gap-x-4 py-3 lg:grid-cols-1 lg:py-2">
                <dt className="text-heading-m font-bold text-primary lg:text-body">{word}</dt>
                <dd className="m-0 text-body text-secondary lg:text-small">{meaning}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}

function Head({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <div className="relative mx-3 my-2 flex h-11 shrink-0 items-center justify-center lg:my-1 lg:justify-start lg:ps-1">
      <h2 className="m-0 text-heading-m font-bold text-primary lg:text-body">{t('reader.meanings')}</h2>
      <CloseButton label={t('common.close')} onClick={onClose} />
    </div>
  );
}

type Props = { page: number; open: boolean; onOpenChange: (open: boolean) => void };

/** Desktop: opens against the side of the page the column was cut from. */
export default function MeaningsPanel({ page, side, open, onOpenChange }: Props & { side: PageCrop['side'] }) {
  const { t } = useI18n();
  return (
    <div className={`absolute top-0 z-5 hidden max-h-full flex-col lg:flex ${side === 'left' ? 'right-full pr-3' : 'left-full pl-3'}`}>
      {open ? (
        <div className="flex min-h-0 w-56 flex-col overflow-hidden rounded-lg border border-subtle bg-surface-main shadow-e2">
          <Head onClose={() => onOpenChange(false)} />
          <div key={page} className="thin-scroll min-h-0 overflow-y-auto"><Words page={page} /></div>
        </div>
      ) : (
        <button type="button" onClick={() => onOpenChange(true)} className="btn bg-surface-main text-secondary shadow-e1 whitespace-nowrap">
          {t('reader.meanings')}
        </button>
      )}
    </div>
  );
}

/** Phone: a sheet that leaves the top of the page in view above it. */
export function MeaningsSheet({ page, open, onOpenChange }: Props) {
  const { t } = useI18n();
  return (
    <div className="lg:hidden">
      <Sheet open={open} onClose={() => onOpenChange(false)} label={t('reader.meanings')} testid="meanings-sheet" height="h-[60vh]">
        <Head onClose={() => onOpenChange(false)} />
        {open && <div key={page} className="thin-scroll flex-1 overflow-y-auto"><Words page={page} /></div>}
      </Sheet>
    </div>
  );
}

export function MeaningsButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button type="button" onClick={onClick} aria-haspopup="dialog" className="page-arrows btn btn-ghost mx-auto gap-1 text-small font-semibold text-green-600 lg:hidden">
      {t('reader.meanings')}
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 15l6-6 6 6" /></svg>
    </button>
  );
}
