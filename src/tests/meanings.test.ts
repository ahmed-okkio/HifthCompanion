import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { meaningCards, meaningsImageUrl } from '@/lib/meanings';
import { pageCrop } from '@/lib/pageCrop';

/** Width and height from the header of a lossless WebP. */
function size(file: string): [number, number] {
  const b = readFileSync(file);
  expect(b.toString('latin1', 12, 16)).toBe('VP8L');
  const bits = b.readUInt32LE(21);
  return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
}

describe('word meanings', () => {
  it('every page from 3 on has cards that fill its image exactly', () => {
    for (let page = 3; page <= 604; page++) {
      const cards = meaningCards(page);
      expect(cards.length, `page ${page}`).toBeGreaterThan(0);
      const last = cards.at(-1)!;
      expect(size(`public${meaningsImageUrl(page)}`), `page ${page}`).toEqual([Math.max(...cards.map((c) => c.w)), last.y + last.h]);
    }
  });

  it('the opening pages keep their own design', () => {
    expect([1, 2].map(pageCrop)).toEqual([null, null]);
    expect(meaningCards(1)).toEqual([]);
    expect(pageCrop(3)).toMatchObject({ start: 0, side: 'right' });
    expect(pageCrop(604)!.side).toBe('left');
  });

  it('shows more of the side where a recitation note crosses the frame', () => {
    expect(pageCrop(26)!.width).toBeGreaterThan(pageCrop(28)!.width);
    expect(pageCrop(26)!.start).toBeLessThan(pageCrop(28)!.start);
  });
});
