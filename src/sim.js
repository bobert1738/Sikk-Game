// Battle simulation: ballistics, damage, grenades, artillery, objectives, reinforcements.
// Runs fully on the host ("authoritative"); clients run it in cosmetic mode driven by events.
import * as THREE from 'three';
import { height, rayBoxes, los, OBJECTIVES, BOATS, BUNKERS, slots, cover, BOUNDS } from './world.js';
import { Soldier, WEAPON, TALL, moveSoldier } from './soldiers.js';
import { aiInit, aiSpawned, aiUpdate, aiRelease } from './ai.js';
import { audio } from './audio.js';
import { US, GER, clamp, lerp, rand, gauss } from './util.js';

export const DIFF = [{ name: 'RECRUIT', sig: 1.5, human: 2.1, react: 1.5 }, { name: 'REGULAR', sig: 1.1, human: 1.5, react: 1.1 }, { name: 'VETERAN', sig: 0.85, human: 1.05, react: 0.8 }];
const TIME_LIMIT = 20 * 60;
const _v = new THREE.Vector3();

export class Sim {
  constructor(opts) {
    this.auth = opts.authoritative !== false; this.fx = opts.fx || null; this.diff = DIFF[opts.difficulty ?? 1];
    this.soldiers = []; for (let i = 0; i < 100; i++) { const s = new Soldier(i); aiInit(s); this.soldiers.push(s); }
    this.bullets = []; this.grenades = []; this.shells = [];
    this.obj = OBJECTIVES.map((o, i) => ({ ...o, i, owner: GER, prog: 0, us: 0, ger: 0 }));
    this.phase = 0; this.tickets = [420, 330]; this.time = 0; this.over = false; this.winner = -1;
    this.wave = [5, 5]; this.shellT = [4, 7]; this.objT = 0;
    this.out = null;          // event queue when hosting
    this.hooks = {};          // hurt, boom, kill, cap, end, corpse
    for (const c of cover) c.user = -1; for (const s of slots) s.user = -1;
    if (this.auth) this.deploy();
  }
  hook(n, ...a) { const h = this.hooks[n]; if (h) h(...a); }
  emit(ev) { if (this.out) this.out.push(ev); }

  // ---------- spawning ----------
  deploy() {
    for (const s of this.soldiers) { this.spawn(s, true); }
  }
  spawnPoint(s, initial) {
    if (s.team === US) {
      if (this.phase === 0 || Math.random() < 0.35) { const b = BOATS[(Math.random() * BOATS.length) | 0]; return [b.x + rand(-1.3, 1.3) + (initial && Math.random() < 0.5 ? rand(-9, 9) : 0), b.z - rand(2.5, initial ? 16 : 8)]; }
      return [rand(-110, 110), rand(36, 52)];
    }
    const a = s.ai; if (initial && a.slot) return [a.slot.x, a.slot.z];
    return [clamp((a.slot ? a.slot.x : rand(-100, 100)) + rand(-8, 8), -118, 118), rand(-112, -98)];
  }
  spawn(s, initial) {
    s.alive = true; s.hp = 100; s.deadT = 0; s.stance = 0; s.crouchK = 0; s.vel.set(0, 0, 0); s.vy = 0; s.onGround = true;
    s.ammo = WEAPON[s.team].mag; s.reserve = WEAPON[s.team].reserve; s.grenades = 2; s.reloadT = 0; s.fireCd = 0.3; s.meleeT = 0; s.suppress = 0; s.pitch = 0; s.lastHurt = 99;
    if (s.ctrl === 'ai') aiSpawned(this, s);
    const p = this.spawnPoint(s, initial);
    s.pos.set(p[0], height(p[0], p[1]), p[1]); s.yaw = s.team === US ? rand(-0.2, 0.2) : Math.PI + rand(-0.2, 0.2);
    s.spawnSerial = (s.spawnSerial || 0) + 1;
  }

  // ---------- weapons ----------
  /** Fire one round. Real on the host, cosmetic on clients. */
  shot(id, ox, oy, oz, dx, dy, dz, relay = true) {
    const s = this.soldiers[id], w = WEAPON[s.team];
    this.bullets.push({ x: ox, y: oy, z: oz, vx: dx * w.speed, vy: dy * w.speed, vz: dz * w.speed, team: s.team, owner: id, dmg: w.dmg, head: w.head, life: 2.2, dist: 0 });
    s.fireT = 0;
    if (this.fx && !s.viewOwner) this.fx.muzzle(ox + dx * 0.6, oy + dy * 0.6, oz + dz * 0.6, dx, dy, dz);
    audio.shot(s.team, ox, oy, oz, !!s.viewOwner);
    if (relay) this.emit(['shot', id, r2(ox), r2(oy), r2(oz), r4(dx), r4(dy), r4(dz)]);
  }
  melee(id, relay = true) {
    const s = this.soldiers[id]; if (s.meleeCd > 0 && this.auth && s.ctrl !== 'remote') return;
    s.meleeT = 0.45; s.meleeCd = 0.85; if (s.viewOwner) audio.stab();
    if (relay) this.emit(['melee', id]);
    if (!this.auth) return;
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
    for (const e of this.soldiers) {
      if (!e.alive || e.team === s.team) continue;
      const dx = e.pos.x - s.pos.x, dz = e.pos.z - s.pos.z, d = Math.hypot(dx, dz);
      if (d > 2.5 || Math.abs(e.pos.y - s.pos.y) > 1.6) continue;
      if (d > 0.4 && (dx * fx + dz * fz) / d < 0.45) continue;
      this.bloodAt(e.pos.x, e.pos.y + 1.1, e.pos.z, fx, 0.2, fz, true);
      this.damage(e, 130, id, 2, fx, fz); break;
    }
  }
  throwNade(id, ox, oy, oz, vx, vy, vz, relay = true) {
    const s = this.soldiers[id];
    this.grenades.push({ x: ox, y: oy, z: oz, vx, vy, vz, fuse: 3.4, owner: id, team: s.team, mesh: null });
    if (relay) this.emit(['nade', id, r2(ox), r2(oy), r2(oz), r2(vx), r2(vy), r2(vz)]);
  }
  bloodAt(x, y, z, dx, dy, dz, heavy, relay = true) {
    if (this.fx) this.fx.blood(x, y, z, dx, dy, dz, heavy);
    audio.hit(x, y, z);
    if (relay && heavy) this.emit(['blood', r2(x), r2(y), r2(z), r2(dx), r2(dz)]);
  }
  damage(s, amt, attacker, kind, dx, dz) {
    if (!s.alive || this.over) return;
    s.hp -= amt; s.lastHurt = 0; s.suppress = Math.min(1, s.suppress + 0.5);
    this.hook('hurt', s, amt, attacker);
    if (s.hp <= 0) this.kill(s, attacker, kind, dx, dz);
    else if (Math.random() < 0.5) audio.yelp(s.pos.x, s.pos.y + 1.5, s.pos.z);
  }
  /** kind: 0 shot, 1 headshot, 2 melee, 3 explosive */
  kill(s, attacker, kind, dx = 0, dz = 1) {
    s.alive = false; s.hp = 0; s.deadT = 0; s.deaths++; s.reloadT = 0;
    const facing = -Math.sin(s.yaw) * dx + -Math.cos(s.yaw) * dz;
    s.fallDir = facing > 0 ? -1 : 1; s.twist = rand(-1, 1);
    s.respawnT = s.human ? 5 : rand(4, 8);
    aiRelease(s);
    const k = attacker >= 0 ? this.soldiers[attacker] : null; if (k && k !== s) k.kills++;
    this.killFx(attacker, s.id, kind, s.fallDir, s.twist);
    this.emit(['kill', attacker, s.id, kind, s.fallDir, r2(s.twist)]);
  }
  killFx(attacker, victim, kind) {
    const s = this.soldiers[victim];
    audio.yelp(s.pos.x, s.pos.y + 1, s.pos.z);
    if (this.fx) { this.fx.decal(s.pos.x + rand(-0.4, 0.4), s.pos.z + rand(-0.4, 0.4), rand(0.4, 0.75), 0x3a0404); if (kind === 1) this.fx.blood(s.pos.x, s.pos.y + 1.7, s.pos.z, rand(-1, 1), 1, rand(-1, 1), true); }
    this.hook('kill', attacker, victim, kind);
  }
  explode(x, y, z, size, radius, maxDmg, owner, team, relay = true) {
    if (this.fx) this.fx.explosion(x, y, z, size);
    audio.explosion(x, y, z, size); this.hook('boom', x, y, z, size);
    if (relay) this.emit(['boom', r2(x), r2(y), r2(z), size]);
    if (!this.auth) return;
    for (const s of this.soldiers) {
      if (!s.alive || (s.team === team && s.id !== owner)) continue;
      const dx = s.pos.x - x, dy = s.pos.y + 0.9 - y, dz = s.pos.z - z, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > radius) { if (d < radius * 2.5) s.suppress = 1; continue; }
      if (!los(x, y + 0.8, z, s.pos.x, s.pos.y + 1.0, s.pos.z)) continue;
      this.bloodAt(s.pos.x, s.pos.y + 1, s.pos.z, dx / (d + 0.1), 0.5, dz / (d + 0.1), true);
      this.damage(s, maxDmg * (1 - d / radius) ** 0.8, owner, 3, dx, dz);
    }
  }

  // ---------- per-frame ----------
  update(dt) {
    this.time += dt;
    const S = this.soldiers;
    for (let i = 0; i < 100; i++) {
      const s = S[i];
      s.fireT += dt; s.fireCd -= dt; s.meleeT -= dt; s.meleeCd -= dt; s.lastHurt += dt; s.suppress = Math.max(0, s.suppress - dt * 0.35);
      s.crouchK = (s.crouchK || 0) + (s.stance - (s.crouchK || 0)) * Math.min(1, dt * 9);
      if (!s.alive) { s.deadT += dt; continue; }
      s.phase += s.speed * dt * 1.75;
      if (this.auth && s.lastHurt > 7 && s.hp < 100) s.hp = Math.min(100, s.hp + dt * 9);
      if (s.reloadT > 0) { s.reloadT -= dt; if (s.reloadT <= 0 && s.ctrl !== 'remote') { const w = WEAPON[s.team], n = s.ctrl === 'ai' ? w.mag - s.ammo : Math.min(w.mag - s.ammo, s.reserve); s.ammo += n; if (s.ctrl !== 'ai') s.reserve -= n; } }
      if (this.auth && s.ctrl === 'ai') aiUpdate(this, s, dt);
      if (s.ctrl === 'ai') s.aim += ((s.ai.target || s.meleeT > 0 ? 1 : 0) - s.aim) * Math.min(1, dt * 7);
    }
    // keep bodies from stacking
    if (this.auth) for (let i = 0; i < 100; i++) {
      const a = S[i]; if (!a.alive || a.ctrl === 'remote') continue;
      for (let j = i + 1; j < 100; j++) {
        const b = S[j]; if (!b.alive) continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d2 = dx * dx + dz * dz;
        if (d2 > 0.49 || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), p = ((0.7 - d) / d) * 0.5 * Math.min(1, dt * 12);
        if (a.ctrl !== 'remote') { a.pos.x -= dx * p; a.pos.z -= dz * p; } if (b.ctrl !== 'remote') { b.pos.x += dx * p; b.pos.z += dz * p; }
      }
    }
    this.stepBullets(dt); this.stepGrenades(dt);
    if (!this.auth || this.over) return;
    this.stepShells(dt); this.stepObjectives(dt); this.stepReinforce(dt);
    if (this.time > TIME_LIMIT) this.end(GER);
  }

  stepBullets(dt) {
    const B = this.bullets, S = this.soldiers, fx = this.fx;
    for (let i = B.length - 1; i >= 0; i--) {
      const b = B[i];
      const sx = b.vx * dt, sy = b.vy * dt, sz = b.vz * dt, len = Math.sqrt(sx * sx + sy * sy + sz * sz), dx = sx / len, dy = sy / len, dz = sz / len;
      let tb = len, kind = 0, hitS = null, head = false;
      // terrain / water
      for (let k = 1; k <= 3; k++) {
        const t = (len * k) / 3, px = b.x + dx * t, py = b.y + dy * t, pz = b.z + dz * t, h = height(px, pz);
        if (py < h || py < 0) {
          let lo = (len * (k - 1)) / 3, hi = t;
          for (let n = 0; n < 6; n++) { const m = (lo + hi) / 2, mx = b.x + dx * m, my = b.y + dy * m, mz = b.z + dz * m; if (my < Math.max(height(mx, mz), 0)) hi = m; else lo = m; }
          tb = hi; kind = h < 0 && py >= h ? 2 : 1; break;
        }
      }
      const tx = rayBoxes(b.x, b.y, b.z, dx, dy, dz, tb); if (tx < tb) { tb = tx; kind = 3; }
      // soldiers
      const hx = dx * dx + dz * dz;
      for (let j = 0; j < 100; j++) {
        const s = S[j]; if (!s.alive || s.team === b.team) continue;
        const rx = s.pos.x - b.x, rz = s.pos.z - b.z;
        if (rx * rx + rz * rz > (tb + 3) * (tb + 3)) continue;
        let t = hx > 1e-9 ? (rx * dx + rz * dz) / hx : 0; if (t < 0) t = 0; if (t > tb) continue;
        const cx = b.x + dx * t - s.pos.x, cz = b.z + dz * t - s.pos.z, d2 = cx * cx + cz * cz, yy = b.y + dy * t - s.pos.y, tall = lerp(TALL[0], TALL[1], s.crouchK || 0) * s.scale;
        if (yy > -0.5 && yy < tall + 1.5 && d2 < 4) {   // near miss -> suppression
          s.suppress = Math.min(1, s.suppress + 0.22);
          if (s.viewOwner && d2 > 0.15 && Math.random() < 0.7) { audio.whiz(); this.hook('whiz', s); }
        }
        if (d2 > 0.1 || yy < 0 || yy > tall) continue;
        const isHead = yy > tall - 0.36; if (isHead && d2 > 0.04) continue;
        const te = Math.max(0, t - Math.sqrt((0.1 - d2) / Math.max(hx, 1e-6)));
        if (te < tb) { tb = te; kind = 4; hitS = s; head = isHead; }
      }
      if (kind) {
        const px = b.x + dx * tb, py = b.y + dy * tb, pz = b.z + dz * tb;
        if (kind === 4) {
          this.bloodAt(px, py, pz, dx, dy, dz, false, false);
          if (this.auth) { const sh = this.soldiers[b.owner]; if (sh && sh.viewOwner) this.hook('marker', sh, false); this.damage(hitS, head ? b.head : b.dmg, b.owner, head ? 1 : 0, dx, dz); }
        } else if (fx) { if (kind === 1) fx.dust(px, py, pz, 4); else if (kind === 2) fx.splash(px, pz); else fx.spark(px, py, pz); }
        B[i] = B[B.length - 1]; B.pop(); continue;
      }
      b.x += sx; b.y += sy; b.z += sz; b.vy -= 9.81 * dt; b.dist += len; b.life -= dt;
      if (b.life <= 0 || b.x < -400 || b.x > 400 || b.z < -400 || b.z > 500) { B[i] = B[B.length - 1]; B.pop(); }
    }
  }
  stepGrenades(dt) {
    const G = this.grenades;
    for (let i = G.length - 1; i >= 0; i--) {
      const g = G[i]; g.fuse -= dt;
      g.vy -= 14 * dt;
      const sp = Math.hypot(g.vx, g.vy, g.vz), st = sp * dt;
      if (sp > 0.5 && rayBoxes(g.x, g.y, g.z, g.vx / sp, g.vy / sp, g.vz / sp, st + 0.1) < st + 0.1) { g.vx *= -0.3; g.vz *= -0.3; g.vy *= 0.4; }
      g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
      const h = height(g.x, g.z) + 0.06;
      if (g.y < h) { g.y = h; if (h < 0) { g.vx *= 0.3; g.vz *= 0.3; } g.vy = Math.abs(g.vy) * 0.3; g.vx *= 0.55; g.vz *= 0.55; if (Math.abs(g.vy) < 0.6) g.vy = 0; }
      if (g.fuse <= 0) {
        if (this.auth) this.explode(g.x, Math.max(g.y, 0), g.z, 0.9, 5.5, 150, g.owner, g.team);
        if (this.auth || g.fuse < -0.6) { G[i] = G[G.length - 1]; G.pop(); }
      }
    }
  }
  stepShells(dt) {
    for (const t of [US, GER]) { // t = side being shelled
      this.shellT[t] -= dt;
      if (this.shellT[t] <= 0) {
        this.shellT[t] = t === US ? rand(2.2, 5.5) : rand(4, 8);
        const pool = this.soldiers.filter((s) => s.alive && s.team === t); if (!pool.length) continue;
        const s = pool[(Math.random() * pool.length) | 0];
        const x = clamp(s.pos.x + gauss() * 13, BOUNDS.x0, BOUNDS.x1), z = clamp(s.pos.z + gauss() * 13, BOUNDS.z0, BOUNDS.z1 + 20);
        const dur = rand(1.0, 1.6);
        this.shells.push({ x, z, t: dur, side: t });
        audio.whistle(x, height(x, z), z, dur); this.emit(['whistle', r2(x), r2(z), r2(dur)]);
      }
    }
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i]; sh.t -= dt; if (sh.t > 0) continue;
      let y = Math.max(0, height(sh.x, sh.z));
      for (const b of BUNKERS) if (Math.abs(sh.x - b.x) < 5 && Math.abs(sh.z - b.z) < 4.2) y = b.y + 3.3;
      const naval = sh.side === GER;
      this.explode(sh.x, y, sh.z, naval ? 1.5 : 1.0, naval ? 8.5 : 6.5, naval ? 170 : 150, -1, sh.side === US ? GER : US);
      this.shells.splice(i, 1);
    }
  }
  activeObjs() { return this.phase === 0 ? [this.obj[0]] : this.obj.filter((o) => o.i > 0 && o.owner === GER); }
  stepObjectives(dt) {
    this.objT -= dt; if (this.objT > 0) return; const step = 0.25; this.objT = step;
    const act = this.activeObjs();
    for (const o of act) {
      o.us = 0; o.ger = 0;
      for (const s of this.soldiers) { if (!s.alive) continue; const dx = s.pos.x - o.x, dz = s.pos.z - o.z; if (dx * dx + dz * dz < o.r * o.r) { if (s.team === US) o.us++; else o.ger++; } }
      const net = clamp(o.us - o.ger, -4, 4);
      if (o.us > 0 && net > 0) o.prog = Math.min(100, o.prog + net * 1.0 * step);
      else if (net < 0 || o.us === 0) o.prog = Math.max(0, o.prog - (o.us === 0 ? 3 : -net * 3) * step);
      if (o.prog >= 100) {
        o.owner = US; this.tickets[US] += 30;
        if (o.i === 0) this.phase = 1;
        this.hook('cap', o.i, US); this.emit(['cap', o.i]);
        for (const s of this.soldiers) if (s.ctrl === 'ai' && s.alive) aiSpawned(this, s, true);
        if (this.obj.every((q) => q.owner === US)) this.end(US);
      }
    }
  }
  stepReinforce(dt) {
    for (const t of [US, GER]) {
      this.wave[t] -= dt; const go = this.wave[t] <= 0; if (go) this.wave[t] = 6;
      let alive = 0;
      for (let i = t * 50; i < t * 50 + 50; i++) {
        const s = this.soldiers[i]; if (s.alive) { alive++; continue; }
        s.respawnT -= dt;
        if (s.respawnT <= 0 && this.tickets[t] > 0 && (go || s.human)) {
          this.tickets[t]--; this.hook('corpse', s); this.spawn(s, false); alive++;
        }
      }
      if (alive === 0 && this.tickets[t] <= 0) this.end(t === US ? GER : US);
    }
    if (this.tickets[US] <= 0 && !this.soldiers.some((s) => s.team === US && s.alive)) this.end(GER);
  }
  end(winner) { if (this.over) return; this.over = true; this.winner = winner; this.hook('end', winner); this.emit(['end', winner]); }

  // ---------- client side: apply host events ----------
  apply(ev, selfId) {
    switch (ev[0]) {
      case 'shot': if (ev[1] !== selfId) this.shot(ev[1], ev[2], ev[3], ev[4], ev[5], ev[6], ev[7], false); break;
      case 'melee': if (ev[1] !== selfId) this.melee(ev[1], false); break;
      case 'nade': if (ev[1] !== selfId) this.throwNade(ev[1], ev[2], ev[3], ev[4], ev[5], ev[6], ev[7], false); break;
      case 'blood': this.bloodAt(ev[1], ev[2], ev[3], ev[4], 0.3, ev[5], true, false); break;
      case 'boom': this.explode(ev[1], ev[2], ev[3], ev[4], 0, 0, -1, -1, false); break;
      case 'whistle': audio.whistle(ev[1], height(ev[1], ev[2]), ev[2], ev[3]); break;
      case 'kill': { const s = this.soldiers[ev[2]]; s.alive = false; s.hp = 0; s.deadT = 0; s.deaths++; s.fallDir = ev[4]; s.twist = ev[5]; if (ev[1] >= 0 && ev[1] !== ev[2]) this.soldiers[ev[1]].kills++; this.killFx(ev[1], ev[2], ev[3]); break; }
      case 'cap': this.obj[ev[1]].owner = US; this.obj[ev[1]].prog = 100; if (ev[1] === 0) this.phase = 1; this.hook('cap', ev[1], US); break;
      case 'end': this.over = true; this.winner = ev[1]; this.hook('end', ev[1]); break;
    }
  }
}
const r2 = (v) => Math.round(v * 100) / 100, r4 = (v) => Math.round(v * 10000) / 10000;
export { moveSoldier };
