'use client';
import { useState } from 'react';
import { TOTAL_PAGES } from '@/lib/quran';
import { useI18n } from './I18nProvider';
import styles from './ReaderNav.module.css';

/** "Page 294 / 604"; tap the number to type another page. */
export default function PageJump({ currentPage, label, onGo }: { currentPage: number; label: string; onGo: (page: number) => void }) {
  const { t, fmtNum } = useI18n();
  const [jumpInput, setJumpInput] = useState('');
  const [jumpFocused, setJumpFocused] = useState(false);
  const close = () => { setJumpFocused(false); setJumpInput(''); };

  return (
    <div className={styles.pageShell}>
      <span className={styles.pageLabel}>{t('home.page')}</span>
      {jumpFocused ? (
        <input
          type="number"
          min={1}
          max={TOTAL_PAGES}
          value={jumpInput}
          autoFocus
          aria-label={t('reader.clickToJumpPage')}
          onChange={e => setJumpInput(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Enter') { onGo(parseInt(jumpInput, 10)); close(); }
            if (e.key === 'Escape') close();
          }}
          onBlur={close}
          placeholder={String(currentPage)}
          className={styles.pageInput}
        />
      ) : (
        <span
          onClick={() => setJumpFocused(true)}
          title={t('reader.clickToJumpPage')}
          className={styles.pageCurrent}
          role="button"
          tabIndex={0}
          onKeyDown={e => { if (e.key === 'Enter') setJumpFocused(true); }}
        >
          {label}
        </span>
      )}
      <span className={styles.pageDivider}>/</span>
      <span className={styles.pageTotal}>{fmtNum(TOTAL_PAGES)}</span>
    </div>
  );
}
