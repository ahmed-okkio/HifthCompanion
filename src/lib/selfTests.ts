import { localDate } from '@/lib/localDate';
import type { Read } from '@/lib/strength';

// shortcut: self-test results live on this device only, move to a table once people test on two devices.
const KEY = 'hifth:self-tests';
type Saved = Record<string, { date: string; rating: 'positive' | 'negative' }>;

const load = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved; } catch { return {}; } };

/** The latest result for each page, in the shape the strength rules read. */
export const selfTests = (): Read[] => Object.entries(load()).map(([page, r]) => ({ ...r, pages: [Number(page)] }));

/** False when the browser refuses storage. */
export function saveSelfTest(page: number, rating: 'positive' | 'negative') {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...load(), [page]: { date: localDate(), rating } }));
    return true;
  } catch { return false; }
}
