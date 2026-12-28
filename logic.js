// Boteco Truco: Truco Paulista, the way it is played at a bar table in São Paulo, with a 40-card deck and a vira.
// Pure JSON state. Randomness comes only from ctx.random(); time comes only from ctx.tick.
//
// Cards are numbers 0..39: rank = card >> 2 in the order 4 5 6 7 Q J K A 2 3 (0 is the 4, 9 the 3), suit = card & 3
// in the order the manilhas rank: 0 ouros (diamonds), 1 espadas (spades), 2 copas (hearts), 3 paus (clubs).
// Seats play in index order; seats 0 and 2 are one pair, 1 and 3 the other (with two seats, one against one).

export const meta = { minPlayers: 1, maxPlayers: 4, tickRate: 10, serverTick: true };

export const RANKS = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
export const SUITS = ['ouros', 'espadas', 'copas', 'paus'];
export const STAKES = [1, 3, 6, 9, 12];
export const rankOf = (card) => card >> 2;
export const suitOf = (card) => card & 3;
export const teamOf = (seat) => seat & 1;
// A card's strength in this hand: the four manilhas (the rank after the vira) beat everything, by suit.
export const strength = (card, manilha) => (rankOf(card) === manilha ? 10 + suitOf(card) : rankOf(card));
export const nextStake = (v) => STAKES[Math.min(STAKES.length - 1, STAKES.indexOf(v) + 1)];

export const config = {
  target: 12,                 // tentos to win the match
  turnTimeoutTicks: 300,      // 30 s human clock; running out plays the waiter's card
  betTimeoutTicks: 250,       // 25 s to answer a truco (or to decide a mão de onze)
  botThinkTicks: [9, 17],     // computer players (and absent people) act after this many ticks
  betThinkTicks: [13, 22],    // ... and take a little longer to answer a truco
  trickTicks: 15,             // a finished trick stays on the table this long
  handoverTicks: 42,          // the hand's result stays up this long unless everybody continues
  sizes: [4, 2],              // pairs, or one against one
  // How each regular bends the shared judgement: bluff (how often it shouts with nothing), nerve (+ accepts and
  // raises on thinner hands).
  temperaments: {
    cautious: { bluff: 0.03, nerve: -0.5 },
    steady:   { bluff: 0.08, nerve: 0 },
    sly:      { bluff: 0.2,  nerve: 0.15 },
    bold:     { bluff: 0.15, nerve: 0.5 },
    reckless: { bluff: 0.3,  nerve: 0.9 },
  },
  // Seated in this order; in a solo table of four the second one is your partner.
  botRoster: [
    { name: 'Seu Bigode', temper: 'bold' },
    { name: 'Tonho', temper: 'steady' },
    { name: 'Dona Nair', temper: 'cautious' },
    { name: 'Juju', temper: 'sly' },
  ],
  // Table level. deals: random deals of the unseen cards each decision is played out against (never against the real
  // hidden hands). noise: how loosely a card is picked. bluff: how much of the temperament's bluffing shows.
  // shout: how readily a computer player shouts on a hand it likes (a friendly table mostly just plays its cards).
  levels: {
    friendly: { deals: 6, noise: 0.3, bluff: 0.4, shout: 0.22 },
    boteco:   { deals: 28, noise: 0.07, bluff: 1, shout: 0.3 },
    pro:      { deals: 80, noise: 0.02, bluff: 1.15, shout: 0.4 },
  },
  adviceDeals: 120,
};

const MAX_EVENTS = 40;

// ---------- small utilities ----------

function randomFloat(ctx) {
  if (!ctx || typeof ctx.random !== 'function') return 0.5;
  const r = ctx.random();
  if (typeof r !== 'number' || !isFinite(r)) return 0.5;
  return r <= 0 ? 0 : r >= 1 ? 0.999999999 : r;
}
function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    const t = list[i]; list[i] = list[j]; list[j] = t;
  }
  return list;
}
function mulberry(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function event(state, kind, extra) {
  state.serial = (state.serial || 0) + 1;
  state.events.push({ id: state.serial, kind, tick: state.tick, ...extra });
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
}
function seatIndexById(state, playerId) {
  return state.seats.findIndex((s) => s.id === playerId && s.kind === 'human');
}
const automatic = (s) => s.kind === 'bot' || !s.connected;
const between = (range, ctx) => range[0] + Math.floor(randomFloat(ctx) * (range[1] - range[0] + 1));

// ---------- tricks ----------

// Who takes a trick: { team, seat }, or team -1 when the best card is matched by the other side (or every card is
// face down). `plays` are { seat, s } with s the strength, -1 for a card played face down.
export function trickWinner(plays) {
  let best = -1;
  for (const p of plays) if (p.s > best) best = p.s;
  if (best < 0) return { team: -1, seat: -1 };
  const top = plays.filter((p) => p.s === best);
  const team = teamOf(top[0].seat);
  return top.every((p) => teamOf(p.seat) === team) ? { team, seat: top[0].seat } : { team: -1, seat: -1 };
}

// The hand's winner from the tricks so far (team index or -1 for a tied trick): null while it is still open,
// -1 when all three tricks tied and nobody scores.
export function handOutcome(t) {
  if (t.length < 2) return null;
  const [a, b, c] = t;
  if (t.length === 2) {
    if (a !== -1 && a === b) return a;      // two tricks
    if (a === -1 && b !== -1) return b;     // first tied: the second decides
    if (a !== -1 && b === -1) return a;     // second tied: the first one counts
    return null;
  }
  if (c !== -1) return c;
  return a !== -1 ? a : -1;                 // third tied: back to the first trick
}

// ---------- playing a hand out in the head (computer players and the waiter's advice) ----------
// Works only from what the seat may know: its own cards, the vira, and the cards played face up.

// The card a sensible player puts down: index into `hand`.
function policy(seat, hand, table, tricks, manilha, n) {
  let lo = 0, hi = 0;
  const st = hand.map((c) => strength(c, manilha));
  for (let i = 1; i < st.length; i++) { if (st[i] < st[lo]) lo = i; if (st[i] > st[hi]) hi = i; }
  const team = teamOf(seat);
  if (!table.length) {
    // Opening the hand, a manilha is kept back when there is another card to try first.
    if (!tricks.length && hand.length > 1 && st[hi] >= 10) {
      let second = -1;
      for (let i = 0; i < st.length; i++) if (i !== hi && (second < 0 || st[i] > st[second])) second = i;
      return second;
    }
    return hi;
  }
  let best = -1;
  for (const p of table) if (p.s > best) best = p.s;
  const top = table.filter((p) => p.s === best);
  const ours = best >= 0 && top.every((p) => teamOf(p.seat) === team);
  const last = table.length === n - 1;
  if (ours && (last || best >= 8)) return lo;
  let pick = -1;
  for (let i = 0; i < st.length; i++) if (st[i] > best && (pick < 0 || st[i] < st[pick])) pick = i;
  if (pick >= 0) return pick;
  // A tie is worth having when the first trick is already ours.
  if (tricks[0] === team) for (let i = 0; i < st.length; i++) if (st[i] === best) return i;
  return lo;
}

// Plays the rest of the hand; returns the winning team, or -1 for a draw.
function playOut(hands, table, tricks, lead, turn, manilha, first) {
  const n = hands.length;
  let force = first;
  for (let guard = 0; guard < 40; guard++) {
    const hand = hands[turn];
    if (!hand.length) return -1;
    const i = force >= 0 ? force : policy(turn, hand, table, tricks, manilha, n);
    force = -1;
    const card = hand.splice(i, 1)[0];
    table.push({ seat: turn, s: strength(card, manilha) });
    if (table.length < n) { turn = (turn + 1) % n; continue; }
    const w = trickWinner(table);
    tricks.push(w.team);
    const out = handOutcome(tricks);
    if (out !== null) return out;
    if (w.seat >= 0) lead = w.seat;
    turn = lead; table = [];
  }
  return -1;
}

function unseenFor(state, idx, known) {
  const gone = new Set([state.vira, ...state.played, ...state.seats[idx].hand]);
  if (known) for (const c of known) gone.add(c);
  const pool = [];
  for (let c = 0; c < 40; c++) if (!gone.has(c)) pool.push(c);
  return pool;
}

// The chance that seat idx's side takes the hand, for each of its cards if it is to play now (`options` are hand
// indices), or as things stand ([-1]). Every option sees the same random deals, so luck cancels out of the comparison.
function chances(state, idx, options, deals, random) {
  const n = state.seats.length, team = teamOf(idx);
  const pool = unseenFor(state, idx);
  const table = state.table.map((p) => ({ seat: p.seat, s: p.hidden ? -1 : strength(p.card, state.manilha) }));
  const sums = options.map(() => 0);
  for (let d = 0; d < deals; d++) {
    shuffle(pool, random);
    let at = 0;
    const hands = state.seats.map((s, j) => (j === idx ? s.hand.slice() : pool.slice(at, (at += s.hand.length))));
    for (let o = 0; o < options.length; o++) {
      const w = playOut(hands.map((h) => h.slice()), table.slice(), state.tricks.slice(), state.lead, state.turn, state.manilha, options[o]);
      sums[o] += w === team ? 1 : w === -1 ? 0.5 : 0;
    }
  }
  return sums.map((s) => s / deals);
}

const levelOf = (state) => config.levels[state.rules.level] || config.levels.boteco;
const STEADY = { bluff: 0, nerve: 0 };

// The seat's best card now and how good the hand looks with it: { i, p }.
function bestPlay(state, idx, deals, random, noise) {
  const hand = state.seats[idx].hand;
  if (state.special === 'iron') return { i: Math.floor(random() * hand.length), p: 0.5 };
  const options = hand.map((_, i) => i);
  const ps = chances(state, idx, options, deals, random);
  let best = 0;
  const value = (i) => ps[i] - strength(hand[i], state.manilha) * 0.004 + (noise ? (random() - 0.5) * noise : 0);
  const vs = options.map(value);
  for (let i = 1; i < vs.length; i++) if (vs[i] > vs[best]) best = i;
  return { i: best, p: ps[best] };
}
// How the hand looks to a seat that is not about to play (answering a truco).
function outlook(state, idx, deals, random) {
  if (state.special === 'iron') return 0.5;
  if (state.turn === idx && !state.clearAt) return bestPlay(state, idx, deals, random, 0).p;
  return chances(state, idx, [-1], deals, random)[0];
}

export function canCall(state, idx) {
  return state.phase === 'playing' && !state.special && !state.bet && state.stake < 12 && state.raiser !== teamOf(idx);
}

// Shout, or just play? `bend` is the temperament, `mul` how much of its bluffing shows, `keen` how readily it shouts
// on a good hand. `roll` is the seat's mood for this hand (see moodOf): one draw per hand, not one per turn, or
// three computer players with a turn each would shout in most hands.
function wantsToCall(state, idx, p, bend, mul, roll, keen = 0.6) {
  const team = teamOf(idx), to = nextStake(state.stake);
  const ours = state.score[team], theirs = state.score[1 - team];
  // With the hand already worth the match to us there is nothing to gain; with it already worth the match to them
  // there is nothing to lose.
  if (ours + state.stake >= config.target) return false;
  if (theirs + state.stake >= config.target) return p > 0.25;
  const steps = STAKES.indexOf(to) - 1;
  if (p >= 0.84 + steps * 0.03 - bend.nerve * 0.07) return roll < keen + bend.nerve * 0.12;
  return p < 0.42 && roll < bend.bluff * mul * (steps ? 0.35 : 0.8) * (state.tricks.length ? 1.2 : 0.6);
}
// How much a seat feels like shouting in this hand, 0 (itching to) to 1: fixed for the hand and the stake, from
// things no player can read a pattern in.
function moodOf(state, idx) {
  return mulberry((Math.imul(state.round, 2654435761) + idx * 40503 + state.vira * 97 + state.dealer * 7 + state.stake * 131 + state.score[0] * 17 + state.score[1] * 29) >>> 0)();
}

// Answer to a truco: 'accept', 'run' or 'raise'.
function answer(state, idx, p, bend, roll) {
  const team = teamOf(idx), cur = state.stake, to = state.bet.to;
  const theirs = state.score[1 - team];
  if (theirs + cur >= config.target) return to < 12 && p > 0.6 ? 'raise' : 'accept'; // running loses the match anyway
  // Whoever shouts usually holds something, so the hand is worth a little less than it looks.
  const q = p - 0.08 + bend.nerve * 0.07 + (roll - 0.5) * 0.08;
  const need = (to - cur) / (2 * to) + 0.06 + (theirs + to >= config.target ? 0.1 : 0);
  if (to < 12 && (q > 0.74 || (q < 0.3 && roll < bend.bluff * 0.35))) return 'raise';
  return q >= need ? 'accept' : 'run';
}

// Mão de onze: the pair sees both hands and chooses. Three tentos ride on it.
function elevenAnswer(state, team) {
  let manilhas = 0, high = 0;
  state.seats.forEach((s, i) => {
    if (teamOf(i) !== team) return;
    for (const c of s.hand) { const v = strength(c, state.manilha); if (v >= 10) manilhas++; if (v >= 7) high++; }
  });
  const two = state.seats.length === 2;
  if (two) return manilhas >= 1 || high >= 2 ? 'accept' : 'run';
  return manilhas >= 2 || (manilhas >= 1 && high >= 2) || high >= 4 ? 'accept' : 'run';
}

// ---------- the waiter's advice (also plays for absent people and for a clock that ran out) ----------
function adviseMove(state, idx) {
  const random = mulberry(state.serial * 7919 + idx * 104729 + 13);
  if (state.phase === 'eleven') return { type: elevenAnswer(state, state.elevenTeam) };
  if (state.phase === 'bet') return { type: answer(state, idx, outlook(state, idx, config.adviceDeals, random), STEADY, 0.5) };
  const play = bestPlay(state, idx, config.adviceDeals, random, 0);
  if (canCall(state, idx) && wantsToCall(state, idx, play.p, STEADY, 0, 0)) return { type: 'truco' };
  return { type: 'play', i: play.i };
}
// viewFor runs ten times a second, but the advice only changes when something happens at the table.
const ADVICE = new WeakMap();
function adviceFor(state, idx) {
  let a = ADVICE.get(state);
  if (!a || a.serial !== state.serial) { a = { serial: state.serial, by: {} }; ADVICE.set(state, a); }
  if (!a.by[idx]) a.by[idx] = adviseMove(state, idx);
  return { ...a.by[idx] };
}

function botMove(state, idx, ctx) {
  const seat = state.seats[idx], level = levelOf(state);
  const bend = config.temperaments[seat.temper] || STEADY;
  const random = mulberry(Math.floor(randomFloat(ctx) * 4294967296));
  if (state.phase === 'eleven') return { type: elevenAnswer(state, state.elevenTeam) };
  if (state.phase === 'bet') return { type: answer(state, idx, outlook(state, idx, level.deals, random), bend, random()) };
  const play = bestPlay(state, idx, level.deals, random, level.noise);
  if (canCall(state, idx) && wantsToCall(state, idx, play.p, bend, level.bluff, moodOf(state, idx), level.shout)) return { type: 'truco' };
  // A card that cannot take the trick sometimes goes down covered, to keep the others guessing.
  const st = strength(seat.hand[play.i], state.manilha);
  const beaten = state.table.some((p) => !p.hidden && strength(p.card, state.manilha) > st && teamOf(p.seat) !== teamOf(idx));
  const hidden = mayHide(state) && beaten && random() < 0.25 + bend.bluff;
  return { type: 'play', i: play.i, hidden };
}
const autoMove = (state, idx, ctx) => (state.seats[idx].kind === 'bot' ? botMove(state, idx, ctx) : adviseMove(state, idx));

// ---------- the hand ----------

const mayHide = (state) => !!state.rules.hidden && !state.special && state.tricks.length >= 1;

function startHand(state, ctx) {
  const n = state.seats.length;
  state.round += 1;
  state.dealer = (state.dealer + 1) % n;
  const deck = shuffle(Array.from({ length: 40 }, (_, i) => i), () => randomFloat(ctx));
  state.seats.forEach((s, i) => { s.hand = deck.slice(i * 3, i * 3 + 3); });
  state.vira = deck[n * 3];
  state.manilha = (rankOf(state.vira) + 1) % 10;
  state.table = []; state.tricks = []; state.trickSeats = []; state.played = [];
  state.stake = 1; state.raiser = -1; state.bet = null; state.last = null;
  state.clearAt = 0; state.turnEndsAt = 0; state.botActAt = 0; state.ready = [];
  state.lead = (state.dealer + 1) % n; state.turn = state.lead;
  const eleven = state.score.map((p) => p === config.target - 1);
  state.special = eleven[0] && eleven[1] ? 'iron' : eleven[0] || eleven[1] ? 'eleven' : null;
  state.elevenTeam = state.special === 'eleven' ? (eleven[0] ? 0 : 1) : -1;
  event(state, 'hand', { round: state.round, seat: state.dealer, card: state.vira, special: state.special });
  if (state.special === 'eleven') {
    // The pair on eleven looks at both hands and says whether it plays.
    state.phase = 'eleven'; state.turn = -1;
    state.betEndsAt = state.tick + config.betTimeoutTicks;
    state.botActAt = state.tick + 18 + between(config.betThinkTicks, ctx);
    return;
  }
  state.phase = 'playing';
  beginTurn(state, ctx);
}

function beginTurn(state, ctx) {
  const seat = state.seats[state.turn];
  state.turnEndsAt = 0; state.botActAt = 0;
  if (!seat) return;
  event(state, 'turn', { seat: state.turn });
  if (automatic(seat)) state.botActAt = state.tick + between(config.botThinkTicks, ctx);
  else state.turnEndsAt = state.tick + config.turnTimeoutTicks;
}

function playCard(state, ctx, idx, i, hidden) {
  const seat = state.seats[idx];
  const card = seat.hand.splice(i, 1)[0];
  const covered = !!hidden && mayHide(state);
  state.table.push({ seat: idx, card, hidden: covered });
  if (!covered) state.played.push(card);
  event(state, 'play', { seat: idx, card: covered ? -1 : card, hidden: covered });
  if (state.table.length < state.seats.length) {
    state.turn = (state.turn + 1) % state.seats.length;
    beginTurn(state, ctx);
    return;
  }
  const w = trickWinner(state.table.map((p) => ({ seat: p.seat, s: p.hidden ? -1 : strength(p.card, state.manilha) })));
  state.tricks.push(w.team); state.trickSeats.push(w.seat);
  event(state, 'trick', { seat: w.seat, team: w.team, count: state.tricks.length });
  state.turn = -1; state.turnEndsAt = 0; state.botActAt = 0;
  state.clearAt = state.tick + config.trickTicks;
}

function finishTrick(state, ctx) {
  state.clearAt = 0;
  const out = handOutcome(state.tricks);
  if (out !== null) { endHand(state, out, state.stake, out === -1 ? 'draw' : 'tricks'); return; }
  const w = state.trickSeats[state.trickSeats.length - 1];
  if (w >= 0) state.lead = w;                // a tied trick is led again by whoever led it
  state.table = [];
  state.turn = state.lead;
  beginTurn(state, ctx);
}

function endHand(state, team, value, reason) {
  state.turn = -1; state.turnEndsAt = 0; state.botActAt = 0; state.clearAt = 0; state.bet = null; state.ready = [];
  if (team >= 0) state.score[team] = Math.min(config.target, state.score[team] + value);
  state.last = { team, value: team >= 0 ? value : 0, reason };
  event(state, 'end', { round: state.round, team, count: team >= 0 ? value : 0, reason });
  if (team >= 0 && state.score[team] >= config.target) {
    state.phase = 'over'; state.winner = team;
    event(state, 'over', { team });
    return;
  }
  state.phase = 'handover';
  state.handoverEndsAt = state.tick + config.handoverTicks;
}

// ---------- truco ----------

function callTruco(state, ctx, idx) {
  const team = teamOf(idx), to = nextStake(state.stake);
  state.bet = { by: idx, team, to };
  state.phase = 'bet';
  state.betEndsAt = state.tick + config.betTimeoutTicks;
  state.botActAt = state.tick + between(config.betThinkTicks, ctx);
  state.turnEndsAt = 0;
  event(state, 'truco', { seat: idx, team, count: to });
  // A computer partner says what it thinks while a person on its side decides.
  const people = state.seats.some((s, j) => teamOf(j) !== team && !automatic(s));
  if (people) state.seats.forEach((s, j) => {
    if (teamOf(j) === team || s.kind !== 'bot') return;
    event(state, 'opinion', { seat: j, say: botMove(state, j, ctx).type });
  });
}

function answerBet(state, ctx, idx, say) {
  const bet = state.bet;
  if (say === 'run') {
    event(state, 'run', { seat: idx, team: bet.team, count: state.stake });
    endHand(state, bet.team, state.stake, 'run');
    return;
  }
  state.stake = bet.to; state.raiser = bet.team;
  if (say === 'raise' && bet.to < 12) {
    state.bet = null; state.phase = 'playing';
    callTruco(state, ctx, idx);
    return;
  }
  event(state, 'accept', { seat: idx, team: teamOf(idx), count: bet.to });
  state.bet = null; state.phase = 'playing';
  // The turn goes on where the shout stopped it, with a fresh clock.
  const seat = state.seats[state.turn];
  state.turnEndsAt = 0; state.botActAt = 0;
  if (seat && automatic(seat)) state.botActAt = state.tick + between(config.botThinkTicks, ctx);
  else if (seat) state.turnEndsAt = state.tick + config.turnTimeoutTicks;
}

function answerEleven(state, ctx, idx, say) {
  const team = state.elevenTeam;
  if (say === 'run') {
    event(state, 'elevenRun', { seat: idx, team });
    endHand(state, 1 - team, 1, 'elevenRun');
    return;
  }
  state.stake = 3; state.phase = 'playing'; state.turn = state.lead;
  event(state, 'elevenPlay', { seat: idx, team });
  beginTurn(state, ctx);
}

function runAction(state, ctx, idx, a) {
  if (state.phase === 'eleven') { answerEleven(state, ctx, idx, a.type === 'run' ? 'run' : 'accept'); return; }
  if (state.phase === 'bet') { answerBet(state, ctx, idx, a.type); return; }
  if (a.type === 'truco') { callTruco(state, ctx, idx); return; }
  playCard(state, ctx, idx, a.i, a.hidden);
}

// Seats that may answer now: the other side of a truco, or the pair on eleven.
function answering(state, idx) {
  if (state.phase === 'bet') return !!state.bet && teamOf(idx) !== state.bet.team;
  if (state.phase === 'eleven') return teamOf(idx) === state.elevenTeam;
  return false;
}

function runTick(state, ctx) {
  if (state.phase === 'handover') {
    if (state.tick >= state.handoverEndsAt) startHand(state, ctx);
    return;
  }
  if (state.phase === 'bet' || state.phase === 'eleven') {
    const seats = state.seats.map((_, j) => j).filter((j) => answering(state, j));
    const people = seats.filter((j) => !automatic(state.seats[j]));
    if (people.length) {
      // People decide; when their clock runs out the waiter's answer stands.
      if (state.tick >= state.betEndsAt) { event(state, 'timeout', { seat: people[0] }); runAction(state, ctx, people[0], adviseMove(state, people[0])); }
      return;
    }
    if (state.tick < state.botActAt) return;
    // The one who plays next speaks for the pair.
    const from = state.phase === 'bet' ? state.bet.by : state.dealer;
    let who = seats[0];
    for (let k = 1; k <= state.seats.length; k++) { const j = (from + k) % state.seats.length; if (seats.includes(j)) { who = j; break; } }
    runAction(state, ctx, who, autoMove(state, who, ctx));
    return;
  }
  if (state.phase !== 'playing') return;
  if (state.clearAt) { if (state.tick >= state.clearAt) finishTrick(state, ctx); return; }
  const idx = state.turn, seat = state.seats[idx];
  if (!seat) return;
  if (automatic(seat)) {
    state.turnEndsAt = 0;
    if (!state.botActAt) state.botActAt = state.tick + between(config.botThinkTicks, ctx);
    if (state.tick >= state.botActAt) runAction(state, ctx, idx, autoMove(state, idx, ctx));
    return;
  }
  state.botActAt = 0;
  if (!state.turnEndsAt) state.turnEndsAt = state.tick + config.turnTimeoutTicks;
  if (state.tick >= state.turnEndsAt) {
    event(state, 'timeout', { seat: idx });
    const a = adviseMove(state, idx);
    runAction(state, ctx, idx, a.type === 'play' ? a : { type: 'play', i: bestPlay(state, idx, 20, mulberry(state.serial + 1), 0).i });
  }
}

// ---------- table construction ----------

function makeSeat(id, name, kind, temper) {
  return { id, name, kind, temper: temper || null, hand: [], connected: true };
}
export function cleanRules(o, base) {
  const b = base || { size: 4, level: 'boteco', hidden: true };
  const s = o && typeof o === 'object' ? o : {};
  return {
    size: config.sizes.includes(s.size) ? s.size : b.size,
    level: typeof s.level === 'string' && Object.prototype.hasOwnProperty.call(config.levels, s.level) ? s.level : b.level,
    hidden: typeof s.hidden === 'boolean' ? s.hidden : b.hidden,
  };
}

// options (all optional): { rules, names: { [playerId]: displayName }, seating: [playerId | null, ...] }.
// `seating` places people at the table (null is a computer player); without it they sit in the order given.
export function setup(ctx, players, options) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  const o = options && typeof options === 'object' ? options : {};
  const rules = cleanRules(o.rules);
  let ids = (Array.isArray(players) ? players : []).filter((id) => typeof id === 'string' && id.length > 0);
  ids = ids.filter((id, i) => ids.indexOf(id) === i).slice(0, rules.size);
  if (!ids.length) ids = ['player-1'];
  let plan = Array.isArray(o.seating) ? o.seating.slice(0, rules.size).map((id) => (ids.includes(id) ? id : null)) : null;
  if (!plan || ids.some((id) => !plan.includes(id)) || new Set(plan.filter(Boolean)).size !== plan.filter(Boolean).length) plan = ids.slice();
  while (plan.length < rules.size) plan.push(null);
  const names = o.names && typeof o.names === 'object' ? o.names : {};
  let bot = 0;
  const seats = plan.map((id, i) => {
    if (id) {
      const given = typeof names[id] === 'string' ? names[id].trim().slice(0, 16) : '';
      return makeSeat(id, given || (ids.length === 1 ? 'You' : 'Player ' + (i + 1)), 'human');
    }
    const b = config.botRoster[bot++ % config.botRoster.length];
    let bid = 'bot-' + bot;
    while (ids.includes(bid)) bid += 'x';
    return makeSeat(bid, b.name, 'bot', b.temper);
  });
  const state = {
    selfId: ids[0], tick: Number.isFinite(c.tick) ? c.tick : 0, serial: 0, round: 0, rules, seats,
    score: [0, 0], phase: 'playing', dealer: Math.floor(randomFloat(c) * seats.length),
    vira: 0, manilha: 0, table: [], tricks: [], trickSeats: [], played: [], lead: 0, turn: -1,
    stake: 1, raiser: -1, bet: null, special: null, elevenTeam: -1, last: null,
    clearAt: 0, turnEndsAt: 0, botActAt: 0, betEndsAt: 0, handoverEndsAt: 0, ready: [], winner: null, events: [],
  };
  startHand(state, c);
  return state;
}

function applyMembership(state, action, ctx) {
  const idx = seatIndexById(state, action.player);
  if (idx < 0) return;
  const seat = state.seats[idx], was = seat.connected;
  seat.connected = action.connected;
  if (was === seat.connected) return;
  if (state.phase === 'playing' && state.turn === idx && !state.clearAt) {
    if (seat.connected) { state.botActAt = 0; state.turnEndsAt = state.tick + config.turnTimeoutTicks; }
    else { state.turnEndsAt = 0; state.botActAt = state.tick + between(config.botThinkTicks, ctx); }
  }
  if ((state.phase === 'bet' || state.phase === 'eleven') && answering(state, idx)) {
    if (seat.connected) state.betEndsAt = state.tick + config.betTimeoutTicks;
    else state.botActAt = state.tick + between(config.betThinkTicks, ctx);
  }
}

// ---------- public actions ----------

export function validateAction(state, playerId, action) {
  if (!state || !Array.isArray(state.seats) || !action || typeof action !== 'object' || Array.isArray(action)) return false;
  const type = action.type;
  if (type === 'tick') return playerId === null;
  if (type === 'membership') return playerId === null && typeof action.player === 'string' && typeof action.connected === 'boolean';
  if (typeof playerId !== 'string') return false;
  const idx = seatIndexById(state, playerId);
  if (idx < 0) return false;
  if (state.phase === 'handover') return type === 'continue';
  if (state.phase === 'eleven') return answering(state, idx) && (type === 'accept' || type === 'run' || type === 'auto');
  if (state.phase === 'bet') {
    if (!answering(state, idx)) return false;
    return type === 'accept' || type === 'run' || type === 'auto' || (type === 'raise' && state.bet.to < 12);
  }
  if (state.phase !== 'playing' || state.turn !== idx || state.clearAt) return false;
  if (type === 'auto') return true;
  if (type === 'truco') return canCall(state, idx);
  if (type !== 'play') return false;
  if (!Number.isInteger(action.i) || action.i < 0 || action.i >= state.seats[idx].hand.length) return false;
  return !action.hidden || mayHide(state);
}

export function applyAction(state, playerId, action, ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  if (!validateAction(state, playerId, action)) return state;
  if (Number.isFinite(c.tick)) state.tick = Math.max(state.tick || 0, c.tick);
  else if (action.type === 'tick') state.tick += 1;
  if (action.type === 'tick') { runTick(state, c); return state; }
  if (action.type === 'membership') { applyMembership(state, action, c); return state; }
  const idx = seatIndexById(state, playerId);
  if (action.type === 'continue') {
    if (!state.ready.includes(playerId)) state.ready.push(playerId);
    if (state.seats.every((s) => automatic(s) || state.ready.includes(s.id))) startHand(state, c);
    return state;
  }
  runAction(state, c, idx, action.type === 'auto' ? adviseMove(state, idx) : action);
  return state;
}

export function isGameOver(state) {
  const over = !!state && state.phase === 'over';
  return { over, winners: over ? state.seats.filter((s, i) => s.kind === 'human' && teamOf(i) === state.winner).map((s) => s.id) : [] };
}

// ---------- view: what one seat may see ----------

export function viewFor(state, playerId) {
  const you = seatIndexById(state, playerId);
  const iron = state.special === 'iron';
  // On a mão de onze the pair on eleven sees both of its hands until the hand is over.
  const shared = state.special === 'eleven' && you >= 0 && teamOf(you) === state.elevenTeam;
  const mine = you >= 0 && state.phase === 'playing' && state.turn === you && !state.clearAt;
  const asked = you >= 0 && answering(state, you);
  const players = {};
  for (const s of state.seats) if (s.kind === 'human') players[s.id] = { connected: s.connected };
  return {
    selfId: playerId, you, phase: state.phase, round: state.round, tick: state.tick,
    result: state.phase === 'over' && you >= 0 ? (state.winner === teamOf(you) ? 'win' : 'loss') : null,
    rules: { ...state.rules, target: config.target, turnTimeoutTicks: config.turnTimeoutTicks, betTimeoutTicks: config.betTimeoutTicks, tickRate: meta.tickRate },
    seats: state.seats.map((s, i) => ({
      id: s.id, name: s.name, kind: s.kind, temper: s.temper, connected: s.connected, count: s.hand.length,
      // A mão de ferro is played in the dark: nobody sees a card before it lands.
      hand: i === you ? (iron ? s.hand.map(() => -1) : s.hand.slice()) : shared && teamOf(i) === state.elevenTeam ? s.hand.slice() : null,
    })),
    score: state.score.slice(), dealer: state.dealer, vira: state.vira, manilha: state.manilha,
    lead: state.lead, turn: state.turn,
    table: state.table.map((p) => ({ seat: p.seat, card: p.hidden ? -1 : p.card, hidden: p.hidden })),
    tricks: state.tricks.slice(), trickSeats: state.trickSeats.slice(),
    stake: state.stake, raiser: state.raiser, bet: state.bet ? { ...state.bet } : null,
    special: state.special, elevenTeam: state.elevenTeam,
    clearing: !!state.clearAt, canCall: mine && canCall(state, you), mayHide: mine && mayHide(state), asked,
    turnEndsAt: state.turnEndsAt, betEndsAt: state.betEndsAt, handoverEndsAt: state.handoverEndsAt,
    last: state.last ? { ...state.last } : null, winner: state.winner,
    ready: state.ready.includes(playerId),
    advice: (mine || asked) && !iron ? adviceFor(state, you) : null,
    players,
    events: state.events.map((e) => ({ ...e })),
  };
}
