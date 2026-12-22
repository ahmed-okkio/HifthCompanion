import { getAyahsOnPage } from '@/lib/quran';
import type { Polarity } from '@/types';

// How well each memorized page is holding, from what the app already records: daily wird
// reads, logged recitations and their ratings, and the surahs the student called weakest.

export type Strength = 'weak' | 'fading' | 'strong';
export type PageState = { strength: Strength; lastRead: string | null };
export type Read = { date: string; pages: number[]; rating?: Polarity | null };
/** Consecutive memorized pages in the same state: one thing to revise. */
export type Portion = PageState & { start: number; end: number };

/** Read within this many days counts as fresh. */
export const FRESH_DAYS = 14;
/** The longest portion suggested as one sitting. */
const PORTION_PAGES = 5;

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/**
 * Weak: the latest rating of the page was negative, or its surah is on the student's
 * weakest list and nothing has been rated well since. Otherwise strong when read lately,
 * fading when not.
 */
export function pageStates({ memorized, reads, weakest, today }: {
  memorized: number[]; reads: Read[]; weakest: number[]; today: string;
}): Map<number, PageState> {
  const last = new Map<number, string>();
  const rated = new Map<number, { date: string; rating: Polarity }>();
  for (const r of reads) {
    for (const p of r.pages) {
      if (r.date > (last.get(p) ?? '')) last.set(p, r.date);
      if (r.rating && r.date >= (rated.get(p)?.date ?? '')) rated.set(p, { date: r.date, rating: r.rating });
    }
  }
  const weakSurahs = new Set(weakest);
  return new Map(memorized.map((p) => {
    const lastRead = last.get(p) ?? null;
    const rating = rated.get(p)?.rating;
    const weak = rating === 'negative' || (rating !== 'positive' && getAyahsOnPage(p).some((a) => weakSurahs.has(a.surah)));
    const strength: Strength = weak ? 'weak' : lastRead && daysBetween(lastRead, today) <= FRESH_DAYS ? 'strong' : 'fading';
    return [p, { strength, lastRead }];
  }));
}

/** Pages in mushaf order, joined while they touch and are equally strong. A run is as old as
 *  its longest-unread page that was ever read. */
export function portions(states: Map<number, PageState>): Portion[] {
  const out: Portion[] = [];
  for (const [page, s] of [...states].sort((a, b) => a[0] - b[0])) {
    const cur = out.at(-1);
    if (cur && cur.end === page - 1 && cur.strength === s.strength) {
      cur.end = page;
      cur.lastRead = cur.lastRead && s.lastRead && s.lastRead > cur.lastRead ? cur.lastRead : s.lastRead ?? cur.lastRead;
    }
    else out.push({ start: page, end: page, ...s });
  }
  return out;
}

/** Different pages read in each of the last `n` weeks, the current seven days last. */
export function weeklyPages(reads: Read[], today: string, n = 8): number[] {
  const weeks = Array.from({ length: n }, () => new Set<number>());
  for (const r of reads) {
    const ago = Math.floor(daysBetween(r.date, today) / 7);
    if (ago >= 0 && ago < n) for (const p of r.pages) weeks[n - 1 - ago].add(p);
  }
  return weeks.map((w) => w.size);
}

/** What to revise next: weak before fading, then whatever has waited longest. */
export function reviseNext(states: Map<number, PageState>, n = 3): Portion[] {
  return portions(states)
    .filter((p) => p.strength !== 'strong')
    .sort((a, b) => Number(b.strength === 'weak') - Number(a.strength === 'weak') || (a.lastRead ?? '').localeCompare(b.lastRead ?? '') || a.start - b.start)
    .slice(0, n)
    .map((p) => ({ ...p, end: Math.min(p.end, p.start + PORTION_PAGES - 1) }));
}
