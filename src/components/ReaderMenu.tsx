'use client';
import { useSearchParams } from 'next/navigation';
import { useI18n } from './I18nProvider';
import { mountedSheets, openSheet } from './MobileSheet';
import { pageCrop } from '@/lib/pageCrop';
import { OPEN_MEANINGS } from './MeaningsPanel';
import { useRecall } from './Recall';
import { RowMenu } from './wird/ManageList';

const itemCls = 'menu-item w-full whitespace-nowrap';

type Props = { page: number; onFullScreen: () => void; onOpenMarked?: () => void };

/** Its own component, so the sheets on this page are looked up when the menu opens. */
function Items({ page, onFullScreen, onOpenMarked }: Props) {
  const { t } = useI18n();
  const recall = useRecall();
  const place = useSearchParams().get('place');
  return (
    <>
      {place === 'menu' && pageCrop(page) && <button type="button" role="menuitem" className={itemCls} onClick={() => window.dispatchEvent(new Event(OPEN_MEANINGS))}>{t('reader.meanings')}</button>}
      {onOpenMarked && <button type="button" role="menuitem" className={itemCls} onClick={onOpenMarked}>{t('reader.marked')}</button>}
      {mountedSheets.has('notes-card') && <button type="button" role="menuitem" className={itemCls} onClick={() => openSheet('notes-card')}>{t('notes.title')}</button>}
      {mountedSheets.has('share-card') && <button type="button" role="menuitem" data-testid="share-card-button" className={itemCls} onClick={() => openSheet('share-card')}>{t('share.shareButton')}</button>}
      {/* Nothing to test on the two opening pages, nor in a shared mushaf (no recall there). */}
      {recall && page > 2 && <button type="button" role="menuitem" className={itemCls} onClick={() => recall.start()}>{t('recall.title')}</button>}
      <button type="button" role="menuitem" className={itemCls} onClick={onFullScreen}>{t('reader.fullScreen')}</button>
    </>
  );
}

/** Phone reader, top bar: what you do with the page besides marking it. */
export default function ReaderMenu(props: Props) {
  const { t } = useI18n();
  const recall = useRecall();
  const reviewing = useSearchParams().get('task') === 'review';
  if (recall?.on || reviewing) return null;
  return (
    <div data-reading-only className="lg:hidden">
      <RowMenu start label={t('annot.moreActions')}><Items {...props} /></RowMenu>
    </div>
  );
}
