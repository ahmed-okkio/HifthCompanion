'use client';
import { ReviewBack } from './tracker/ReaderReview';
import { getJuzForPage, getSurahForPage, getSurahName, spreadOf } from '@/lib/quran';
import { useGoToPage } from '@/hooks/useGoToPage';
import { BookmarkButton } from './Bookmark';
import PageJump from './PageJump';
import ProfileMenu from './ProfileMenu';
import Brand from './Brand';
import ReaderWird from './wird/ReaderWird';
import Link from 'next/link';
import styles from './ReaderNav.module.css';
import { useI18n } from './I18nProvider';
import { useHideOnScrollDown } from '@/hooks/useHideOnScrollDown';
import ReaderMenu from './ReaderMenu';

export default function ReaderNav({
  currentPage,
  onOpenSurah,
  onOpenNav,
  account,
  sharePageBasePath,
  isSpread = false,
  onFullScreen,
  onOpenMarked,
}: {
  currentPage: number;
  onOpenSurah?: () => void;
  onOpenNav?: () => void;
  /** Signed-in user's chrome summary, or null when logged out. */
  account?: { name: string; email: string } | null;
  /** When set (e.g. `/share/{setId}`), page prev/next/jump links are built as
      `${base}/${n}` instead of `/reader/${n}` — used by the collaborator share view. */
  sharePageBasePath?: string;
  /** M6: when true, prev/next step by 2 and jumps snap to spread URL (D1-D4). */
  isSpread?: boolean;
  /** Phone: leave only the page on screen. */
  onFullScreen?: () => void;
  /** Phone: the list of pages with annotations. */
  onOpenMarked?: () => void;
}) {
  const { goToPage } = useGoToPage({ basePath: sharePageBasePath, isSpread });
  const { t, fmtNum, locale } = useI18n();
  const hidden = useHideOnScrollDown();

  // Spread label follows reading direction: RTL (ar) shows high-low so the page
  // on the right reads first. LTR keeps low-high. URL (spreadUrl) is always low-high.
  const spreadLabel = (page: number) => {
    const [low, high] = spreadOf(page);
    const [a, b] = locale === 'ar' ? [high, low] : [low, high];
    return `${fmtNum(a)}-${fmtNum(b)}`;
  };
  const surah = getSurahName(getSurahForPage(currentPage), locale);
  const juz = t('reader.juz', { n: getJuzForPage(currentPage) });

  return (
    <nav
      data-chrome="top"
      className={`${styles.navbar}${hidden ? ` ${styles.navbarHidden}` : ''}`}
    >
      <div className={styles.inner}>

        <div className={styles.left}>
          <ReviewBack className="btn btn-ghost btn-icon -ms-1.5 lg:hidden" />
          {onFullScreen && <ReaderMenu page={currentPage} onFullScreen={onFullScreen} onOpenMarked={onOpenMarked} />}
          {onOpenNav && (
            <button
              type="button"
              onClick={onOpenNav}
              aria-label={t('nav.openNavigation')}
              className="btn btn-ghost btn-icon -ms-1.5 me-0.5 lg:hidden"
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>
          )}
          {/* When the mobile drawer is wired (onOpenNav), the brand lives there;
              show it in the bar only ≥lg. Share view has no drawer → keep it. */}
          <span className="hidden lg:flex min-w-0"><Brand /></span>

        </div>

        <div className={styles.navigator}>
          {onOpenSurah && (
            <button
              type="button"
              onClick={onOpenSurah}
              title={t('share.openSurahList')}
              aria-haspopup="dialog"
              aria-label={`${t('share.openSurahList')}: ${surah}, ${t('reader.pageNum', { n: currentPage })}, ${juz}`}
              className={styles.surahCapsule}
            >
              <span className="flex flex-col items-start min-w-0 leading-tight">
                <span className="truncate max-w-full text-small font-bold text-primary">{surah}</span>
                <span className="text-meta text-secondary whitespace-nowrap">{t('reader.pageNum', { n: currentPage })}{locale === 'ar' ? '، ' : ' · '}{juz}</span>
              </span>
              <svg width="16" height="16" className="shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M6 9l6 6 6-6" />
              </svg>
            </button>
          )}
          <span className="hidden lg:contents">
            <span data-testid="reader-surah" className="text-body font-semibold text-primary whitespace-nowrap me-3">{[...new Set((isSpread ? spreadOf(currentPage) : [currentPage]).map((p) => getSurahName(getSurahForPage(p), locale)))].join(' – ')}</span>
            <PageJump
              currentPage={currentPage}
              label={isSpread ? spreadLabel(currentPage) : fmtNum(currentPage)}
              onGo={page => { void goToPage(page); }}
            />
          </span>
          <span className="lg:-me-2.5">
            <BookmarkButton pages={isSpread ? spreadOf(currentPage) : [currentPage]} basePath={sharePageBasePath} />
          </span>
        </div>

        <div className={styles.actions}>
          {!sharePageBasePath && account && <ReaderWird />}
          {account ? (
            <ProfileMenu name={account.name} email={account.email} />
          ) : (
            <Link
              href="/login"
              className={styles.loginButton}
            >
              {t('share.logIn')}
            </Link>
          )}
        </div>

      </div>
    </nav>
  );
}
