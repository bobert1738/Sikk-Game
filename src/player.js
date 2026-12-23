// A local human player: first-person controller, view model, camera and HUD for one viewport.
import * as THREE from 'three';
import { WEAPON, EYE, moveSoldier } from './soldiers.js';
import { height } from './world.js';
import { audio } from './audio.js';
import { US, GER, clamp, lerp, rand, gauss, TEAM_SHORT } from './util.js';

const DOWN = new THREE.Vector3(0, -1, 0), _v = new THREE.Vector3(), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const LET = ['A', 'B', 'C', 'D'];

export class Player {
  constructor(game, soldier, input, index, hudRoot) {
    this.game = game; this.s = soldier; this.input = input; this.index = index;
    soldier.viewOwner = true; soldier.human = true; soldier.ctrl = 'local';
    this.cam = new THREE.PerspectiveCamera(74, 1, 0.06, 1300); this.cam.rotation.order = 'YXZ'; this.cam.layers.enable(1 + index); game.scene.add(this.cam);
    this.light = new THREE.PointLight(0xffc070, 0, 12, 1.2); this.cam.add(this.light); this.light.position.set(0.1, 0, -0.9);
    this.shake = 0; this.recover = 0; this.bloom = 0; this.adsK = 0; this.sprintK = 0; this.swayX = 0; this.swayY = 0; this.kick = 0; this.lastShot = 9; this.flashT = 0; this.hurtK = 0; this.eyeK = 0; this.roll = 0; this.killer = null; this.stepPh = 0; this.msgT = 0; this.mapT = 0; this.markT = 0; this.relK = 0;
    this.buildVM(); this.buildHUD(hudRoot);
  }
  buildVM() {
    const g = this.game.soldierRenderer.geo[this.s.team], mat = this.game.soldierRenderer.mat;
    const vm = new THREE.Group(), L = 1 + this.index;
    const gun = new THREE.Mesh(g.weapon, mat); vm.add(gun);
    const arm = (ex, ey, ez, tx, ty, tz) => { const m = new THREE.Mesh(g.foreArm, mat); m.position.set(ex, ey, ez); _d.set(tx - ex, ty - ey, tz - ez).normalize(); m.quaternion.setFromUnitVectors(DOWN, _d); vm.add(m); return m; };
    arm(0.13, this.s.team === US ? -0.2 : -0.3, 0.3, 0.005, this.s.team === US ? -0.06 : -0.13, 0.07);
    this.leftArm = this.s.team === US ? arm(-0.2, -0.22, -0.12, -0.01, -0.05, -0.36) : arm(-0.2, -0.34, 0.02, -0.01, -0.17, -0.2);
    const fm = new THREE.SpriteMaterial({ map: flashTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
    this.flash = new THREE.Sprite(fm); this.flash.position.set(0, 0.04, this.s.team === US ? -0.9 : -0.55); this.flash.scale.setScalar(0.32); this.flash.visible = false; vm.add(this.flash);
    vm.traverse((o) => { o.layers.set(L); o.frustumCulled = false; });
    vm.scale.setScalar(0.8); this.cam.add(vm); this.vm = vm;
  }
  buildHUD(root) {
    const el = document.createElement('div'); el.className = 'view';
    el.innerHTML = `<div class="vig-sup"></div><div class="vig-dmg"></div>
      <div class="cross"><i></i><i></i><i></i><i></i><b></b></div><div class="marker">✕</div>
      <div class="top"><span class="tk us"></span><span class="chips"></span><span class="tk ger"></span><div class="clock"></div></div>
      <div class="feed"></div><div class="msg"></div>
      <div class="stat"><div class="hp"><div></div></div><div class="ammo"></div><div class="wname"></div></div>
      <canvas class="map" width="132" height="132"></canvas>
      <div class="om"></div><div class="om"></div><div class="om"></div><div class="om"></div>
      <div class="dead"><h2>K.I.A.</h2><p></p></div><div class="who"></div>`;
    root.appendChild(el); this.el = el; const $ = (q) => el.querySelector(q);
    this.h = { sup: $('.vig-sup'), dmg: $('.vig-dmg'), cross: $('.cross'), marker: $('.marker'), us: $('.tk.us'), ger: $('.tk.ger'), chips: $('.chips'), clock: $('.clock'), feed: $('.feed'), msg: $('.msg'), hp: $('.hp div'), ammo: $('.ammo'), wname: $('.wname'), map: $('.map').getContext('2d'), om: [...el.querySelectorAll('.om')], dead: $('.dead'), deadP: $('.dead p'), who: $('.who') };
    this.h.wname.textContent = WEAPON[this.s.team].name + ' · ' + TEAM_SHORT[this.s.team]; this.cache = {};
    this.h.who.textContent = this.game.views > 1 ? 'P' + (this.index + 1) + ' · ' + this.input.kind : '';
  }
  message(t, dur = 3.5) { this.h.msg.textContent = t; this.h.msg.classList.add('on'); this.msgT = dur; }
  feed(html) { const d = document.createElement('div'); d.innerHTML = html; this.h.feed.prepend(d); while (this.h.feed.children.length > 5) this.h.feed.lastChild.remove(); setTimeout(() => d.remove(), 6500); }
  hurt(amt) { this.hurtK = Math.min(1, this.hurtK + amt / 60 + 0.25); this.shake += 0.012 + amt * 0.0003; }
  marker(kill) { this.h.marker.classList.toggle('kill', !!kill); this.h.marker.classList.add('on'); this.markT = kill ? 0.45 : 0.16; audio.marker(kill); }
  setViewport(x, y, w, h, W, H) {
    this.vp = [x, y, w, h]; this.cam.aspect = w / h;
    const st = this.el.style; st.left = (x / W) * 100 + '%'; st.bottom = (y / H) * 100 + '%'; st.width = (w / W) * 100 + '%'; st.height = (h / H) * 100 + '%';
  }

  update(dt, inp, paused) {
    const s = this.s, sim = this.game.sim, w = WEAPON[s.team], G = this.game;
    this.lastShot += dt;
    if (s.alive && !sim.over && !paused) {
      const adsWant = inp.ads && s.reloadT <= 0 && s.meleeT <= 0;
      const sens = lerp(1, 0.6, this.adsK);
      s.yaw -= inp.lx * sens; s.pitch = clamp(s.pitch - inp.ly * sens, -1.45, 1.45);
      if (inp.crouchP) s.stance = s.stance ? 0 : 1;
      let mx = inp.mx, mz = inp.mz; const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
      const sprint = inp.sprint && mz > 0.6 && !adsWant && s.reloadT <= 0; if (sprint && s.stance) s.stance = 0;
      const sp = sprint ? 6.4 : s.stance ? 2.3 : adsWant ? 2.7 : 4.4;
      const sy = Math.sin(s.yaw), cy = Math.cos(s.yaw);
      moveSoldier(s, (-sy * mz + cy * mx) * sp, (-cy * mz - sy * mx) * sp, dt);
      if (inp.jumpP && s.onGround) { s.vy = 6.3; s.onGround = false; s.stance = 0; }
      this.sprintK += ((sprint ? 1 : 0) - this.sprintK) * Math.min(1, dt * 9); this.adsK += ((adsWant ? 1 : 0) - this.adsK) * Math.min(1, dt * 11);
      s.aim = 1 - this.sprintK;
      // footsteps
      if (s.onGround && s.speed > 1) { this.stepPh += s.speed * dt; if (this.stepPh > 2.3) { this.stepPh = 0; audio.step(height(s.pos.x, s.pos.z) < 0.05); } }
      // weapon handling
      if (inp.reloadP && s.reloadT <= 0 && s.ammo < w.mag && s.reserve > 0) { s.reloadT = w.reload; audio.reload(s.team); }
      if (inp.meleeP && s.meleeCd <= 0 && s.reloadT <= 0) G.doMelee(s);
      if (inp.nadeP && s.grenades > 0 && s.fireCd <= 0) {
        s.grenades--; s.fireCd = 0.6; s.dir(_d);
        G.doNade(s, s.pos.x + _d.x * 0.5, s.eyeY + _d.y * 0.5, s.pos.z + _d.z * 0.5, _d.x * 17 + s.vel.x, _d.y * 17 + 4, _d.z * 17 + s.vel.z);
      }
      const trig = w.auto ? inp.fire : inp.fireP || (inp.fire && this.lastShot > 0.34);
      if (trig && s.fireCd <= 0 && s.reloadT <= 0 && s.meleeT <= 0 && this.sprintK < 0.5) {
        if (s.ammo <= 0) { if (inp.fireP) audio.dry(); if (s.reserve > 0) { s.reloadT = w.reload; audio.reload(s.team); } }
        else {
          const spread = w.spread * lerp(s.team === US ? 9 : 3.2, 1, this.adsK) + this.bloom + (s.speed > 1 ? lerp(0.012, 0.004, this.adsK) : 0) + (s.onGround ? 0 : 0.03);
          const yaw = s.yaw + gauss() * spread, pitch = s.pitch + gauss() * spread, cp = Math.cos(pitch);
          G.doFire(s, s.pos.x, s.eyeY, s.pos.z, -Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
          s.ammo--; s.fireCd = w.interval; this.lastShot = 0;
          const r = w.recoil * lerp(1.15, 0.8, this.adsK) * (s.stance ? 0.8 : 1);
          s.pitch += r; this.recover += r * 0.55; s.yaw += rand(-1, 1) * r * 0.35; this.bloom = Math.min(0.03, this.bloom + (w.auto ? 0.0022 : 0.004));
          this.kick = 1; this.flashT = 0.045; this.flash.material.rotation = rand(0, 6.28); this.shake += w.auto ? 0.002 : 0.005;
          if (s.ammo === 0) { if (s.team === US) audio.ping(); if (s.reserve > 0) { s.reloadT = w.reload + 0.25; audio.reload(s.team); } }
        }
      }
      const rc = Math.min(this.recover, dt * 0.35 + this.recover * dt * 5); s.pitch -= rc; this.recover -= rc;
      this.bloom = Math.max(0, this.bloom - dt * 0.035);
      this.swayX += (-inp.lx * 1.2 - this.swayX) * Math.min(1, dt * 8); this.swayY += (inp.ly * 1.2 - this.swayY) * Math.min(1, dt * 8);
      this.eyeK = 0; this.roll *= 1 - Math.min(1, dt * 8);
    } else if (!s.alive) {
      this.eyeK = Math.min(1, this.eyeK + dt * 1.8); this.roll = lerp(this.roll, 0.9 * (s.fallDir || 1), Math.min(1, dt * 3)); this.adsK = 0; this.sprintK = 0;
      s.yaw -= inp.lx * 0.5;
    }
    // ---- camera ----
    const bob = s.alive && s.onGround ? Math.sin(s.phase * 2) * 0.022 * Math.min(1, s.speed / 4) : 0;
    this.shake = Math.max(0, this.shake - dt * (0.05 + this.shake * 5));
    const sh = this.shake, ey = lerp(lerp(EYE[0], EYE[1], s.crouchK || 0) * s.scale, 0.32, this.eyeK);
    this.cam.position.set(s.pos.x, s.pos.y + ey + bob, s.pos.z);
    this.cam.rotation.set(s.pitch * (1 - this.eyeK * 0.7) + rand(-sh, sh), s.yaw + rand(-sh, sh), this.roll + rand(-sh, sh) * 0.6);
    const base = this.cam.aspect > 2.4 ? 52 : this.cam.aspect < 1 ? 82 : 72, zoom = s.team === US ? 0.66 : 0.8;
    const fov = lerp(base, base * zoom, this.adsK) + this.sprintK * 4; if (Math.abs(fov - this.cam.fov) > 0.01) { this.cam.fov = fov; }
    this.cam.updateProjectionMatrix();
    // ---- view model ----
    const vm = this.vm; vm.visible = s.alive;
    this.kick = Math.max(0, this.kick - dt * 9); this.flashT -= dt; this.flash.visible = this.flashT > 0; this.light.intensity = this.flashT > 0 ? 0.5 : 0;
    this.relK += ((s.reloadT > 0 ? 1 : 0) - this.relK) * Math.min(1, dt * 8);
    const a = this.adsK, th = s.meleeT > 0 ? Math.sin((1 - s.meleeT / 0.45) * Math.PI) : 0, mv = Math.min(1, s.speed / 5), ph = s.phase;
    vm.position.set(lerp(0.19, 0, a) + this.swayX * 0.5 + Math.cos(ph) * 0.008 * mv * (1 - a) - this.sprintK * 0.06, lerp(-0.2, -0.0655, a) + this.swayY * 0.5 - Math.abs(Math.sin(ph)) * 0.012 * mv * (1 - a * 0.8) - this.relK * 0.16 - this.sprintK * 0.03,
      lerp(-0.42, -0.4, a) + this.kick * 0.05 - th * 0.38);
    vm.rotation.set(this.kick * 0.035 - this.relK * 0.55 + this.swayY + this.sprintK * 0.15 - th * 0.08, this.swayX + this.sprintK * 0.75 + this.relK * 0.25 + (1 - a) * 0.02, -this.relK * 0.4 - this.swayX * 0.6 + this.sprintK * 0.2);
    this.hud(dt);
  }

  hud(dt) {
    const s = this.s, sim = this.game.sim, h = this.h, c = this.cache, w = WEAPON[s.team];
    const set = (k, v, fn) => { if (c[k] !== v) { c[k] = v; fn(v); } };
    this.hurtK = Math.max(0, this.hurtK - dt * 0.9);
    const low = s.alive ? clamp((55 - s.hp) / 55, 0, 1) : 1;
    h.dmg.style.opacity = Math.min(1, this.hurtK + low * 0.75).toFixed(2); h.sup.style.opacity = (s.suppress * 0.8).toFixed(2);
    set('hp', Math.ceil(Math.max(0, s.hp)), (v) => { h.hp.style.width = v + '%'; h.hp.style.background = v < 35 ? '#b32222' : '#c9c2a0'; });
    set('am', s.ammo + '/' + s.reserve + '/' + s.grenades + (s.reloadT > 0 ? 'r' : ''), () => { h.ammo.innerHTML = s.reloadT > 0 ? '<em>RELOADING</em>' : `<b>${s.ammo}</b> / ${s.reserve} &nbsp;<small>✹${s.grenades}</small>`; });
    const gap = 6 + (w.spread * (s.team === US ? 9 : 3.2) + this.bloom + (s.speed > 1 ? 0.012 : 0)) * 900;
    h.cross.style.setProperty('--g', gap.toFixed(1) + 'px'); h.cross.style.opacity = s.alive ? (1 - this.adsK * (s.team === US ? 1 : 0.9)) * (1 - this.sprintK * 0.6) : 0;
    if (this.markT > 0) { this.markT -= dt; if (this.markT <= 0) h.marker.classList.remove('on'); }
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) h.msg.classList.remove('on'); }
    set('us', sim.tickets[0], (v) => (h.us.textContent = 'USA ' + v)); set('ger', sim.tickets[1], (v) => (h.ger.textContent = v + ' GER'));
    const left = Math.max(0, 1200 - sim.time) | 0; set('ck', left, (v) => (h.clock.textContent = ((v / 60) | 0) + ':' + String(v % 60).padStart(2, '0')));
    let key = ''; for (const o of sim.obj) key += o.owner + ':' + (o.prog | 0) + ':' + (sim.phase === 0 ? o.i === 0 : o.i > 0) + '|';
    set('ob', key, () => { h.chips.innerHTML = sim.obj.map((o) => { const act = o.owner === GER && (sim.phase === 0 ? o.i === 0 : o.i > 0); return `<span class="chip ${o.owner === US ? 'u' : 'g'} ${act ? 'act' : ''}"><i style="height:${o.prog | 0}%"></i><b>${LET[o.i]}</b></span>`; }).join(''); });
    set('dead', s.alive ? 0 : 1, (v) => h.dead.classList.toggle('on', !!v));
    if (!s.alive) set('dp', (this.killer || '') + Math.ceil(Math.max(0, s.respawnT || 0)) + sim.tickets[s.team], () => { h.deadP.textContent = (this.killer ? 'Killed by ' + this.killer + '. ' : '') + (sim.tickets[s.team] > 0 ? 'Reinforcements landing…' : 'No reinforcements left.'); });
    // objective markers
    const W = this.vp ? this.vp[2] : 1, H = this.vp ? this.vp[3] : 1;
    for (const o of sim.obj) {
      const m = h.om[o.i], act = o.owner === GER && (sim.phase === 0 ? o.i === 0 : o.i > 0);
      if (!act || !s.alive) { if (m.style.display !== 'none') m.style.display = 'none'; continue; }
      _v.set(o.x, height(o.x, o.z) + 5, o.z); const d = Math.hypot(o.x - s.pos.x, o.z - s.pos.z); _v.project(this.cam);
      if (_v.z > 1 || Math.abs(_v.x) > 1.05) { m.style.display = 'none'; continue; }
      m.style.display = 'block'; m.style.transform = `translate(${((_v.x * 0.5 + 0.5) * W) | 0}px,${(Math.max(62, (0.5 - clamp(_v.y, -0.8, 0.86) * 0.5) * H)) | 0}px)`;
      const txt = LET[o.i] + ' ' + (d | 0) + 'm'; if (m.textContent !== txt) m.textContent = txt;
    }
    // minimap
    this.mapT -= dt;
    if (this.mapT <= 0) {
      this.mapT = 0.2; const g = h.map, S = 132, k = S / 250, X = (x) => (x + 125) * k, Z = (z) => (z + 128) * k;
      g.clearRect(0, 0, S, S); g.fillStyle = 'rgba(20,24,20,.62)'; g.fillRect(0, 0, S, S); g.fillStyle = 'rgba(60,84,96,.7)'; g.fillRect(0, Z(70), S, S); g.fillStyle = 'rgba(90,96,60,.35)'; g.fillRect(0, 0, S, Z(-35));
      g.font = 'bold 10px sans-serif'; g.textAlign = 'center';
      for (const o of sim.obj) { g.fillStyle = o.owner === US ? '#6fa2ff' : '#e0b030'; g.beginPath(); g.arc(X(o.x), Z(o.z), 6.5, 0, 7); g.fill(); g.fillStyle = '#111'; g.fillText(LET[o.i], X(o.x), Z(o.z) + 3.5); }
      for (const t of sim.soldiers) { if (!t.alive || t === s) continue; if (t.team !== s.team && t.fireT > 1.2) continue; g.fillStyle = t.team === s.team ? (t.human ? '#fff' : '#8fd08f') : '#e04a3a'; g.fillRect(X(t.pos.x) - 1, Z(t.pos.z) - 1, 2.4, 2.4); }
      g.save(); g.translate(X(s.pos.x), Z(s.pos.z)); g.rotate(-s.yaw); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -6); g.lineTo(4, 4); g.lineTo(0, 2); g.lineTo(-4, 4); g.fill(); g.restore();
    }
  }
  dispose() { this.s.viewOwner = false; this.game.scene.remove(this.cam); this.el.remove(); this.input.dispose(); }
}
let _ft = null;
function flashTex() {
  if (_ft) return _ft; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 1, 32, 32, 30); gr.addColorStop(0, 'rgba(255,245,210,1)'); gr.addColorStop(0.3, 'rgba(255,190,90,.8)'); gr.addColorStop(1, 'rgba(255,120,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(255,220,150,.8)'; g.lineWidth = 3; for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28; g.beginPath(); g.moveTo(32, 32); g.lineTo(32 + Math.cos(a) * 30, 32 + Math.sin(a) * 30); g.stroke(); }
  _ft = new THREE.CanvasTexture(c); return _ft;
}
