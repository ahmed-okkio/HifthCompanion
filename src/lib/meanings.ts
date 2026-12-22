/** Where each word-meaning entry sits on the page image: [left, top, width, height] in image pixels.
 *  Found by script from the square before each word, so what shows is the printed text itself.
 *  shortcut: prototype, two pages; generate the rest if it is kept. */
export const MEANINGS: Record<number, [number, number, number, number][]> = {
  603: [[681, 28, 58, 57], [692, 92, 48, 79], [683, 211, 56, 68], [664, 279, 76, 56], [696, 338, 43, 43], [677, 384, 63, 89], [686, 475, 53, 70], [688, 573, 51, 67], [693, 640, 46, 67], [672, 706, 68, 66], [674, 772, 67, 62], [680, 834, 59, 69], [700, 901, 39, 40], [676, 940, 64, 78]],
  604: [[18, 89, 78, 84], [22, 175, 74, 52], [19, 239, 76, 53], [20, 294, 76, 55], [37, 349, 58, 55], [35, 404, 60, 78], [32, 486, 64, 77], [32, 569, 64, 78], [21, 664, 75, 54], [23, 721, 72, 52], [19, 776, 76, 51], [23, 832, 74, 49], [31, 885, 67, 77], [22, 968, 74, 52], [45, 1022, 52, 27]],
};
