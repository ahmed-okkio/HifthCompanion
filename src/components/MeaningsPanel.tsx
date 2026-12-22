'use client';
import { meaningCards, meaningsImageUrl } from '@/lib/meanings';
import type { PageCrop } from '@/lib/pageCrop';
import { useI18n } from './I18nProvider';
import { CloseButton, Sheet } from './MobileSurahDrawer';

const SCALE = 1.4;

/** Each entry is its own piece of the page picture, in the book's order (right to left). */
function Words({ page }: { page: number }) {
  const { t } = useI18n();
  const cards = meaningCards(page);
  const sheetWidth = Math.max(...cards.map((c) => c.w));
  return (
    <ul aria-label={t('reader.meanings')} dir="rtl" className="m-0 grid list-none grid-cols-2 gap-2 px-4 pt-1 pb-8 lg:grid-cols-1 lg:px-3 lg:pb-3">
      {cards.map(({ y, w, h }) => (
        <li key={y} className="flex items-center justify-center rounded-md border border-subtle p-2.5">
          <span
            aria-hidden
            className="block shrink-0 bg-no-repeat"
            // eslint-disable-next-line shadcn/no-inline-styles -- crop of the page image
            style={{ width: w * SCALE, height: h * SCALE, backgroundImage: `url(${meaningsImageUrl(page)})`, backgroundSize: `${sheetWidth * SCALE}px auto`, backgroundPosition: `0 ${-y * SCALE}px` }}
          />
        </li>
      ))}
    </ul>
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

/** In the row, one each side of the pen, so the pen stays in the middle. */
export function RowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-haspopup="dialog" className="btn flex-1 bg-surface-main px-0 text-small font-semibold text-secondary shadow-e1">{label}</button>
  );
}
