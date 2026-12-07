import { describe, it, expect } from 'vitest';
import { surahPages, cyclePages } from '@/lib/wirdRead';
import type { Wird } from '@/types';

describe('surahs-scope wird pages', () => {
  it('lists each chosen surah\'s pages once, in mushaf order', () => {
    expect(surahPages([1])).toEqual([1]);
    // An-Nas, Al-Falaq and Al-Ikhlas share page 604.
    expect(surahPages([114, 112, 113])).toEqual([604]);
    expect(surahPages([67, 114])).toEqual([562, 563, 564, 604]);
  });

  it('a pass skips the pages between surahs and respects a midway start', () => {
    const w = { scope_source: 'surahs', surahs: [67, 114], cycle_page_start: 563, cycle_page_end: 604 } as Wird;
    expect(cyclePages(w, null)).toEqual([563, 564, 604]);
  });
});
