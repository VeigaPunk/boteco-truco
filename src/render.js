// The bar behind the cards, on canvas: a corner venda in the interior of São Paulo, seen from above the table. A floor
// of red caquinhos (broken-tile mosaic), a wooden table with a green cloth, four stools, and a line of festa junina
// flags that sways. The still parts are drawn once into a bitmap. The caller has applied the stage transform.
import { STAGE, TABLE, FELT, seatSpots } from './layout.js';

const INK = '#1d1512', TAU = Math.PI * 2;
const REDS = ['#a4372b', '#b3432f', '#8f2c24', '#9c3327', '#bb4c33'], MUSTARD = '#d9a033', COAL = '#2c2523', GROUT = '#e4d3ae';
const WOOD = '#9a6236', WOOD_D = '#6f4223', WOOD_HI = '#b87a47', FELT_C = '#1f6b4a', FELT_D = '#17543a';
const FLAGS = ['#f0b429', '#3a86c8', '#e0527d', '#3fa35a', '#fbf3dd', '#e2572b'];
const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
function ink(c, w = 3) { c.lineWidth = w; c.strokeStyle = INK; c.lineJoin = c.lineCap = 'round'; c.stroke(); }
// A small fixed random sequence, so every shard stays where it is.
function dice(seed) { return () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }

function drawFloor(c) {
  c.fillStyle = GROUT; c.fillRect(0, 0, STAGE.w, STAGE.h);
  const r = dice(11), s = 40, cols = Math.ceil(STAGE.w / s) + 1, rows = Math.ceil(STAGE.h / s) + 1;
  // A jittered lattice of corners; each cell is split into two shards along one diagonal.
  const pts = [];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) pts.push([i * s - 14 + (r() - 0.5) * 22, j * s - 12 + (r() - 0.5) * 22]);
  const at = (i, j) => pts[j * (cols + 1) + i];
  const shard = poly => {
    const cx = poly.reduce((a, p) => a + p[0], 0) / poly.length, cy = poly.reduce((a, p) => a + p[1], 0) / poly.length;
    const u = r();
    c.fillStyle = u < 0.07 ? MUSTARD : u < 0.13 ? COAL : REDS[Math.floor(r() * REDS.length)];
    c.beginPath();
    poly.forEach((p, k) => { const x = cx + (p[0] - cx) * 0.9, y = cy + (p[1] - cy) * 0.9; if (k) c.lineTo(x, y); else c.moveTo(x, y); });
    c.closePath(); c.fill();
  };
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = at(i, j), b = at(i + 1, j), d = at(i + 1, j + 1), e = at(i, j + 1);
    if (r() < 0.5) { shard([a, b, d]); shard([a, d, e]); } else { shard([a, b, e]); shard([b, d, e]); }
  }
  // The lamp over the table: warm in the middle, dark at the walls.
  const glow = c.createRadialGradient(480, 232, 120, 480, 232, 620);
  glow.addColorStop(0, 'rgba(255,214,140,.16)'); glow.addColorStop(0.45, 'rgba(40,14,10,.18)'); glow.addColorStop(1, 'rgba(18,6,6,.78)');
  c.fillStyle = glow; c.fillRect(0, 0, STAGE.w, STAGE.h);
}

function drawStool(c, x, y) {
  c.fillStyle = 'rgba(12,5,4,.35)'; c.beginPath(); c.ellipse(x + 3, y + 7, 43, 43, 0, 0, TAU); c.fill();
  c.fillStyle = WOOD_D; c.beginPath(); c.arc(x, y, 41, 0, TAU); c.fill(); ink(c);
  c.fillStyle = WOOD; c.beginPath(); c.arc(x, y - 2, 36, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(60,30,12,.35)'; c.lineWidth = 2;
  for (const k of [14, 25]) { c.beginPath(); c.arc(x, y - 2, k, 0.4, 2.3); c.stroke(); }
}

function drawTable(c) {
  const t = TABLE, f = FELT;
  c.fillStyle = 'rgba(12,5,4,.45)'; rr(c, t.x - 2, t.y + 12, t.w + 4, t.h + 4, t.r); c.fill();
  c.fillStyle = WOOD_D; rr(c, t.x, t.y + 6, t.w, t.h, t.r); c.fill(); ink(c, 3.5);
  c.fillStyle = WOOD; rr(c, t.x, t.y, t.w, t.h, t.r); c.fill(); ink(c, 3.5);
  // Planks and their grain.
  c.save(); rr(c, t.x, t.y, t.w, t.h, t.r); c.clip();
  const r = dice(5);
  for (let x = t.x + 86; x < t.x + t.w; x += 86) { c.fillStyle = 'rgba(60,30,12,.5)'; c.fillRect(x, t.y, 2, t.h); }
  c.strokeStyle = 'rgba(60,30,12,.22)'; c.lineWidth = 1.5;
  for (let i = 0; i < 46; i++) { const x = t.x + r() * t.w, y = t.y + r() * t.h, l = 20 + r() * 60; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (r() - 0.5) * 6, y + l / 2, x, y + l); c.stroke(); }
  c.fillStyle = 'rgba(255,220,160,.13)'; c.fillRect(t.x, t.y, t.w, 7);
  c.restore();
  c.strokeStyle = WOOD_HI; c.lineWidth = 2; rr(c, t.x + 5, t.y + 5, t.w - 10, t.h - 10, t.r - 5); c.stroke();
  // The green cloth, with a stitched edge.
  c.fillStyle = FELT_D; rr(c, f.x, f.y, f.w, f.h, f.r); c.fill(); ink(c, 3);
  const g = c.createRadialGradient(480, 220, 40, 480, 228, 330);
  g.addColorStop(0, '#2a815a'); g.addColorStop(1, FELT_C);
  c.fillStyle = g; rr(c, f.x + 3, f.y + 3, f.w - 6, f.h - 6, f.r - 3); c.fill();
  c.setLineDash([7, 6]); c.strokeStyle = 'rgba(240,227,196,.34)'; c.lineWidth = 1.6; rr(c, f.x + 12, f.y + 12, f.w - 24, f.h - 24, f.r - 10); c.stroke(); c.setLineDash([]);
  // Felt nap.
  c.save(); rr(c, f.x + 3, f.y + 3, f.w - 6, f.h - 6, f.r - 3); c.clip();
  c.fillStyle = 'rgba(0,0,0,.07)';
  for (let i = 0; i < 420; i++) c.fillRect(f.x + r() * f.w, f.y + r() * f.h, 1.6, 1.6);
  c.restore();
}

// A glass of beer and a saucer of peanuts on the wood, clear of every card.
function drawGlass(c, x, y) {
  c.fillStyle = 'rgba(12,5,4,.3)'; c.beginPath(); c.ellipse(x + 2, y + 3, 13, 13, 0, 0, TAU); c.fill();
  c.fillStyle = '#e9e2cf'; c.beginPath(); c.arc(x, y, 12, 0, TAU); c.fill(); ink(c, 2.5);
  c.fillStyle = '#e2a21f'; c.beginPath(); c.arc(x, y, 8.5, 0, TAU); c.fill();
  c.fillStyle = '#fbf3dd'; c.beginPath(); c.arc(x - 2, y - 2, 5, 0, TAU); c.fill();
}
function drawPeanuts(c, x, y) {
  c.fillStyle = 'rgba(12,5,4,.3)'; c.beginPath(); c.ellipse(x + 2, y + 3, 16, 16, 0, 0, TAU); c.fill();
  c.fillStyle = '#3a86c8'; c.beginPath(); c.arc(x, y, 15, 0, TAU); c.fill(); ink(c, 2.5);
  c.fillStyle = '#fbf3dd'; c.beginPath(); c.arc(x, y, 11, 0, TAU); c.fill();
  const r = dice(23);
  for (let i = 0; i < 9; i++) { c.fillStyle = i % 3 ? '#c98a4b' : '#a66a35'; c.beginPath(); c.ellipse(x + (r() - 0.5) * 14, y + (r() - 0.5) * 14, 3.2, 2.2, r() * 3, 0, TAU); c.fill(); }
}

export function createRenderer(g) {
  let still = null, seatsKey = '';
  function build(scale, count, you) {
    still = document.createElement('canvas');
    still.width = Math.round(STAGE.w * scale); still.height = Math.round(STAGE.h * scale);
    const c = still.getContext('2d', { alpha: false });
    c.scale(scale, scale);
    drawFloor(c);
    const places = { bottom: [480, 420], right: [826, 226], top: [480, 30], left: [134, 226] };
    const sides = count ? seatSpots(count, you).map(s => s.side) : ['bottom', 'right', 'top', 'left'];
    for (const side of sides) drawStool(c, ...places[side]);
    drawTable(c);
    drawGlass(c, 742, 104); drawGlass(c, 218, 352); drawPeanuts(c, 744, 350);
  }
  return {
    // time in seconds; seats: how many play and which one is yours (so the stools match); redraw after a resize.
    draw(time, scale, count, you, redraw) {
      const key = scale + ':' + count + ':' + you;
      if (!still || key !== seatsKey || redraw) { build(scale, count, you); seatsKey = key; }
      g.drawImage(still, 0, 0, STAGE.w, STAGE.h);
      // The flags on their string, across the top.
      const sway = calm() ? 0 : time;
      const n = 17, y0 = -6;
      g.lineWidth = 2; g.strokeStyle = INK; g.beginPath();
      for (let i = 0; i <= n; i++) { const x = (i / n) * STAGE.w, y = y0 + Math.sin((i / n) * Math.PI) * 13 + (i % 2 ? 3 : 0); if (i) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * STAGE.w, y = y0 + Math.sin(((i + 0.5) / n) * Math.PI) * 13 + 2;
        if (x > 400 && x < 560) continue; // the partner's plate sits here
        const a = Math.sin(sway * 1.3 + i * 0.9) * 0.1;
        g.save(); g.translate(x, y); g.rotate(a);
        g.fillStyle = FLAGS[i % FLAGS.length];
        g.beginPath(); g.moveTo(-13, 0); g.lineTo(13, 0); g.lineTo(13, 24); g.lineTo(0, 16); g.lineTo(-13, 24); g.closePath(); g.fill();
        g.lineWidth = 2.2; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke();
        g.restore();
      }
    },
  };
}
