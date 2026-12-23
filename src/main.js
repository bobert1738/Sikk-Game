// Boot, menus, match lifecycle, render loop (single view or split-screen).
import * as THREE from 'three';
import { buildWorld, OBJECTIVES, height } from './world.js';
import { SoldierRenderer } from './soldiers.js';
import { makeFlag, flagCanvas } from './models.js';
import { FX } from './fx.js';
import { Sim } from './sim.js';
import { aiRelease } from './ai.js';
import { Player } from './player.js';
import { KeyMouse, Pad, Touch, padsConnected, isTouch } from './input.js';
import { NetHost, NetClient, browse } from './net.js';
import { audio } from './audio.js';
import { US, GER, TEAM_NAME } from './util.js';

const $ = (q) => document.querySelector(q), params = new URLSearchParams(location.search);
const TEST = params.has('test'), LOOP = params.has('loopback');
const canvas = $('#c');
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem('wh_' + k); localStorage.setItem('wh_' + k, v); } catch (e) { return null; } };
const settings = { quality: store('q') || (isTouch() ? 'low' : 'high'), sens: +(store('sens') || 1), vol: +(store('vol') || 0.8) };
const QUAL = { low: { pr: 1, shadow: 0, low: true }, med: { pr: 1.5, shadow: 1024 }, high: { pr: 2, shadow: 2048 } };
const FOG = 0x98a2a6, FOGD = 0.0052;

let renderer = null, game = null;
function ensureRenderer() {
  if (renderer) return;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05; renderer.autoClear = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

class Game {
  constructor(o) {
    ensureRenderer();
    this.mode = o.mode; this.playerName = o.name || 'Player'; this.paused = false; this.ended = false; this.time = 0;
    const q = (this.q = { ...QUAL[settings.quality], fog: FOG, fogD: FOGD });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, q.pr)); renderer.shadowMap.enabled = !!q.shadow;
    const scene = (this.scene = new THREE.Scene()); scene.fog = new THREE.FogExp2(FOG, FOGD); scene.background = new THREE.Color(FOG);
    scene.add(new THREE.HemisphereLight(0xc3ccd2, 0x4d473a, 1.25));
    const sun = (this.sun = new THREE.DirectionalLight(0xffeed6, 1.9)); scene.add(sun, sun.target);
    if (q.shadow) { sun.castShadow = true; sun.shadow.mapSize.set(q.shadow, q.shadow); const c = sun.shadow.camera; c.left = c.bottom = -48; c.right = c.top = 48; c.near = 1; c.far = 260; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; }
    this.world = buildWorld(scene, q); this.fx = new FX(scene, q); this.soldierRenderer = new SoldierRenderer(scene, !!q.shadow);
    this.sim = new Sim({ authoritative: o.mode !== 'client', difficulty: o.difficulty, fx: this.fx });
    this.flags = OBJECTIVES.map((ob, i) => makeFlag(scene, ob.x + (i ? 0 : 0), height(ob.x, ob.z - (i ? 5.5 : 4)) + (i ? 0 : 0), ob.z - (i ? 5.5 : 4), GER));
    this.flags.push(makeFlag(scene, -6, height(-6, 74), 74, US, 6));
    this.players = []; this.views = o.inputs.length; this.host = null; this.client = o.client || null;
    const hud = $('#hud'); hud.innerHTML = '';
    if (this.client) {
      this.client.bind(this); const w = o.welcome; this.client.snapshot(w.snap); this.client.score({ k: w.k, d: w.d, names: w.names });
      const s = this.sim.soldiers[w.id]; this.players.push(new Player(this, s, o.inputs[0], 0, hud)); this.localRespawn(s);
      this.client.onLost = (why) => { if (!this.ended) quit(why || 'Connection to the host was lost.'); };
    } else {
      o.teams.forEach((team, i) => {
        const pool = this.sim.soldiers.filter((s) => s.team === team && s.ctrl === 'ai');
        const s = team === US ? pool[i] : pool.find((p) => p.ai.slot && p.ai.slot.obj === 0) || pool[0];
        this.releaseAI(s); s.aiName = s.name; s.name = o.inputs.length > 1 ? 'Player ' + (i + 1) : this.playerName;
        this.players.push(new Player(this, s, o.inputs[i], i, hud));
      });
    }
    for (const p of this.players) p.input.sens = settings.sens;
    this.hooks(); this.resize();
    for (const p of this.players) p.message(p.s.team === US ? 'TAKE THE SEAWALL' : 'HOLD THE BEACH', 5);
    $('#room').textContent = '';
  }
  releaseAI(s) { aiRelease(s); }
  localRespawn(s) { s.ammo = [8, 32][s.team]; s.reserve = [96, 224][s.team]; s.grenades = 2; s.reloadT = 0; s.stance = 0; s.vel.set(0, 0, 0); s.vy = 0; s.pitch = 0; const p = this.playerOf(s); if (p) p.killer = null; }
  playerOf(s) { for (const p of this.players) if (p.s === s) return p; return null; }
  notice(t, d) { for (const p of this.players) p.message(t, d); }
  hooks() {
    const H = this.sim.hooks, S = this.sim.soldiers, cls = (s) => (s.team === US ? 'u' : 'g');
    H.hurt = (s, amt) => { const p = this.playerOf(s); if (p) p.hurt(amt); };
    H.marker = (s) => { const p = this.playerOf(s); if (p) p.marker(false); };
    H.boom = (x, y, z, size) => { for (const p of this.players) { const d = Math.hypot(p.s.pos.x - x, p.s.pos.z - z); if (d < 50) p.shake += size * 0.06 * (1 - d / 50) ** 2; } };
    H.corpse = (s) => { this.soldierRenderer.bakeCorpse(s); const p = this.playerOf(s); if (p) { p.killer = null; if (this.sim.auth) this.localRespawn(s); } };
    H.kill = (k, v, kind) => {
      const vs = S[v], ks = k >= 0 ? S[k] : null, how = ['', ' ⌖', ' ⚔', ' ✹'][kind] || '';
      const line = ks ? `<span class="${cls(ks)}">${ks.human ? '<em>' + esc(ks.name) + '</em>' : esc(ks.name)}</span>${how} › <span class="${cls(vs)}">${vs.human ? '<em>' + esc(vs.name) + '</em>' : esc(vs.name)}</span>` : `<span class="${cls(vs)}">${esc(vs.name)}</span> ✹ artillery`;
      for (const p of this.players) { if (ks && (ks.human || vs.human || Math.random() < 0.35) || vs.human) p.feed(line); }
      const kp = ks && this.playerOf(ks), vp = this.playerOf(vs);
      if (kp && ks !== vs) { kp.marker(true); kp.message(['ENEMY DOWN', 'HEADSHOT', 'BAYONET KILL', 'GRENADE KILL'][kind] || 'ENEMY DOWN', 1.4); }
      if (vp) { vp.killer = ks ? ks.name : 'artillery'; vp.shake += 0.05; }
    };
    H.cap = (i) => { this.flags[i].set(US); audio.horn(); this.notice(OBJECTIVES[i].name + ' CAPTURED' + (i === 0 ? ' — STORM THE BUNKERS' : ''), 5); };
    H.end = (w) => this.finish(w);
  }
  doFire(s, ox, oy, oz, dx, dy, dz) { if (this.client) { this.sim.shot(s.id, ox, oy, oz, dx, dy, dz, false); this.client.fire([ox, oy, oz, dx, dy, dz]); } else this.sim.shot(s.id, ox, oy, oz, dx, dy, dz); }
  doMelee(s) { if (this.client) { this.sim.melee(s.id, false); this.client.melee(); } else this.sim.melee(s.id); }
  doNade(s, ...a) { if (this.client) { this.sim.throwNade(s.id, ...a, false); this.client.nade(a); } else this.sim.throwNade(s.id, ...a); }
  finish(w) {
    if (this.ended) return; this.ended = true; const p = this.players[0], won = p.s.team === w;
    setTimeout(() => {
      if (game !== this) return; if (document.pointerLockElement) document.exitPointerLock();
      $('#end-title').textContent = this.players.length > 1 && this.players[0].s.team !== this.players[1].s.team ? TEAM_NAME[w].toUpperCase() + ' WIN' : won ? 'VICTORY' : 'DEFEAT';
      $('#end-sub').textContent = w === US ? 'THE BEACHHEAD IS SECURED' : 'THE LANDING HAS BEEN REPULSED';
      $('#end-stats').innerHTML = this.players.map((q) => `${esc(q.s.name)} — ${q.s.kills} kills · ${q.s.deaths} deaths`).join('<br>') + `<br>Battle time ${(this.sim.time / 60) | 0}:${String((this.sim.time | 0) % 60).padStart(2, '0')}`;
      show('end');
    }, 2500);
  }
  resize() {
    const W = innerWidth, H = innerHeight; renderer.setSize(W, H, false); canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    if (this.players.length === 1) this.players[0].setViewport(0, 0, W, H, W, H);
    else if (W / H > 2.1) { this.players[0].setViewport(0, 0, W / 2, H, W, H); this.players[1].setViewport(W / 2, 0, W / 2, H, W, H); }
    else { this.players[0].setViewport(0, H / 2, W, H / 2, W, H); this.players[1].setViewport(0, 0, W, H / 2, W, H); }
  }
  step(dt) {
    this.time += dt; const frozen = this.paused && this.mode === 'single';
    let score = false;
    for (const p of this.players) { const inp = p.input.poll(dt); if (inp.pauseP) togglePause(); score = score || inp.score; p.update(frozen ? 0 : dt, inp, this.paused || frozen); }
    if (!frozen) { this.sim.update(dt); if (this.host) this.host.tick(dt); if (this.client) this.client.tick(dt, this.players[0].s); this.fx.update(dt); }
    for (const f of this.flags) f.update(this.time);
    if (score !== this.scoreOn) { this.scoreOn = score; $('#score').classList.toggle('on', score); } if (score) this.scoreboard();
    audio.setListeners(this.players.map((p) => ({ x: p.cam.position.x, y: p.cam.position.y, z: p.cam.position.z, rx: Math.cos(p.s.yaw), rz: -Math.sin(p.s.yaw) })));
  }
  scoreboard() {
    if ((this.sbT = (this.sbT || 0) - 1) > 0) return; this.sbT = 15;
    const col = (t) => { const L = this.sim.soldiers.filter((s) => s.team === t).sort((a, b) => b.human - a.human || b.kills - a.kills).slice(0, 14); return `<div><h4>${TEAM_NAME[t].toUpperCase()} · ${this.sim.tickets[t]} reserves</h4>` + L.map((s) => `<p class="${s.human ? 'h' : ''}"><span>${esc(s.name)}</span>${s.kills} / ${s.deaths}</p>`).join('') + '</div>'; };
    $('#score').innerHTML = col(US) + col(GER);
  }
  render() {
    const p0 = this.players[0], c0 = p0.cam.position;
    if (this.q.shadow) { this.sun.target.position.set(c0.x, height(c0.x, c0.z), c0.z - 12); this.sun.position.set(c0.x + 45, height(c0.x, c0.z) + 62, c0.z - 12 + 70); }
    else this.sun.position.set(45, 62, 70);
    this.fx.tracers(this.sim.bullets); this.syncNades();
    renderer.setScissorTest(true); const pr = renderer.getPixelRatio();
    for (const p of this.players) {
      const v = p.vp; renderer.setViewport(v[0], v[1], v[2], v[3]); renderer.setScissor(v[0], v[1], v[2], v[3]);
      this.soldierRenderer.update(this.sim.soldiers, p.s.alive ? p.s : null);
      this.fx.pmat.uniforms.scale.value = (v[3] * pr) / (2 * Math.tan((p.cam.fov * Math.PI) / 360));
      this.world.update(this.time, p.cam.position);
      renderer.clear(); renderer.render(this.scene, p.cam);
    }
  }
  syncNades() {
    if (!this.nadeMesh) { this.nadeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshStandardMaterial({ color: 0x2c3324, roughness: 0.6 }), 24); this.nadeMesh.frustumCulled = false; this.scene.add(this.nadeMesh); }
    const G = this.sim.grenades, m = new THREE.Matrix4(); let n = 0; for (const g of G) { if (n >= 24) break; m.makeTranslation(g.x, g.y, g.z); this.nadeMesh.setMatrixAt(n++, m); }
    this.nadeMesh.count = n; this.nadeMesh.instanceMatrix.needsUpdate = true;
  }
  dispose() {
    for (const p of this.players) p.dispose(); if (this.host) this.host.close(); if (this.client) this.client.close();
    this.scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); renderer.renderLists.dispose(); $('#hud').innerHTML = ''; $('#room').textContent = ''; $('#score').classList.remove('on');
  }
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------- loop ----------------
let last = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - last) / 1000 || 0.016); last = t;
  if (!game) return;
  game.step(dt); game.render();
}
if (!TEST) requestAnimationFrame(frame);
addEventListener('resize', () => game && game.resize());

// ---------------- menus ----------------
function show(id) { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === id); }
function section(id) { for (const s of document.querySelectorAll('#menu section')) s.classList.toggle('on', s.id === 'm-' + id); }
const pick = { mode: 'single', t1: US, t2: GER };
function teamCards(root, key) {
  root.innerHTML = '';
  [[US, 'U.S. BULLDOGS', 'Storm the beach. M1 Garand with bayonet: hard-hitting, 8 rounds.'], [GER, 'GERMAN SHEPHERDS', 'Hold the bluff. MP40: fully automatic, 32 rounds.']].forEach(([t, name, desc]) => {
    const d = document.createElement('div'); d.className = 'team' + (pick[key] === t ? ' sel' : ''); d.appendChild(flagCanvas(t, 240));
    d.insertAdjacentHTML('beforeend', `<b>${name}</b><span>${desc}</span>`); d.onclick = () => { pick[key] = t; teamCards(root, key); }; root.appendChild(d);
  });
}
function openSetup(mode) {
  pick.mode = mode; section('setup'); teamCards($('#teams1'), 't1'); teamCards($('#teams2'), 't2');
  $('#p2wrap').style.display = mode === 'split' ? 'block' : 'none'; $('#onl').style.display = mode === 'online' ? 'block' : 'none';
  $('#start').style.display = mode === 'online' ? 'none' : 'block'; $('#diffrow').style.display = 'flex';
  $('#setup-title').textContent = mode === 'split' ? 'PLAYER 1' : 'CHOOSE YOUR SIDE'; $('#status').textContent = ''; $('#list').innerHTML = '';
  if (mode === 'split') { const n = padsConnected().length; $('#padnote').textContent = n ? n + ' controller(s) detected. Player 2 uses a controller.' : 'No controller detected yet. Press any button on it, then deploy. Player 2 needs a controller.'; $('#p1dev').value = n >= 2 ? 'pad' : 'km'; }
}
for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => { audio.init(); const g = b.dataset.go; if (g === 'main' || g === 'help') section(g); else openSetup(g); };
$('#quality').value = settings.quality; $('#sens').value = settings.sens; $('#vol').value = settings.vol; $('#pname').value = store('name') || 'Rookie';
$('#quality').onchange = (e) => { settings.quality = e.target.value; store('q', settings.quality); };
$('#sens').oninput = (e) => { settings.sens = +e.target.value; store('sens', settings.sens); };
$('#vol').oninput = (e) => { settings.vol = +e.target.value; store('vol', settings.vol); audio.setVolume(settings.vol); };
addEventListener('gamepadconnected', () => { if (pick.mode === 'split' && $('#m-setup').classList.contains('on') && !game) openSetup('split'); });

function mainInput() { return isTouch() ? new Touch($('#touch')) : new KeyMouse(canvas); }
function begin(g) { game = g; show('none'); audio.init(); audio.setVolume(settings.vol); if (g.players[0].input.lock && !TEST) g.players[0].input.lock(); }
function startLocal() {
  const diff = +$('#diff').value;
  if (pick.mode === 'single') begin(new Game({ mode: 'single', teams: [pick.t1], inputs: [mainInput()], difficulty: diff, name: 'You' }));
  else {
    const pads = padsConnected(), p1pad = $('#p1dev').value === 'pad';
    const i1 = p1pad ? new Pad(pads[0] ?? 0) : new KeyMouse(canvas), i2 = new Pad(p1pad ? pads[1] ?? 1 : pads[0] ?? 0);
    begin(new Game({ mode: 'split', teams: [pick.t1, pick.t2], inputs: [i1, i2], difficulty: diff }));
  }
}
$('#start').onclick = startLocal;
const status = (t) => ($('#status').textContent = t);
const netErr = (e) => 'Could not connect' + (e && (e.type || e.message) ? ' (' + (e.type || e.message) + ')' : '') + '. Check the code and your connection.';
async function hostOnline(pub) {
  const name = $('#pname').value.trim() || 'Host'; store('name', name); status('Opening battle…');
  const g = new Game({ mode: 'host', teams: [pick.t1], inputs: [mainInput()], difficulty: +$('#diff').value, name });
  const h = new NetHost(g);
  try { const room = await h.open(pub, LOOP); g.host = h; begin(g); $('#room').textContent = pub ? 'PUBLIC BATTLE ' + room.replace('PUB', '#') : 'JOIN CODE  ' + room; g.notice(pub ? 'PUBLIC BATTLE OPEN' : 'JOIN CODE ' + room, 8); }
  catch (e) { g.dispose(); h.close(); status(netErr(e)); }
}
async function joinOnline(room) {
  const name = $('#pname').value.trim() || 'Player'; store('name', name); room = String(room).trim().toUpperCase(); if (!room) return status('Enter a join code.');
  status('Connecting…'); const c = new NetClient();
  try {
    await c.connect(room, LOOP);
    c.onLost = (why) => { status(why || 'Connection lost.'); c.close(); };
    c.onWelcome = (w) => { const g = new Game({ mode: 'client', client: c, welcome: w, inputs: [mainInput()], name }); begin(g); $('#room').textContent = room.startsWith('PUB') ? 'PUBLIC BATTLE ' + room.replace('PUB', '#') : 'JOIN CODE  ' + room; };
    c.join(name, pick.t1);
  } catch (e) { status(netErr(e)); }
}
$('#host-pub').onclick = () => hostOnline(true); $('#host-priv').onclick = () => hostOnline(false); $('#join').onclick = () => joinOnline($('#code').value);
$('#browse').onclick = async () => {
  status('Searching for public battles…'); $('#list').innerHTML = '';
  const L = await browse(LOOP); status(L.length ? '' : 'No public battles right now. Host one!');
  for (const b of L) { const el = document.createElement('button'); el.textContent = `${b.host}'s battle · ${b.us} US / ${b.ger} GER players · ${(b.tm / 60) | 0} min in`; el.onclick = () => joinOnline(b.room); $('#list').appendChild(el); }
};
function togglePause(force) {
  if (!game || game.ended) return; game.paused = force === undefined ? !game.paused : force;
  show(game.paused ? 'pause' : 'none'); if (game.paused) { if (document.pointerLockElement) document.exitPointerLock(); } else if (game.players[0].input.lock) game.players[0].input.lock();
}
function quit(msg) { if (game) { game.dispose(); game = null; } renderer && renderer.clear(); show('menu'); section('main'); if (msg) { section('setup'); openSetup('online'); status(msg); } }
$('#resume').onclick = () => togglePause(false); $('#quit').onclick = () => quit(); $('#end-ok').onclick = () => quit();
document.addEventListener('pointerlockchange', () => { if (game && !game.paused && !game.ended && !document.pointerLockElement && game.players[0].input instanceof KeyMouse && !TEST) togglePause(true); });
canvas.addEventListener('click', () => { if (game && !game.paused && game.players[0].input.lock && !document.pointerLockElement && !TEST) game.players[0].input.lock(); });

// ---------------- automation hooks (used by the headless smoke tests) ----------------
window.__wh = {
  get game() { return game; }, pick, startLocal, hostOnline, joinOnline, openSetup,
  step(n = 1, dt = 1 / 30) { for (let i = 0; i < n; i++) game.step(dt); }, render() { game.render(); },
};

// ---------------- installable app (home screen) ----------------
if ('serviceWorker' in navigator && !TEST && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
{
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios && !standalone) $('#install').textContent = 'Install on iPhone: tap Share, then "Add to Home Screen". It then opens full screen and works offline.';
}
