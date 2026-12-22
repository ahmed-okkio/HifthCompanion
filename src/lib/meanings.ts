import sizes from './meanings.json';

/** Word-meaning cards of a page, in the book's order: each one's place in the page's meanings image.
 *  Both files come from scripts/extract-meanings.py; do not edit them by hand. */
export function meaningCards(page: number): { y: number; w: number; h: number }[] {
  let y = 0;
  return ((sizes as unknown as Record<string, [number, number][]>)[page] ?? []).map(([w, h]) => {
    const card = { y, w, h };
    y += h;
    return card;
  });
}

export const meaningsImageUrl = (page: number) => `/quran-pages/meanings/${String(page).padStart(3, '0')}.webp`;
