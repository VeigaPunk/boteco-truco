// Table sounds, all synthesized with Web Audio: paper, wood, glass and a tamborim. Every call is safe before the first
// touch, without an AudioContext, or while muted.
const GAP = { tick: 0.2, play: 0.03, deal: 0.025, pick: 0.03, click: 0.03 };
export function createAudio() {
  let ac = null, out = null, noise = null, muted = false;
  const last = {};
  function unlock() {
    try {
      // Before the first touch or key the browser would refuse (and log) a new context: wait for it.
      if (!ac && globalThis.navigator?.userActivation && !navigator.userActivation.hasBeenActive) return;
      if (!ac) {
        ac = new (globalThis.AudioContext || globalThis.webkitAudioContext)();
        const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
        out = ac.createGain(); out.gain.value = 0.5; out.connect(comp); comp.connect(ac.destination);
        noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
        const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume().catch(() => {});
    } catch { ac = null; }
  }
  let bus = null;
  const env = (t, peak, attack, dur) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); g.connect(bus); return g; };
  function hiss(t, freq, q, peak, dur, type = 'bandpass', to = 0, attack = 0.002) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(); s.buffer = noise;
    f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    s.connect(f); f.connect(env(t, peak, attack, dur)); s.start(t, Math.random() * 0.5, dur + 0.05);
  }
  function tone(t, freq, peak, dur, type = 'sine', to = 0, attack = 0.004) {
    const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(env(t, peak, attack, dur)); o.start(t); o.stop(t + dur + 0.05);
  }
  const pluck = (t, f, p = 0.22, d = 0.5) => { tone(t, f, p, d, 'triangle'); tone(t, f * 2, p * 0.35, d * 0.5); };
  const wob = () => 0.94 + Math.random() * 0.12;
  const tamborim = (t, p) => { tone(t, 760, p, 0.07, 'triangle', 620, 0.001); hiss(t, 3200, 1.2, p * 0.7, 0.045); };
  const SFX = {
    click: t => { hiss(t, 2400, 1.5, 0.16, 0.03); tone(t, 420, 0.1, 0.04, 'triangle', 300); },
    pick: t => hiss(t, 3600 * wob(), 0.9, 0.2, 0.05),
    deal: t => hiss(t, 2700 * wob(), 0.8, 0.22, 0.07, 'bandpass', 1500),
    // A card slapped on a steel table: the paper's snap, then the table's low ring.
    play: t => { hiss(t, 2100 * wob(), 0.7, 0.5, 0.06); tone(t + 0.004, 168 * wob(), 0.34, 0.13, 'sine', 95, 0.001); tone(t + 0.004, 510 * wob(), 0.06, 0.18, 'triangle'); },
    pass: t => { for (const d of [0, 0.11]) { tone(t + d, 210 * wob(), 0.26, 0.08, 'sine', 120, 0.001); hiss(t + d, 900, 1, 0.12, 0.04); } },
    turn: t => { pluck(t, 587); pluck(t + 0.09, 784); },
    clear: t => hiss(t, 900, 0.6, 0.3, 0.32, 'bandpass', 3400, 0.08),
    bad: t => { tone(t, 200, 0.16, 0.12, 'triangle', 150); },
    give: t => { hiss(t, 1600, 0.7, 0.25, 0.2, 'bandpass', 3000, 0.05); pluck(t + 0.12, 523, 0.14); },
    out: t => [523, 659, 784].forEach((f, i) => pluck(t + i * 0.08, f)),
    revolution: t => { for (let i = 0; i < 7; i++) tamborim(t + [0, 0.1, 0.25, 0.35, 0.5, 0.6, 0.75][i], 0.3); [784, 587, 440].forEach((f, i) => pluck(t + 0.12 * i, f, 0.18)); },
    tick: t => tone(t, 1150, 0.11, 0.035, 'square'),
    timeout: t => { tone(t, 330, 0.2, 0.25, 'triangle', 220); tone(t + 0.2, 220, 0.2, 0.4, 'triangle', 150); },
    win: t => { [392, 523, 659, 784, 1047].forEach((f, i) => pluck(t + i * 0.11, f, 0.24, 0.8)); for (let i = 0; i < 9; i++) tamborim(t + 0.55 + [0, 0.12, 0.3, 0.42, 0.6, 0.72, 0.84, 1.02, 1.14][i], 0.2); },
    lose: t => [440, 392, 349, 294].forEach((f, i) => pluck(t + i * 0.17, f, 0.2, 0.7)),
    // The fist on the table, then the whole bar turning round.
    truco: t => { for (const d of [0, 0.13]) { tone(t + d, 120 * wob(), 0.6, 0.2, 'sine', 55, 0.001); hiss(t + d, 700, 0.7, 0.4, 0.07); } hiss(t + 0.13, 4200, 0.8, 0.12, 0.4, 'bandpass', 2600, 0.01); for (let i = 0; i < 4; i++) tamborim(t + 0.3 + i * 0.075, 0.26); },
    win1: t => [523, 659, 784].forEach((f, i) => pluck(t + i * 0.09, f, 0.22, 0.55)),
    lose1: t => [392, 330, 262].forEach((f, i) => pluck(t + i * 0.12, f, 0.17, 0.5)),
    glass: t => { tone(t, 2350, 0.12, 0.6, 'sine'); tone(t, 3710, 0.07, 0.4, 'sine'); },
  };
  return {
    unlock,
    setMuted(m) { muted = !!m; }, isMuted: () => muted,
    // pan: -1 (left of the table) to 1 (right).
    sfx(name, pan = 0) {
      if (!ac || muted || ac.state !== 'running' || !SFX[name]) return;
      const t = ac.currentTime;
      if (t - (last[name] ?? -9) < (GAP[name] ?? 0.08)) return;
      last[name] = t;
      try { bus = out; if (pan && ac.createStereoPanner) { bus = ac.createStereoPanner(); bus.pan.value = Math.max(-1, Math.min(1, pan)); bus.connect(out); } SFX[name](t + 0.004); } catch { /* no sound, no harm */ }
    },
    sleep() { ac?.suspend?.().catch(() => {}); }, wake() { ac?.resume?.().catch(() => {}); },
  };
}
