// The lobby protocol: a host and guests over in-memory channels, with a clock the test turns. Run: node tests/room.mjs
import assert from 'node:assert/strict';
import * as L from '../logic.js';
import { createHost, createGuest, channelPair, parseRoomCode, cleanAction, sanitizeView, seatPlan } from '../src/room.js';
const rng = seed => () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 4294967296; };
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
let t = 0, n = 0; const now = () => t;
const host = createHost({ L, hostName: 'Ana', settings: { size: 4, level: 'boteco', hidden: true }, now, random: rng(3) });
const sent = [];
function join(name, resume) {
  const [a, b] = channelPair();
  const spy = { send: x => { sent.push([name, x]); a.send(x); }, close: a.close };
  const port = host.attach(spy); a.onText = port.receive; a.onClose = port.drop;
  const g = createGuest({ channel: b, name, resume, now }); b.onText = x => g.receive(x); b.onClose = () => g.dropped();
  g.start(); return { g, wire: b };
}
const ok = (name, c) => { assert.ok(c, name); n++; console.log('ok  ' + name); };
const bia = join('Bia'), caio = join('Caio'); await flush();
ok('two guests sit in the lobby', bia.g.status === 'lobby' && host.lobby().players.length === 3);
ok('the lobby says who pairs with whom', host.lobby().players.every(p => p.side === 0 || p.side === 1) && host.lobby().table.length === 4);
// Caio asks to sit with Ana; the host moves Bia across.
const me = l => l.players.find(p => p.you);
caio.g.setSide(0); host.setSide(me(bia.g.lobby).n, 1); await flush();
ok('people choose their pair', me(caio.g.lobby).side === 0 && me(bia.g.lobby).side === 1 && me(host.lobby()).side === 0);
host.deal(); await flush();
ok('the table is dealt: three people and one computer player', bia.g.status === 'table' && bia.g.view.seats.length === 4 && bia.g.view.seats.filter(s => s.kind === 'bot').length === 1);
const seatOf = name => host.state.seats.findIndex(s => s.name === name);
ok('partners sit across: Ana with Caio, Bia with the house', seatOf('Ana') % 2 === seatOf('Caio') % 2 && seatOf('Bia') % 2 !== seatOf('Ana') % 2 && bia.g.view.you === seatOf('Bia'));
const caioSeat = seatOf('Caio');
let left = false, back = null, leaks = 0, acted = 0, elevenSeen = 0;
for (let k = 0; k < 60000 && host.state.phase !== 'over'; k++) {
  t += 100; host.pump(); await flush();
  host.act({ type: 'auto' }); if (host.state.phase === 'handover') host.act({ type: 'continue' });
  for (const p of [bia, back || caio]) {
    p.g.pulse(); const v = p.g.view;
    if (!v || p.g.status !== 'table') continue;
    if (v.phase === 'handover' && !v.ready) p.g.act({ type: 'continue' });
    // Nobody ever holds another seat's cards, except the partner's in a mão de onze.
    if (v.phase !== 'handover' && v.phase !== 'over') v.seats.forEach((s, i) => { if (i !== v.you && s.hand && !(v.special === 'eleven' && i % 2 === v.you % 2 && v.elevenTeam === v.you % 2)) leaks++; });
    if (v.special === 'eleven') elevenSeen++;
    if (v.advice) { if (p.g.act(v.advice)) acted++; }
  }
  await flush();
  if (!left && host.state.round === 2 && host.state.phase === 'playing') { left = true; caio.wire.close(); await flush(); ok('a guest who drops is played by the house', host.state.seats[caioSeat].connected === false); }
  if (left && !back && host.state.phase === 'handover') { back = join('Caio', caio.g.secret); await flush(); ok('and gets the same seat back', back.g.view.you === caioSeat && host.state.seats[caioSeat].connected); }
}
ok(`the match is played out over the wire (${acted} guest moves)`, host.state.phase === 'over' && acted > 20);
ok('everyone sees the same winner', bia.g.view.winner === host.state.winner && back.g.view.winner === host.state.winner);
ok('no hidden hand was ever sent', leaks === 0);
ok('actions are rebuilt from scratch', cleanAction({ type: 'play', i: 9 }) === null && cleanAction({ type: 'tick' }) === null && cleanAction({ type: 'membership' }) === null
  && JSON.stringify(cleanAction({ type: 'truco', player: 'p0', extra: 1 })) === '{"type":"truco"}' && JSON.stringify(cleanAction({ type: 'play', i: 2, hidden: 1, x: 3 })) === '{"type":"play","i":2,"hidden":false}');
ok('a hostile view is refused or cleaned', sanitizeView({}) === null && sanitizeView({ phase: 'playing', seats: [{}, {}, {}] }) === null);
ok('codes are read from a bare code, a link and a pasted invitation', ['k7mp-2q', 'botecotruco://join?room=K7MP2Q', 'Vem jogar truco! Código da sala: K7MP2Q'].every(x => parseRoomCode(x).code === 'K7MP2Q') && !!parseRoomCode('hello').error);
const plan = seatPlan([{ id: 'a', side: 0 }, { id: 'b', side: 1 }, { id: 'c', side: 0 }, { id: 'd', side: 0 }], 4);
ok('seats follow the pairs, and a third on one side crosses over', plan.join() === 'a,b,c,d' && seatPlan([{ id: 'a', side: 1 }, { id: 'b', side: 1 }], 2).join() === 'b,a' && seatPlan([{ id: 'a', side: 1 }], 4).join() === ',a,,');
console.log(`${n} passed`);
