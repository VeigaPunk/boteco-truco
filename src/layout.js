// Stage geometry, in logical pixels of the fixed 960x540 stage. Read by the canvas (src/render.js) and the DOM.
export const STAGE = { w: 960, h: 540 };
export const TABLE = { x: 178, y: 78, w: 604, h: 300, r: 58 };
export const FELT = { x: 206, y: 102, w: 548, h: 252, r: 40 };
export const CENTER = { x: 480, y: 226 };
export const CARD = { w: 74, h: 106 };          // the drawing's own size; everything else is a scale of it
export const HAND = { y: 396, scale: 1.3, gap: 14, lift: 14 };   // lift: how far the chosen card rises (it stays clear of the hint)
export const TABLE_SCALE = 0.86;
export const VIRA = { x: 262, y: 168 };
export const STAKE = { x: 700, y: 166 };

// Places round the table by how far a seat is from yours in playing order. Play runs to the right, as at a real
// truco table: the next player sits on your right, your partner across.
// (x, y) is the name plate's centre, (cx, cy) where that seat's card lands, (bx, by) its fan of card backs.
const SPOTS = {
  0: { x: 120, y: 398, cx: 480, cy: 290, bx: 480, by: 400, self: true, side: 'bottom' },
  1: { x: 870, y: 226, cx: 572, cy: 226, bx: 800, by: 226, side: 'right' },
  2: { x: 480, y: 36, cx: 480, cy: 162, bx: 480, by: 96, side: 'top' },
  3: { x: 90, y: 226, cx: 388, cy: 226, bx: 160, by: 226, side: 'left' },
};
export function seatSpots(count, self) {
  const you = self >= 0 ? self : 0;
  return Array.from({ length: count }, (_, i) => {
    const k = (i - you + count) % count;
    return SPOTS[count === 2 && k === 1 ? 2 : k];
  });
}
// Left edges of n hand cards, centred.
export function handXs(n) {
  const w = CARD.w * HAND.scale, step = w + HAND.gap;
  const start = 480 - (step * n - HAND.gap) / 2;
  return Array.from({ length: n }, (_, i) => start + i * step);
}
