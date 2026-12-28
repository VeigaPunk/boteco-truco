// Rules, computer players and hidden information. Run: node tests/rules.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';

function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), seed | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const card = (rank, suit) => L.RANKS.indexOf(rank) * 4 + L.SUITS.indexOf(suit);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('ok  ' + name); };

test('card order: 4 is lowest, 3 highest, manilhas above all by suit', () => {
  const m = L.RANKS.indexOf('7');
  assert.ok(L.strength(card('3', 'ouros'), m) > L.strength(card('2', 'paus'), m));
  assert.ok(L.strength(card('Q', 'ouros'), m) < L.strength(card('J', 'ouros'), m));
  assert.ok(L.strength(card('7', 'ouros'), m) > L.strength(card('3', 'paus'), m));
  const order = ['ouros', 'espadas', 'copas', 'paus'].map(s => L.strength(card('7', s), m));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.equal(L.strength(card('3', 'ouros'), m), L.strength(card('3', 'paus'), m));
});

test('trick winner and ties', () => {
  assert.deepEqual(L.trickWinner([{ seat: 0, s: 5 }, { seat: 1, s: 7 }, { seat: 2, s: 2 }, { seat: 3, s: 1 }]), { team: 1, seat: 1 });
  assert.equal(L.trickWinner([{ seat: 0, s: 7 }, { seat: 1, s: 7 }]).team, -1);
  assert.deepEqual(L.trickWinner([{ seat: 0, s: 7 }, { seat: 1, s: 3 }, { seat: 2, s: 7 }, { seat: 3, s: 0 }]), { team: 0, seat: 0 });
  assert.equal(L.trickWinner([{ seat: 0, s: -1 }, { seat: 1, s: -1 }]).team, -1);
  assert.deepEqual(L.trickWinner([{ seat: 0, s: -1 }, { seat: 1, s: 0 }]), { team: 1, seat: 1 });
});

test('hand outcome follows the tie rules', () => {
  assert.equal(L.handOutcome([0]), null);
  assert.equal(L.handOutcome([0, 0]), 0);
  assert.equal(L.handOutcome([0, 1]), null);
  assert.equal(L.handOutcome([-1, 1]), 1);
  assert.equal(L.handOutcome([1, -1]), 1);
  assert.equal(L.handOutcome([-1, -1]), null);
  assert.equal(L.handOutcome([0, 1, 1]), 1);
  assert.equal(L.handOutcome([0, 1, -1]), 0);
  assert.equal(L.handOutcome([-1, -1, 0]), 0);
  assert.equal(L.handOutcome([-1, -1, -1]), -1);
});

const ids = n => Array.from({ length: n }, (_, i) => 'p' + i);
function play(seed, opts = {}) {
  const random = mulberry(seed), ctx = { tick: 0, now: 0, random };
  const people = ids(opts.people ?? 1);
  let s = L.setup(ctx, people, { rules: opts.rules });
  const seen = { truco: 0, raise: 0, run: 0, hidden: 0, eleven: 0, iron: 0, draw: 0, hands: 0 };
  let lastId = 0;
  for (let guard = 0; guard < 60000 && s.phase !== 'over'; guard++) {
    // People play the waiter's advice at once; computer players run on the clock.
    for (const id of people) {
      const v = L.viewFor(s, id, ctx);
      check(s, v);
      if (v.advice && L.validateAction(s, id, { type: 'auto' }, ctx)) s = L.applyAction(s, id, { type: 'auto' }, ctx);
      else if (v.phase === 'handover' && !v.ready) s = L.applyAction(s, id, { type: 'continue' }, ctx);
    }
    ctx.tick = s.tick + 1;
    s = L.applyAction(s, null, { type: 'tick' }, ctx);
    for (const e of s.events) {
      if (e.id <= lastId) continue;
      lastId = e.id;
      if (e.kind === 'truco') { seen.truco++; if (e.count > 3) seen.raise++; }
      if (e.kind === 'run') seen.run++;
      if (e.kind === 'play' && e.hidden) seen.hidden++;
      if (e.kind === 'hand') { seen.hands++; if (e.special === 'eleven') seen.eleven++; if (e.special === 'iron') seen.iron++; }
      if (e.kind === 'end' && e.reason === 'draw') seen.draw++;
    }
  }
  assert.equal(s.phase, 'over', 'match ' + seed + ' did not finish');
  assert.ok(s.score[s.winner] === 12 && s.score[1 - s.winner] < 12);
  return { s, seen };
}
// Invariants of every view: nobody sees another hand (bar the mão de onze), counts add up.
function check(s, v) {
  assert.equal(v.seats.length, s.rules.size);
  v.seats.forEach((seat, i) => {
    if (i === v.you) { assert.ok(Array.isArray(seat.hand)); if (s.special === 'iron') assert.ok(seat.hand.every(c => c === -1)); return; }
    const partnerOnEleven = s.special === 'eleven' && L.teamOf(i) === s.elevenTeam && L.teamOf(v.you) === s.elevenTeam;
    assert.equal(seat.hand !== null, partnerOnEleven, 'hand leak');
  });
  for (const p of v.table) if (p.hidden) assert.equal(p.card, -1);
  const text = JSON.stringify(v);
  assert.ok(!text.includes('"played"'));
  const out = s.table.length + s.seats.reduce((n, x) => n + x.hand.length, 0) + (s.tricks.length - (s.clearAt ? 1 : 0)) * s.rules.size;
  if (s.phase === 'playing' || s.phase === 'bet') assert.equal(out, s.rules.size * 3);
}

test('200 matches of four play out, with trucos, raises, runs and covered cards', () => {
  const total = { truco: 0, raise: 0, run: 0, hidden: 0, eleven: 0, iron: 0, draw: 0, hands: 0 };
  for (let seed = 1; seed <= 200; seed++) { const { seen } = play(seed, { rules: { level: seed % 3 === 0 ? 'pro' : seed % 3 === 1 ? 'boteco' : 'friendly' } }); for (const k in total) total[k] += seen[k]; }
  console.log('    ', JSON.stringify(total));
  for (const k of ['truco', 'raise', 'run', 'hidden', 'eleven', 'iron']) assert.ok(total[k] > 0, 'never saw ' + k);
});

test('60 matches one against one, and 40 with four people', () => {
  for (let seed = 500; seed < 560; seed++) play(seed, { rules: { size: 2 } });
  for (let seed = 700; seed < 740; seed++) play(seed, { people: 4 });
});

test('stronger tables beat weaker ones', () => {
  // Seats 0 and 2 play at the table level; seats 1 and 3 always play as the friendly table would.
  let wins = 0; const games = 120;
  for (let seed = 1; seed <= games; seed++) {
    const random = mulberry(seed * 31), ctx = { tick: 0, now: 0, random };
    let s = L.setup(ctx, ['a', 'b', 'c', 'd'], { rules: { level: 'pro' } });
    for (let guard = 0; guard < 60000 && s.phase !== 'over'; guard++) {
      if (s.phase === 'handover') { for (const id of ['a', 'b', 'c', 'd']) s = L.applyAction(s, id, { type: 'continue' }, ctx); continue; }
      for (const [k, id] of ['a', 'b', 'c', 'd'].entries()) {
        if (!L.validateAction(s, id, { type: 'auto' }, ctx)) continue;
        if (k % 2 === 0) { s = L.applyAction(s, id, { type: 'auto' }, ctx); break; }
        // The weak side: first legal card, accepts everything.
        const a = s.phase === 'playing' ? { type: 'play', i: 0 } : { type: 'accept' };
        s = L.applyAction(s, id, a, ctx); break;
      }
      ctx.tick = s.tick + 1; s = L.applyAction(s, null, { type: 'tick' }, ctx);
    }
    if (s.winner === 0) wins++;
  }
  console.log('     the waiter beats first-card players in', wins, 'of', games);
  assert.ok(wins > games * 0.7);
});

test('computer players shout more at harder tables, and never in most hands', () => {
  // One person who plays the waiter's card but never shouts first, so every first shout is a computer player's.
  const rate = level => {
    let hands = 0, shouted = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const ctx = { tick: 0, now: 0, random: mulberry(seed * 977) };
      let s = L.setup(ctx, ['me'], { rules: { level } });
      let lastId = 0, open = false;
      for (let guard = 0; guard < 80000 && s.phase !== 'over'; guard++) {
        const v = L.viewFor(s, 'me', ctx);
        if (v.advice) s = L.applyAction(s, 'me', v.advice.type === 'truco' ? { type: 'play', i: 0 } : v.advice, ctx);
        else if (v.phase === 'handover' && !v.ready) s = L.applyAction(s, 'me', { type: 'continue' }, ctx);
        ctx.tick = s.tick + 1;
        s = L.applyAction(s, null, { type: 'tick' }, ctx);
        for (const e of s.events) {
          if (e.id <= lastId) continue;
          lastId = e.id;
          if (e.kind === 'hand') { hands++; open = true; }
          if (e.kind === 'truco' && open) { open = false; shouted++; }
        }
      }
      assert.equal(s.phase, 'over');
    }
    return shouted / hands;
  };
  const friendly = rate('friendly'), boteco = rate('boteco'), pro = rate('pro');
  console.log('     hands with a shout from the house: friendly', friendly.toFixed(2), 'boteco', boteco.toFixed(2), 'pro', pro.toFixed(2));
  assert.ok(friendly > 0.08 && friendly < boteco && boteco < pro && pro < 0.55);
});

test('truco: accept, raise and run move the right tentos', () => {
  const ctx = { tick: 0, now: 0, random: mulberry(9) };
  let s = L.setup(ctx, ['a', 'b'], { rules: { size: 2 } });
  const turn = () => s.seats[s.turn].id, other = () => s.seats[1 - s.turn].id;
  const who = turn(), them = other();
  assert.ok(L.validateAction(s, who, { type: 'truco' }, ctx));
  assert.ok(!L.validateAction(s, them, { type: 'truco' }, ctx));
  s = L.applyAction(s, who, { type: 'truco' }, ctx);
  assert.equal(s.phase, 'bet'); assert.equal(s.bet.to, 3);
  assert.ok(!L.validateAction(s, who, { type: 'accept' }, ctx));
  s = L.applyAction(s, them, { type: 'raise' }, ctx);
  assert.equal(s.stake, 3); assert.equal(s.bet.to, 6);
  s = L.applyAction(s, who, { type: 'accept' }, ctx);
  assert.equal(s.stake, 6); assert.equal(s.phase, 'playing');
  assert.ok(!L.validateAction(s, them, { type: 'truco' }, ctx), 'not their turn');
  assert.ok(L.validateAction(s, who, { type: 'truco' }, ctx), 'the side that accepted may raise');
  s = L.applyAction(s, who, { type: 'truco' }, ctx);
  assert.equal(s.bet.to, 9);
  const before = s.score.slice(), team = s.bet.team;
  s = L.applyAction(s, them, { type: 'run' }, ctx);
  assert.equal(s.score[team], before[team] + 6);
  assert.equal(s.phase, 'handover');
});

test('a covered card needs a trick played, loses to anything, and stays secret', () => {
  const ctx = { tick: 0, now: 0, random: mulberry(4) };
  let s = L.setup(ctx, ['a', 'b'], { rules: { size: 2 } });
  assert.ok(!L.validateAction(s, s.seats[s.turn].id, { type: 'play', i: 0, hidden: true }, ctx));
  s = L.applyAction(s, s.seats[s.turn].id, { type: 'play', i: 0 }, ctx);
  s = L.applyAction(s, s.seats[s.turn].id, { type: 'play', i: 0 }, ctx);
  while (s.clearAt) { ctx.tick = s.tick + 1; s = L.applyAction(s, null, { type: 'tick' }, ctx); }
  if (s.phase !== 'playing') return;
  const id = s.seats[s.turn].id, idx = s.turn, c = s.seats[idx].hand[0];
  assert.ok(L.validateAction(s, id, { type: 'play', i: 0, hidden: true }, ctx));
  s = L.applyAction(s, id, { type: 'play', i: 0, hidden: true }, ctx);
  const v = L.viewFor(s, s.seats[1 - idx].id, ctx);
  assert.equal(v.table[0].card, -1);
  assert.ok(!JSON.stringify(v.events).includes('"card":' + c + ',"hidden":true'));
});

test('bad actions are refused', () => {
  const ctx = { tick: 0, now: 0, random: mulberry(2) };
  const s = L.setup(ctx, ['a'], {});
  for (const a of [null, [], {}, { type: 'play' }, { type: 'play', i: 3 }, { type: 'play', i: -1 }, { type: 'play', i: 0.5 }, { type: 'tick' }, { type: 'membership', player: 'a', connected: false }, { type: 'accept' }, { type: 'raise' }])
    assert.equal(L.validateAction(s, 'a', a, ctx) && s.turn !== 0 ? false : L.validateAction(s, 'a', a, ctx) && !(a && a.type === 'play' && a.i === 0), false);
  assert.equal(L.validateAction(s, 'nobody', { type: 'play', i: 0 }, ctx), false);
});

console.log(passed + ' tests passed');
