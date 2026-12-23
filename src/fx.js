// Visual effects: CPU particles (one draw call), tracers, ground decals.
import * as THREE from 'three';
import { height, normalAt } from './world.js';
import { rand } from './util.js';

const N = 3600, TR = 300, DN = 420;
export class FX {
  constructor(scene, q) {
    this.n = 0;
    this.p = new Float32Array(N * 3); this.c = new Float32Array(N * 4); this.sz = new Float32Array(N); this.ax = new Float32Array(N);
    this.v = new Float32Array(N * 3); this.life = new Float32Array(N); this.max = new Float32Array(N); this.grav = new Float32Array(N); this.drag = new Float32Array(N); this.grow = new Float32Array(N); this.a0 = new Float32Array(N); this.s0 = new Float32Array(N);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('col', new THREE.BufferAttribute(this.c, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.sz, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aux', new THREE.BufferAttribute(this.ax, 1).setUsage(THREE.DynamicDrawUsage));
    this.pmat = new THREE.ShaderMaterial({
      uniforms: { scale: { value: 600 }, fogC: { value: new THREE.Color(q.fog) }, fogD: { value: q.fogD } },
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: 'attribute vec4 col; attribute float size, aux; uniform float scale; varying vec4 vc; varying float va, vd; void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); vc=col; va=aux; vd=-mv.z; gl_PointSize=min(size*scale/max(-mv.z,.1), 900.); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `varying vec4 vc; varying float va, vd; uniform vec3 fogC; uniform float fogD; void main(){ float d=length(gl_PointCoord-.5)*2.; float a=smoothstep(1.,.25,d)*vc.a; if(a<.004) discard; float f=1.-exp(-fogD*fogD*vd*vd); vec3 c=mix(pow(vc.rgb, vec3(2.2)), fogC, f*(1.-va)); gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor=vec4(gl_FragColor.rgb*a*(1.-f*va), a*(1.-va)); }`,
    });
    this.points = new THREE.Points(g, this.pmat); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
    for (let i = 0; i < N; i++) this.p[i * 3 + 1] = -999;

    const tg = new THREE.BoxGeometry(1, 1, 1); tg.translate(0, 0, 0.5);
    this.tr = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ color: 0xffe9b0, fog: false }), TR); this.tr.frustumCulled = false; this.tr.count = 0; scene.add(this.tr);

    const dg = new THREE.CircleGeometry(1, 12); dg.rotateX(-Math.PI / 2);
    this.dec = new THREE.InstancedMesh(dg, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.82, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), DN);
    this.dec.frustumCulled = false; this.di = 0; const z = new THREE.Matrix4().makeScale(0, 0, 0), c = new THREE.Color(0);
    for (let i = 0; i < DN; i++) { this.dec.setMatrixAt(i, z); this.dec.setColorAt(i, c); }
    scene.add(this.dec);
    this.emitT = 0; this.fires = [[-52, 30], [38, 12], [88, 48], [-96, -14], [20, -72], [-40, -96], [110, 78]];
  }
  spawn(x, y, z, vx, vy, vz, r, g, b, a, size, life, grav = 0, drag = 0, grow = 0, add = 0) {
    const i = this.n; this.n = (i + 1) % N;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.c[i * 4] = r; this.c[i * 4 + 1] = g; this.c[i * 4 + 2] = b; this.c[i * 4 + 3] = a; this.a0[i] = a;
    this.sz[i] = size; this.s0[i] = size; this.life[i] = life; this.max[i] = life; this.grav[i] = grav; this.drag[i] = drag; this.grow[i] = grow; this.ax[i] = add;
  }
  update(dt) {
    const { p, v, life, c, sz } = this;
    for (let i = 0; i < N; i++) {
      if (life[i] <= 0) continue;
      const l = (life[i] -= dt), j = i * 3;
      if (l <= 0) { p[j + 1] = -999; sz[i] = 0; continue; }
      const dr = 1 - Math.min(1, this.drag[i] * dt);
      v[j] *= dr; v[j + 1] = v[j + 1] * dr - this.grav[i] * dt; v[j + 2] *= dr;
      p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
      if (this.grav[i] > 4 && p[j + 1] < height(p[j], p[j + 2])) { life[i] = 0; p[j + 1] = -999; sz[i] = 0; continue; }
      const t = l / this.max[i];
      c[i * 4 + 3] = this.a0[i] * Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 12);
      sz[i] = this.s0[i] + this.grow[i] * (this.max[i] - l);
    }
    const a = this.points.geometry.attributes; a.position.needsUpdate = a.col.needsUpdate = a.size.needsUpdate = a.aux.needsUpdate = true;
    // drifting smoke from burning wreckage
    this.emitT -= dt;
    if (this.emitT <= 0) {
      this.emitT = 0.16;
      for (const f of this.fires) { const y = height(f[0], f[1]); const k = rand(0.1, 0.22); this.spawn(f[0] + rand(-1, 1), y + 0.5, f[1] + rand(-1, 1), rand(1.5, 2.6), rand(1.5, 3), rand(-0.6, 0.2), k, k, k, 0.42, 2.5, rand(7, 11), -0.05, 0.12, 1.3); if (Math.random() < 0.5) this.spawn(f[0] + rand(-0.6, 0.6), y + 0.3, f[1] + rand(-0.6, 0.6), 0, rand(1, 2.5), 0, 1, 0.5, 0.12, 0.8, 1.4, 0.5, 0, 0, -1.5, 1); }
    }
  }
  blood(x, y, z, dx, dy, dz, heavy) {
    const n = heavy ? 22 : 11;
    for (let i = 0; i < n; i++) { const s = rand(1.5, 6); this.spawn(x, y, z, dx * s + rand(-1.6, 1.6), dy * s + rand(0, 3), dz * s + rand(-1.6, 1.6), rand(0.33, 0.5), 0.01, 0.015, 0.95, rand(0.05, 0.12), rand(0.4, 0.9), 12, 0.6); }
    for (let i = 0; i < (heavy ? 4 : 2); i++) this.spawn(x, y, z, dx * 1.5 + rand(-0.5, 0.5), rand(0, 0.8), dz * 1.5 + rand(-0.5, 0.5), 0.4, 0.02, 0.02, 0.5, 0.35, rand(0.3, 0.55), 1, 2, 2.2);
    const gx = x + dx * rand(0.4, 1.6) + rand(-0.5, 0.5), gz = z + dz * rand(0.4, 1.6) + rand(-0.5, 0.5);
    this.decal(gx, gz, rand(0.2, heavy ? 0.6 : 0.4), 0x3d0505);
  }
  dust(x, y, z, n = 5, r = 0.48, g = 0.43, b = 0.33) {
    for (let i = 0; i < n; i++) this.spawn(x, y + 0.05, z, rand(-1.2, 1.2), rand(0.8, 3.2), rand(-1.2, 1.2), r, g, b, 0.55, rand(0.2, 0.4), rand(0.4, 0.9), 3, 2.5, 1.2);
    for (let i = 0; i < 3; i++) this.spawn(x, y + 0.05, z, rand(-2.5, 2.5), rand(2, 5), rand(-2.5, 2.5), r * 0.7, g * 0.7, b * 0.7, 1, 0.05, 0.6, 12, 0.3);
  }
  spark(x, y, z) { for (let i = 0; i < 5; i++) this.spawn(x, y, z, rand(-4, 4), rand(0, 5), rand(-4, 4), 1, 0.8, 0.4, 1, 0.045, rand(0.12, 0.3), 9, 0, 0, 1); this.spawn(x, y, z, 0, 0.5, 0, 0.5, 0.5, 0.48, 0.5, 0.3, 0.5, 0, 2, 1.2); }
  splash(x, z, big) { const n = big ? 40 : 6; for (let i = 0; i < n; i++) this.spawn(x + rand(-0.2, 0.2), 0.05, z + rand(-0.2, 0.2), rand(-1, 1) * (big ? 3 : 1), rand(2, big ? 13 : 5), rand(-1, 1) * (big ? 3 : 1), 0.85, 0.88, 0.86, 0.7, rand(0.1, big ? 0.6 : 0.2), rand(0.5, 1.3), 11, 0.4, 0.4); }
  muzzle(x, y, z, dx, dy, dz) {
    this.spawn(x, y, z, dx * 2, dy * 2, dz * 2, 1, 0.78, 0.4, 1, 0.5, 0.05, 0, 0, 4, 1);
    this.spawn(x + dx * 0.25, y + dy * 0.25, z + dz * 0.25, dx * 6, dy * 6, dz * 6, 1, 0.6, 0.25, 0.9, 0.28, 0.045, 0, 0, 0, 1);
    this.spawn(x, y, z, dx * 1.5, 0.4, dz * 1.5, 0.6, 0.6, 0.58, 0.22, 0.3, 0.8, -0.3, 2, 1.1);
  }
  explosion(x, y, z, size = 1) {
    const wet = y < 0.1 && height(x, z) < -0.1;
    this.spawn(x, y + 0.6, z, 0, 0, 0, 1, 0.85, 0.55, 1, 9 * size, 0.09, 0, 0, 30, 1);
    for (let i = 0; i < 12; i++) this.spawn(x, y + 0.5, z, rand(-5, 5), rand(1, 8), rand(-5, 5), 1, rand(0.35, 0.6), 0.1, 0.9, rand(1, 2.4) * size, rand(0.15, 0.4), 0, 3, 2, 1);
    if (wet) { this.splash(x, z, true); this.splash(x, z, true); }
    else for (let i = 0; i < 46; i++) { const a = rand(0, 6.28), s = rand(2, 13) * size, k = rand(0.16, 0.34); this.spawn(x, y + 0.2, z, Math.cos(a) * s * 0.5, rand(5, 19) * size, Math.sin(a) * s * 0.5, k * 1.2, k, k * 0.75, 1, rand(0.07, 0.3), rand(1, 2.4), 13, 0.2); }
    for (let i = 0; i < 12; i++) { const k = rand(0.14, 0.3); this.spawn(x + rand(-1, 1), y + rand(0.3, 1.5), z + rand(-1, 1), rand(-2.5, 3.5), rand(1.5, 7), rand(-2.5, 2.5), k, k, k * 0.95, 0.62, rand(1.6, 3) * size, rand(3, 6.5), -0.1, 0.9, 1.7); }
    for (let i = 0; i < 8; i++) { const a = rand(0, 6.28); this.spawn(x, y + 0.2, z, Math.cos(a) * 9, 0.6, Math.sin(a) * 9, 0.5, 0.45, 0.36, 0.4, 1.2, 1.3, 0, 3, 2.5); }
    if (!wet) this.decal(x, z, 2.6 * size, 0x15120f);
  }
  decal(x, z, r, color) {
    const y = height(x, z); if (y < -0.02) return;
    normalAt(x, z, _n); _q.setFromUnitVectors(_up, _n); if (_n.y < 0.8) return; if (_n.y < 0.93) r *= 0.55;
    _m.compose(_p.set(x, y + 0.02, z), _q, _s.set(r * rand(0.8, 1.25), 1, r * rand(0.8, 1.25)));
    this.dec.setMatrixAt(this.di, _m); this.dec.setColorAt(this.di, _c.set(color)); this.di = (this.di + 1) % DN;
    this.dec.instanceMatrix.needsUpdate = true; this.dec.instanceColor.needsUpdate = true;
  }
  tracers(bullets) {
    let n = 0;
    for (let i = 0; i < bullets.length && n < TR; i++) {
      const b = bullets[i]; if (b.dist < 2) continue;
      const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz), len = Math.min(b.dist, sp * 0.014);
      _p.set(b.x, b.y, b.z); _d.set(-b.vx / sp, -b.vy / sp, -b.vz / sp); _q.setFromUnitVectors(_fw, _d);
      _m.compose(_p, _q, _s.set(0.022, 0.022, len)); this.tr.setMatrixAt(n++, _m);
    }
    this.tr.count = n; this.tr.instanceMatrix.needsUpdate = true;
  }
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _fw = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3(), _c = new THREE.Color();
