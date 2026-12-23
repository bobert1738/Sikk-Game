// Soldier state, shared movement/collision, procedural skeleton and instanced rendering.
import * as THREE from 'three';
import { height, boxesNear, BOUNDS, grainTex } from './world.js';
import { makeGeoms } from './models.js';
import { US, GER, clamp, lerp, smooth } from './util.js';

export const WEAPON = [
  { name: 'M1 GARAND', mag: 8, reserve: 96, interval: 0.17, auto: false, speed: 853, dmg: 64, head: 170, spread: 0.0012, reload: 2.3, recoil: 0.034, melee: 'BAYONET', range: 170 },
  { name: 'MP40', mag: 32, reserve: 224, interval: 0.115, auto: true, speed: 400, dmg: 26, head: 62, spread: 0.0075, reload: 2.8, recoil: 0.0105, melee: 'RIFLE BUTT', range: 100 },
];
export const EYE = [1.62, 1.05], TALL = [1.8, 1.22];
const NAMES = [
  ['Sgt. Tank', 'Pvt. Duke', 'Cpl. Rocky', 'Pvt. Bruno', 'Pvt. Ace', 'Pfc. Moose', 'Pvt. Buster', 'Pvt. Rex', 'Sgt. Diesel', 'Pvt. Gunner', 'Pfc. Chief', 'Pvt. Butch', 'Pvt. Spike', 'Cpl. Brutus', 'Pvt. Mack', 'Pvt. Champ', 'Pfc. Boomer', 'Pvt. Jake', 'Pvt. Bear', 'Pvt. Hank', 'Lt. Winston', 'Pvt. Otis', 'Pvt. Gus', 'Pfc. Sarge', 'Pvt. Murphy'],
  ['Uffz. Kaiser', 'Gefr. Fritz', 'Schtz. Wolf', 'Schtz. Max', 'Gefr. Baron', 'Schtz. Bruno', 'Schtz. Otto', 'Fw. Arko', 'Schtz. Rolf', 'Gefr. Hasso', 'Schtz. Greif', 'Schtz. Falk', 'Gefr. Blitz', 'Schtz. Lux', 'Schtz. Axel', 'Uffz. Odin', 'Schtz. Kuno', 'Schtz. Dolf', 'Gefr. Sturm', 'Schtz. Hans', 'Lt. Astor', 'Schtz. Jago', 'Schtz. Karl', 'Gefr. Ulf', 'Schtz. Tell'],
];

export class Soldier {
  constructor(id) {
    this.id = id; this.team = id < 50 ? US : GER; this.idx = id % 50;
    this.name = NAMES[this.team][this.idx % 25] + (this.idx >= 25 ? ' II' : '');
    this.ctrl = 'ai'; this.peer = null; this.human = false;
    this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.vy = 0; this.onGround = true;
    this.yaw = 0; this.pitch = 0; this.stance = 0;
    this.alive = false; this.hp = 100; this.deadT = 0; this.respawnT = 0; this.fallDir = 1; this.twist = 0;
    this.ammo = 0; this.reserve = 0; this.grenades = 2; this.reloadT = 0; this.fireCd = 0; this.fireT = 9; this.meleeT = 0; this.meleeCd = 0;
    this.aim = 0; this.phase = Math.random() * 6; this.speed = 0; this.suppress = 0; this.lastHurt = 99;
    this.kills = 0; this.deaths = 0; this.scale = 0.96 + ((id * 7919) % 100) / 1000; this.tint = 0.86 + ((id * 104729) % 100) / 400;
    this.ai = null; this.net = null; this.hide = false;
  }
  get eyeY() { return this.pos.y + lerp(EYE[0], EYE[1], this.crouchK || 0) * this.scale; }
  dir(out) { const cp = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp); }
}

const near = [];
/** Shared kinematic movement with box collision. wx,wz = wished world velocity. */
export function moveSoldier(s, wx, wz, dt) {
  const k = Math.min(1, dt * (s.onGround ? 11 : 2));
  if (height(s.pos.x, s.pos.z) < -0.3) { wx *= 0.62; wz *= 0.62; }
  s.vel.x += (wx - s.vel.x) * k; s.vel.z += (wz - s.vel.z) * k;
  let nx = s.pos.x + s.vel.x * dt, nz = s.pos.z + s.vel.z * dt;
  const feet = s.pos.y, r = 0.36;
  boxesNear(nx, nz, near);
  let ground = -99;
  for (let i = 0; i < near.length; i++) {
    const b = near[i];
    if (b.y0 > feet + 1.5) continue;
    if (b.y1 <= feet + 0.42) { if (nx > b.x0 - 0.15 && nx < b.x1 + 0.15 && nz > b.z0 - 0.15 && nz < b.z1 + 0.15 && b.y1 > ground) ground = b.y1; continue; }
    const px = clamp(nx, b.x0, b.x1), pz = clamp(nz, b.z0, b.z1);
    let dx = nx - px, dz = nz - pz; const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (r - d) / d; nx += dx * p; nz += dz * p; }
    else { // centre inside the box: push out by the smallest axis
      const a = nx - b.x0, c = b.x1 - nx, e = nz - b.z0, f = b.z1 - nz, m = Math.min(a, c, e, f);
      if (m === a) nx = b.x0 - r; else if (m === c) nx = b.x1 + r; else if (m === e) nz = b.z0 - r; else nz = b.z1 + r;
    }
  }
  nx = clamp(nx, BOUNDS.x0, BOUNDS.x1); nz = clamp(nz, BOUNDS.z0, BOUNDS.z1);
  const th = height(nx, nz); if (th > ground) ground = th;
  s.pos.x = nx; s.pos.z = nz;
  s.vy -= 22 * dt; let y = feet + s.vy * dt;
  if (y <= ground || (s.onGround && s.vy <= 0 && y - ground < 0.55)) { y = ground; s.vy = 0; s.onGround = true; } else s.onGround = false;
  s.pos.y = y;
  s.speed = Math.hypot(s.vel.x, s.vel.z);
}

// ---------------- skeleton ----------------
const PARTS = ['torso', 'head', 'upperArm', 'foreArm', 'thigh', 'shin', 'weapon'];
const PER = { torso: 1, head: 1, upperArm: 2, foreArm: 2, thigh: 2, shin: 2, weapon: 1 };
const M = () => new THREE.Matrix4();
const root = M(), pelvis = M(), tor = M(), tmp = M(), tmp2 = M(), ZERO = M().makeScale(0, 0, 0);
const out = { torso: [M()], head: [M()], upperArm: [M(), M()], foreArm: [M(), M()], thigh: [M(), M()], shin: [M(), M()], weapon: [M()] };
const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), v4 = new THREE.Vector3(), wp = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion(), wq = new THREE.Quaternion(), e1 = new THREE.Euler(), DOWN = new THREE.Vector3(0, -1, 0);
const qCarry = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.55, 0.95, 0, 'YXZ'));
const L1 = 0.29, L2 = 0.275;

function armIK(side, S, T, pole) {
  v1.subVectors(T, S); let d = v1.length(); const maxd = L1 + L2 - 0.01;
  if (d > maxd) { v1.multiplyScalar(maxd / d); d = maxd; }
  v1.multiplyScalar(1 / d);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  v2.copy(pole).addScaledVector(v1, -pole.dot(v1)).normalize();        // elbow direction
  v3.copy(S).addScaledVector(v1, a).addScaledVector(v2, h);            // elbow
  v4.subVectors(v3, S).normalize(); q1.setFromUnitVectors(DOWN, v4);
  tmp.compose(S, q1, one); out.upperArm[side].multiplyMatrices(tor, tmp);
  v4.copy(S).addScaledVector(v1, d).sub(v3).normalize(); q1.setFromUnitVectors(DOWN, v4);
  tmp.compose(v3, q1, one); out.foreArm[side].multiplyMatrices(tor, tmp);
}
function leg(side, hx, thighA, kneeA, spread) {
  tmp.makeRotationFromEuler(e1.set(thighA, 0, spread, 'XYZ')); tmp.setPosition(hx, 0, 0);
  out.thigh[side].multiplyMatrices(pelvis, tmp);
  tmp2.makeRotationX(kneeA); tmp2.setPosition(0, -0.45, 0);
  out.shin[side].multiplyMatrices(out.thigh[side], tmp2);
}
const sS = new THREE.Vector3(), sT = new THREE.Vector3(), pole = new THREE.Vector3();

/** Computes world matrices of all parts of soldier s into `out`. */
export function pose(s) {
  const dead = !s.alive, cr = s.crouchK || 0, sp = clamp(s.speed / 5, 0, 1.3);
  let fall = 0, yOff = 0;
  if (dead) { const e = smooth(s.deadT / 0.6); fall = e * (Math.PI / 2) * s.fallDir; yOff = e * 0.14; }
  tmp.makeRotationFromEuler(e1.set(fall, s.yaw + (dead ? s.twist * smooth(s.deadT / 0.6) : 0), 0, 'YXZ'));
  root.compose(v1.set(s.pos.x, s.pos.y + yOff, s.pos.z), q1.setFromRotationMatrix(tmp), v2.setScalar(s.scale));
  const ph = s.phase, bob = Math.abs(Math.sin(ph)) * 0.035 * sp;
  const hip = lerp(0.925, 0.5, cr) + bob - (dead ? 0 : 0);
  tmp.makeTranslation(0, hip, 0); pelvis.multiplyMatrices(root, tmp);
  const aim = dead ? 0 : s.aim;
  const lean = dead ? 0 : lerp(0.06, 0.26, cr) + sp * 0.16 * (1 - aim * 0.5) + (s.reloadT > 0 ? 0.12 : 0);
  tmp.makeRotationX(-lean); tor.multiplyMatrices(pelvis, tmp); out.torso[0].copy(tor);
  // head
  tmp.makeRotationFromEuler(e1.set(dead ? -0.5 * s.fallDir : lean * 0.8 + s.pitch * 0.7, dead ? 0.6 * s.twist : 0, 0, 'YXZ')); tmp.setPosition(0, 0.675, -0.005);
  out.head[0].multiplyMatrices(tor, tmp);
  // legs
  const w = Math.sin(ph) * 0.75 * sp, kn = (a) => -(0.15 + 1.0 * Math.max(0, -Math.sin(a + 0.9))) * Math.min(1, sp * 1.2);
  if (dead) { leg(0, -0.1, 0.25 * s.twist, -0.5, -0.22); leg(1, 0.1, -0.1, -0.1 - Math.abs(s.twist) * 0.6, 0.25); }
  else {
    leg(0, -0.105, lerp(w, 1.32 + w * 0.3, cr), lerp(kn(ph), -1.45, cr), -0.03);
    leg(1, 0.105, lerp(-w, 0.12 - w * 0.3, cr), lerp(kn(ph + Math.PI), -1.6, cr), 0.03);
  }
  // weapon (torso space)
  const wide = s.team === US ? 1.14 : 1;
  if (dead) {
    tmp.makeRotationFromEuler(e1.set(0, 1.1 + s.twist, 1.45, 'YXZ')); tmp.setPosition(0.55, 0.12, -0.25 - s.twist * 0.3);
    out.weapon[0].multiplyMatrices(root, tmp);
    sS.set(-0.25 * wide, 0.5, 0); sT.set(-0.52, 0.42 + 0.2 * s.twist, -0.06); armIK(0, sS, sT, pole.set(-0.3, -1, 0.2));
    sS.set(0.25 * wide, 0.5, 0); sT.set(0.5, 0.2, -0.1 - 0.1 * s.twist); armIK(1, sS, sT, pole.set(0.3, -1, 0.2));
    return out;
  }
  const rel = s.reloadT > 0 ? Math.sin(Math.min(1, s.reloadT * 2.2) * 1.57) : 0;
  const ap = s.pitch + lean - rel * 0.55;
  // aim pose: rotate about the shoulder pocket
  const kick = Math.exp(-s.fireT * 18) * 0.035, thrust = s.meleeT > 0 ? Math.sin((1 - s.meleeT / 0.45) * Math.PI) * 0.42 : 0;
  const stockZ = s.team === US ? -0.3 : -0.17;
  q1.setFromEuler(e1.set(ap, 0.04, 0, 'YXZ'));
  v1.set(-0.015, -0.035, stockZ + kick - thrust).applyQuaternion(q1).add(v2.set(0.14 * wide, 0.5, -0.03));
  // carry pose (port arms)
  v2.set(0.02, 0.3, -0.21);
  const a = Math.max(aim, thrust > 0 ? 1 : 0);
  wp.lerpVectors(v2, v1, a); wq.slerpQuaternions(qCarry, q1, a);
  wp.y += Math.sin(ph * 2) * 0.012 * sp * (1 - a);
  tmp.compose(wp, wq, one); out.weapon[0].multiplyMatrices(tor, tmp);
  // hands
  sT.set(0, -0.055, 0.035).applyQuaternion(wq).add(wp); sS.set(0.25 * wide, 0.5, 0); armIK(1, sS, sT, pole.set(0.7, -1, 0.5));
  if (s.team === US) sT.set(0, -0.04 + rel * 0.1, -0.34 + rel * 0.3); else sT.set(0, -0.09 + rel * -0.1, -0.19);
  sT.applyQuaternion(wq).add(wp); sS.set(-0.25 * wide, 0.5, 0); armIK(0, sS, sT, pole.set(-0.8, -1, 0.2));
  return out;
}

export class SoldierRenderer {
  constructor(scene, shadows) {
    const geo = makeGeoms();
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.04, side: THREE.DoubleSide, map: grainTex() });
    this.geo = geo; this.live = [[], []]; this.corpse = [[], []]; this.cIdx = [0, 0]; this.CN = 40;
    const col = new THREE.Color();
    for (const t of [US, GER]) for (const p of PARTS) {
      const m = new THREE.InstancedMesh(geo[t][p], this.mat, 50 * PER[p]); m.frustumCulled = false; m.castShadow = shadows; m.receiveShadow = false;
      for (let i = 0; i < 50 * PER[p]; i++) { m.setMatrixAt(i, ZERO); m.setColorAt(i, col.setScalar(1)); }
      scene.add(m); this.live[t][p] = m;
      const c = new THREE.InstancedMesh(geo[t][p], this.mat, this.CN * PER[p]); c.frustumCulled = false; c.castShadow = false;
      for (let i = 0; i < this.CN * PER[p]; i++) { c.setMatrixAt(i, ZERO); c.setColorAt(i, col.setScalar(0.8)); }
      scene.add(c); this.corpse[t][p] = c;
    }
    this.colored = false;
  }
  /** write all live soldiers; `hidden` = soldier not drawn (first-person owner) */
  update(soldiers, hidden) {
    if (!this.colored) {
      const c = new THREE.Color();
      for (const s of soldiers) for (const p of PARTS) for (let k = 0; k < PER[p]; k++) this.live[s.team][p].setColorAt(s.idx * PER[p] + k, c.setScalar(s.tint));
      for (const t of [US, GER]) for (const p of PARTS) this.live[t][p].instanceColor.needsUpdate = true;
      this.colored = true;
    }
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i], L = this.live[s.team];
      if (s.hide || s === hidden) { for (const p of PARTS) for (let k = 0; k < PER[p]; k++) L[p].setMatrixAt(s.idx * PER[p] + k, ZERO); continue; }
      const o = pose(s);
      for (const p of PARTS) for (let k = 0; k < PER[p]; k++) L[p].setMatrixAt(s.idx * PER[p] + k, o[p][k]);
    }
    for (const t of [US, GER]) for (const p of PARTS) this.live[t][p].instanceMatrix.needsUpdate = true;
  }
  /** Leave a body on the battlefield when its slot is reused. */
  bakeCorpse(s) {
    const o = pose(s), C = this.corpse[s.team], n = this.cIdx[s.team]; this.cIdx[s.team] = (n + 1) % this.CN;
    for (const p of PARTS) { for (let k = 0; k < PER[p]; k++) C[p].setMatrixAt(n * PER[p] + k, o[p][k]); C[p].instanceMatrix.needsUpdate = true; }
  }
}
