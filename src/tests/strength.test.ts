import { describe, it, expect } from 'vitest';
import { isDue, pageStates, portions, reviseNext, weeklyPages } from '@/lib/strength';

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

  it('only covers memorized pages', () => {
    expect(run({ marked: [{ page: 1, count: 9 }], reads: [{ date: today, pages: [1] }] }).has(1)).toBe(false);
  });

  it('a run has the marks of all its pages and the date of the oldest', () => {
    const reads = [{ date: '2026-12-20', pages: [562, 564] }, { date: '2026-12-10', pages: [563] }];
    const marked = [562, 563, 564].map((page) => ({ page, count: 2 }));
    expect(portions(run({ memorized: [562, 563, 564], reads, marked }))).toEqual([{ start: 562, end: 564, level: 'few', marks: 6, lastRead: '2026-12-10' }]);
  });
});

describe('revise next', () => {
  it('puts the most marked pages first, then the longest waiting, at most five pages at a time', () => {
    const s = pageStates({ memorized: [1, 2, 3, 4, 5, 6, 7, 562, 582], marked: [{ page: 562, count: 8 }, { page: 582, count: 1 }],
      reads: [{ date: '2026-12-20', pages: [562, 582] }] });
    expect(reviseNext(s, today).map((p) => [p.start, p.end])).toEqual([[562, 562], [582, 582], [1, 5]]);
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
