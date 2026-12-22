/** Where a mushaf page's side column is, as fractions of the image width. */
export interface PageCrop {
  /** The part shown as the page: its frame, with the same paper margin on both sides. */
  start: number;
  width: number;
  /** The column of word meanings. */
  side: 'left' | 'right';
  sideStart: number;
  sideWidth: number;
}

const W = 776;

/** shortcut: prototype on the last two pages only; widen to page 3 onwards if it is kept. */
export function pageCrop(page: number): PageCrop | null {
  if (page < 603) return null;
  return page % 2 === 0
    ? { start: 97 / W, width: 673 / W, side: 'left', sideStart: 0, sideWidth: 108 / W }
    : { start: 0, width: 673 / W, side: 'right', sideStart: 662 / W, sideWidth: 114 / W };
}
