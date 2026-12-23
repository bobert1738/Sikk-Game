// Fully synthesized battlefield audio (no asset files).
let ctx = null, master = null, noise = null, voices = 0;
const listeners = []; // [{x,y,z,rx,rz}] one per local view
export const audio = {
  volume: 0.8,
  init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); master = ctx.createGain(); master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 6; master.connect(comp); comp.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.ambience();
  },
  setVolume(v) { this.volume = v; if (master) master.gain.value = v; },
  setListeners(arr) { listeners.length = 0; for (const l of arr) listeners.push(l); },
  /** distance gain + stereo pan relative to the nearest local listener */
  _spatial(x, y, z, ref) {
    if (!listeners.length || x === undefined) return { g: 1, pan: 0, d: 0 };
    let best = null, bd = 1e9;
    for (const l of listeners) { const d = Math.hypot(x - l.x, y - l.y, z - l.z); if (d < bd) { bd = d; best = l; } }
    const g = ref / (ref + bd), dx = x - best.x, dz = z - best.z, pan = bd > 0.5 ? (dx * best.rx + dz * best.rz) / bd : 0;
    return { g, pan: Math.max(-1, Math.min(1, pan)) * 0.8, d: bd };
  },
  _out(g, pan) { const gn = ctx.createGain(); gn.gain.value = g; let node = gn; if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; gn.connect(p); node = p; } node.connect(master); return gn; },
  _noise(dur, type, f0, f1, g, pan, attack = 0.002, q = 0.8, at = 0) {
    const t = ctx.currentTime + at, src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(1, t + attack); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(e); e.connect(this._out(g, pan)); src.start(t, Math.random()); src.stop(t + dur + 0.05);
    voices++; src.onended = () => voices--;
  },
  _tone(dur, type, f0, f1, g, pan, at = 0) {
    const t = ctx.currentTime + at, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const e = ctx.createGain(); e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(1, t + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(e); e.connect(this._out(g, pan)); o.start(t); o.stop(t + dur + 0.05); voices++; o.onended = () => voices--;
  },
  shot(team, x, y, z, own) {
    if (!ctx) return; const s = own ? { g: 1, pan: 0, d: 0 } : this._spatial(x, y, z, 22);
    if (voices > 46 || (s.d > 90 && voices > 20) || (s.d > 40 && voices > 34)) return;
    const far = Math.min(1, s.d / 140), g = s.g * (own ? 0.75 : 0.9);
    if (team === 0) { // Garand: sharp crack + body
      this._noise(0.16 + far * 0.2, 'lowpass', 6500 - far * 5200, 500, g, s.pan); this._tone(0.12, 'triangle', 190, 55, g * 0.9, s.pan);
      if (!far) this._noise(0.05, 'highpass', 3000, 2500, g * 0.5, s.pan);
    } else { // MP40: duller thump
      this._noise(0.1 + far * 0.15, 'lowpass', 3600 - far * 2700, 380, g * 0.8, s.pan); this._tone(0.08, 'square', 135, 60, g * 0.35, s.pan);
    }
  },
  ping() { if (!ctx) return; this._tone(0.5, 'sine', 2950, 2900, 0.22, 0.1); this._tone(0.35, 'sine', 4420, 4380, 0.1, 0.1); },
  click(at = 0, f = 1800) { if (!ctx) return; this._noise(0.03, 'bandpass', f, f * 0.8, 0.35, 0, 0.001, 4, at); },
  reload(team) { if (!ctx) return; if (team === 0) { this.click(0.5, 1500); this.click(1.5, 2600); this.click(1.9, 1200); } else { this.click(0.4, 1400); this.click(1.6, 1700); this.click(2.3, 2400); } },
  dry() { this.click(0, 2600); },
  explosion(x, y, z, size = 1) {
    if (!ctx) return; const s = this._spatial(x, y, z, 55), g = Math.min(1.5, s.g * 1.9 * size);
    this._noise(1.3, 'lowpass', 2600, 60, g, s.pan, 0.004, 0.5); this._tone(0.9, 'sine', 88, 26, g * 1.2, s.pan); this._noise(0.25, 'bandpass', 1400, 300, g * 0.6, s.pan);
    if (s.d < 40) this._noise(1.4, 'highpass', 2200, 5000, g * 0.12, s.pan, 0.3, 0.5, 0.35); // falling debris
  },
  whistle(x, y, z, dur) { if (!ctx) return; const s = this._spatial(x, y, z, 45); if (s.d > 90) return; this._tone(dur, 'sine', 2300, 700, s.g * 0.22, s.pan); },
  whiz() { if (!ctx || voices > 40) return; const p = Math.random() * 1.6 - 0.8; this._noise(0.11, 'bandpass', 5200, 1500, 0.5, p, 0.01, 6); },
  hit(x, y, z, own) { if (!ctx) return; const s = own ? { g: 1, pan: 0 } : this._spatial(x, y, z, 10); if (s.d > 45) return; this._noise(0.08, 'lowpass', 900, 150, s.g * 0.9, s.pan); this._tone(0.07, 'sine', 140, 60, s.g * 0.7, s.pan); },
  yelp(x, y, z) { // short wounded dog cry
    if (!ctx || voices > 36) return; const s = this._spatial(x, y, z, 12); if (s.d > 55) return; const f = 650 + Math.random() * 350;
    this._tone(0.22, 'sawtooth', f * 1.5, f * 0.7, s.g * 0.3, s.pan); this._noise(0.2, 'bandpass', f * 2, f, s.g * 0.25, s.pan, 0.01, 5);
  },
  marker(kill) { if (!ctx) return; this._tone(0.05, 'square', kill ? 950 : 1700, kill ? 600 : 1500, 0.12, 0); if (kill) this._tone(0.09, 'square', 1250, 900, 0.1, 0, 0.06); },
  step(wet) { if (!ctx || voices > 30) return; this._noise(0.07, wet ? 'bandpass' : 'lowpass', wet ? 2400 : 420, wet ? 900 : 160, wet ? 0.16 : 0.22, 0, 0.005, 1); },
  stab() { if (!ctx) return; this._noise(0.12, 'bandpass', 3500, 800, 0.4, 0, 0.01, 2); },
  horn() { if (!ctx) return; this._tone(1.6, 'sawtooth', 220, 218, 0.12, 0); this._tone(1.6, 'sawtooth', 277, 275, 0.1, 0); this._tone(1.6, 'sawtooth', 330, 328, 0.09, 0, 0.02); },
  ambience() {
    // surf: slow breathing filtered noise; distant battle: low rumble
    const mk = (type, freq, q, gain, lfoHz, depth) => {
      const src = ctx.createBufferSource(); src.buffer = noise; src.loop = true; const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = gain; const lfo = ctx.createOscillator(); lfo.frequency.value = lfoHz; const lg = ctx.createGain(); lg.gain.value = depth; lfo.connect(lg); lg.connect(g.gain);
      src.connect(f); f.connect(g); g.connect(master); src.start(); lfo.start();
    };
    mk('lowpass', 700, 0.3, 0.07, 0.13, 0.04); mk('bandpass', 2200, 0.5, 0.018, 0.09, 0.012); mk('lowpass', 90, 0.7, 0.2, 0.31, 0.1);
  },
};
