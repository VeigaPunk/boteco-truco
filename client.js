// Boteco Truco client: fixed 960x540 stage, screens, the table and its input.
// One session interface drives the table: solo (rules run here from logic.js), host (rules run here, guests play over
// the network through src/room.js) or guest (views arrive from the host). The interface only ever reads a view.
import * as L from './logic.js';
import { createRenderer } from './src/render.js';
import { createAudio } from './src/audio.js';
import { Plates, Played, Hand, tally, make, cardName } from './src/table.js';
import { cardEl } from './src/cards.js';
import { createMusicPlayer } from './src/music.js';
import { createHost, createGuest, cleanName, cleanSettings, parseRoomCode } from './src/room.js';
import { seatSpots } from './src/layout.js';
import { lobbySupported, hostRoom, joinRoom, failureKey, inviteLink } from './src/net.js';
import { t, lang, setLang } from './src/i18n.js';
import { AFFILIATE_URL } from './src/links.js';

const KEY = k => `boteco-truco.${k}`;
const SELF = 'you';
const $ = id => document.getElementById(id);
// The table repaints on every logic tick (10 Hz): write only what changed, so focus and screen readers stay put.
const setText = (el, s) => { s = String(s); if (el.textContent !== s) el.textContent = s; };
const setHidden = (el, h) => { if (el.hidden !== h) el.hidden = h; };
const setDisabled = (el, d) => { if (el.disabled !== d) el.disabled = d; };
const stage = $('stage'), canvas = $('game');
// Every frame starts with the opaque backdrop, so the canvas needs no alpha channel to blend with the page.
const g = canvas.getContext('2d', { alpha: false });

// ---------- persistence ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(KEY(k)); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(KEY(k), JSON.stringify(v)); } catch { /* private mode: play on without saving */ } },
};
// The solo table's rules, plus one choice of this player alone: the star on the manilhas.
const settings = (() => { const s = store.get('settings', {}) || {}; return { ...cleanSettings(s), marks: s.marks !== false }; })();
const saveSettings = () => store.set('settings', settings);
const record = Object.assign({ games: 0, wins: 0, streak: 0, bestStreak: 0 }, store.get('record', {}));

// ---------- words ----------
setLang(store.get('lang', /^pt/i.test(navigator.language || '') ? 'pt' : 'en'));
document.documentElement.lang = lang === 'pt' ? 'pt-BR' : 'en';
for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
for (const el of document.querySelectorAll('[data-a]')) el.setAttribute('aria-label', t(el.dataset.a));
// The rules. These strings carry markup from src/i18n.js only.
{
  const fill = (root, key, n) => { root.replaceChildren(...Array.from({ length: n }, (_, i) => { const li = document.createElement('li'); li.innerHTML = t(key + (i + 1)); return li; })); };
  fill($('intro-rules'), 'intro.', 3); fill($('how-list'), 'how.', 7);
}
// The title's fan of cards: a hand anyone would shout on.
$('logo-cards').append(...[38, 27, 3].map(c => cardEl(c)));
if (AFFILIATE_URL) $('aff').href = AFFILIATE_URL; else $('aff').hidden = true;

// ---------- randomness for the local rules ----------
function mulberry(seed) { return () => { seed = (seed + 0x6d2b79f5) >>> 0; let x = Math.imul(seed ^ (seed >>> 15), seed | 1); x ^= x + Math.imul(x ^ (x >>> 7), x | 61); return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
const freshSeed = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0]; } catch { return (performance.now() * 1000) >>> 0; } };
const ctx = { tick: 0, now: 0, random: mulberry(freshSeed()) };

// ---------- fit: crisp letterboxed stage ----------
// The stage fits inside the safe area (display cut-outs, rounded corners). While a text field has focus and an
// on-screen keyboard shrinks the viewport, the stage keeps its size and slides so the field stays in view.
let pxScale = 1, steady = null, redraw = true; // redraw: resizing cleared the canvas
const frameEl = $('frame');
const insetProbe = document.createElement('div');
insetProbe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;'
  + 'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
document.body.append(insetProbe);
const typingField = () => { const a = document.activeElement; return a instanceof HTMLInputElement && a.type === 'text' && stage.contains(a) ? a : null; };
function fit() {
  const pad = getComputedStyle(insetProbe), px = v => parseFloat(v) || 0;
  const it = px(pad.paddingTop), ir = px(pad.paddingRight), ib = px(pad.paddingBottom), il = px(pad.paddingLeft);
  const W = innerWidth, H = innerHeight, vv = window.visualViewport;
  const visTop = vv ? vv.offsetTop : 0, visH = vv ? Math.min(H - visTop, vv.height) : H;
  const field = typingField();
  const keyboard = !!field && !!steady && W === steady.w && visH < steady.h * 0.85;
  if (!keyboard) steady = { w: W, h: H };
  const aw = W - il - ir, ah = steady.h - it - ib;
  const s = Math.min(aw / 960, ah / 540);
  const x = Math.round(il + (aw - 960 * s) / 2);
  let y = Math.round(it + (ah - 540 * s) / 2);
  if (keyboard) {
    const fr = field.getBoundingClientRect(), sr = stage.getBoundingClientRect(), k = s / (sr.height / 540);
    const top = (fr.top - sr.top) * k, bottom = (fr.bottom - sr.top) * k;
    if (y + top < visTop + 8 || y + bottom > visTop + visH - 8) y = Math.round(visTop + visH / 2 - (top + bottom) / 2);
  }
  frameEl.scrollTop = 0; frameEl.scrollLeft = 0;
  stage.style.transform = `translate(${x}px,${y}px) scale(${s})`;
  Object.assign(canvas.style, { left: x + 'px', top: y + 'px', width: Math.round(960 * s) + 'px', height: Math.round(540 * s) + 'px' });
  const ps = Math.max(1, Math.min(3, s * (devicePixelRatio || 1)));
  if (ps !== pxScale || canvas.width !== Math.round(960 * ps)) { pxScale = ps; canvas.width = Math.round(960 * ps); canvas.height = Math.round(540 * ps); redraw = true; }
}
addEventListener('resize', fit);
window.visualViewport?.addEventListener('resize', fit);
window.visualViewport?.addEventListener('scroll', fit);
document.addEventListener('focusin', () => requestAnimationFrame(fit));
document.addEventListener('focusout', () => setTimeout(fit, 0));
frameEl.addEventListener('scroll', fit);
fit();
// A long press on a touch screen opens no menu (save image, select); text fields keep theirs.
addEventListener('contextmenu', e => { if (!(e.target instanceof HTMLInputElement) && (e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches)) e.preventDefault(); });

// ---------- modules ----------
const renderer = createRenderer(g);
const audio = createAudio();
const plates = new Plates($('seats'));
const hand = new Hand($('hand'), tapCard);
const played = new Played($('played'));
audio.setMuted(store.get('muted', false));
const syncMute = () => { const m = audio.isMuted(); $('mute').classList.toggle('off', m); $('mute').setAttribute('aria-label', t(m ? 'sound.off' : 'sound.on')); };
syncMute();
const ost = createMusicPlayer({ mount: $('music'), store });
ost.setMuted(audio.isMuted());
// The Android wrapper's bridge (share sheet), absent in a browser.
const app = globalThis.BotecoHost;

// ---------- game state ----------
let state = null, view = null, lastEventId = 0, screen = 'title', sawOver = false, lastClockSec = -1, lastClockPct = -1;
// sel: the lifted card; cover: the next card goes face down; tip: the waiter's word, while it stands.
let sel = -1, cover = false, tip = null, dealing = false, flyFrom = null, handSeq = 0;
// How often you chose what the waiter would have, for the result screen.
let count = { moves: 0, same: 0 };
// A guest's own move between sending it and the host's view showing it: the controls wait.
let pending = 0;
let introDone = store.get('intro', 0) >= 1, introOpen = false;
let handNote = '', handNoteUntil = 0; // the last trick's line under the table
let endNoteFrom = 0;                  // the hand's result moves down there once its callout has gone
const timers = new Set();
const later = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); };
const dropTimers = () => { for (const id of timers) clearTimeout(id); timers.clear(); };

// What lies over the table: null, 'menu' or 'help' (How to play, opened from the menu). The screen stays 'table'
// underneath: a solo table waits, an online table plays on.
let overlay = null, closeArmed = false, overlayFrom = null, introFrom = null;
function focusBack(el) {
  if (!el || !el.isConnected || el.disabled || el.closest('[hidden]')) el = $('btn-menu');
  el.focus({ preventScroll: true });
  if (document.activeElement !== el) $('btn-menu').focus({ preventScroll: true });
}

const SCREENS = ['title', 'setup', 'howto', 'result', 'lobby', 'join', 'notice'];
function setScreen(name) {
  setOverlay(null);
  screen = name; stage.dataset.screen = name;
  for (const id of SCREENS) $(id).hidden = id !== name;
  if (name !== 'table') { $('callout').hidden = true; $('shout').hidden = true; $('eleven').hidden = true; closeIntro(); }
  if (name === 'title') { showRecord(); paintResume(); }
  redraw = true;
}

// ---------- sessions ----------
// Every session answers view(), act(action) and tickNow(frac). Solo steps its own rules from the frame loop; host and
// guest sessions are paced by a clock worker, since timers in a background page are throttled.
const solo = {
  kind: 'solo',
  view: () => (state ? L.viewFor(state, SELF, ctx) : null),
  act(action) {
    if (!state) return false;
    ctx.now = ctx.tick * 100;
    if (!L.validateAction(state, SELF, action, ctx)) return false;
    state = L.applyAction(state, SELF, action, ctx);
    refresh();
    return true;
  },
  tickNow: frac => (state?.tick ?? 0) + frac,
};
const hostSession = room => ({ kind: 'host', room, view: () => room.view(), act: a => room.act(a), tickNow: () => room.tickNow() });
const guestSession = room => ({ kind: 'guest', room, view: () => room.view, act: a => room.act(a), tickNow: () => room.tickNow() });
let session = solo;
const inRoom = () => session.kind !== 'solo';

function startTable() {
  leaveRoom();
  ctx.random = mulberry(freshSeed()); ctx.tick = 0; ctx.now = 0;
  state = L.setup(ctx, [SELF], { rules: settings });
  enterTable();
  if (!introDone) openIntro();
}
function logicTick() {
  ctx.tick = (state.tick || 0) + 1; ctx.now = ctx.tick * 100;
  state = L.applyAction(state, null, { type: 'tick' }, ctx);
  refresh();
}

// ---------- the solo match outlives the app ----------
// Saved whenever something happens, so leaving, or Android reclaiming the app, loses nothing: the title offers the
// match again until it is played out or a new one is dealt.
const SAVE_VERSION = 1;
function saveTable() {
  if (session !== solo || !state) return;
  store.set('table', state.phase === 'over' ? null : { v: SAVE_VERSION, state, count });
}
// The saved match, or null when there is none or this version cannot play it on (checked on a copy).
function savedTable() {
  const s = store.get('table', null);
  if (!s || s.v !== SAVE_VERSION || !s.count) return null;
  try {
    const copy = JSON.parse(JSON.stringify(s.state)), c = { tick: copy.tick + 1, now: 0, random: mulberry(1) };
    const v = L.viewFor(copy, SELF, c);
    if (v.phase === 'over' || v.you < 0) return null;
    L.viewFor(L.applyAction(copy, null, { type: 'tick' }, c), SELF, c);
    return s;
  } catch { return null; }
}
function resumeTable() {
  const s = savedTable();
  if (!s) { paintResume(); return; }
  leaveRoom();
  ctx.random = mulberry(freshSeed());
  state = s.state; ctx.tick = state.tick; ctx.now = ctx.tick * 100;
  // The clocks start afresh: nobody comes back to a turn about to run out.
  if (state.turnEndsAt) state.turnEndsAt = state.tick + L.config.turnTimeoutTicks;
  if (state.phase === 'bet' || state.phase === 'eleven') state.betEndsAt = state.tick + L.config.betTimeoutTicks;
  enterTable(true);
  count = s.count;
}
function paintResume() {
  const s = savedTable();
  $('resume').hidden = !s;
  if (s) $('resume').textContent = t('title.resume', { a: s.state.score[0], b: s.state.score[1] });
  $('start').textContent = t(s ? 'title.new' : 'title.play');
  $('start').classList.toggle('brass', !s); $('start').classList.toggle('ghost', !!s);
}
const focusTitle = () => ($('resume').hidden ? $('start') : $('resume')).focus({ preventScroll: true });

// ---------- table menu ----------
function setOverlay(o) {
  if (overlay === o) return;
  const was = overlay;
  if (o && !was) overlayFrom = document.activeElement && document.activeElement !== document.body ? document.activeElement : $('btn-menu');
  overlay = o; closeArmed = false;
  $('tablemenu').hidden = o !== 'menu'; $('howto').hidden = o !== 'help';
  holdTable();
  if (o === 'menu') {
    const k = session.kind;
    $('tm-title').textContent = t(k === 'solo' ? 'menu.solo' : 'menu.room'); $('tm-text').textContent = t(k === 'solo' ? 'menu.solo.d' : 'menu.room.d');
    $('tm-note').textContent = t(`menu.${k}.n`); $('tm-leave').textContent = t(k === 'host' ? 'menu.close' : 'menu.leave');
    (was === 'help' ? $('tm-how') : $('tm-back')).focus({ preventScroll: true });
  } else if (o === 'help') $('how-back').focus({ preventScroll: true });
  else if (was && screen === 'table' && !introOpen) focusBack(overlayFrom);
}
// Under the menu or the first-table card the table cannot be touched or tabbed into.
function holdTable() { for (const id of ['hand', 'acts-left', 'acts-right', 'btn-menu', 'eleven']) $(id).inert = !!overlay || introOpen; }
function openMenu() { if (screen === 'table' && !introOpen) setOverlay('menu'); }
function leaveTable() {
  // Closing a hosted table ends it for everyone: ask once more, in place.
  if (session.kind === 'host' && !closeArmed) {
    closeArmed = true;
    $('tm-leave').textContent = t('menu.sure'); $('tm-note').textContent = t('menu.sure.n');
    return;
  }
  toTitle();
}
// One step back (Escape, and Back in the Android app). False when there is nowhere to go back to, or when going back
// would drop a lobby: the app then goes to the background, like Home.
function goBack() {
  if (ost.closePanel()) return true;
  if (introOpen) { closeIntro(); return true; }
  if (screen === 'table') { if (overlay === 'help') setOverlay('menu'); else if (overlay) setOverlay(null); else openMenu(); return true; }
  if (screen === 'result' && !inRoom()) { toTitle(); return true; }
  const button = { howto: 'how-back', setup: 'setup-back', join: 'join-back', notice: 'notice-ok' }[screen];
  if (button) $(button).click();
  return !!button;
}

// Shared by every session: sit down at a freshly dealt table, or back at a saved one.
function enterTable(resumed = false) {
  dropTimers(); sawOver = false; pending = 0; sel = -1; cover = false; tip = null; handNote = ''; flyFrom = null;
  count = { moves: 0, same: 0 };
  view = session.view();
  if (!view) return;
  const evs = view.events || [];
  lastEventId = resumed && evs.length ? evs[evs.length - 1].id : 0;
  plates.key = ''; hand.clear(); played.clear();
  dealing = resumed;
  setScreen('table');
  audio.unlock(); ost.setScene('table'); ost.unlock();
  refresh();
}
function send(action) {
  if (!view || screen !== 'table' || pending) return false;
  const ok = session.act(action);
  // A guest's move goes over the network: the controls wait until the host's view shows it, two seconds at most.
  if (ok && session.kind === 'guest') { pending = lastEventId + 1; const mark = pending; later(2000, () => { if (pending === mark) { pending = 0; paintTable(); } }); }
  return ok;
}

// ---------- view to interface ----------
const nameOf = i => (i === view.you ? t('you') : view.seats[i]?.name ?? '?');
const mySide = team => (view.you < 0 ? team === 0 : team === L.teamOf(view.you));
const shoutWord = n => t('shout.' + n);
const duel = () => view.seats.length === 2;
// A side by name, for someone watching: the player at a table of two, otherwise the pair.
const sideName = team => (duel() ? view.seats[team].name : t(team === 0 ? 'lobby.pair1' : 'lobby.pair2'));
// How a hand ended, in words: the callout over the table and, while the result stands, the line under it.
function endLine(team, n, reason) {
  if (team < 0 || reason === 'draw') return t('call.draw');
  const kind = reason === 'run' ? 'call.run' : reason === 'elevenRun' ? 'call.elevenRun' : 'call.win';
  if (view.you < 0) return t(kind + 'Who', { n, who: sideName(team), other: sideName(1 - team) });
  const ours = mySide(team);
  if (duel()) return t(kind + (ours ? 'You' : 'Name'), { n, name: view.seats[1 - view.you].name });
  return t(kind + (ours ? 'Us' : 'Them'), { n });
}
// A seat's sounds come from its side of the table.
const panOf = i => { const s = seatSpots(view.seats.length, view.you)[i]; return s && !s.self ? ((s.x - 480) / 480) * 0.8 : 0; };
function callout(text, cls = '', ms = 1800) {
  const c = $('callout');
  c.className = 'tbl ' + cls; c.textContent = text; c.hidden = false;
  c.style.animation = 'none'; void c.offsetWidth; c.style.animation = '';
  clearTimeout(callout.id); callout.id = setTimeout(() => { c.hidden = true; }, ms);
}
// The shout across the table: TRUCO! SEIS! NOVE! DOZE!
function shout(n, side) {
  const el = $('shout');
  el.className = `tbl ${side} n${n}`; el.firstChild.textContent = shoutWord(n).toUpperCase(); el.hidden = false;
  el.style.animation = 'none'; el.firstChild.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; el.firstChild.style.animation = '';
  stage.classList.remove('shake'); void stage.offsetWidth; stage.classList.add('shake');
  clearTimeout(shout.id); shout.id = setTimeout(() => { el.hidden = true; stage.classList.remove('shake'); }, 1500);
}
const canBuzz = !app && typeof navigator.vibrate === 'function';
function buzz(p) { if (canBuzz && !audio.isMuted()) { try { navigator.vibrate(p); } catch { /* not allowed yet */ } } }

function refresh() {
  const next = session.view();
  if (!next) return;
  view = next;
  const fresh = (view.events || []).filter(e => e.id > lastEventId);
  if (fresh.length) { lastEventId = fresh[fresh.length - 1].id; pending = 0; }
  // After a long gap (an online table in the background) only the tail animates.
  const quiet = Math.max(0, fresh.length - 10);
  plates.update(view);
  fresh.forEach((e, i) => { if (i >= quiet) onEvent(e); else if (e.kind === 'hand') newHand(); });
  paintTable(fresh.length > 0 && !quiet);
  if (view.phase === 'over' && !sawOver) { sawOver = true; countMatch(); later(2800, showResult); }
  if (fresh.length) saveTable();
}
// The last hand's callout does not hang over the new deal.
function newHand() { handSeq++; sel = -1; cover = false; tip = null; dealing = true; handNote = ''; plates.hush(); clearTimeout(callout.id); $('callout').hidden = true; }

function onEvent(e) {
  const me = e.seat === view.you && view.you >= 0;
  switch (e.kind) {
    case 'hand':
      newHand(); audio.sfx('deal'); later(140, () => audio.sfx('deal')); later(280, () => audio.sfx('deal'));
      if (e.special === 'iron') callout(t('call.iron'), 'red', 2200);
      else if (e.special === 'eleven') { if (!(view.you >= 0 && mySide(view.elevenTeam))) callout(t('call.eleven'), 'red', 1800); } // your own pair gets the card with the choice instead
      else if (e.round === 1) callout(t('call.hand1'), '', 1200);
      break;
    case 'turn':
      sel = -1; tip = null;
      if (me) { audio.sfx('turn'); $('sr').textContent = `${t('sr.turn')} ${myHand().map(c => cardName(c, view)).join(', ')}`; }
      break;
    case 'play': audio.sfx('play', panOf(e.seat)); break;
    case 'trick':
      handNote = e.seat < 0 ? t('hint.trickTie') : me ? t('hint.trickYou') : t('hint.trick', { name: nameOf(e.seat) }); handNoteUntil = performance.now() + 1500;
      later(260, () => { audio.sfx(e.seat < 0 ? 'pass' : mySide(e.team) ? 'out' : 'bad'); });
      if (e.seat < 0) callout(t('call.tie'), '', 1100);
      break;
    case 'truco':
      tip = null; cover = false;
      shout(e.count, mySide(e.team) ? 'us' : 'them');
      plates.say(e.seat, shoutWord(e.count), 'loud', 2400);
      audio.sfx('truco', panOf(e.seat)); buzz(e.count > 3 ? [40, 40, 90] : 70);
      break;
    case 'opinion': later(700, () => plates.say(e.seat, t(e.say === 'raise' ? 'say.opRaise' : e.say === 'run' ? 'say.opRun' : 'say.opAccept'), '', 2600)); break;
    case 'accept': plates.say(e.seat, t('say.accept'), '', 1800); callout(t('call.accept', { n: e.count }), 'good', 1500); audio.sfx('glass'); break;
    case 'run': plates.say(e.seat, t('say.run'), '', 1800); break;
    case 'elevenPlay': plates.say(e.seat, t('say.play11'), '', 2000); audio.sfx('glass'); break;
    case 'elevenRun': plates.say(e.seat, t('say.run11'), '', 2000); break;
    case 'timeout': audio.sfx('timeout'); callout(me ? t('call.timeoutYou') : t('call.timeout', { name: nameOf(e.seat) }), 'red', 1800); break;
    case 'end': {
      const ours = e.team >= 0 && mySide(e.team), seated = view.you >= 0, hand = handSeq;
      endNoteFrom = performance.now() + 3000;
      later(e.reason === 'tricks' || e.reason === 'draw' ? 700 : 500, () => {
        // Everybody may have asked for the next hand already.
        if (!view || hand !== handSeq) return;
        callout(endLine(e.team, e.count, e.reason), e.team < 0 || !seated ? '' : ours ? 'good' : 'red', 2300);
        if (e.team >= 0) { audio.sfx(ours ? 'win1' : 'lose1'); bump(ours ? 'us' : 'them'); }
      });
      break;
    }
  }
}
function bump(side) { const el = $('board').querySelector('.' + side); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }

// ---------- what you may do now ----------
const myTurn = () => !!view && view.phase === 'playing' && view.you >= 0 && view.turn === view.you && !view.clearing && !pending;
const asked = () => !!view && view.asked && !pending;
const myHand = () => view?.seats[view.you]?.hand || [];
const nextShout = () => (view.bet ? L.nextStake(view.bet.to) : L.nextStake(view.stake));

function tapCard(i) {
  if (screen !== 'table' || overlay || introOpen || !myTurn()) return;
  if (cover && view.mayHide) { play(i, true); return; }
  if (sel === i) { play(i, false); return; }
  sel = i; audio.sfx('pick'); paintTable();
}
function play(i, hidden) {
  const from = hand.spot(i);
  if (!act({ type: 'play', i, hidden })) return;
  flyFrom = from; sel = -1; cover = false;
  paintTable(true);
}
// Sends a decision and counts it against the waiter's word.
function act(a) {
  const w = view.advice;
  const same = !!w && w.type === a.type && (a.type !== 'play' || w.i === a.i);
  count.moves++; if (same) count.same++;
  if (!send(a)) { count.moves--; if (same) count.same--; return false; }
  tip = null;
  return true;
}
function doTruco() { if (myTurn() && view.canCall) { sel = -1; act({ type: 'truco' }); } }
function answer(type) { if (asked()) { act({ type }); paintTable(); } }
function toggleCover() {
  if (!myTurn() || !view.mayHide) return;
  cover = !cover; sel = -1; audio.sfx('pick'); paintTable();
}
function askAdvice() {
  if (!(myTurn() || asked()) || !view.advice) return;
  tip = view.advice; cover = false;
  if (tip.type === 'play') sel = tip.i;
  audio.sfx('click'); paintTable();
  const b = tip.type === 'truco' ? $('btn-truco') : tip.type === 'raise' ? $('btn-raise') : tip.type === 'accept' ? (view.phase === 'eleven' ? $('el-play') : $('btn-accept')) : tip.type === 'run' ? (view.phase === 'eleven' ? $('el-run') : $('btn-run')) : null;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) b?.animate([{ translate: '0 0' }, { translate: '0 -6px' }, { translate: '0 0' }], { duration: 300, iterations: 2 });
}

// ---------- painting the table ----------
function hintText() {
  const v = view;
  if ((v.phase === 'handover' || v.phase === 'over') && v.last) return performance.now() >= endNoteFrom ? endLine(v.last.team, v.last.value, v.last.reason) : '';
  if (v.you < 0) return t('hint.watch');
  if (v.phase === 'eleven') return v.asked ? t(duel() ? 'hint.eleven2' : 'hint.eleven') : duel() ? t('hint.elevenName', { name: v.seats[1 - v.you].name }) : t('hint.elevenThem');
  if (v.phase === 'bet' && v.bet) {
    const what = shoutWord(v.bet.to).toUpperCase();
    if (v.asked) return t(v.bet.to >= 12 ? 'hint.askedLast' : 'hint.asked', { name: nameOf(v.bet.by), what, n: v.bet.to });
    return duel() ? t('hint.waiting', { name: v.seats[1 - v.you].name }) : t('hint.waitingThem');
  }
  if (v.phase !== 'playing') return '';
  if (v.clearing || performance.now() < handNoteUntil) return handNote;
  if (v.turn === v.you) {
    if (v.special === 'iron') return t('hint.iron');
    if (cover) return t('hint.hidden');
    if (sel >= 0) return t('hint.again');
    return t(v.table.length ? 'hint.follow' : 'hint.lead');
  }
  return v.turn >= 0 ? t('hint.turn', { name: nameOf(v.turn) }) : '';
}
function tipText() {
  if (!tip) return t('btn.advice');
  if (view.phase === 'eleven') return t(tip.type === 'run' ? 'advice.run11' : 'advice.play11');
  if (tip.type === 'truco' || tip.type === 'raise') return t('advice.' + tip.type, { what: shoutWord(nextShout()) });
  return t('advice.' + tip.type);
}
function paintBoard() {
  const v = view, us = v.you < 0 ? 0 : L.teamOf(v.you), solo2 = v.seats.length === 2;
  setText($('bd-us-l'), v.you < 0 ? sideName(0) : solo2 ? t('you') : t('us'));
  setText($('bd-them-l'), v.you < 0 ? sideName(1) : solo2 ? v.seats[1 - v.you].name : t('them'));
  $('board').classList.toggle('wide', v.you < 0 || solo2);
  setText($('bd-us'), v.score[us]); setText($('bd-them'), v.score[1 - us]);
  tally($('bd-us-t'), v.score[us]); tally($('bd-them-t'), v.score[1 - us]);
  setText($('bd-hand'), t('hud.hand', { n: v.round }));
  $('board').setAttribute('aria-label', `${t('aria.score')}: ${$('bd-us-l').textContent} ${v.score[us]}, ${$('bd-them-l').textContent} ${v.score[1 - us]}`);
}
function paintVira() {
  const v = view, root = $('vira-cards'), key = v.round + ':' + v.vira;
  if (root.key !== key) {
    root.key = key;
    const deck = cardEl(-1), deck2 = cardEl(-1), vira = cardEl(v.vira);
    deck.classList.add('deck'); deck2.classList.add('deck', 'under'); vira.classList.add('vira');
    vira.setAttribute('role', 'img'); vira.setAttribute('aria-label', `${t('hud.vira')}: ${cardName(v.vira)}`);
    root.replaceChildren(vira, deck2, deck);
  }
  setText($('vira-label'), t('hud.manilha', { r: L.RANKS[v.manilha] }));
}
function paintTable(animate = false) {
  if (!view || screen !== 'table') return;
  const v = view, turn = myTurn(), ask = asked(), cards = myHand();
  const live = v.phase !== 'handover' && v.phase !== 'over';
  if (sel >= cards.length) sel = -1;
  if (!turn) { sel = -1; cover = false; }
  if (!v.mayHide) cover = false;
  stage.classList.toggle('marks', settings.marks);
  paintBoard(); paintVira();
  setText($('stake-n'), v.bet ? v.bet.to : v.stake);
  $('stake').classList.toggle('hot', v.stake > 1 || !!v.bet); $('stake').classList.toggle('asking', !!v.bet);
  [...$('pips').children].forEach((p, i) => { const w = v.tricks[i]; p.className = w === undefined ? '' : w < 0 ? 'tie' : mySide(w) ? 'us' : 'them'; });
  // Your hand first: the flight to the table starts where the card lay.
  const deal = dealing; dealing = false;
  hand.update(cards, sel, v, { deal, live: turn, cover, tip: tip?.type === 'play' && turn ? tip.i : -1 });
  played.update(v, animate, flyFrom); flyFrom = null;
  // Controls.
  setText($('hint'), hintText());
  $('bar').classList.toggle('mine', turn || ask);
  const seated = v.you >= 0;
  setHidden($('acts-left'), !seated || !live);
  setDisabled($('btn-advice'), !(turn || ask) || !v.advice);
  $('btn-advice').classList.toggle('said', !!tip && (turn || ask));
  setText($('btn-advice'), tip && (turn || ask) ? tipText() : t('btn.advice'));
  setHidden($('btn-hide'), !v.rules.hidden || !!v.special);
  setDisabled($('btn-hide'), !turn || !v.mayHide);
  $('btn-hide').classList.toggle('on', cover); $('btn-hide').setAttribute('aria-pressed', String(cover));
  setText($('btn-hide'), t(cover ? 'btn.hideOn' : 'btn.hide'));
  const betAsk = ask && v.phase === 'bet';
  setHidden($('acts-right'), !seated);
  setHidden($('btn-truco'), !live || betAsk || !!v.special);
  setHidden($('answers'), !betAsk);
  setText($('btn-truco'), shoutWord(L.nextStake(v.stake)));
  $('btn-truco').dataset.n = L.nextStake(v.stake);
  setDisabled($('btn-truco'), !turn || !v.canCall);
  if (betAsk) {
    setHidden($('btn-raise'), v.bet.to >= 12);
    setText($('btn-raise'), shoutWord(nextShout())); $('btn-raise').dataset.n = nextShout();
  }
  setHidden($('btn-continue'), v.phase !== 'handover');
  setText($('btn-continue'), t(v.ready ? 'btn.waiting' : 'btn.next')); setDisabled($('btn-continue'), v.ready);
  paintEleven();
}
// Mão de onze: the pair's cards side by side, and the choice.
function paintEleven() {
  const v = view, el = $('eleven'), show = v.phase === 'eleven' && v.asked && !introOpen;
  if (!show) { setHidden(el, true); el.key = ''; return; }
  const key = v.round + ':' + v.vira, fresh = el.key !== key || el.hidden;
  if (el.key !== key) {
    el.key = key;
    const partner = v.seats.findIndex((s, i) => i !== v.you && Array.isArray(s.hand));
    const mini = (c, label) => { const d = cardEl(c); if (L.rankOf(c) === v.manilha) d.classList.add('manilha'); d.setAttribute('role', 'img'); d.setAttribute('aria-label', label); return d; };
    $('el-text').textContent = t(partner >= 0 ? 'eleven.text' : 'eleven.text2');
    // The card covers the middle of the table, so it shows the vira itself.
    $('el-vira-cap').textContent = t('eleven.vira', { r: L.RANKS[v.manilha] });
    $('el-vira-card').replaceChildren(mini(v.vira, `${t('hud.vira')}: ${cardName(v.vira)}`));
    $('el-partner').hidden = partner < 0; el.classList.toggle('alone', partner < 0);
    if (partner >= 0) {
      $('el-who').textContent = t('eleven.partner', { name: nameOf(partner) });
      $('el-cards').replaceChildren(...v.seats[partner].hand.map(c => mini(c, cardName(c, v))));
    }
  }
  // Shown again after a visit to the title screen, too.
  setHidden(el, false);
  if (fresh && !overlay) $('el-play').focus({ preventScroll: true });
}
// Your clock is the hint pill itself: it drains as the time goes, and turns red for the last seconds.
function updateClock(frac) {
  const turn = myTurn(), ask = asked(), bar = $('bar');
  if (!turn && !ask) { if (lastClockPct !== -1) { lastClockPct = -1; bar.classList.remove('hurry'); bar.style.removeProperty('--left'); } return; }
  const ends = ask ? view.betEndsAt : view.turnEndsAt, total = ask ? view.rules.betTimeoutTicks : view.rules.turnTimeoutTicks;
  const left = Math.max(0, ends - session.tickNow(frac));
  const pct = Math.round(Math.min(1, left / total) * 500) / 5;
  if (pct !== lastClockPct) { lastClockPct = pct; bar.style.setProperty('--left', pct + '%'); }
  const sec = Math.ceil(left / view.rules.tickRate);
  bar.classList.toggle('hurry', sec <= 8);
  if (sec !== lastClockSec) { if (sec <= 5 && sec > 0) audio.sfx('tick'); lastClockSec = sec; }
}

// ---------- first table ----------
// The first match is dealt under a short card with the rules that matter at once; the table waits until it is closed.
function openIntro() { introOpen = true; introFrom = document.activeElement; holdTable(); $('intro').hidden = false; $('callout').hidden = true; paintChoices(); $('intro-go').focus({ preventScroll: true }); }
function closeIntro() {
  if (!introOpen) return;
  introOpen = false; introDone = true; holdTable(); $('intro').hidden = true; store.set('intro', 1);
  if (view && screen === 'table') paintTable();
  if (screen === 'table') focusBack(introFrom);
}

// ---------- choices shared by the setup screen, the first-table card and the lobby ----------
const CHOICES = { level: Object.keys(L.config.levels), size: L.config.sizes };
const roomRules = () => (session.kind === 'host' ? session.room.settings : session.kind === 'guest' ? session.room.lobby?.settings : null);

for (const root of document.querySelectorAll('[data-choice]')) {
  const k = root.dataset.choice;
  root.setAttribute('role', 'radiogroup'); root.setAttribute('aria-label', t(k));
  for (const v of CHOICES[k]) {
    const b = make('button', 'pick', t(`${k}.${v}`));
    b.type = 'button'; b.value = v; b.setAttribute('role', 'radio');
    b.addEventListener('click', () => choose(k, v, 'room' in root.dataset));
    root.append(b);
  }
}
function choose(k, v, room) {
  audio.unlock(); audio.sfx('pick');
  if (room) { hostSet({ [k]: v }); return; }
  if (settings[k] === v) return;
  settings[k] = v; saveSettings();
  // On the first-table card nothing has been played yet: deal again at the chosen level.
  if (introOpen) startTable(); else paintChoices();
}
function paintChoices() {
  for (const root of document.querySelectorAll('[data-choice]')) {
    const s = 'room' in root.dataset ? roomRules() : settings;
    if (s) for (const b of root.children) { const on = b.value === String(s[root.dataset.choice]); b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }
  }
  for (const n of document.querySelectorAll('[data-note]')) n.textContent = t(`${n.dataset.note}.${settings[n.dataset.note]}.d`);
}
function check(cls, key, on, change, note) {
  const l = make('label', cls), i = document.createElement('input');
  i.type = 'checkbox'; i.checked = on; i.addEventListener('change', () => { audio.sfx('pick'); change(i.checked); });
  l.append(i, make('span', '', t(key)));
  if (note) l.append(make('small', '', t(key + '.d')));
  return l;
}

// ---------- setup screen ----------
function showSetup() {
  const toggle = (k, key) => check('toggle', key, settings[k], on => { settings[k] = on; saveSettings(); }, true);
  $('setup-toggles').replaceChildren(toggle('hidden', 'rule.hidden'), toggle('marks', 'rule.manilhas'));
  paintChoices();
  if (screen !== 'setup') setScreen('setup');
}

// ---------- result ----------
// The personal record counts solo matches only, and counts them the moment they end.
function countMatch() {
  if (inRoom() || !view) return;
  record.games++;
  if (view.result === 'win') { record.wins++; record.streak++; record.bestStreak = Math.max(record.bestStreak, record.streak); } else record.streak = 0;
  store.set('record', record);
}
function showResult() {
  if (screen !== 'table' || view?.phase !== 'over') return;
  const v = view, seated = v.you >= 0, win = v.result === 'win', two = v.seats.length === 2;
  const us = seated ? L.teamOf(v.you) : 0;
  $('result').classList.toggle('win', seated && win); $('result').classList.toggle('loss', seated && !win);
  $('res-title').textContent = !seated ? t('res.watch') : win ? t(two ? 'res.win2' : 'res.win') : two ? t('res.loss2', { name: v.seats[1 - v.you].name }) : t('res.loss');
  $('res-us-l').textContent = $('bd-us-l').textContent; $('res-them-l').textContent = $('bd-them-l').textContent;
  $('res-us').textContent = v.score[us]; $('res-them').textContent = v.score[1 - us];
  $('res-board').classList.toggle('won', seated && win);
  $('res-detail').textContent = [t(v.round === 1 ? 'res.hand1' : 'res.hands', { n: v.round }), seated && count.moves ? t('res.review', { a: count.same, b: count.moves }) : ''].join(' ');
  const k = session.kind;
  $('again').hidden = k === 'guest'; $('res-setup').hidden = k !== 'solo'; $('res-lobby').hidden = k !== 'host'; $('res-wait').hidden = k !== 'guest';
  $('res-title-btn').textContent = t(k === 'host' ? 'lobby.close' : k === 'guest' ? 'menu.leave' : 'res.title');
  if (seated) audio.sfx(win ? 'win' : 'lose');
  setScreen('result');
  (k === 'guest' ? $('res-title-btn') : $('again')).focus({ preventScroll: true });
}
function showRecord() {
  $('title-record').textContent = record.games ? t('record', { w: record.wins, g: record.games, s: record.bestStreak }) : '';
}

// ---------- online tables ----------
const roomParam = new URLSearchParams(location.search).get('room');
let roomCode = null, roomNet = null, seenDeal = 0, clock = null, joinAttempt = 0, noticeRetry = null;
const savedName = () => cleanName(store.get('name', ''), '');

// A worker timer keeps firing at 10 Hz in a background tab, where page timers are throttled; the host still derives
// its ticks from elapsed time, so a late timer only means a catch-up.
function startClock(fn) {
  stopClock();
  try {
    const url = URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 100);'], { type: 'text/javascript' }));
    const w = new Worker(url);
    URL.revokeObjectURL(url);
    w.onmessage = fn;
    clock = { stop: () => w.terminate() };
  } catch {
    const id = setInterval(fn, 100);
    clock = { stop: () => clearInterval(id) };
  }
}
function stopClock() { if (clock) { clock.stop(); clock = null; } }

// Ends any room session (closing it for guests when hosting) and returns to solo.
function leaveRoom() {
  if (!inRoom()) return;
  const r = session.room;
  r.onChange = null;
  if (session.kind === 'host') r.close(); else if (r.status !== 'closed' && r.status !== 'refused') r.leave();
  if (roomNet) { roomNet.close(); roomNet = null; }
  stopClock(); dropTimers();
  session = solo; state = null; view = null; roomCode = null; seenDeal = 0;
}
function toTitle() {
  leaveRoom(); joinAttempt++; dropTimers();
  // Back at the title the invitation is spent: a reload should not rejoin.
  if (location.search) history.replaceState(null, '', location.pathname);
  ost.setScene('intro');
  view = null;
  setScreen('title'); focusTitle();
}
function showNotice(title, text, retry = null) {
  $('notice-title').textContent = title; $('notice-text').textContent = text;
  $('notice-retry').hidden = !retry; noticeRetry = retry;
  setScreen('notice');
  (retry ? $('notice-retry') : $('notice-ok')).focus();
}

async function createLobby() {
  leaveRoom();
  const room = createHost({ L, hostName: savedName() || t('lobby.host'), settings: cleanSettings(store.get('lobby', null), cleanSettings(settings)), now: () => performance.now(), random: mulberry(freshSeed()) });
  session = hostSession(room); seenDeal = 0; roomCode = null;
  room.onChange = onRoom;
  startClock(() => room.pump());
  showLobby();
  try {
    const net = await hostRoom({ attach: ch => room.attach(ch), onTrouble: x => console.debug('lobby: ' + x) });
    if (session.room !== room) { net.close(); return; }
    roomNet = net; roomCode = net.code;
    paintLobby();
    $('invite-copy').focus();
  } catch (e) {
    if (session.room !== room) return;
    leaveRoom();
    showNotice(t('notice.noLobby'), t(failureKey(e, 'host')), createLobby);
  }
}

async function joinLobby() {
  const r = parseRoomCode($('join-input').value);
  if (r.error) {
    $('join-status').textContent = t(r.error === 'empty' ? 'join.empty' : 'join.format');
    $('join-input').setAttribute('aria-invalid', 'true'); $('join-input').focus();
    return;
  }
  const code = r.code, name = cleanName($('join-name').value, '');
  $('join-input').value = code; $('join-input').removeAttribute('aria-invalid');
  if (!name) { $('join-status').textContent = t('join.noName'); $('join-name').focus(); return; }
  store.set('name', name);
  // The code becomes the page's invitation: a reload goes back to the same seat.
  history.replaceState(null, '', location.pathname + '?room=' + code);
  leaveRoom();
  const attempt = ++joinAttempt, saved = store.get('room', null);
  const resume = saved && saved.code === code && typeof saved.secret === 'string' ? saved.secret : undefined;
  const busy = b => { for (const id of ['join-go', 'join-name', 'join-input']) $(id).disabled = b; };
  busy(true); $('join-status').textContent = t('join.going');
  let room = null;
  try {
    const ch = await joinRoom({ code, onText: x => room?.receive(x), onClose: () => room?.dropped() });
    if (attempt !== joinAttempt) { ch.close(); return; }
    room = createGuest({ channel: ch, name, resume, now: () => performance.now() });
    roomNet = ch; session = guestSession(room); seenDeal = 0; roomCode = code;
    room.onChange = onRoom;
    startClock(() => room.pulse());
    room.start();
  } catch (e) {
    if (attempt === joinAttempt) showNotice(t('notice.noJoin'), t(failureKey(e, 'guest')), () => { showJoin(code); joinLobby(); });
  } finally { if (attempt === joinAttempt) busy(false); }
}

// Host and guest rooms call this whenever something changed.
function onRoom() {
  const r = session.room;
  if (!r) return;
  if (session.kind === 'guest') {
    if (r.secret && r.secret !== store.get('room', null)?.secret) store.set('room', { code: roomCode, secret: r.secret });
    if (r.status === 'refused' || r.status === 'closed') { roomEnded(r); return; }
    if (r.status === 'joining') return;
  }
  const table = session.kind === 'host' ? r.mode === 'table' : r.status === 'table';
  const deal = session.kind === 'host' ? r.deals : r.deal;
  if (table) {
    if (deal !== seenDeal) { seenDeal = deal; enterTable(); }
    else if (screen === 'table') refresh();
  } else if (screen !== 'lobby') showLobby();
  else paintLobby();
}
function roomEnded(r) {
  // A guest whose own network dropped sees the same close as a host leaving; its seat stays saved so the code rejoins.
  const code = roomCode, name = savedName(), reason = r.reason, offline = navigator.onLine === false;
  if ((reason === 'closed' || reason === 'replaced' || reason === 'version') && !offline) store.set('room', null);
  leaveRoom();
  const known = { full: ['notice.full', 'notice.full.d'], replaced: ['notice.replaced', 'notice.replaced.d'], version: ['notice.version', 'notice.version.d'], lost: ['notice.noJoin', 'notice.lost.d'] };
  const [a, b] = known[reason] || (offline ? ['notice.offline', 'notice.offline.d'] : ['notice.left', 'notice.left.d']);
  const retry = reason === 'host-left' || reason === 'lost' || reason === 'left' || (!known[reason] && offline);
  showNotice(t(a), t(b), retry && code ? () => { showJoin(code); $('join-name').value = name; joinLobby(); } : null);
}

function showLobby() {
  dropTimers(); ost.setScene('intro');
  view = null;
  $('lobby-name').value = savedName();
  setScreen('lobby');
  paintLobby();
}
function paintLobby() {
  if (!inRoom()) return;
  const host = session.kind === 'host', r = session.room, l = host ? r.lobby() : r.lobby;
  $('lobby-title').textContent = t(host ? 'lobby.yours' : 'lobby.theirs');
  $('lobby-code').textContent = roomCode || '\u2026';
  $('invite-copy').disabled = $('invite-share').disabled = !roomCode;
  if (!copyInvite.id) $('invite-copy').textContent = t('lobby.copy');
  $('invite-share').hidden = !canShare();
  $('lobby-start').hidden = !host; $('lobby-start').disabled = !roomCode;
  $('lobby-leave').textContent = t(host ? 'lobby.close' : 'lobby.leave');
  $('lobby-status').textContent = t(!host ? 'lobby.guest.s' : roomCode ? 'lobby.host.s' : 'lobby.opening');
  if (!l) return;
  $('lobby-count').textContent = t('lobby.count', { a: l.players.filter(p => p.connected).length });
  // The table as it would be dealt: one column a pair, people first-come, the computer in the empty seats.
  const key = JSON.stringify([l.players, l.table, l.settings, host, lang]);
  if ($('lobby-pairs').key !== key) {
    $('lobby-pairs').key = key;
    const size = l.table.length, two = size === 2;
    const row = seat => {
      const p = l.players.find(x => x.seat === seat), li = make('li', p ? (p.connected ? '' : 'away') : 'bot');
      li.append(make('span', 'pl-name', p ? p.name : l.table[seat]?.name ?? '?'));
      if (!p) li.append(make('span', 'pl-tag', t('lobby.bot')));
      if (p?.host) li.append(make('span', 'pl-tag host', t('lobby.tagHost')));
      if (p?.you) li.append(make('span', 'pl-tag you', t('lobby.tagYou')));
      if (p && !p.connected) li.append(make('span', 'pl-tag', t('lobby.tagAway')));
      if (p && (host || p.you)) {
        const b = make('button', 'swap', '\u21c4'); b.type = 'button'; b.setAttribute('aria-label', `${t('lobby.swap')}: ${p.name}`);
        b.addEventListener('click', () => { audio.sfx('pick'); if (host) r.setSide(p.n, 1 - p.side); else r.setSide(1 - p.side); });
        li.append(b);
      }
      return li;
    };
    const col = side => {
      const d = make('div', 'pair ' + (side ? 'them' : 'us')), ul = make('ul');
      d.append(make('h3', '', t(two ? (side ? 'lobby.side2' : 'lobby.side1') : side ? 'lobby.pair2' : 'lobby.pair1')), ul);
      for (let s = side; s < size; s += 2) ul.append(row(s));
      return d;
    };
    const watching = l.players.filter(p => p.seat < 0 && p.connected);
    const extra = watching.length ? [make('p', 'lb-watch', `${t('lobby.watching')}: ${watching.map(p => (p.you ? `${p.name} (${t('lobby.tagYou')})` : p.name)).join(', ')}`)] : [];
    $('lobby-pairs').replaceChildren(col(0), make('span', 'vs', 'x'), col(1), ...extra);
    $('lobby-toggles').replaceChildren((() => { const c = check('lb-check', 'rule.hidden', l.settings.hidden, on => hostSet({ hidden: on })); c.firstChild.disabled = !host; return c; })());
    paintChoices();
  }
  for (const root of document.querySelectorAll('[data-room]')) { root.classList.toggle('readonly', !host); for (const b of root.children) b.tabIndex = host ? 0 : -1; }
}
function hostSet(patch) {
  if (session.kind !== 'host') return;
  const s = cleanSettings({ ...session.room.settings, ...patch });
  store.set('lobby', s); session.room.setSettings(s);
}
function commitName() {
  const name = cleanName($('lobby-name').value, '');
  $('lobby-name').value = name || savedName();
  if (!name || name === savedName()) return;
  store.set('name', name); session.room?.setName(name);
}
const invitation = () => `${t('invite', { code: roomCode })}\n${inviteLink(roomCode)}`;
async function copyInvite() {
  if (!roomCode) return;
  let ok = false;
  try { await navigator.clipboard.writeText(invitation()); ok = true; } catch {
    const box = document.createElement('textarea');
    box.value = invitation(); box.style.cssText = 'position:fixed;left:0;top:0;opacity:0'; document.body.append(box); box.select();
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    box.remove();
  }
  $('invite-copy').textContent = t(ok ? 'lobby.copied' : 'lobby.copyFail');
  clearTimeout(copyInvite.id); copyInvite.id = setTimeout(() => { copyInvite.id = 0; $('invite-copy').textContent = t('lobby.copy'); }, 1600);
}
// Inside the Android app the phone's share sheet; otherwise the browser's, where there is one. Copy stays either way.
const canShare = () => typeof app?.share === 'function' || typeof navigator.share === 'function';
async function shareInvite() {
  if (!roomCode) return;
  if (typeof app?.share === 'function') { app.share(invitation()); return; }
  try { await navigator.share({ title: 'Boteco Truco', text: invitation() }); } catch { /* dismissed: Copy still works */ }
}
function showJoin(code = '') {
  for (const id of ['join-go', 'join-name', 'join-input']) $(id).disabled = false;
  $('join-input').value = code; $('join-name').value = savedName(); $('join-status').textContent = '';
  $('join-input').removeAttribute('aria-invalid');
  setScreen('join');
  (code && !savedName() ? $('join-name') : $('join-input')).focus();
}

// ---------- buttons ----------
const on = (id, fn) => $(id).addEventListener('click', e => { audio.unlock(); audio.sfx('click'); fn(e); });
on('btn-menu', openMenu); on('tm-back', () => setOverlay(null)); on('tm-how', () => setOverlay('help')); on('tm-leave', leaveTable);
$('btn-truco').addEventListener('click', doTruco); $('btn-raise').addEventListener('click', () => answer('raise'));
on('btn-accept', () => answer('accept')); on('btn-run', () => answer('run'));
on('el-play', () => answer('accept')); on('el-run', () => answer('run'));
on('btn-continue', () => { send({ type: 'continue' }); paintTable(); });
$('btn-hide').addEventListener('click', toggleCover); $('btn-advice').addEventListener('click', askAdvice);
on('intro-go', closeIntro);
on('start', startTable); on('resume', resumeTable); on('btn-lobby', createLobby); on('btn-join', () => showJoin());
on('btn-setup', () => { showSetup(); $('setup-go').focus({ preventScroll: true }); }); on('setup-go', startTable); on('setup-back', () => { setScreen('title'); focusTitle(); });
on('btn-how', () => { setScreen('howto'); $('how-back').focus({ preventScroll: true }); });
on('how-back', () => { if (overlay) setOverlay('menu'); else { setScreen('title'); focusTitle(); } });
on('btn-lang', () => { store.set('lang', lang === 'pt' ? 'en' : 'pt'); location.reload(); });
on('again', () => { if (session.kind === 'host') session.room.deal(); else startTable(); });
on('res-setup', showSetup); on('res-title-btn', toTitle); on('res-lobby', () => { if (session.kind === 'host') session.room.toLobby(); });
$('lobby-name').addEventListener('change', commitName);
on('invite-copy', copyInvite); on('invite-share', shareInvite);
on('lobby-start', () => { if (session.kind !== 'host') return; commitName(); session.room.deal(); }); on('lobby-leave', toTitle);
on('join-go', joinLobby); on('join-back', toTitle);
$('join-input').addEventListener('input', () => { $('join-input').removeAttribute('aria-invalid'); $('join-status').textContent = ''; });
on('notice-ok', toTitle); on('notice-retry', () => noticeRetry?.());
$('mute').addEventListener('click', e => { e.currentTarget.blur(); toggleMute(); });
function toggleMute() { audio.unlock(); audio.setMuted(!audio.isMuted()); ost.setMuted(audio.isMuted()); store.set('muted', audio.isMuted()); syncMute(); }
$('lobby-pair').hidden = !lobbySupported();
// Closing the page: the host tells guests the table is closed; a guest frees its seat for the house at once.
addEventListener('pagehide', () => { if (!inRoom()) return; if (session.kind === 'host') session.room.close(); else session.room.leave(); });

// The first touch or key anywhere wakes the sound (a table joined from a link is dealt before any).
for (const type of ['pointerup', 'click', 'keydown']) addEventListener(type, () => audio.unlock(), { capture: true, passive: true });

// ---------- keyboard ----------
addEventListener('keydown', e => {
  const k = e.key;
  if (typingField()) {
    if (k !== 'Enter') return;
    e.preventDefault();
    if (e.target.id === 'lobby-name') { commitName(); e.target.blur(); }
    else if (e.target.id === 'join-input' && !$('join-name').value.trim()) $('join-name').focus();
    else $('join-go').click();
    return;
  }
  if (e.repeat && !/Arrow/.test(k)) return;
  if (/^m$/i.test(k)) { toggleMute(); return; }
  if (/^n$/i.test(k)) { ost.next(); return; }
  if (/^p$/i.test(k)) { ost.toggle(); return; }
  if (k === 'Tab') {
    const dialog = introOpen ? $('intro') : overlay === 'menu' ? $('tablemenu') : overlay === 'help' ? $('howto') : !$('eleven').hidden ? $('eleven') : null;
    if (dialog) {
      const items = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled)')].filter(el => el.getClientRects().length);
      if (items.length) {
        e.preventDefault();
        const i = items.indexOf(document.activeElement);
        (i < 0 ? items[0] : items[(i + (e.shiftKey ? items.length - 1 : 1)) % items.length]).focus({ preventScroll: true });
      }
    }
    return;
  }
  if (k === 'Escape') { if (goBack()) e.preventDefault(); return; }
  if (screen !== 'table' || !view || overlay || introOpen) return;
  if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); hand.focusBy(k === 'ArrowLeft' ? -1 : 1); }
  else if (/^[123]$/.test(k)) tapCard(Number(k) - 1);
  else if (/^t$/i.test(k)) { if (asked() && view.phase === 'bet') answer('raise'); else doTruco(); }
  else if (/^a$/i.test(k)) askAdvice();
});

// ---------- loop: fixed 60 Hz step, rules at meta.tickRate (solo; rooms are paced by their clock) ----------
const STEP = 1000 / 60, LOGIC_EVERY = Math.round(60 / L.meta.tickRate);
// The backdrop's small movements need no more than about 30 frames a second; the cards move on their own.
const DRAW_MS = 1000 / 30 - 4;
// A solo table waits under the menu and the first-table card.
const tableHeld = () => session === solo && (!!overlay || introOpen || view?.phase === 'over');
let acc = 0, last = performance.now(), steps = 0, paused = false, lastDraw = -Infinity;
document.addEventListener('visibilitychange', () => {
  paused = document.hidden;
  if (paused) { if (!inRoom()) audio.sleep(); } else { audio.wake(); last = performance.now(); acc = 0; }
});
function frame(now) {
  const dt = Math.min(250, now - last); last = now;
  if (!paused) {
    acc += dt;
    while (acc >= STEP) { acc -= STEP; steps++; if (screen === 'table' && session === solo && state && steps % LOGIC_EVERY === 0 && !tableHeld()) logicTick(); }
  }
  if (redraw || now - lastDraw >= DRAW_MS) {
    const again = redraw;
    redraw = false; lastDraw = now;
    g.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    const seated = view && screen === 'table';
    renderer.draw(now / 1000, pxScale, seated ? view.seats.length : 4, seated ? Math.max(0, view.you) : 0, again);
    if (seated) updateClock(tableHeld() ? 0 : (steps % LOGIC_EVERY) / LOGIC_EVERY);
  }
  requestAnimationFrame(frame);
}

// ---------- hooks for the Android wrapper and the tests ----------
window.__omGame = {
  getState: () => ({ screen, overlay, phase: view?.phase ?? null, result: view?.result ?? null, view: view ? JSON.parse(JSON.stringify(view)) : null }),
  // Room status: no hands, no secrets.
  getRoom: () => (inRoom() ? { kind: session.kind, code: roomCode, deal: seenDeal, status: session.kind === 'guest' ? session.room.status : session.room.mode, lobby: session.kind === 'host' ? session.room.lobby() : session.room.lobby } : { kind: 'solo' }),
  // The Android app's Back button: true when the page took the step itself.
  back: goBack,
  sendAction: send,
};

setScreen('title'); focusTitle();
if (roomParam !== null && lobbySupported()) {
  const code = parseRoomCode(roomParam).code || '', saved = store.get('room', null);
  showJoin(code);
  // Coming back to a table you sat at: take the seat again straight away.
  if (code && saved?.code === code && savedName()) joinLobby();
}
requestAnimationFrame(frame);
