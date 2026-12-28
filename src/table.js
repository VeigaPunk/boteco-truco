// What lies on and round the table, as DOM reconciled against each view: name plates with their speech bubbles, the
// cards played to the trick, your hand, the vira and the chalkboard. Names are player-chosen text: only text nodes.
import { cardEl } from './cards.js';
import { RANKS, rankOf, suitOf, teamOf } from '../logic.js';
import { CARD, HAND, TABLE_SCALE, handXs, seatSpots } from './layout.js';
import { t } from './i18n.js';

const EASE = 'cubic-bezier(.2,.8,.3,1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function make(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const put = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
export const isManilha = (card, view) => card >= 0 && rankOf(card) === view.manilha;
export const cardName = (c, view) => (c < 0 ? t('card.back') : t(view && isManilha(c, view) ? 'card.manilha' : 'card', { r: RANKS[rankOf(c)], s: t('suit.' + suitOf(c)) }));
// Your side is "us" whatever its index; someone watching sees pair 1 as "us".
export const sideOf = (seat, view) => (teamOf(seat) === teamOf(Math.max(0, view.you)) ? 'us' : 'them');

export class Plates {
  constructor(root) { this.root = root; this.els = []; this.key = ''; this.timers = []; }
  build(view) {
    const key = JSON.stringify([view.seats.map(s => [s.id, s.name]), view.you]);
    if (key === this.key) return;
    this.key = key; this.root.textContent = '';
    const spots = seatSpots(view.seats.length, view.you);
    this.els = view.seats.map((s, i) => {
      const el = make('div', `plate ${spots[i].side} ${sideOf(i, view)}` + (spots[i].self ? ' self' : ''));
      const backs = make('div', 'backs');
      for (let k = 0; k < 3; k++) backs.append(make('i'));
      el.append(make('div', 'bubble'), make('div', 'nm', i === view.you && s.name === 'You' ? t('you') : s.name), make('div', 'tp'), backs, make('span', 'pe', t('dealer')));
      el.style.left = spots[i].x + 'px'; el.style.top = spots[i].y + 'px';
      this.root.append(el);
      return el;
    });
    this.timers = this.els.map(() => 0);
  }
  update(view) {
    this.build(view);
    const live = view.phase === 'playing' || view.phase === 'bet' || view.phase === 'eleven';
    view.seats.forEach((s, i) => {
      const el = this.els[i], q = c => el.querySelector(c);
      const answering = (view.phase === 'bet' && view.bet && teamOf(i) !== view.bet.team) || (view.phase === 'eleven' && teamOf(i) === view.elevenTeam);
      el.classList.toggle('turn', live && (view.phase === 'playing' ? view.turn === i : answering));
      el.classList.toggle('away', s.kind === 'human' && !s.connected);
      el.classList.toggle('dealer', view.dealer === i);
      const role = view.you < 0 ? t(teamOf(i) === 0 ? 'lobby.pair1' : 'lobby.pair2') : i === view.you ? (view.seats.length === 4 ? t('pairedWith', { name: view.seats[(i + 2) % 4].name }) : t('mano')) : sideOf(i, view) === 'us' ? t('partner') : t('rival');
      put(q('.tp'), s.kind === 'human' && !s.connected ? t('away') : s.kind === 'bot' ? `${role} · ${t('temper.' + s.temper)}` : role);
      el.querySelectorAll('.backs i').forEach((b, k) => { b.hidden = i === view.you || k >= s.count; });
    });
  }
  say(seat, text, cls = '', ms = 1600) {
    const b = this.els[seat]?.querySelector('.bubble');
    if (!b) return;
    b.className = 'bubble ' + cls; b.textContent = text; void b.offsetWidth; b.classList.add('show');
    clearTimeout(this.timers[seat]); this.timers[seat] = setTimeout(() => b.classList.remove('show'), ms);
  }
  hush() { this.els.forEach(el => el.querySelector('.bubble').classList.remove('show')); }
}

const at = (x, y, a = 0, s = TABLE_SCALE) => `translate(${(x - CARD.w / 2).toFixed(1)}px, ${(y - CARD.h / 2).toFixed(1)}px) rotate(${a}deg) scale(${s})`;
// Each seat's card lies a little turned, always the same way.
const TILT = { bottom: -4, right: 7, top: 3, left: -8 };

// A finished trick lying on the table: while it is being shown, and the last one until the next hand is dealt.
const shown = view => view.tricks.length > 0 && view.table.length === view.seats.length && (view.clearing || view.phase === 'handover' || view.phase === 'over');

// The cards of the trick in play. They stay while a trick is being shown, then slide to whoever took it.
export class Played {
  constructor(root) { this.root = root; this.els = []; this.key = ''; }
  clear() { this.root.textContent = ''; this.els = []; this.key = ''; }
  // from: where your own card left your hand (stage x, y of its centre), or null.
  update(view, animate, from) {
    const spots = seatSpots(view.seats.length, view.you);
    const key = view.round + '|' + view.tricks.length + (shown(view) ? 'c' : '') + '|' + view.table.map(p => p.seat + ':' + p.card).join(',');
    if (key === this.key) return;
    const fewer = view.table.length < this.els.length || !view.table.every((p, i) => !this.els[i] || this.els[i].seat === p.seat);
    if (fewer) this.sweep(view, animate, spots);
    view.table.forEach((p, i) => {
      if (this.els[i]) return;
      const sp = spots[p.seat], el = cardEl(p.card);
      el.seat = p.seat;
      if (isManilha(p.card, view)) el.classList.add('manilha');
      el.setAttribute('role', 'img'); el.setAttribute('aria-label', `${view.seats[p.seat].name}: ${cardName(p.card, view)}`);
      const to = at(sp.cx, sp.cy, TILT[sp.side]);
      el.style.transform = to; el.style.zIndex = String(10 + i);
      this.root.append(el); this.els[i] = el;
      if (!animate || calm()) return;
      const start = sp.self && from ? at(from.x, from.y, 0, HAND.scale) : at(sp.bx, sp.by, TILT[sp.side] * 3, 0.5);
      el.animate([{ transform: start, opacity: sp.self ? 1 : 0.4 }, { transform: to, opacity: 1 }], { duration: 260, easing: EASE });
    });
    this.key = key;
    this.mark(view);
  }
  // The winning card of a finished trick stands out; the others dim.
  mark(view) {
    const done = shown(view), w = done ? view.trickSeats[view.trickSeats.length - 1] : -2;
    this.els.forEach(el => { el.classList.toggle('won', done && el.seat === w); el.classList.toggle('lost', done && w >= 0 && el.seat !== w); });
  }
  sweep(view, animate, spots) {
    const old = this.els; this.els = [];
    const w = view.trickSeats.length ? view.trickSeats[view.trickSeats.length - 1] : -1;
    const sp = w >= 0 ? spots[w] : null;
    for (const el of old) {
      if (!animate || calm()) { el.remove(); continue; }
      const to = sp ? at(sp.bx, sp.by, 0, 0.4) : el.style.transform + ' scale(.8)';
      el.animate([{ transform: el.style.transform, opacity: 1 }, { transform: to, opacity: 0 }], { duration: 300, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
    }
  }
}

export class Hand {
  constructor(root, onTap) { this.root = root; this.onTap = onTap; this.els = []; this.key = ''; this.cards = []; }
  clear() { this.root.textContent = ''; this.els = []; this.key = ''; this.cards = []; }
  // Centre of card i on the stage (for the flight to the table).
  spot(i) { const xs = handXs(this.cards.length); return { x: xs[i] + (CARD.w * HAND.scale) / 2, y: HAND.y + (CARD.h * HAND.scale) / 2 }; }
  // cards: ids in hand order (-1: face down); sel: selected index or -1; opts: deal (slide in), live (your move),
  // cover (the next tap plays face down), tip (index the waiter points at, or -1).
  update(cards, sel, view, { deal = false, live = false, cover = false, tip = -1 } = {}) {
    const key = JSON.stringify([cards, sel, live, cover, tip, view.manilha, view.round, deal]);
    if (key === this.key) return;
    this.key = key;
    const same = !deal && cards.length === this.cards.length && cards.every((c, i) => c === this.cards[i]);
    if (!same) {
      this.root.textContent = '';
      this.els = cards.map((c, i) => {
        const el = cardEl(c, 'button'); el.type = 'button';
        el.addEventListener('click', () => this.onTap(i));
        this.root.append(el);
        return el;
      });
    }
    this.cards = cards.slice();
    const xs = handXs(cards.length);
    this.els.forEach((el, i) => {
      const on = sel === i, y = HAND.y - (on ? HAND.lift : 0);
      el.style.setProperty('--at', `translate(${xs[i].toFixed(1)}px, ${y}px)`);
      el.classList.toggle('sel', on); el.classList.toggle('live', live); el.classList.toggle('cover', cover && live);
      el.classList.toggle('tip', tip === i); el.classList.toggle('manilha', isManilha(cards[i], view));
      el.setAttribute('aria-label', cardName(cards[i], view)); el.setAttribute('aria-pressed', String(on));
      el.tabIndex = live ? 0 : -1;
      if (deal && !calm()) el.animate([{ transform: `translate(${xs[i]}px, ${HAND.y + 190}px) rotate(${(i - 1) * 9}deg)`, opacity: 0 }, { transform: `translate(${xs[i]}px, ${y}px)`, opacity: 1 }],
        { duration: 340, delay: 120 + i * 90, easing: EASE, fill: 'backwards' });
    });
  }
  focusBy(d) {
    const list = this.els, i = list.indexOf(document.activeElement);
    list[i < 0 ? (d > 0 ? 0 : list.length - 1) : (i + d + list.length) % list.length]?.focus({ preventScroll: true });
  }
}

// Chalk tallies: strokes in fives, the fifth across.
export function tally(svg, n) {
  if (svg.n === n) return;
  svg.n = n;
  let d = '';
  for (let i = 0; i < n; i++) {
    const g = Math.floor(i / 5), k = i % 5, x0 = 3 + g * 22;
    d += k < 4 ? `M${x0 + k * 4.4} ${3 + (i % 2)}l${(i % 3) - 1} 15` : `M${x0 - 2} 16L${x0 + 16} 5`;
  }
  svg.innerHTML = `<path d="${d}" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>`;
}
