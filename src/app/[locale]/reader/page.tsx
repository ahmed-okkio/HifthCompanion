'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { spreadUrl } from '@/lib/quran';
import { startPage } from '@/lib/bookmark';
import { prefersSpread } from '@/components/SpreadToggle';

export default function ReaderIndexPage() {
  const router = useRouter();
  useEffect(() => {
    let alive = true;
    void startPage().then(page => {
      // Honor the persisted double-page preference (desktop only) so the bookmarked page
      // opens directly as a spread instead of flashing single-page first.
      if (alive) router.replace(`/reader/${prefersSpread() ? spreadUrl(page) : page}`);
    });
    return () => { alive = false; };
  }, [router]);
  return null;
}
