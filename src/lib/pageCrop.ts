import frames from './pageFrames.json';

/** What shows of a mushaf page once its side column of word meanings is cut off, as fractions of the
 *  image. Every page from 3 on has the same layout, mirrored left to right; the printed frame itself
 *  sits up to 4px differently, so scripts/extract-meanings.py measures it per page (pageFrames.json). */
export interface PageCrop {
  start: number;
  width: number;
  /** The side the column was on. */
  side: 'left' | 'right';
  /** What is left of the column between the page's edge and its frame; plain paper covers it. */
  cover: number;
  /** A recitation note printed across the frame, top and bottom: stays uncovered. */
  note?: [number, number];
}

const W = 776, H = 1053;
/** Pages with such a note. They show a little more of the side, so the note is whole. */
const NOTES: Record<number, [number, number]> = { 26: [212, 269], 64: [575, 632], 77: [160, 217], 92: [271, 328], 251: [634, 691], 268: [272, 328], 344: [830, 878] };

export function pageCrop(page: number): PageCrop | null {
  if (page < 3) return null; // the two opening pages have their own, already centred design
  const n = NOTES[page], extra = n ? 17 : 0;
  const cut = (page % 2 === 0 ? 97 : 103) - extra;
  return {
    start: (page % 2 === 0 ? cut : 0) / W,
    width: (673 + extra) / W,
    side: page % 2 === 0 ? 'left' : 'right',
    cover: (frames[page - 3] - cut) / W,
    ...(n && { note: [n[0] / H, n[1] / H] as [number, number] }),
  };
}
