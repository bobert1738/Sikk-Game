// Procedural models: anthropomorphic bulldog / shepherd infantry, weapons, flags.
// Each soldier is split into rigid parts that are drawn with instancing.
import * as THREE from 'three';
import { mergeInto, finishMerge } from './world.js';
import { US, GER } from './util.js';

const sph = new THREE.SphereGeometry(1, 12, 9);
const cyl = new THREE.CylinderGeometry(1, 1, 1, 12, 1);
const box = new THREE.BoxGeometry(1, 1, 1);
const cone = new THREE.ConeGeometry(1, 1, 8, 1);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler();

class B {
  constructor() { this.l = []; }
  add(g, c, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
    mergeInto(this.l, g, _m, c); return this;
  }
  s(c, x, y, z, sx, sy = sx, sz = sx, rx, ry, rz) { return this.add(sph, c, x, y, z, sx, sy, sz, rx, ry, rz); }
  b(c, x, y, z, sx, sy, sz, rx, ry, rz) { return this.add(box, c, x, y, z, sx, sy, sz, rx, ry, rz); }
  /** cylinder along Y, taper via custom geometry */
  c(c, x, y, z, rt, rb, h, sz = 1, rx, ry, rz) {
    const g = new THREE.CylinderGeometry(rt, rb, h, 12, 1); g.scale(1, 1, sz);
    return this.add(g, c, x, y, z, 1, 1, 1, rx, ry, rz);
  }
  /** cylinder along Z (barrels etc.) */
  z(c, x, y, z, r, len, r2 = r) { const g = new THREE.CylinderGeometry(r2, r, len, 10, 1); g.rotateX(Math.PI / 2); return this.add(g, c, x, y, z, 1, 1, 1); }
  lathe(c, pts, x, y, z, sz = 1, ps = 0, pl = Math.PI * 2, seg = 16) {
    const g = new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg, ps, pl); g.scale(1, 1, sz);
    return this.add(g, c, x, y, z, 1, 1, 1);
  }
  done() { return finishMerge(this.l); }
}

const PAL = [
  { // U.S. – American bulldog, M1941 field jacket, wool trousers, canvas leggings
    jacket: 0x7c7453, trousers: 0x66593b, legging: 0x94896a, boot: 0x4a3322, web: 0x8f8663, pack: 0x5d5a3c, helmet: 0x464b31,
    fur: 0xdcd6c8, fur2: 0x9a6639, skin: 0xcdb8a8, nose: 0x171313, eye: 0x24160d, metal: 0x2c2d2e, wood: 0x5a3a22,
  },
  { // German – shepherd, feldgrau tunic, jackboots, Y-straps
    jacket: 0x596257, trousers: 0x555b53, legging: 0x191817, boot: 0x171615, web: 0x1c1917, pack: 0x4d5247, helmet: 0x3d4441,
    fur: 0xb07f45, fur2: 0x1f1b18, skin: 0xc9a06a, nose: 0x0f0d0d, eye: 0x6b4514, metal: 0x27292b, wood: 0x33241c,
  },
];

function torso(t) {
  const P = PAL[t], b = new B(), wide = t === US ? 1.14 : 1.0;
  b.b(P.trousers, 0, 0.0, 0, 0.36, 0.2, 0.24);
  b.c(P.jacket, 0, 0.2, 0, 0.19 * wide, 0.175, 0.24, 0.76);
  b.c(P.jacket, 0, 0.44, 0, 0.245 * wide, 0.19 * wide, 0.28, t === US ? 0.78 : 0.7);
  b.s(P.jacket, 0, 0.56, 0.0, 0.2 * wide, 0.07, 0.14);                       // shoulder yoke
  b.s(P.jacket, -0.25 * wide, 0.5, 0, 0.105 * wide, 0.1, 0.105); b.s(P.jacket, 0.25 * wide, 0.5, 0, 0.105 * wide, 0.1, 0.105);
  if (t === US) { b.s(P.jacket, -0.1, 0.44, -0.1, 0.11, 0.1, 0.09); b.s(P.jacket, 0.1, 0.44, -0.1, 0.11, 0.1, 0.09); } // barrel chest
  b.c(P.jacket, 0, 0.07, 0, 0.178, t === US ? 0.19 : 0.205, t === US ? 0.12 : 0.2, 0.78);  // jacket skirt
  b.c(P.fur, 0, 0.63, 0, t === US ? 0.085 : 0.07, t === US ? 0.095 : 0.078, 0.13);         // neck
  b.c(P.jacket, 0, 0.585, 0, 0.1, 0.115, 0.05, 0.9);                                         // collar
  b.c(P.web, 0, 0.13, 0, 0.192, 0.192, 0.055, 0.8);                                          // belt
  b.b(t === US ? 0x6c6440 : 0x8d8f8a, 0, 0.13, -0.156, 0.055, 0.045, 0.012);
  // buttons
  for (let i = 0; i < 4; i++) b.s(t === US ? 0x4b3f2a : 0x7b7d78, 0.0, 0.24 + i * 0.085, -0.146 - (i > 1 ? 0.012 : 0), 0.011);
  if (t === US) {
    for (const sx of [-1, 1]) {
      b.b(P.web, sx * 0.1, 0.36, -0.165, 0.035, 0.44, 0.012, 0.03, 0, sx * 0.1); b.b(P.web, sx * 0.09, 0.36, 0.15, 0.035, 0.44, 0.012, -0.06, 0, sx * -0.12);
      for (let i = 0; i < 5; i++) { const a = sx * (0.25 + i * 0.3); b.b(P.web, Math.sin(a) * 0.2, 0.125, -Math.cos(a) * 0.16, 0.05, 0.075, 0.035, 0, -a, 0); }
      b.b(0x6b6447, sx * 0.14, 0.33, -0.15, 0.09, 0.08, 0.02);              // chest pockets
    }
    b.b(P.pack, 0, 0.4, 0.185, 0.27, 0.3, 0.11); b.b(0x4f4c33, 0, 0.53, 0.2, 0.29, 0.06, 0.12);   // haversack + flap
    b.b(0x3b3b32, 0.0, 0.33, 0.25, 0.11, 0.16, 0.015); b.c(0x4a3522, 0, 0.2, 0.25, 0.012, 0.012, 0.2); // e-tool
    b.s(0x6d6a48, -0.15, 0.06, 0.14, 0.065, 0.085, 0.045);                  // canteen
    b.b(P.web, 0.16, 0.05, 0.12, 0.07, 0.1, 0.05);                            // first aid pouch
    b.s(P.fur, 0, 0.01, 0.135, 0.04, 0.04, 0.05);                             // stub tail
  } else {
    for (const sx of [-1, 1]) {
      b.b(P.web, sx * 0.085, 0.37, -0.158, 0.03, 0.44, 0.012, 0.03, 0, sx * 0.12);   // Y-straps
      for (let i = 0; i < 3; i++) b.b(0x4b4a38, sx * (0.09 + i * 0.045), 0.085, -0.16 + i * 0.012, 0.036, 0.21, 0.04, 0.12, sx * -0.3, sx * 0.12); // MP40 pouches
      b.b(0x4c544b, sx * 0.13, 0.36, -0.14, 0.095, 0.09, 0.018);            // pleated pockets
      b.b(0x4c544b, sx * 0.13, 0.415, -0.142, 0.1, 0.03, 0.02);
      b.b(0x2f3531, sx * 0.25, 0.555, 0.0, 0.1, 0.012, 0.055, 0, 0, sx * -0.15);     // plain shoulder straps
    }
    b.b(P.web, 0, 0.42, 0.15, 0.03, 0.34, 0.012);
    b.add(cyl, P.pack, 0.02, 0.12, 0.19, 0.058, 0.3, 0.058, 0, 0, 1.35);      // gas-mask canister
    b.b(0x6a664d, -0.13, 0.03, 0.15, 0.15, 0.13, 0.06);                       // bread bag
    b.s(0x45493f, 0.13, 0.02, 0.16, 0.06, 0.075, 0.04);                       // canteen
    b.b(0x343832, 0.03, 0.3, 0.16, 0.16, 0.1, 0.06);                          // mess tin
    // long bushy tail
    b.c(P.fur, 0, -0.07, 0.17, 0.045, 0.055, 0.2, 1, -0.5); b.c(P.fur, 0, -0.24, 0.24, 0.055, 0.05, 0.2, 1, -0.25); b.c(P.fur2, 0, -0.4, 0.27, 0.05, 0.02, 0.16, 1, -0.05);
  }
  return b.done();
}

function head(t) {
  const P = PAL[t], b = new B();
  if (t === US) {
    b.s(P.fur, 0, 0.12, 0.0, 0.138, 0.125, 0.135);                       // broad skull
    b.s(P.fur, -0.095, 0.08, -0.03, 0.062, 0.07, 0.07); b.s(P.fur, 0.095, 0.08, -0.03, 0.062, 0.07, 0.07);  // jaw muscles
    b.s(P.fur, 0, 0.075, -0.115, 0.098, 0.07, 0.085);                    // short muzzle
    b.s(P.skin, -0.058, 0.04, -0.125, 0.05, 0.058, 0.06); b.s(P.skin, 0.058, 0.04, -0.125, 0.05, 0.058, 0.06); // jowls
    b.s(P.fur, 0, 0.012, -0.112, 0.075, 0.035, 0.07);                    // undershot jaw
    b.b(0xe9e4d6, -0.03, 0.04, -0.176, 0.012, 0.022, 0.01); b.b(0xe9e4d6, 0.03, 0.04, -0.176, 0.012, 0.022, 0.01); // lower canines
    b.s(P.nose, 0, 0.1, -0.192, 0.032, 0.024, 0.024); b.b(0x2a1c1a, 0, 0.052, -0.19, 0.1, 0.008, 0.02);
    b.s(P.fur, 0, 0.168, -0.1, 0.105, 0.03, 0.04);                       // heavy brow
    b.s(P.fur, 0, 0.13, -0.135, 0.02, 0.04, 0.02);                       // stop wrinkle
    b.s(P.fur2, -0.06, 0.14, -0.085, 0.052, 0.05, 0.04);                 // brindle eye patch
    b.s(P.eye, -0.055, 0.137, -0.118, 0.019); b.s(P.eye, 0.055, 0.137, -0.118, 0.019);
    b.s(0xf2efe6, -0.055, 0.139, -0.134, 0.006); b.s(0xf2efe6, 0.055, 0.139, -0.134, 0.006);
    b.s(P.fur2, -0.15, 0.1, 0.02, 0.022, 0.06, 0.05, 0, 0, 0.5); b.s(P.fur, 0.15, 0.1, 0.02, 0.022, 0.06, 0.05, 0, 0, -0.5); // rose ears below the rim
    // M1 helmet
    b.lathe(P.helmet, [[0, 0.158], [0.05, 0.154], [0.095, 0.135], [0.13, 0.1], [0.15, 0.05], [0.158, 0.0], [0.163, -0.022], [0.172, -0.03]], 0, 0.192, 0.005, 1.13);
    b.lathe(0x343826, [[0.16, -0.025], [0.15, -0.02], [0.14, 0.03]], 0, 0.192, 0.005, 1.13);
    b.b(P.web, -0.15, 0.11, -0.0, 0.008, 0.13, 0.018, 0, 0, 0.08); b.b(P.web, 0.15, 0.11, 0, 0.008, 0.13, 0.018, 0, 0, -0.08);
    b.b(P.web, 0, 0.162, 0.185, 0.2, 0.014, 0.01);                       // strap hooked over the back rim
  } else {
    b.s(P.fur, 0, 0.12, 0.0, 0.112, 0.115, 0.125);
    b.s(0xc59a5e, -0.075, 0.07, -0.01, 0.06, 0.075, 0.07); b.s(0xc59a5e, 0.075, 0.07, -0.01, 0.06, 0.075, 0.07);   // cheek ruff
    b.add(cyl, P.fur2, 0, 0.092, -0.165, 0.048, 0.19, 0.042, Math.PI / 2 - 0.06);                                  // muzzle top (black)
    b.add(cone, P.fur2, 0, 0.09, -0.245, 0.046, 0.06, 0.04, -Math.PI / 2);
    b.add(cyl, P.fur, 0, 0.055, -0.15, 0.036, 0.17, 0.022, Math.PI / 2 - 0.02);                                    // lower jaw
    b.s(P.nose, 0, 0.098, -0.268, 0.024, 0.02, 0.02);
    b.s(P.fur2, 0, 0.135, -0.075, 0.075, 0.05, 0.06);                    // dark mask
    b.s(P.fur, -0.05, 0.168, -0.085, 0.03, 0.014, 0.02); b.s(P.fur, 0.05, 0.168, -0.085, 0.03, 0.014, 0.02);       // tan brows
    b.s(P.eye, -0.047, 0.143, -0.103, 0.017); b.s(P.eye, 0.047, 0.143, -0.103, 0.017);
    b.s(0x0c0a09, -0.047, 0.143, -0.117, 0.008); b.s(0x0c0a09, 0.047, 0.143, -0.117, 0.008);
    // tall erect ears standing out beside the helmet
    for (const sx of [-1, 1]) { b.add(cone, P.fur, sx * 0.165, 0.2, 0.035, 0.048, 0.2, 0.03, 0, 0, sx * -0.42); b.add(cone, P.fur2, sx * 0.167, 0.2, 0.046, 0.04, 0.19, 0.022, 0, 0, sx * -0.42); }
    // Stahlhelm: dome, flared neck guard, short visor
    const dome = [[0, 0.152], [0.06, 0.146], [0.105, 0.122], [0.135, 0.085], [0.148, 0.04], [0.152, 0.0]];
    b.lathe(P.helmet, dome, 0, 0.196, 0.0, 1.12);
    b.lathe(P.helmet, [[0.152, 0.004], [0.16, -0.045], [0.178, -0.085], [0.192, -0.098]], 0, 0.196, 0.0, 1.12, -2.2, 4.4, 14);
    b.lathe(P.helmet, [[0.152, 0.004], [0.165, -0.014], [0.184, -0.03]], 0, 0.196, 0.0, 1.12, 2.2, 1.9, 8);
    b.s(0x2c322f, -0.13, 0.25, -0.05, 0.012); b.s(0x2c322f, 0.13, 0.25, -0.05, 0.012);        // vent lugs
    b.b(P.web, -0.125, 0.07, -0.03, 0.008, 0.1, 0.014); b.b(P.web, 0.125, 0.07, -0.03, 0.008, 0.1, 0.014);
  }
  return b.done();
}

function upperArm(t) { const P = PAL[t], k = t === US ? 1.2 : 1, b = new B(); b.c(P.jacket, 0, -0.145, 0, 0.068 * k, 0.056 * k, 0.3); b.s(P.jacket, 0, -0.07, 0.005, 0.072 * k, 0.1, 0.075 * k); b.s(P.jacket, 0, -0.29, 0, 0.057 * k); return b.done(); }
function foreArm(t) {
  const P = PAL[t], k = t === US ? 1.18 : 1, b = new B();
  b.c(P.jacket, 0, -0.105, 0, 0.056 * k, 0.045 * k, 0.21); b.c(P.jacket, 0, -0.2, 0, 0.048 * k, 0.05 * k, 0.035);
  b.s(P.fur, 0, -0.262, -0.005, 0.05 * k, 0.055, 0.058 * k);
  for (const dx of [-0.028, 0, 0.028]) b.s(P.fur, dx * k, -0.305, -0.03, 0.019 * k, 0.026, 0.024);
  b.s(0x1b1716, 0, -0.275, -0.052, 0.022, 0.022, 0.01);
  return b.done();
}
function thigh(t) { const P = PAL[t], k = t === US ? 1.12 : 1, b = new B(); b.c(P.trousers, 0, -0.22, 0, 0.092 * k, 0.07 * k, 0.46); b.s(P.trousers, 0, -0.45, -0.005, 0.07 * k); b.s(P.trousers, 0, -0.12, 0.02, 0.095 * k, 0.14, 0.1 * k); return b.done(); }
function shin(t) {
  const P = PAL[t], b = new B();
  if (t === US) {
    b.c(P.trousers, 0, -0.1, 0, 0.068, 0.062, 0.2); b.c(P.legging, 0, -0.29, 0, 0.06, 0.05, 0.2);
    for (let i = 0; i < 4; i++) b.b(0x6f6648, 0.055, -0.22 - i * 0.045, 0, 0.012, 0.012, 0.03);
  } else { b.c(P.trousers, 0, -0.05, 0, 0.068, 0.066, 0.1); b.c(P.boot, 0, -0.24, 0, 0.07, 0.055, 0.3); b.c(P.boot, 0, -0.095, 0, 0.073, 0.07, 0.02); }
  b.b(P.boot, 0, -0.425, -0.045, 0.1, 0.095, 0.25); b.s(P.boot, 0, -0.42, -0.16, 0.05, 0.048, 0.055); b.b(0x15110e, 0, -0.475, -0.05, 0.104, 0.025, 0.27);
  return b.done();
}
export function garand(detail) {
  const W = 0x5c3a20, W2 = 0x4e311c, S = 0x25272a, b = new B();
  b.b(W, 0, -0.045, 0.27, 0.042, 0.115, 0.26, 0.16); b.b(W2, 0, -0.012, 0.12, 0.045, 0.075, 0.12, 0.3);     // butt + wrist
  b.b(0x2b2c2e, 0, -0.06, 0.4, 0.044, 0.125, 0.012, 0.16);                                                   // butt plate
  b.b(W, 0, 0.0, -0.03, 0.05, 0.07, 0.3); b.b(W, 0, 0.006, -0.36, 0.045, 0.052, 0.38);                        // stock / forend
  b.b(W2, 0, 0.042, -0.36, 0.038, 0.03, 0.3);                                                                // upper handguard
  b.b(S, 0, 0.04, -0.02, 0.04, 0.04, 0.24); b.b(S, -0.013, 0.07, 0.065, 0.006, 0.026, 0.02); b.b(S, 0.013, 0.07, 0.065, 0.006, 0.026, 0.02); b.b(S, 0, 0.058, 0.065, 0.03, 0.008, 0.024);                       // receiver, rear sight
  b.b(S, 0.026, 0.05, -0.1, 0.012, 0.016, 0.07); b.b(S, 0.03, 0.03, -0.33, 0.008, 0.012, 0.4);                // op-rod handle / rod
  b.z(S, 0, 0.038, -0.62, 0.0105, 0.34); b.z(S, 0, 0.014, -0.63, 0.012, 0.3);                                 // barrel + gas cylinder
  b.b(S, 0, 0.068, -0.77, 0.004, 0.03, 0.012); b.b(S, 0, 0.03, -0.55, 0.03, 0.05, 0.02);                      // front sight, band
  b.b(S, 0, -0.045, 0.02, 0.012, 0.012, 0.09); b.b(S, 0, -0.035, -0.01, 0.008, 0.03, 0.01);                   // trigger guard
  b.b(0x8c8261, 0.027, -0.03, -0.1, 0.006, 0.03, 0.62, 0.035);                                               // sling
  // M1 bayonet
  b.b(0x30312f, 0, 0.004, -0.8, 0.02, 0.024, 0.09); b.b(0x3a3b3a, 0, 0.004, -0.85, 0.014, 0.06, 0.012);
  b.b(0xaeb2b5, 0, 0.004, -0.985, 0.005, 0.026, 0.26); b.add(cone, 0xaeb2b5, 0, 0.004, -1.135, 0.003, 0.04, 0.013, -Math.PI / 2);
  return b.done();
}
export function mp40() {
  const S = 0x26282b, K = 0x30231d, b = new B();
  b.z(S, 0, 0.035, -0.06, 0.021, 0.34); b.b(K, 0, 0.0, -0.06, 0.036, 0.05, 0.26);          // receiver tube, bakelite lower
  b.z(S, 0, 0.035, -0.34, 0.0105, 0.24); b.z(S, 0, 0.035, -0.465, 0.014, 0.03);             // barrel, muzzle nut
  b.b(S, 0, 0.012, -0.36, 0.012, 0.022, 0.12); b.b(S, 0, 0.066, -0.45, 0.004, 0.034, 0.01); // resting bar, front sight
  b.b(S, -0.008, 0.068, 0.02, 0.005, 0.022, 0.012); b.b(S, 0.008, 0.068, 0.02, 0.005, 0.022, 0.012);                                               // rear sight
  b.b(S, 0, -0.03, -0.19, 0.03, 0.06, 0.05); b.b(0x1f2123, 0, -0.16, -0.19, 0.022, 0.22, 0.036); // mag housing + magazine
  b.b(K, 0, -0.065, 0.045, 0.032, 0.11, 0.045, -0.25); b.b(S, 0, -0.03, 0.0, 0.01, 0.01, 0.07);  // grip, trigger guard
  b.b(S, 0.03, 0.04, -0.12, 0.02, 0.012, 0.012);                                            // cocking handle
  b.b(S, -0.016, -0.035, -0.08, 0.006, 0.008, 0.26); b.b(S, 0.016, -0.035, -0.08, 0.006, 0.008, 0.26); b.b(S, 0, -0.03, -0.215, 0.04, 0.05, 0.008); // folded stock
  b.b(S, 0, 0.02, 0.12, 0.03, 0.06, 0.03);
  b.b(0x3a2e22, 0.024, -0.02, -0.1, 0.004, 0.02, 0.4, 0.04);                                // sling
  return b.done();
}

export function makeGeoms() {
  return [US, GER].map((t) => ({ torso: torso(t), head: head(t), upperArm: upperArm(t), foreArm: foreArm(t), thigh: thigh(t), shin: shin(t), weapon: t === US ? garand() : mp40() }));
}

// ---------- flags ----------
export function flagCanvas(team, w = 380) {
  const cv = document.createElement('canvas');
  if (team === US) {
    const h = Math.round(w / 1.9); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    for (let i = 0; i < 13; i++) { c.fillStyle = i % 2 ? '#ffffff' : '#B22234'; c.fillRect(0, (i * h) / 13, w, h / 13 + 1); }
    const cw = w * 0.4, ch = (h * 7) / 13; c.fillStyle = '#3C3B6E'; c.fillRect(0, 0, cw, ch); c.fillStyle = '#fff';
    const star = (x, y, r) => { c.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.4 : r; c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } c.closePath(); c.fill(); };
    for (let r = 0; r < 9; r++) { const n = r % 2 ? 5 : 6; for (let k = 0; k < n; k++) star((cw / 12) * (r % 2 ? 2 + k * 2 : 1 + k * 2), (ch / 10) * (r + 1), h * 0.03); }
  } else {
    const h = Math.round((w * 3) / 5); cv.width = w; cv.height = h; const c = cv.getContext('2d');
    c.fillStyle = '#000000'; c.fillRect(0, 0, w, h / 3 + 1); c.fillStyle = '#DD0000'; c.fillRect(0, h / 3, w, h / 3 + 1); c.fillStyle = '#FFCE00'; c.fillRect(0, (2 * h) / 3, w, h / 3 + 1);
  }
  return cv;
}
let flagTex = null;
export function makeFlag(scene, x, y, z, team, poleH = 7) {
  if (!flagTex) flagTex = [US, GER].map((t) => { const tx = new THREE.CanvasTexture(flagCanvas(t)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; return tx; });
  const g = new THREE.Group(); g.position.set(x, y, z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, poleH, 8), new THREE.MeshStandardMaterial({ color: 0x7c7f80, roughness: 0.5, metalness: 0.6 })); pole.position.y = poleH / 2; pole.castShadow = true; g.add(pole);
  const fg = new THREE.PlaneGeometry(2.4, 1.35, 14, 6); fg.translate(1.2, 0, 0);
  const base = fg.attributes.position.array.slice();
  const flag = new THREE.Mesh(fg, new THREE.MeshStandardMaterial({ map: flagTex[team], side: THREE.DoubleSide, roughness: 0.9 })); flag.position.y = poleH - 0.75; flag.rotation.y = -0.6; g.add(flag);
  scene.add(g);
  const phase = x * 0.3;
  return {
    team, group: g,
    set(t) { if (t !== this.team) { this.team = t; flag.material.map = flagTex[t]; flag.material.needsUpdate = true; } },
    update(time) {
      const p = fg.attributes.position;
      for (let i = 0; i < p.count; i++) { const bx = base[i * 3], by = base[i * 3 + 1]; const a = bx / 2.4; p.setZ(i, Math.sin(bx * 2.6 - time * 6 + phase + by) * 0.16 * a); p.setY(i, by - a * a * 0.12 + Math.sin(bx * 1.7 - time * 5 + phase) * 0.04 * a); }
      p.needsUpdate = true; fg.computeVertexNormals();
    },
  };
}
