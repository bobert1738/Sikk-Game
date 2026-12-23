// Infantry AI: target acquisition with line of sight, cover-to-cover assault for the
// attackers, slot-based defence for the garrison, fire discipline, grenades, bayonet charges.
import { los, cover, slots, height, BUNKERS } from './world.js';
import { WEAPON, EYE, moveSoldier } from './soldiers.js';
import { US, GER, rand, gauss, angDiff, clamp } from './util.js';

export function aiInit(s) {
  s.ai = { think: rand(0, 0.4), target: null, gx: 0, gz: 0, moving: false, path: [], cover: null, slot: null, hold: 0, burst: 0, react: 0, strafe: 0, strafeDir: 1, lx: 0, lz: 0, nade: rand(6, 25), lane: 0, laneX: 0, obj: 0, assault: false, final: false, pause: 0, noTarget: 0, sprint: 1 };
}
export function aiRelease(s) {
  const a = s.ai; if (a.cover) { if (a.cover.user === s.id) a.cover.user = -1; a.cover = null; }
  if (a.slot) { if (a.slot.user === s.id) a.slot.user = -1; a.slot = null; }
  a.target = null; a.moving = false; a.path.length = 0;
}
function slotValid(sim, sl) { if (sl.obj === 0) return sim.phase === 0; if (sl.obj > 0) return sim.obj[sl.obj].owner === GER; return true; }
function pickSlot(sim, s) {
  let best = null, bw = 0;
  for (const sl of slots) {
    if (sl.user !== -1 || !slotValid(sim, sl)) continue;
    const w = (sl.obj === 0 ? 1.1 : sl.obj > 0 ? 1.6 : sl.z > -60 ? 0.9 : 0.45) * Math.random();
    if (w > bw) { bw = w; best = sl; }
  }
  return best;
}
/** (Re)assign orders: called on spawn and whenever an objective falls. */
export function aiSpawned(sim, s, keep) {
  const a = s.ai;
  if (s.team === GER) {
    if (keep && a.slot && slotValid(sim, a.slot)) return;
    aiRelease(s);
    const sl = pickSlot(sim, s); a.slot = sl; a.path.length = 0;
    if (sl) { sl.user = s.id; if (sl.via) a.path.push(sl.via); a.path.push(sl); }
    else { const o = sim.activeObjs(); const t = o[(Math.random() * o.length) | 0] || sim.obj[2]; a.path.push({ x: t.x + rand(-10, 10), z: t.z - rand(6, 12) }); }
    a.moving = false; a.hold = 0; return;
  }
  if (!keep) { aiRelease(s); a.lane = rand(-1, 1); a.assault = Math.random() < 0.6; }
  a.final = false; a.hold = Math.min(a.hold, 1);
  if (sim.phase === 0) { a.obj = 0; a.laneX = keep ? s.pos.x : NaN; }
  else {
    const open = sim.obj.filter((o) => o.i > 0 && o.owner === GER);
    if (open.length) { open.sort((p, q) => Math.abs(p.x - (keep ? s.pos.x : a.lane * 100)) - Math.abs(q.x - (keep ? s.pos.x : a.lane * 100))); a.obj = (Math.random() < 0.75 ? open[0] : open[(Math.random() * open.length) | 0]).i; }
    a.laneX = sim.obj[a.obj].x + a.lane * 24; a.assault = true;
  }
}
function setGoal(a, x, z) { a.gx = x; a.gz = z; a.moving = true; }
function leaveCover(s) { const a = s.ai; if (a.cover) { if (a.cover.user === s.id) a.cover.user = -1; a.cover = null; } }
function assaultPoint(o) {
  for (let i = 0; i < 8; i++) {
    const ang = rand(0, 6.28), r = rand(3, o.r - 3), x = o.x + Math.cos(ang) * r, z = o.z + Math.sin(ang) * r;
    if (o.i > 0 && Math.abs(x - o.x) < 5.6 && Math.abs(z - (o.z - 1)) < 4.6) continue; // not inside the concrete
    return [x, z];
  }
  return [o.x + 7, o.z + 6];
}
function nextMoveUS(sim, s) {
  const a = s.ai, o = sim.obj[a.obj];
  if (isNaN(a.laneX)) a.laneX = clamp(s.pos.x + rand(-6, 6), -118, 118);
  leaveCover(s);
  const stageZ = sim.phase === 0 ? -9.4 : o.z + 3;
  const atStage = sim.phase === 0 ? s.pos.z < -6.5 : Math.hypot(s.pos.x - o.x, s.pos.z - o.z) < 18;
  if (atStage || a.final) {
    if (sim.phase === 0 && !a.assault) { // support by fire from the seawall, drifting toward the breach
      if (Math.random() < 0.3) a.assault = true;
      a.laneX = a.laneX * 0.75 + rand(-30, 30) * 0.25; setGoal(a, a.laneX + rand(-2, 2), -8.9); a.hold = rand(4, 9); return;
    }
    const p = assaultPoint(o); setGoal(a, p[0], p[1]); a.final = true; a.hold = rand(5, 9); return;
  }
  // choose a cover point ahead in our lane
  let pick = null, n = 0;
  const lx = sim.phase === 0 ? a.laneX : a.laneX + (s.pos.x - a.laneX) * 0.5;
  for (const c of cover) {
    if (c.user !== -1 || c.z > s.pos.z - 3 || c.z < s.pos.z - 24 || c.z < stageZ - 0.5 || Math.abs(c.x - lx) > 13) continue;
    if (Math.random() * ++n < 1) pick = c;
  }
  if (pick) { pick.user = s.id; a.cover = pick; setGoal(a, pick.x, pick.z); a.hold = rand(0.8, 2.8); }
  else { setGoal(a, lx + rand(-3, 3), Math.max(s.pos.z - rand(10, 16), stageZ)); a.hold = rand(0.1, 0.6); }
}
function acquire(sim, s) {
  const a = s.ai, S = sim.soldiers, e0 = s.team === US ? 50 : 0, range = WEAPON[s.team].range, r2 = range * range;
  let b1 = null, b2 = null, b3 = null, d1 = 1e9, d2 = 1e9, d3 = 1e9;
  for (let i = e0; i < e0 + 50; i++) {
    const e = S[i]; if (!e.alive) continue;
    const dx = e.pos.x - s.pos.x, dz = e.pos.z - s.pos.z; let d = dx * dx + dz * dz; if (d > r2) continue;
    if (e === a.target) d *= 0.5; d *= 0.8 + ((i * 13 + s.id * 7) % 10) * 0.04;
    if (d < d1) { b3 = b2; d3 = d2; b2 = b1; d2 = d1; b1 = e; d1 = d; } else if (d < d2) { b3 = b2; d3 = d2; b2 = e; d2 = d; } else if (d < d3) { b3 = e; d3 = d; }
  }
  const ey = s.pos.y + EYE[0] * s.scale;
  a.near = b1; a.nearD = b1 ? Math.hypot(b1.pos.x - s.pos.x, b1.pos.z - s.pos.z) : 999;
  for (const e of [b1, b2, b3]) { if (!e) break; if (los(s.pos.x, ey, s.pos.z, e.pos.x, e.pos.y + (e.stance ? 0.75 : 1.15), e.pos.z)) return e; }
  return null;
}

export function aiUpdate(sim, s, dt) {
  const a = s.ai, w = WEAPON[s.team];
  a.think -= dt; a.hold -= dt; a.react -= dt; a.nade -= dt; a.pause -= dt; a.strafe -= dt;
  if (a.think <= 0) {
    a.think = rand(0.25, 0.45);
    const prev = a.target; a.target = acquire(sim, s);
    if (a.target && a.target !== prev) a.react = rand(0.4, 1.0) * sim.diff.react;
    a.noTarget = a.target ? 0 : a.noTarget + 0.35;
    // stuck -> sidestep
    if (a.moving && a.strafe <= 0 && Math.hypot(s.pos.x - a.lx, s.pos.z - a.lz) < 0.3) { a.strafe = rand(0.5, 1.0); a.strafeDir = Math.random() < 0.5 ? -1 : 1; }
    a.lx = s.pos.x; a.lz = s.pos.z;
    if (s.team === US) {
      if (!a.moving && a.hold <= 0) nextMoveUS(sim, s);
      else if (a.moving && a.target && a.pause <= -2 && a.nearD < 70 && Math.random() < 0.18) a.pause = rand(0.8, 1.6);
      if (a.final && sim.obj[a.obj].owner === US) aiSpawned(sim, s, true);
    } else {
      if (!a.moving && a.path.length) { const p = a.path[0]; setGoal(a, p.x, p.z); }
      // enemies close by but unseen (dead ground, behind the bunker): go and find them
      if (!a.moving && !a.path.length && !a.target && a.near && a.nearD < 22 && a.noTarget > 2.5) { setGoal(a, a.near.pos.x + rand(-2, 2), a.near.pos.z + rand(-2, 2)); a.hunt = true; }
      if (a.slot && !slotValid(sim, a.slot)) aiSpawned(sim, s);
    }
    if (a.target && a.nade <= 0 && s.grenades > 0 && a.nearD > 9 && a.nearD < 30 && Math.random() < 0.035) {
      const t = a.target, dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, d = Math.hypot(dx, dz), dy = t.pos.y - s.pos.y;
      const v = Math.sqrt((d * 14) / 0.97) * (1 + dy / (d + 1) * 0.6);
      sim.throwNade(s.id, s.pos.x, s.pos.y + 1.6, s.pos.z, (dx / d) * v * 0.74 + rand(-0.6, 0.6), v * 0.67, (dz / d) * v * 0.74 + rand(-0.6, 0.6));
      s.grenades--; a.nade = rand(20, 45);
    }
  }
  const t = a.target;
  // ---- movement ----
  let wx = 0, wz = 0;
  if (t && a.nearD < 3.8 && t === a.near && !(s.team === GER && a.slot && a.nearD > 3)) { // close assault with the bayonet / butt
    const dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, d = Math.hypot(dx, dz) || 1;
    if (d > 1.5) { wx = (dx / d) * 5.2; wz = (dz / d) * 5.2; }
    if (d < 2.3 && s.meleeCd <= 0) { sim.melee(s.id); s.meleeCd = rand(1.1, 1.7); }
  } else if (a.moving && a.pause <= 0) {
    const dx = a.gx - s.pos.x, dz = a.gz - s.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.7) {
      a.moving = false;
      if (s.team === GER) { if (a.path.length) a.path.shift(); a.hunt = false; }
    } else {
      const sp = s.team === US ? (a.final ? 5.0 : 5.7) : 4.7;
      wx = (dx / d) * sp; wz = (dz / d) * sp;
      if (a.strafe > 0) { const px = -wz * a.strafeDir, pz = wx * a.strafeDir; wx = px * 0.9 - wx * 0.25; wz = pz * 0.9 - wz * 0.25; }
    }
  }
  const still = wx === 0 && wz === 0;
  moveSoldier(s, wx, wz, dt);
  // ---- stance ----
  const reloading = s.reloadT > 0;
  s.stance = still && (reloading || !t || s.suppress > 0.75 || (a.react > 0 && s.suppress > 0.3)) && (a.cover || a.slot || a.final || s.team === US) ? 1 : 0;
  if (a.slot && still && !t && !a.path.length) s.stance = (s.id + ((sim.time / 5) | 0)) % 3 === 0 ? 0 : 1;
  // ---- aim & fire ----
  if (t) {
    const dx = t.pos.x - s.pos.x, dz = t.pos.z - s.pos.z, d = Math.hypot(dx, dz) || 1;
    const ty = t.pos.y + (t.stance ? 0.7 : 1.1) - (s.pos.y + EYE[0] * s.scale - 0.12);
    const want = Math.atan2(-dx, -dz), dy = angDiff(s.yaw, want);
    s.yaw += clamp(dy, -7 * dt, 7 * dt);
    const tof = d / w.speed, wp = Math.atan2(ty + 4.9 * tof * tof, d);
    s.pitch += (wp - s.pitch) * Math.min(1, dt * 10);
    if (Math.abs(dy) < 0.12 && a.react <= 0 && s.fireCd <= 0 && !reloading && s.meleeT <= 0 && s.stance === 0) {
      if (s.ammo <= 0) { s.reloadT = w.reload; }
      else {
        let sig = (s.team === US ? 0.02 * (1 + d / 160) : 0.058 * (0.85 + d / 60)) * sim.diff.sig * (1 + s.suppress * 1.6) * (s.speed > 1 ? 2.6 : 1) * (t.speed > 3 ? 1.35 : 1) * (t.human ? sim.diff.human : 1);
        const yaw = s.yaw + dy + gauss() * sig, pitch = wp + gauss() * sig * 0.7, cp = Math.cos(pitch);
        const fx = -Math.sin(yaw) * cp, fy = Math.sin(pitch), fz = -Math.cos(yaw) * cp;
        sim.shot(s.id, s.pos.x + fx * 0.45, s.pos.y + EYE[0] * s.scale - 0.12, s.pos.z + fz * 0.45, fx, fy, fz);
        s.ammo--;
        if (w.auto) { if (a.burst <= 0) a.burst = 3 + ((Math.random() * 4) | 0); a.burst--; s.fireCd = a.burst > 0 ? w.interval : rand(0.9, 2.2); }
        else s.fireCd = rand(0.7, 1.8) * (d > 80 ? 1.4 : 1);
        if (s.ammo <= 0) s.reloadT = w.reload;
      }
    }
  } else {
    if (!still) { const want = Math.atan2(-wx, -wz); s.yaw += clamp(angDiff(s.yaw, want), -8 * dt, 8 * dt); }
    else if (s.team === GER) s.yaw += clamp(angDiff(s.yaw, Math.PI + Math.sin(sim.time * 0.3 + s.id) * 0.5), -2 * dt, 2 * dt);
    else s.yaw += clamp(angDiff(s.yaw, Math.sin(sim.time * 0.4 + s.id) * 0.4), -2 * dt, 2 * dt);
    s.pitch *= 1 - Math.min(1, dt * 4);
    if (s.ammo < w.mag * 0.4 && !reloading && still) s.reloadT = w.reload;
  }
}
