// The 40-card truco deck, drawn here as SVG: ivory cards with thick ink outlines. Courts carry a painted emblem
// instead of a portrait: the queen a rose, the jack a straw hat, the king a crown.
import { RANKS, rankOf, suitOf } from '../logic.js';

const INK = '#1d1512', RED = '#c5352b', GOLD = '#f0b429', IVORY = '#fbf3dd';
// ouros, espadas, copas, paus, each in a 16-unit box.
const SUIT = [
  'M8 .8 13.4 8 8 15.2 2.6 8z',
  'M8 1c4.2 3.7 6.6 5.9 6.6 8.5a3.1 3.1 0 0 1-5.5 2L10.6 15H5.4l1.5-3.5a3.1 3.1 0 0 1-5.5-2C1.4 6.9 3.8 4.7 8 1z',
  'M8 14.8C2.8 10.6 1 8 1 5.2 1 2.9 2.7 1.4 4.6 1.4 6.1 1.4 7.3 2.3 8 3.6 8.7 2.3 9.9 1.4 11.4 1.4 13.3 1.4 15 2.9 15 5.2 15 8 13.2 10.6 8 14.8z',
  'M8 1.2a3.3 3.3 0 0 1 3 4.7 3.3 3.3 0 1 1-1.9 6L10.6 15H5.4l1.5-3.1a3.3 3.3 0 1 1-1.9-6A3.3 3.3 0 0 1 8 1.2z',
];
export const suitColor = s => (s === 0 || s === 2 ? RED : INK);
const suit = (s, x, y, size, fill) => `<path transform="translate(${x} ${y}) scale(${size / 16})" d="${SUIT[s]}" fill="${fill || suitColor(s)}"/>`;
const st = `stroke="${INK}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"`;
const EMBLEM = {
  // Dama: a rose.
  4: `<circle cx="37" cy="40" r="11" fill="${RED}" ${st}/><path d="M31 40q6-9 12 0-6 7-12 0z" fill="#e8695c" ${st}/><path d="M37 51v9M37 56q-8 0-9-7 8 0 9 7zM37 58q8 0 9-7-8 0-9 7z" fill="#3fa35a" ${st}/>`,
  // Valete: a straw hat with a red band.
  5: `<path d="M17 50q20 9 40 0l-2-5q-18 6-36 0z" fill="#ecd9a4" ${st}/><path d="M25 46q-1-17 12-17t12 17q-12 4-24 0z" fill="#ecd9a4" ${st}/><path d="M25.2 43q12 4 23.600 0l.2 3.500q-12 4-24 0z" fill="${RED}" ${st}/>`,
  // Rei: a crown.
  6: `<path d="M20 52 16 31l11 8 10-13 10 13 11-8-4 21z" fill="${GOLD}" ${st}/><path d="M20 52h34v6H20z" fill="${RED}" ${st}/><circle cx="37" cy="41" r="2.8" fill="${RED}" ${st}/>`,
};
const cache = new Map();
// The card's drawing, 74 x 106. -1 is a back.
export function cardSVG(card) {
  let svg = cache.get(card);
  if (svg) return svg;
  const frame = `<rect x="1.5" y="1.5" width="71" height="103" rx="8" fill="#d6c59c" stroke="${INK}" stroke-width="3"/>`;
  if (card < 0) {
    let lattice = '';
    for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) lattice += `<path d="M${14 + x * 15.4} ${13 + y * 20}l6 8-6 8-6-8z" fill="none" stroke="${GOLD}" stroke-width="1.6" opacity=".75"/>`;
    svg = `<svg viewBox="0 0 74 106" aria-hidden="true" focusable="false">${frame}<rect x="5" y="5" width="64" height="96" rx="5" fill="#8e2c25"/>${lattice}`
      + `<circle cx="37" cy="53" r="13" fill="${IVORY}" stroke="${INK}" stroke-width="2.2"/>${suit(3, 29, 45, 16)}</svg>`;
  } else {
    const r = rankOf(card), s = suitOf(card), label = RANKS[r], col = suitColor(s);
    const index = `<text x="15.5" y="27" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="700" font-size="29" fill="${col}">${label}</text>${suit(s, 7.500, 31, 16)}`;
    const mid = EMBLEM[r] ? `<g transform="translate(0 6)">${EMBLEM[r]}</g>${suit(s, 29, 70, 16)}` : r === 7 ? suit(s, 17, 35, 40) : suit(s, 22, 42, 30);
    svg = `<svg viewBox="0 0 74 106" aria-hidden="true" focusable="false">${frame}<path d="M11 3h50q8 0 8 8v82q0 7-8 7H11q-8 0-8-8V11q0-8 8-8z" fill="${IVORY}"/>`
      + `${mid}${index}<g transform="rotate(180 37 53)">${index}</g></svg>`;
  }
  cache.set(card, svg);
  return svg;
}
export function cardEl(card, tag = 'div') {
  const el = document.createElement(tag);
  el.className = 'card' + (card < 0 ? ' back' : ''); el.dataset.card = card; el.innerHTML = cardSVG(card);
  return el;
}
// A suit on its own, for labels.
export const suitSVG = (s, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true"><path d="${SUIT[s]}" fill="${suitColor(s) === RED ? '#e8695c' : 'currentColor'}"/></svg>`;
