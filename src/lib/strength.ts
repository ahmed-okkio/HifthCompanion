import { badgeLevel, type MarkedPage } from '@/lib/markedPages';

// How much trouble each memorized page gives, from what the app already records: the marks
// drawn on it while reciting, and when it was last read.

export type Level = 'clear' | 'few' | 'many';
export type PageState = { level: Level; marks: number; lastRead: string | null };
export type Read = { date: string; pages: number[] };
/** One marked page, or a run of unmarked ones: one thing to revise. */
export type Portion = PageState & { start: number; end: number };

/** A page not read within this many days is due. */
export const FRESH_DAYS = 14;
/** The longest unmarked run suggested at once. */
const PORTION_PAGES = 3;

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
/** "Many" starts where the Annotations list turns a page's count red. */
const levelOf = (marks: number): Level => (marks === 0 ? 'clear' : badgeLevel(marks) === 'red' ? 'many' : 'few');

export function pageStates({ memorized, reads, marked }: { memorized: number[]; reads: Read[]; marked: MarkedPage[] }): Map<number, PageState> {
  const last = new Map<number, string>();
  for (const r of reads) for (const p of r.pages) if (r.date > (last.get(p) ?? '')) last.set(p, r.date);
  const marks = new Map(marked.map((m) => [m.page, m.count]));
  return new Map(memorized.map((p) => {
    const n = marks.get(p) ?? 0;
    return [p, { level: levelOf(n), marks: n, lastRead: last.get(p) ?? null }];
  }));
}

export const isDue = (s: PageState, today: string) => !s.lastRead || daysBetween(s.lastRead, today) > FRESH_DAYS;

/** The pages past due, longest unread first. */
export const duePages = (states: Map<number, PageState>, today: string): number[] =>
  [...states].filter(([, s]) => isDue(s, today)).sort((a, b) => (a[1].lastRead ?? '').localeCompare(b[1].lastRead ?? '') || a[0] - b[0]).map(([p]) => p);

/** Pages in mushaf order. A marked page stands alone, so its count is its own; unmarked ones
 *  join while they touch, at most `max` long, as old as the longest-unread page ever read. */
export function portions(states: Map<number, PageState>, max = Infinity): Portion[] {
  const out: Portion[] = [];
  for (const [page, s] of [...states].sort((a, b) => a[0] - b[0])) {
    const cur = out.at(-1);
    if (cur && cur.end === page - 1 && cur.marks + s.marks === 0 && page - cur.start < max) {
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

/** What to revise next: the most marked pages, then due ones without marks, longest waiting first.
 *  A page read today is done for today, however marked it is. */
export function reviseNext(states: Map<number, PageState>, today: string, n = 3): Portion[] {
  const open = new Map([...states].filter(([, s]) => s.lastRead !== today && (s.marks > 0 || isDue(s, today))));
  return portions(open, PORTION_PAGES)
    .sort((a, b) => b.marks - a.marks || (a.lastRead ?? '').localeCompare(b.lastRead ?? '') || a.start - b.start)
    .slice(0, n);
}
