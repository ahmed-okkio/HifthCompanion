import { describe, it, expect } from 'vitest';
import { duePages, isDue, pageStates, portions, reviseNext, weeklyPages } from '@/lib/strength';

const today = '2026-12-21';
const run = (o: Partial<Parameters<typeof pageStates>[0]>) => pageStates({ memorized: [562, 563, 564, 582], reads: [], marked: [], ...o });

describe('page state', () => {
  it('takes its level from the marks on the page alone', () => {
    const s = run({ marked: [{ page: 562, count: 5 }, { page: 563, count: 6 }], reads: [{ date: today, pages: [562, 563] }] });
    expect([562, 563, 564].map((p) => s.get(p)!.level)).toEqual(['few', 'many', 'clear']);
  });

  it('is due once 14 days pass without a read, or when never read', () => {
    const s = run({ reads: [{ date: '2026-12-07', pages: [562] }, { date: '2026-12-06', pages: [563] }] });
    expect([562, 563, 564].map((p) => isDue(s.get(p)!, today))).toEqual([false, true, true]);
  });

  it('lists the pages past due, longest unread first', () => {
    const s = run({ reads: [{ date: '2026-12-01', pages: [562] }, { date: '2026-11-01', pages: [563] }, { date: today, pages: [582] }] });
    expect(duePages(s, today)).toEqual([564, 563, 562]);
  });

  it('only covers memorized pages', () => {
    expect(run({ marked: [{ page: 1, count: 9 }], reads: [{ date: today, pages: [1] }] }).has(1)).toBe(false);
  });

  it('joins only unmarked pages, dated by the oldest; a marked page keeps its own count', () => {
    const reads = [{ date: '2026-12-20', pages: [562, 564] }, { date: '2026-12-10', pages: [563] }];
    const marked = [{ page: 564, count: 2 }, { page: 565, count: 2 }];
    expect(portions(run({ memorized: [562, 563, 564, 565], reads, marked }))).toEqual([
      { start: 562, end: 563, level: 'clear', marks: 0, lastRead: '2026-12-10' },
      { start: 564, end: 564, level: 'few', marks: 2, lastRead: '2026-12-20' },
      { start: 565, end: 565, level: 'few', marks: 2, lastRead: null },
    ]);
  });
});

describe('revise next', () => {
  it('puts the most marked pages first, then the longest waiting, at most three pages at a time', () => {
    const s = pageStates({ memorized: [1, 2, 3, 4, 5, 6, 7, 562, 582], marked: [{ page: 562, count: 8 }, { page: 582, count: 1 }],
      reads: [{ date: '2026-12-20', pages: [562, 582] }] });
    expect(reviseNext(s, today).map((p) => [p.start, p.end])).toEqual([[562, 562], [582, 582], [1, 3]]);
  });

  it('ranks by the count itself, not by how long the page has waited', () => {
    const s = run({ marked: [{ page: 562, count: 6 }, { page: 582, count: 12 }], reads: [{ date: '2026-12-20', pages: [582, 563, 564] }] });
    expect(reviseNext(s, today).map((p) => p.marks)).toEqual([12, 6]);
  });

  it('leaves out pages read today, and pages read lately without marks', () => {
    const s = run({ marked: [{ page: 562, count: 8 }], reads: [{ date: today, pages: [562] }, { date: '2026-12-15', pages: [563, 564] }] });
    expect(reviseNext(s, today).map((p) => p.start)).toEqual([582]);
  });
});

it('counts different pages per week, the current one last', () => {
  const reads = [{ date: '2026-12-20', pages: [1, 2] }, { date: '2026-12-18', pages: [2, 3] }, { date: '2026-12-10', pages: [9] }, { date: '2026-01-01', pages: [5] }];
  expect(weeklyPages(reads, '2026-12-20', 3)).toEqual([0, 1, 3]);
});
