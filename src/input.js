// Input sources. Every source produces the same state object so a player can be driven by
// keyboard+mouse, a gamepad or touch controls.
const blank = () => ({ mx: 0, mz: 0, lx: 0, ly: 0, fire: false, fireP: false, ads: false, sprint: false, crouchP: false, jumpP: false, reloadP: false, meleeP: false, nadeP: false, score: false, pauseP: false });

export class KeyMouse {
  constructor(canvas) {
    this.kind = 'KEYBOARD + MOUSE'; this.keys = {}; this.pressed = {}; this.dx = 0; this.dy = 0; this.mb = [false, false, false]; this.mbP = false; this.canvas = canvas; this.sens = 1; this.locked = false;
    this._kd = (e) => { if (e.code === 'Tab' || e.code === 'Space') e.preventDefault(); if (!this.keys[e.code]) this.pressed[e.code] = true; this.keys[e.code] = true; };
    this._ku = (e) => { this.keys[e.code] = false; };
    this._mm = (e) => { if (this.locked) { this.dx += e.movementX; this.dy += e.movementY; } };
    this._md = (e) => { if (!this.locked) return; this.mb[e.button] = true; if (e.button === 0) this.mbP = true; };
    this._mu = (e) => { this.mb[e.button] = false; };
    this._pl = () => { this.locked = document.pointerLockElement === canvas; if (!this.locked) { this.mb = [false, false, false]; this.keys = {}; } };
    this._cm = (e) => e.preventDefault();
    addEventListener('keydown', this._kd); addEventListener('keyup', this._ku); addEventListener('mousemove', this._mm); addEventListener('mousedown', this._md); addEventListener('mouseup', this._mu);
    document.addEventListener('pointerlockchange', this._pl); canvas.addEventListener('contextmenu', this._cm);
  }
  lock() { if (this.canvas.requestPointerLock) { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } } }
  poll() {
    const k = this.keys, p = this.pressed, s = blank();
    s.mx = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0); s.mz = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0);
    const m = 0.0022 * this.sens; s.lx = this.dx * m; s.ly = this.dy * m; this.dx = this.dy = 0;
    s.fire = this.mb[0]; s.fireP = this.mbP; this.mbP = false; s.ads = this.mb[2];
    s.sprint = !!(k.ShiftLeft || k.ShiftRight); s.crouchP = !!(p.KeyC || p.ControlLeft); s.jumpP = !!p.Space; s.reloadP = !!p.KeyR; s.meleeP = !!(p.KeyV || p.KeyF); s.nadeP = !!p.KeyG; s.score = !!k.Tab; s.pauseP = !!(p.Escape || p.KeyP);
    this.pressed = {}; return s;
  }
  dispose() { removeEventListener('keydown', this._kd); removeEventListener('keyup', this._ku); removeEventListener('mousemove', this._mm); removeEventListener('mousedown', this._md); removeEventListener('mouseup', this._mu); document.removeEventListener('pointerlockchange', this._pl); this.canvas.removeEventListener('contextmenu', this._cm); if (document.pointerLockElement) document.exitPointerLock(); }
}

const dz = (v, d = 0.16) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
export class Pad {
  constructor(index) { this.kind = 'CONTROLLER ' + (index + 1); this.index = index; this.prev = []; this.sens = 1; this.sprintOn = false; }
  poll(dt) {
    const s = blank(), gp = navigator.getGamepads ? navigator.getGamepads()[this.index] : null; if (!gp) return s;
    const b = gp.buttons.map((x) => x.pressed || x.value > 0.5), P = (i) => b[i] && !this.prev[i];
    s.mx = dz(gp.axes[0] || 0); s.mz = -dz(gp.axes[1] || 0);
    const rx = dz(gp.axes[2] || 0, 0.12), ry = dz(gp.axes[3] || 0, 0.12), ads = !!b[6];
    const k = (ads ? 1.5 : 3.1) * this.sens * dt; s.lx = rx * Math.abs(rx) * k * 1.25 + rx * k * 0.35; s.ly = ry * Math.abs(ry) * k * 0.8 + ry * k * 0.25;
    s.fire = !!b[7]; s.fireP = P(7); s.ads = ads;
    if (P(10)) this.sprintOn = true; if (s.mz < 0.5) this.sprintOn = false; s.sprint = this.sprintOn;
    s.jumpP = P(0); s.crouchP = P(1); s.reloadP = P(2); s.meleeP = P(11) || P(3); s.nadeP = P(5); s.score = !!b[8]; s.pauseP = P(9);
    this.prev = b; return s;
  }
  dispose() {}
}
export function padsConnected() { const out = []; const g = navigator.getGamepads ? navigator.getGamepads() : []; for (let i = 0; i < g.length; i++) if (g[i] && g[i].connected) out.push(i); return out; }

export class Touch {
  constructor(root) {
    this.kind = 'TOUCH'; this.sens = 1; this.root = root; this.s = blank(); this.stick = null; this.look = null; this.fireId = null; this.adsOn = false; this.q = {};
    root.innerHTML = `<div class="t-stick"><div class="t-nub"></div></div>
      <button class="t-btn t-fire" data-a="fire">FIRE</button><button class="t-btn t-ads" data-a="ads">AIM</button><button class="t-btn t-rel" data-a="reloadP">RLD</button>
      <button class="t-btn t-jump" data-a="jumpP">JUMP</button><button class="t-btn t-cr" data-a="crouchP">DUCK</button><button class="t-btn t-mel" data-a="meleeP">STAB</button>
      <button class="t-btn t-nade" data-a="nadeP">NADE</button><button class="t-btn t-pause" data-a="pauseP">II</button><button class="t-btn t-score" data-a="score">☰</button>`;
    root.style.display = 'block';
    this.nub = root.querySelector('.t-nub'); this.base = root.querySelector('.t-stick');
    const opt = { passive: false };
    this._ts = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        const el = t.target.closest ? t.target.closest('.t-btn') : null, a = el && el.dataset.a;
        if (a === 'fire') { this.fireId = t.identifier; this.s.fire = true; this.q.fireP = true; this.look = { id: t.identifier, x: t.clientX, y: t.clientY }; el.classList.add('on'); }
        else if (a === 'ads') { this.adsOn = !this.adsOn; el.classList.toggle('on', this.adsOn); }
        else if (a === 'score') { this.s.score = !this.s.score; }
        else if (a) { this.q[a] = true; }
        else if (t.clientX < innerWidth * 0.42 && !this.stick) { this.stick = { id: t.identifier, x: t.clientX, y: t.clientY }; this.base.style.left = t.clientX - 60 + 'px'; this.base.style.top = t.clientY - 60 + 'px'; this.base.style.opacity = 1; }
        else if (!this.look) this.look = { id: t.identifier, x: t.clientX, y: t.clientY };
      }
    };
    this._tm = (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) { let dx = (t.clientX - this.stick.x) / 55, dy = (t.clientY - this.stick.y) / 55; const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; } this.s.mx = dx; this.s.mz = -dy; this.s.sprint = m > 1.35 && dy < -0.7; this.nub.style.transform = `translate(${dx * 38}px,${dy * 38}px)`; }
        else if (this.look && t.identifier === this.look.id) { const k = 0.0062 * this.sens * (this.adsOn ? 0.55 : 1); this.s.lx += (t.clientX - this.look.x) * k; this.s.ly += (t.clientY - this.look.y) * k; this.look.x = t.clientX; this.look.y = t.clientY; }
      }
    };
    this._te = (e) => {
      for (const t of e.changedTouches) {
        if (this.stick && t.identifier === this.stick.id) { this.stick = null; this.s.mx = this.s.mz = 0; this.s.sprint = false; this.nub.style.transform = ''; this.base.style.opacity = 0.35; }
        if (this.look && t.identifier === this.look.id) this.look = null;
        if (t.identifier === this.fireId) { this.fireId = null; this.s.fire = false; root.querySelector('.t-fire').classList.remove('on'); }
      }
    };
    root.addEventListener('touchstart', this._ts, opt); root.addEventListener('touchmove', this._tm, opt); root.addEventListener('touchend', this._te, opt); root.addEventListener('touchcancel', this._te, opt);
  }
  lock() {}
  poll() {
    const s = Object.assign({}, this.s, this.q); s.ads = this.adsOn; this.s.lx = this.s.ly = 0; this.q = {}; return s;
  }
  dispose() { this.root.style.display = 'none'; this.root.innerHTML = ''; this.root.removeEventListener('touchstart', this._ts); this.root.removeEventListener('touchmove', this._tm); this.root.removeEventListener('touchend', this._te); this.root.removeEventListener('touchcancel', this._te); }
}
export const isTouch = () => 'ontouchstart' in window && (navigator.maxTouchPoints || 0) > 0 && matchMedia('(pointer: coarse)').matches;
