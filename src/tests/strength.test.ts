import { describe, it, expect } from 'vitest';
import { pageStates, portions, reviseNext, weeklyPages } from '@/lib/strength';

const today = '2026-12-21';
const run = (o: Partial<Parameters<typeof pageStates>[0]>) => pageStates({ memorized: [562, 563, 564, 582], reads: [], weakest: [], today, ...o });

describe('page strength', () => {
  it('is strong within 14 days of a read, fading after that or when never read', () => {
    const s = run({ reads: [{ date: '2026-12-07', pages: [562] }, { date: '2026-12-06', pages: [563] }] });
    expect([562, 563, 564].map((p) => s.get(p)!.strength)).toEqual(['strong', 'fading', 'fading']);
  });

  it('follows the latest rating, and a later unrated read does not clear it', () => {
    const bad = { date: '2026-12-10', pages: [562], rating: 'negative' as const };
    expect(run({ reads: [bad, { date: '2026-12-20', pages: [562] }] }).get(562)!.strength).toBe('weak');
    expect(run({ reads: [{ date: '2026-12-12', pages: [562], rating: 'positive' }, bad] }).get(562)!.strength).toBe('strong');
  });

  it('treats a declared weakest surah as weak until it is rated well', () => {
    expect(run({ weakest: [67], reads: [{ date: today, pages: [562, 582] }] }).get(562)!.strength).toBe('weak');
    expect(run({ weakest: [67], reads: [{ date: today, pages: [562], rating: 'positive' }] }).get(562)!.strength).toBe('strong');
  });

  it('only covers memorized pages', () => {
    expect(run({ reads: [{ date: today, pages: [1, 562] }] }).has(1)).toBe(false);
  });

  it('dates a run by its oldest page', () => {
    const reads = [{ date: '2026-12-20', pages: [562, 564] }, { date: '2026-12-10', pages: [563] }];
    expect(portions(run({ memorized: [562, 563, 564], reads }))).toEqual([{ start: 562, end: 564, strength: 'strong', lastRead: '2026-12-10' }]);
  });

  it('suggests weak pages first, then the longest waiting, in sittings of at most five pages', () => {
    const s = pageStates({ memorized: [1, 2, 3, 4, 5, 6, 7, 562, 582], weakest: [67], today,
      reads: [{ date: '2026-11-01', pages: [582] }, { date: today, pages: [562] }] });
    expect(reviseNext(s).map((p) => [p.start, p.end])).toEqual([[562, 562], [1, 5], [582, 582]]);
    expect(portions(s).map((p) => [p.start, p.end])).toEqual([[1, 7], [562, 562], [582, 582]]);
  });
});

it('counts different pages per week, the current one last', () => {
  const reads = [{ date: '2026-12-20', pages: [1, 2] }, { date: '2026-12-18', pages: [2, 3] }, { date: '2026-12-10', pages: [9] }, { date: '2026-01-01', pages: [5] }];
  expect(weeklyPages(reads, '2026-12-20', 3)).toEqual([0, 1, 3]);
});
