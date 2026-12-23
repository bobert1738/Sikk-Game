// World: terrain heightfield, props, colliders, cover points, sky and sea.
// Everything is generated from a fixed seed so every client builds the same map.
import * as THREE from 'three';
import { mulberry32, clamp, lerp, smooth } from './util.js';

export const BOUNDS = { x0: -125, x1: 125, z0: -125, z1: 108 };
const WATER_Z = 70, WALL_Z = -10, BLUFF0 = -35, BLUFF1 = -70, TOP = 14;
export const TRENCH_Z = -55;
const TRENCH_SEGS = [[-112, -84], [-56, -14], [14, 56], [84, 112]];
export const BUNKERS = [{ x: -70, z: -62, y: 0 }, { x: 0, z: -62, y: 0 }, { x: 70, z: -62, y: 0 }];

export const OBJECTIVES = [
  { name: 'SEAWALL', x: 0, z: -20, r: 13 },
  { name: 'WEST BUNKER', x: -70, z: -61, r: 12 },
  { name: 'CENTER BUNKER', x: 0, z: -61, r: 12 },
  { name: 'EAST BUNKER', x: 70, z: -61, r: 12 },
];

const rng = mulberry32(19440606);
const R = (a, b) => a + rng() * (b - a);

// ---------- craters ----------
const craters = [];
for (let i = 0; i < 46; i++) craters.push({ x: R(-118, 118), z: R(-4, 64), r: R(2.4, 4.6) });
for (let i = 0; i < 10; i++) craters.push({ x: R(-115, 115), z: R(-33, -15), r: R(2.2, 3.6) });
for (let i = 0; i < 12; i++) craters.push({ x: R(-115, 115), z: R(-49, -37), r: R(2.2, 3.4) });
for (let i = 0; i < 14; i++) craters.push({ x: R(-118, 118), z: R(-118, -74), r: R(2.5, 5) });
// keep craters off the objective / bunker pads
for (let i = craters.length - 1; i >= 0; i--) {
  const c = craters[i];
  if (Math.hypot(c.x, c.z + 20) < 15) craters.splice(i, 1);
  else if (BUNKERS.some((b) => Math.abs(c.x - b.x) < 12 && Math.abs(c.z - b.z) < 12)) craters.splice(i, 1);
}

function baseH(z) {
  if (z >= WATER_Z) return Math.max(-1.5, -(z - WATER_Z) * 0.07);
  if (z >= WALL_Z) return lerp(2.2, 0, (z - WALL_Z) / (WATER_Z - WALL_Z));
  if (z >= WALL_Z - 3) return 2.2 + smooth((WALL_Z - z) / 3) * 1.5;
  if (z >= BLUFF0) return 3.7 + ((WALL_Z - 3 - z) / 22) * 0.8;
  if (z >= BLUFF1) return 4.5 + smooth((BLUFF0 - z) / 35) * (TOP - 4.5);
  return TOP;
}
const PAD_Y = baseH(-62) + 0.15;
BUNKERS.forEach((b) => (b.y = PAD_Y));

function analyticH(x, z) {
  let h = baseH(z);
  const wet = z > 60 ? 0.3 : 1;
  h += (Math.sin(x * 0.11 + 1.3) * Math.cos(z * 0.09) * 0.22 + Math.sin(x * 0.31 + z * 0.27) * 0.07) * wet;
  if (z < BLUFF1) h += Math.sin(x * 0.07) * Math.sin(z * 0.06 + 2) * 0.5;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const dx = x - c.x, dz = z - c.z;
    const d2 = dx * dx + dz * dz, rr = c.r + 1.6;
    if (d2 > rr * rr) continue;
    const d = Math.sqrt(d2);
    if (d < c.r) { const k = 1 - (d / c.r) * (d / c.r); h -= c.r * 0.36 * k * k; }
    const e = (d - c.r) / 0.7; h += 0.28 * Math.exp(-e * e);
  }
  // trench cut into the forward slope, with a parapet on the sea side
  for (const s of TRENCH_SEGS) {
    if (x < s[0] - 2 || x > s[1] + 2) continue;
    const ex = smooth(Math.min(x - (s[0] - 2), s[1] + 2 - x) / 2);
    const dz = Math.abs(z - TRENCH_Z);
    const floor = baseH(TRENCH_Z) - 1.5;
    if (dz < 2.2) { const k = smooth((2.2 - dz) / 1.1) * ex; h = lerp(h, Math.min(h, floor), k); }
    const pz = (z - (TRENCH_Z + 2.4)) / 0.7; h += 0.45 * Math.exp(-pz * pz) * ex;
  }
  // bunker pads
  for (const b of BUNKERS) {
    const dx = Math.abs(x - b.x), dz = Math.abs(z - b.z);
    const k = smooth((7.5 - dx) / 2) * smooth((6.5 - dz) / 2);
    if (k > 0) h = lerp(h, PAD_Y, k);
  }
  return h;
}

// ---------- cached heightmap (0.5 m) ----------
const HM = { x0: -140, z0: -140, n: 561, s: 0.5, d: null };
HM.d = new Float32Array(HM.n * HM.n);
for (let j = 0; j < HM.n; j++) for (let i = 0; i < HM.n; i++) HM.d[j * HM.n + i] = analyticH(HM.x0 + i * HM.s, HM.z0 + j * HM.s);

export function height(x, z) {
  let fx = (x - HM.x0) / HM.s, fz = (z - HM.z0) / HM.s;
  fx = clamp(fx, 0, HM.n - 1.001); fz = clamp(fz, 0, HM.n - 1.001);
  const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j, n = HM.n, d = HM.d, k = j * n + i;
  return (d[k] * (1 - tx) + d[k + 1] * tx) * (1 - tz) + (d[k + n] * (1 - tx) + d[k + n + 1] * tx) * tz;
}
export function normalAt(x, z, out) {
  const e = 0.6;
  out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
  return out;
}

// ---------- colliders ----------
export const boxes = []; // {x0,y0,z0,x1,y1,z1}
const CELL = 8, GX0 = -144, GN = 36;
const grid = Array.from({ length: GN * GN }, () => []);
function addBox(x0, y0, z0, x1, y1, z1) {
  const b = { x0, y0, z0, x1, y1, z1, stamp: 0 };
  const id = boxes.push(b) - 1;
  const i0 = clamp(((x0 - GX0) / CELL) | 0, 0, GN - 1), i1 = clamp(((x1 - GX0) / CELL) | 0, 0, GN - 1);
  const j0 = clamp(((z0 - GX0) / CELL) | 0, 0, GN - 1), j1 = clamp(((z1 - GX0) / CELL) | 0, 0, GN - 1);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) grid[j * GN + i].push(id);
  return b;
}
let stamp = 1;
/** Ray vs. all boxes. Returns hit distance (<= maxT) or Infinity. */
export function rayBoxes(ox, oy, oz, dx, dy, dz, maxT) {
  stamp++;
  let best = Infinity;
  // 2D DDA across the grid
  let cx = Math.floor((ox - GX0) / CELL), cz = Math.floor((oz - GX0) / CELL);
  const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(CELL / dx) : Infinity, tdz = dz !== 0 ? Math.abs(CELL / dz) : Infinity;
  let tmx = dx !== 0 ? ((dx > 0 ? (cx + 1) * CELL + GX0 - ox : ox - (cx * CELL + GX0)) / Math.abs(dx)) : Infinity;
  let tmz = dz !== 0 ? ((dz > 0 ? (cz + 1) * CELL + GX0 - oz : oz - (cz * CELL + GX0)) / Math.abs(dz)) : Infinity;
  let t = 0;
  for (let guard = 0; guard < 80; guard++) {
    if (cx >= 0 && cz >= 0 && cx < GN && cz < GN) {
      const cell = grid[cz * GN + cx];
      for (let n = 0; n < cell.length; n++) {
        const b = boxes[cell[n]];
        if (b.stamp === stamp) continue; b.stamp = stamp;
        // slab test
        let t0 = 0, t1 = maxT, a, c, inv;
        if (dx !== 0) { inv = 1 / dx; a = (b.x0 - ox) * inv; c = (b.x1 - ox) * inv; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; } else if (ox < b.x0 || ox > b.x1) continue;
        if (t0 > t1) continue;
        if (dy !== 0) { inv = 1 / dy; a = (b.y0 - oy) * inv; c = (b.y1 - oy) * inv; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; } else if (oy < b.y0 || oy > b.y1) continue;
        if (t0 > t1) continue;
        if (dz !== 0) { inv = 1 / dz; a = (b.z0 - oz) * inv; c = (b.z1 - oz) * inv; if (a > c) { const q = a; a = c; c = q; } if (a > t0) t0 = a; if (c < t1) t1 = c; } else if (oz < b.z0 || oz > b.z1) continue;
        if (t0 > t1) continue;
        if (t0 < best) best = t0;
      }
    }
    if (best <= Math.min(tmx, tmz)) return best;
    if (tmx < tmz) { t = tmx; tmx += tdx; cx += sx; } else { t = tmz; tmz += tdz; cz += sz; }
    if (t > maxT) break;
  }
  return best;
}
/** Line of sight between two points (terrain + boxes). */
export function los(ax, ay, az, bx, by, bz) {
  let dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (len < 0.01) return true;
  const steps = Math.ceil(len / 2.5);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    if (height(ax + dx * t, az + dz * t) > ay + dy * t) return false;
  }
  dx /= len; dy /= len; dz /= len;
  return rayBoxes(ax, ay, az, dx, dy, dz, len) >= len;
}
/** Boxes near a point (for movement). */
export function boxesNear(x, z, out) {
  out.length = 0;
  const ci = Math.floor((x - GX0) / CELL), cj = Math.floor((z - GX0) / CELL);
  const fx = (x - GX0) / CELL - ci, fz = (z - GX0) / CELL - cj;
  const i0 = fx < 0.2 ? ci - 1 : ci, i1 = fx > 0.8 ? ci + 1 : ci, j0 = fz < 0.2 ? cj - 1 : cj, j1 = fz > 0.8 ? cj + 1 : cj;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    if (i < 0 || j < 0 || i >= GN || j >= GN) continue;
    const cell = grid[j * GN + i];
    for (let n = 0; n < cell.length; n++) { const b = boxes[cell[n]]; if (out.indexOf(b) < 0) out.push(b); }
  }
  return out;
}

// ---------- prop layout ----------
export const cover = [];   // {x,z,zone,user}  cover points for the attackers
export const slots = [];   // {x,z,obj,via,user} defensive positions
const hedgehogs = [], teeth = [], logs = [], bagWalls = [], boats = [];
function free(x, z, r) {
  for (const c of craters) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return false;
  for (const a of [hedgehogs, teeth, logs]) for (const p of a) if (Math.hypot(p.x - x, p.z - z) < r + 1.5) return false;
  return true;
}
function scatter(arr, n, z0, z1, r) {
  let tries = 0;
  while (arr.length < n && tries++ < 4000) {
    const x = R(-120, 120), z = R(z0, z1);
    if (free(x, z, r)) arr.push({ x, z, rot: R(0, 6.28) });
  }
}
scatter(hedgehogs, 46, 18, 68, 1.2);
scatter(teeth, 34, 2, 44, 1.2);
scatter(logs, 26, 40, 72, 1.2);
for (const p of hedgehogs) { const y = height(p.x, p.z); addBox(p.x - 0.5, y - 0.3, p.z - 0.5, p.x + 0.5, y + 1.1, p.z + 0.5); cover.push({ x: p.x, z: p.z + 1.0, user: -1 }); }
for (const p of teeth) { const y = height(p.x, p.z); addBox(p.x - 0.65, y - 0.3, p.z - 0.65, p.x + 0.65, y + 1.15, p.z + 0.65); cover.push({ x: p.x, z: p.z + 1.1, user: -1 }); }
for (const p of logs) { const y = height(p.x, p.z); addBox(p.x - 0.3, y - 0.3, p.z - 0.9, p.x + 0.3, y + 0.9, p.z + 0.5); cover.push({ x: p.x, z: p.z + 1.0, user: -1 }); }
for (const c of craters) if (c.z > -50) cover.push({ x: c.x, z: c.z + c.r * 0.25, user: -1 });
for (let x = -120; x <= 120; x += 3.5) cover.push({ x: x + R(-0.8, 0.8), z: WALL_Z + 1.0, user: -1 });

function bagWall(x, z, len, axis, h = 0.95) {
  const y = Math.min(height(x, z), height(x + (axis === 'x' ? len / 2 : 0), z), height(x - (axis === 'x' ? len / 2 : 0), z));
  const hx = axis === 'x' ? len / 2 : 0.3, hz = axis === 'x' ? 0.3 : len / 2;
  bagWalls.push({ x, z, len, axis, h, y });
  addBox(x - hx, y - 0.6, z - hz, x + hx, y + h, z + hz);
}
// Seawall redoubt (objective 0): arc of sandbags facing the sea
for (const [x, z, l] of [[-10, -16.5, 5], [-3.5, -15.5, 5], [3.5, -15.5, 5], [10, -16.5, 5]]) bagWall(x, z, l, 'x');
bagWall(-13.5, -19, 4, 'z'); bagWall(13.5, -19, 4, 'z');
for (const x of [-11, -8, -4.5, -1.5, 1.5, 4.5, 8, 11]) slots.push({ x, z: -17.6 + (Math.abs(x) > 6 ? -1 : 0), obj: 0, user: -1 });
slots.push({ x: -12.3, z: -19.5, obj: 0, user: -1 }, { x: 12.3, z: -19.5, obj: 0, user: -1 });
// forward fighting positions behind the seawall
for (const x of [-100, -78, -55, -34, 34, 55, 78, 100]) {
  bagWall(x, -15.5, 4.5, 'x');
  slots.push({ x: x - 1.2, z: -16.7, obj: 0, user: -1 }, { x: x + 1.2, z: -16.7, obj: 0, user: -1 });
  cover.push({ x, z: -14.4, user: -1 });
}
// trench slots
for (const s of TRENCH_SEGS) for (let x = s[0] + 1.5; x <= s[1] - 1; x += 4.2) slots.push({ x, z: TRENCH_Z + 0.5, obj: -1, user: -1 });
// bunkers: boxes + slots
const bunkerParts = [];
for (let bi = 0; bi < BUNKERS.length; bi++) {
  const b = BUNKERS[bi], F = b.y, W = 3.9, D = 2.9, T = 0.6;
  const add = (x0, y0, z0, x1, y1, z1) => { bunkerParts.push([b.x + x0, F + y0, b.z + z0, b.x + x1, F + y1, b.z + z1]); addBox(b.x + x0, F + y0, b.z + z0, b.x + x1, F + y1, b.z + z1); };
  add(-W - T, -3, D, W + T, 1.15, D + T);          // front lower
  add(-W - T, 1.75, D, W + T, 2.7, D + T);          // front upper
  add(-W - T, -3, -D - T, -W, 2.7, D + T);          // west
  add(W, -3, -D - T, W + T, 2.7, D + T);            // east
  add(-W, -3, -D - T, -0.8, 2.7, -D);               // back left
  add(0.8, -3, -D - T, W, 2.7, -D);                 // back right
  add(-0.8, 2.1, -D - T, 0.8, 2.7, -D);             // lintel
  add(-W - T - 0.4, 2.7, -D - T - 0.4, W + T + 0.4, 3.3, D + T + 0.5); // roof
  const via = { x: b.x, z: b.z - D - 2.2 };
  for (const sx of [-2.6, 0, 2.6]) slots.push({ x: b.x + sx, z: b.z + D - 0.75, obj: bi + 1, via, user: -1 });
  bagWall(b.x - 7.5, b.z + 1.5, 4, 'x'); bagWall(b.x + 7.5, b.z + 1.5, 4, 'x');
  slots.push({ x: b.x - 7.5, z: b.z + 0.4, obj: bi + 1, user: -1 }, { x: b.x + 7.5, z: b.z + 0.4, obj: bi + 1, user: -1 });
  cover.push({ x: b.x - 7.5, z: b.z + 2.7, user: -1 }, { x: b.x + 7.5, z: b.z + 2.7, user: -1 });
}
// plateau nests
for (const x of [-100, -35, 35, 100]) { bagWall(x, -72, 5, 'x'); slots.push({ x: x - 1, z: -73.2, obj: -1, user: -1 }, { x: x + 1.2, z: -73.2, obj: -1, user: -1 }); }
// landing craft
for (let i = 0; i < 10; i++) {
  const x = -108 + i * 24 + R(-3, 3), z = 80 + R(0, 5);
  boats.push({ x, z, rot: R(-0.08, 0.08) });
  addBox(x - 1.75, -1.6, z - 1, x - 1.55, 1.3, z + 9); addBox(x + 1.55, -1.6, z - 1, x + 1.75, 1.3, z + 9); addBox(x - 1.75, -1.6, z + 8.6, x + 1.75, 1.5, z + 9);
  cover.push({ x: x - 2.4, z: z + 2, user: -1 }, { x: x + 2.4, z: z + 2, user: -1 });
}
export const BOATS = boats;
for (const c of cover) c.y = height(c.x, c.z);
for (const s of slots) s.y = height(s.x, s.z);

// ---------- visuals ----------
function noiseTexture(size, lo, hi, seed) {
  const r = mulberry32(seed), cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d'), img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = lo + (hi - lo) * (r() * 0.6 + r() * 0.4);
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // soft blotches for larger scale variation
  for (let i = 0; i < 70; i++) { const bw = r() < 0.5 ? 0 : 255; ctx.fillStyle = `rgba(${bw},${bw},${bw},0.05)`; ctx.beginPath(); ctx.arc(r() * size, r() * size, 6 + r() * 30, 0, 7); ctx.fill(); }
  const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
export const grainTex = () => noiseTexture(128, 175, 255, 7);

function mergeInto(list, geo, m, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(m);
  list.push({ g, color });
}
function finishMerge(list) {
  let n = 0; for (const e of list) n += e.g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2);
  let o = 0; const c = new THREE.Color();
  for (const e of list) {
    const p = e.g.attributes.position, k = p.count;
    pos.set(p.array, o * 3); nor.set(e.g.attributes.normal.array, o * 3); if (e.g.attributes.uv) uv.set(e.g.attributes.uv.array, o * 2);
    c.set(e.color); for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; }
    o += k; e.g.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
export { mergeInto, finishMerge };

export function buildWorld(scene, q) {
  const out = { update() {} };
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
  const mat4 = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => M.clone().compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz, 'YXZ')), S.set(sx, sy, sz));
  const grain = noiseTexture(256, 150, 255, 3);

  // --- terrain ---
  const NX = q.low ? 150 : 216, NZ = q.low ? 170 : 250, X0 = -135, X1 = 135, Z0 = -135, Z1 = 115;
  const tg = new THREE.PlaneGeometry(X1 - X0, Z1 - Z0, NX, NZ); tg.rotateX(-Math.PI / 2); tg.translate((X0 + X1) / 2, 0, (Z0 + Z1) / 2);
  const tp = tg.attributes.position, tc = new Float32Array(tp.count * 3), col = new THREE.Color(), c2 = new THREE.Color();
  const tr = mulberry32(5);
  for (let i = 0; i < tp.count; i++) {
    const x = tp.getX(i), z = tp.getZ(i), y = height(x, z), flat = baseH(z);
    tp.setY(i, y);
    if (z > 58) col.set(0x8a7f66).lerp(c2.set(0x5a574b), smooth((z - 58) / 14));          // wet sand
    else if (z > WALL_Z + 0.5) col.set(0xbcaa80).lerp(c2.set(0x8a7f66), smooth((z - 40) / 20)); // dry sand
    else if (z > WALL_Z - 4) col.set(0x8b8980);                                             // shingle
    else if (z > BLUFF0) col.set(0x5f6040).lerp(c2.set(0x77756d), smooth((z - (WALL_Z - 7)) / 3));
    else col.set(0x4c5434).lerp(c2.set(0x5f5a40), tr() * 0.5);
    const dig = flat - y; // craters, trenches -> exposed dirt
    if (dig > 0.15) col.lerp(c2.set(z > WALL_Z ? 0x5b5240 : 0x40362a), clamp(dig * 1.3, 0, 0.9));
    if (dig < -0.12) col.lerp(c2.set(0x6b5f48), 0.4);
    const v = 0.88 + tr() * 0.24; tc[i * 3] = col.r * v; tc[i * 3 + 1] = col.g * v; tc[i * 3 + 2] = col.b * v;
  }
  tg.setAttribute('color', new THREE.BufferAttribute(tc, 3)); tg.computeVertexNormals();
  const tuv = tg.attributes.uv; for (let i = 0; i < tuv.count; i++) tuv.setXY(i, tp.getX(i) / 5, tp.getZ(i) / 5);
  const terrain = new THREE.Mesh(tg, new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, bumpMap: grain, bumpScale: 0.6, roughness: 0.96, metalness: 0 }));
  terrain.receiveShadow = true; scene.add(terrain);

  // --- static props merged by material ---
  const conc = [], wood = [], steel = [];
  const box = new THREE.BoxGeometry(1, 1, 1);
  for (const p of bunkerParts) mergeInto(conc, box, mat4((p[0] + p[3]) / 2, (p[1] + p[4]) / 2, (p[2] + p[5]) / 2, 0, 0, 0, p[3] - p[0], p[4] - p[1], p[5] - p[2]), 0x77776f);
  const tooth = new THREE.CylinderGeometry(0.12, 0.85, 1.25, 4, 1); tooth.rotateY(Math.PI / 4);
  for (const p of teeth) mergeInto(conc, tooth, mat4(p.x, height(p.x, p.z) + 0.5, p.z, 0, p.rot * 0.2), 0x7d7b72);
  const beam = new THREE.BoxGeometry(0.13, 2.0, 0.13);
  for (const p of hedgehogs) {
    const y = height(p.x, p.z) + 0.62;
    mergeInto(steel, beam, mat4(p.x, y, p.z, 0.96, p.rot, 0), 0x3b2f29);
    mergeInto(steel, beam, mat4(p.x, y, p.z, 0.96, p.rot + 2.09, 0), 0x40332b);
    mergeInto(steel, beam, mat4(p.x, y, p.z, 0.96, p.rot + 4.19, 0), 0x35302c);
  }
  const logG = new THREE.CylinderGeometry(0.14, 0.17, 3.2, 8), mine = new THREE.CylinderGeometry(0.2, 0.2, 0.1, 10);
  for (const p of logs) {
    const y = height(p.x, p.z);
    mergeInto(wood, logG, mat4(p.x, y + 0.45, p.z - 0.2, -1.05, 0, 0), 0x4a3a28);
    mergeInto(wood, logG, mat4(p.x - 0.25, y + 0.15, p.z + 0.1, 0.2, 0, 0.1, 1, 0.45, 1), 0x43342a);
    mergeInto(wood, logG, mat4(p.x + 0.25, y + 0.15, p.z + 0.1, 0.2, 0, -0.1, 1, 0.45, 1), 0x43342a);
    mergeInto(steel, mine, mat4(p.x, y + 1.3, p.z - 1.5, -1.05, 0, 0), 0x2c2e2a);
  }
  // barbed wire posts + wire on top of the seawall
  const post = new THREE.CylinderGeometry(0.035, 0.035, 1.2, 5), wirePts = [];
  for (let x = -124; x <= 124; x += 4) {
    if (Math.abs(x) < 7) continue; // gap = breach in front of redoubt
    for (const z of [WALL_Z - 3.6, WALL_Z - 5.0]) {
      const y = height(x, z);
      mergeInto(steel, post, mat4(x, y + 0.5, z, 0.1 * Math.sin(x), 0, 0.1 * Math.cos(x)), 0x2e2a26);
      if (x + 4 <= 124 && Math.abs(x + 4) >= 7) for (const hh of [0.35, 0.7, 1.05]) wirePts.push(x, y + hh, z, x + 4, height(x + 4, z) + hh + (hh === 0.7 ? -0.1 : 0), z);
    }
    if (x + 4 <= 124 && Math.abs(x + 4) >= 7) { const y = height(x, WALL_Z - 3.6); wirePts.push(x, y + 1.05, WALL_Z - 3.6, x + 4, height(x + 4, WALL_Z - 5) + 0.35, WALL_Z - 5, x, y + 0.35, WALL_Z - 5, x + 4, y + 1.05, WALL_Z - 3.6); }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  scene.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x1c1a18 })));
  // landing craft
  for (const b of boats) {
    const B = (x, y, z, sx, sy, sz, c, rx = 0) => mergeInto(steel, box, mat4(b.x + x, y, b.z + z, rx, 0, 0, sx, sy, sz), c);
    B(0, -0.75, 4, 3.4, 0.25, 10, 0x4f5659); B(-1.65, 0.2, 4, 0.2, 2.1, 10, 0x596265); B(1.65, 0.2, 4, 0.2, 2.1, 10, 0x596265);
    B(0, 0.3, 8.8, 3.5, 2.3, 0.4, 0x525b5e); B(0, -0.55, -2.3, 3.1, 0.15, 3.0, 0x60686a, 0.17);
    B(0, 0.9, 7.6, 1.2, 1.3, 1.6, 0x4a5356); B(-1.65, 1.3, 4, 0.26, 0.12, 10, 0x3c4244); B(1.65, 1.3, 4, 0.26, 0.12, 10, 0x3c4244);
  }
  // distant fleet silhouettes
  const fr = mulberry32(99);
  for (let i = 0; i < 14; i++) {
    const x = -420 + i * 62 + fr() * 30, z = 210 + fr() * 130, L = 30 + fr() * 50;
    mergeInto(steel, box, mat4(x, 2.5, z, 0, 0.2 * (fr() - 0.5), 0, L, 5, 7), 0x4a5054);
    mergeInto(steel, box, mat4(x + L * 0.05, 8, z, 0, 0, 0, L * 0.3, 7, 5), 0x4f5559);
    mergeInto(steel, box, mat4(x - L * 0.1, 13, z, 0, 0, 0, 2, 9, 2), 0x43494c);
  }
  const mk = (list, rough, metal) => { const m = new THREE.Mesh(finishMerge(list), new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, bumpMap: grain, bumpScale: 0.4, roughness: rough, metalness: metal })); m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
  mk(conc, 0.95, 0); mk(wood, 0.9, 0); mk(steel, 0.75, 0.35);

  // --- sandbags (instanced) ---
  const bagG = new THREE.SphereGeometry(0.5, 8, 6); bagG.scale(0.62, 0.3, 0.36);
  let bagCount = 0; for (const w of bagWalls) bagCount += Math.ceil(w.len / 0.56) * 4;
  const bags = new THREE.InstancedMesh(bagG, new THREE.MeshStandardMaterial({ color: 0x8b7d5c, map: grain, roughness: 1 }), bagCount);
  let bi = 0; const br = mulberry32(11), bc = new THREE.Color();
  for (const w of bagWalls) {
    const n = Math.ceil(w.len / 0.56);
    for (let layer = 0; layer < 4; layer++) for (let k = 0; k < n; k++) {
      const off = -w.len / 2 + (k + 0.5 + (layer % 2) * 0.5) * (w.len / n);
      const x = w.x + (w.axis === 'x' ? off : 0), z = w.z + (w.axis === 'z' ? off : 0);
      const y = Math.max(w.y, height(x, z) - 0.25) + 0.12 + layer * 0.235;
      if (layer === 3 && br() < 0.45) { bags.setMatrixAt(bi++, M.makeScale(0, 0, 0)); continue; }
      bags.setMatrixAt(bi, mat4(x, y, z, br() * 0.1, (w.axis === 'z' ? Math.PI / 2 : 0) + (br() - 0.5) * 0.2, br() * 0.1));
      bags.setColorAt(bi++, bc.setScalar(0.8 + br() * 0.3));
    }
  }
  bags.castShadow = bags.receiveShadow = true; scene.add(bags);

  // --- sea ---
  const fogC = new THREE.Color(q.fog);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(1400, 700, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true,
    uniforms: { t: { value: 0 }, fogC: { value: fogC }, fogD: { value: q.fogD }, cam: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix*vec4(position,1.); w=p.xyz; gl_Position=projectionMatrix*viewMatrix*p; }',
    fragmentShader: `varying vec3 w; uniform float t, fogD; uniform vec3 fogC, cam;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      void main(){
        vec2 p=w.xz; float wv = n(p*.35+vec2(t*.6,t*.9))*.5 + n(p*1.3+vec2(-t*.8,t*1.4))*.3 + n(p*.08+vec2(0.,t*.3))*.4;
        vec3 deep=vec3(.05,.085,.095), shal=vec3(.14,.17,.15);
        float shore = smoothstep(96.,68.,w.z);
        vec3 c = mix(deep, shal, shore*.8) * (.75+wv*.5);
        vec3 v = normalize(cam-w); float fres = pow(1.-max(v.y,0.),4.); c = mix(c, fogC*.95, fres*.6);
        float surf = sin(w.z*.55 - t*1.3 + n(p*.2)*5.)*.5+.5;
        float foam = smoothstep(.86,1.,surf)*shore*shore*n(p*.8+t*.2)*.9 + smoothstep(73.5,70.5,w.z+sin(t*.7+w.x*.1)*1.2)*.8;
        c = mix(c, vec3(.62,.65,.62), clamp(foam,0.,1.)*.75);
        float d = length(cam-w); float f = 1.-exp(-fogD*fogD*d*d);
        gl_FragColor = vec4(mix(c,fogC,f), mix(.93,1.,shore*.0+f));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sea.position.set(0, 0, 380); scene.add(sea);

  // --- sky dome ---
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { fogC: { value: fogC }, t: { value: 0 } },
    vertexShader: 'varying vec3 d; void main(){ d=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position.z=gl_Position.w; }',
    fragmentShader: `varying vec3 d; uniform vec3 fogC; uniform float t;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
      float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*n(p); p*=2.03; a*=.5;} return s; }
      void main(){ vec3 r=normalize(d); float y=max(r.y,0.);
        vec2 uv=r.xz/(y+.18)*1.4+vec2(t*.004,t*.002); float cl=fbm(uv);
        vec3 top=mix(vec3(.2,.23,.27),vec3(.5,.53,.54),smoothstep(.3,.75,cl));
        float sun=pow(max(dot(r,normalize(vec3(.45,.22,.87))),0.),6.); top+=vec3(.5,.42,.3)*sun*.55;
        vec3 c=mix(fogC,top,smoothstep(0.,.32,y)); gl_FragColor=vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
       }`,
  }));
  sky.renderOrder = -10; sky.frustumCulled = false; scene.add(sky);

  out.update = (t, camPos) => { sea.material.uniforms.t.value = t; sea.material.uniforms.cam.value.copy(camPos); sky.material.uniforms.t.value = t; sky.position.copy(camPos); };
  out.setCam = (camPos) => { sea.material.uniforms.cam.value.copy(camPos); sky.position.copy(camPos); };
  return out;
}
