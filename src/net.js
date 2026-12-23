// Peer-to-peer online play. The host runs the whole battle; clients send their own
// soldier state + actions and receive snapshots and events. No dedicated server:
// PeerJS brokers the WebRTC connection, room ids double as join codes.
// `loopback` swaps WebRTC for a BroadcastChannel (tabs of one browser) for offline testing.
import { US, GER } from './util.js';

const PREFIX = 'warhound-v1-';
export const PUBLIC_SLOTS = 6;
const pubId = (n) => 'PUB' + n;
export const randomCode = () => { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let s = ''; for (let i = 0; i < 5; i++) s += a[(Math.random() * a.length) | 0]; return s; };

// ---------------- transports ----------------
function hostPeer(room) {
  return new Promise((res, rej) => {
    const peer = new window.Peer(PREFIX + room), h = { onConn: null, close() { peer.destroy(); } };
    peer.on('open', () => res(h));
    peer.on('error', (e) => rej(e));
    peer.on('connection', (c) => {
      const conn = { send: (o) => { if (c.open) c.send(o); }, onData: null, onClose: null, close: () => c.close() };
      c.on('open', () => h.onConn && h.onConn(conn)); c.on('data', (d) => conn.onData && conn.onData(d)); c.on('close', () => conn.onClose && conn.onClose()); c.on('error', () => conn.onClose && conn.onClose());
    });
  });
}
function joinPeer(room, timeout = 9000) {
  return new Promise((res, rej) => {
    const peer = new window.Peer(); let done = false;
    const fail = (e) => { if (!done) { done = true; peer.destroy(); rej(e); } };
    const to = setTimeout(() => fail(new Error('timeout')), timeout);
    peer.on('error', fail);
    peer.on('open', () => {
      const c = peer.connect(PREFIX + room, { reliable: true });
      const conn = { send: (o) => { if (c.open) c.send(o); }, onData: null, onClose: null, close: () => peer.destroy() };
      c.on('open', () => { done = true; clearTimeout(to); res(conn); }); c.on('data', (d) => conn.onData && conn.onData(d)); c.on('close', () => conn.onClose && conn.onClose());
      peer.on('disconnected', () => conn.onClose && conn.onClose());
    });
  });
}
function hostLoop(room) {
  return new Promise((res, rej) => {
    const ch = new BroadcastChannel(PREFIX + room), conns = new Map(), h = { onConn: null, close() { ch.postMessage({ to: '*', k: 'bye' }); ch.close(); } };
    let taken = false; ch.postMessage({ to: 'host', k: 'probe' });
    ch.onmessage = (e) => {
      const m = e.data;
      if (m.k === 'taken') taken = true;
      if (m.to !== 'host') return;
      if (m.k === 'probe') { ch.postMessage({ to: '*', k: 'taken' }); return; }
      if (m.k === 'open') { const conn = { send: (o) => ch.postMessage({ to: m.from, k: 'd', d: o }), onData: null, onClose: null, close: () => conns.delete(m.from) }; conns.set(m.from, conn); ch.postMessage({ to: m.from, k: 'ack' }); h.onConn && h.onConn(conn); return; }
      const c = conns.get(m.from); if (!c) return;
      if (m.k === 'd') c.onData && c.onData(m.d); else if (m.k === 'close') { conns.delete(m.from); c.onClose && c.onClose(); }
    };
    setTimeout(() => { if (taken) { ch.close(); rej({ type: 'unavailable-id' }); } else res(h); }, 250);
  });
}
function joinLoop(room, timeout = 1200) {
  return new Promise((res, rej) => {
    const ch = new BroadcastChannel(PREFIX + room), me = 'c' + Math.random().toString(36).slice(2), conn = { send: (o) => ch.postMessage({ to: 'host', from: me, k: 'd', d: o }), onData: null, onClose: null, close: () => { ch.postMessage({ to: 'host', from: me, k: 'close' }); ch.close(); } };
    const to = setTimeout(() => { ch.close(); rej(new Error('peer-unavailable')); }, timeout);
    ch.onmessage = (e) => { const m = e.data; if (m.k === 'bye') { conn.onClose && conn.onClose(); return; } if (m.to !== me) return; if (m.k === 'ack') { clearTimeout(to); res(conn); } else if (m.k === 'd') conn.onData && conn.onData(m.d); };
    ch.postMessage({ to: 'host', from: me, k: 'open' });
    addEventListener('pagehide', () => conn.close());
  });
}

// ---------------- snapshots ----------------
const F = 8;
function encode(sim) {
  const a = new Int16Array(100 * F);
  for (let i = 0; i < 100; i++) {
    const s = sim.soldiers[i], o = i * F;
    a[o] = s.pos.x * 50; a[o + 1] = s.pos.y * 50; a[o + 2] = s.pos.z * 50;
    let y = s.yaw % 6.2832; if (y > 3.1416) y -= 6.2832; if (y < -3.1416) y += 6.2832; a[o + 3] = y * 1000; a[o + 4] = s.pitch * 1000;
    a[o + 5] = (Math.max(0, Math.min(100, Math.ceil(s.hp)))) | ((s.alive ? 1 : 0) | (s.stance ? 2 : 0) | (s.human ? 4 : 0) | (s.reloadT > 0 ? 8 : 0) | (s.aim > 0.5 ? 16 : 0)) << 8;
    a[o + 6] = s.speed * 100; a[o + 7] = (s.spawnSerial || 0) & 0x7fff;
  }
  return { t: 's', b: a.buffer, tk: sim.tickets, pr: sim.obj.map((o) => Math.round(o.prog)), ow: sim.obj.map((o) => o.owner), ph: sim.phase, tm: Math.round(sim.time * 10) / 10 };
}
const lerpA = (a, b, t) => { let d = (b - a) % 6.2832; if (d > 3.1416) d -= 6.2832; if (d < -3.1416) d += 6.2832; return a + d * t; };

// ---------------- host ----------------
export class NetHost {
  constructor(game) { this.game = game; this.sim = game.sim; this.peers = new Set(); this.t = 0; this.ts = 0; this.h = null; this.room = ''; this.pub = false; this.sim.out = []; }
  async open(pub, loopback) {
    const mk = loopback ? hostLoop : hostPeer; this.pub = pub;
    if (pub) { let err; for (let n = 1; n <= PUBLIC_SLOTS; n++) { try { this.h = await mk(pubId(n)); this.room = pubId(n); break; } catch (e) { err = e; if (e.type !== 'unavailable-id') throw e; } } if (!this.h) throw err || new Error('All public battle slots are in use'); }
    else { this.room = randomCode(); this.h = await mk(this.room); }
    this.h.onConn = (c) => this.onConn(c);
    return this.room;
  }
  humans(team) { return this.sim.soldiers.filter((s) => s.human && s.team === team).length; }
  info() { return { t: 'i', host: this.game.playerName, us: this.humans(US), ger: this.humans(GER), ph: this.sim.phase, tm: this.sim.time | 0 }; }
  onConn(c) {
    const p = { c, slot: -1 }; this.peers.add(p);
    c.onData = (m) => this.onData(p, m);
    c.onClose = () => { this.peers.delete(p); if (p.slot >= 0) { const s = this.sim.soldiers[p.slot]; s.ctrl = 'ai'; s.human = false; s.name = s.aiName; this.game.notice(p.name + ' left the battle'); p.slot = -1; } };
  }
  onData(p, m) {
    const sim = this.sim;
    if (m.t === 'q') { p.c.send(this.info()); return; }
    if (m.t === 'j' && p.slot < 0) {
      const team = m.team === GER ? GER : US;
      const pool = sim.soldiers.filter((s) => s.team === team && s.ctrl === 'ai'); if (!pool.length) { p.c.send({ t: 'full' }); return; }
      const s = pool.find((q) => !q.alive) || pool[(Math.random() * pool.length) | 0];
      this.game.releaseAI(s); s.ctrl = 'remote'; s.human = true; s.aiName = s.name; p.name = s.name = String(m.name || 'Player').slice(0, 16); p.slot = s.id; s.aim = 1;
      if (!s.alive) s.respawnT = 0;
      p.c.send({ t: 'w', id: s.id, room: this.room, names: this.names(), k: sim.soldiers.map((q) => q.kills), d: sim.soldiers.map((q) => q.deaths), snap: encode(sim) });
      this.game.notice(p.name + ' joined the ' + (team === US ? 'U.S.' : 'German') + ' side'); return;
    }
    if (p.slot < 0) return; const s = sim.soldiers[p.slot];
    if (m.t === 'u') { if (!s.alive || m.sr !== ((s.spawnSerial || 0) & 0x7fff)) return; s.pos.set(m.p[0], m.p[1], m.p[2]); s.yaw = m.p[3]; s.pitch = m.p[4]; s.stance = m.p[5]; s.speed = m.p[6]; s.reloadT = m.p[7] ? 0.3 : 0; s.aim = m.p[8]; }
    else if (!s.alive) return;
    else if (m.t === 'f') sim.shot(s.id, m.a[0], m.a[1], m.a[2], m.a[3], m.a[4], m.a[5]);
    else if (m.t === 'm') sim.melee(s.id);
    else if (m.t === 'g') sim.throwNade(s.id, m.a[0], m.a[1], m.a[2], m.a[3], m.a[4], m.a[5]);
  }
  names() { const n = {}; for (const s of this.sim.soldiers) if (s.human) n[s.id] = s.name; return n; }
  send(o) { for (const p of this.peers) if (p.slot >= 0) p.c.send(o); }
  tick(dt) {
    this.t += dt; this.ts += dt;
    if (this.sim.out.length) { this.send({ t: 'e', l: this.sim.out }); this.sim.out = []; }
    if (this.t >= 1 / 15) { this.t = 0; if (this.peers.size) this.send(encode(this.sim)); }
    if (this.ts >= 1) { this.ts = 0; if (this.peers.size) this.send({ t: 'sc', names: this.names(), k: this.sim.soldiers.map((q) => q.kills), d: this.sim.soldiers.map((q) => q.deaths) }); }
  }
  close() { if (this.h) this.h.close(); this.sim.out = null; }
}

// ---------------- client ----------------
export class NetClient {
  constructor() { this.c = null; this.id = -1; this.t = 0; this.onWelcome = null; this.onLost = null; this.recv = 0; this.dtSnap = 0.066; }
  async connect(room, loopback) { this.c = await (loopback ? joinLoop : joinPeer)(room); this.c.onData = (m) => this.onData(m); this.c.onClose = () => this.onLost && this.onLost(); }
  join(name, team) { this.c.send({ t: 'j', name, team }); }
  bind(game) { this.game = game; this.sim = game.sim; }
  onData(m) {
    if (m.t === 'w') { this.id = m.id; this.welcome = m; this.onWelcome && this.onWelcome(m); return; }
    if (m.t === 'full') { this.onLost && this.onLost('That side is full of human players.'); return; }
    if (!this.sim) return;
    if (m.t === 's') this.snapshot(m);
    else if (m.t === 'e') for (const ev of m.l) this.sim.apply(ev, this.id);
    else if (m.t === 'sc') this.score(m);
  }
  score(m) { const S = this.sim.soldiers; for (let i = 0; i < 100; i++) { S[i].kills = m.k[i]; S[i].deaths = m.d[i]; if (m.names[i]) { S[i].name = m.names[i]; S[i].human = true; } else if (S[i].aiName0) { S[i].name = S[i].aiName0; } } }
  snapshot(m) {
    const sim = this.sim, a = new Int16Array(m.b), now = performance.now() / 1000;
    if (this.recv) this.dtSnap = Math.min(0.2, Math.max(0.04, this.dtSnap * 0.8 + (now - this.recv) * 0.2)); this.recv = now;
    sim.tickets = m.tk; sim.phase = m.ph; sim.time = m.tm; for (let i = 0; i < 4; i++) { sim.obj[i].prog = m.pr[i]; sim.obj[i].owner = m.ow[i]; }
    for (let i = 0; i < 100; i++) {
      const s = sim.soldiers[i], o = i * F, fl = (a[o + 5] >> 8) & 0xff, hp = a[o + 5] & 0xff, alive = !!(fl & 1), x = a[o] / 50, y = a[o + 1] / 50, z = a[o + 2] / 50, serial = a[o + 7];
      if (!s.aiName0) s.aiName0 = s.name;
      const respawn = serial !== s.spawnSerial && alive;
      if (respawn) { if (s.spawnSerial !== undefined && !s.alive) sim.hook('corpse', s); s.spawnSerial = serial; s.alive = true; s.deadT = 0; s.pos.set(x, y, z); s.net = null; if (i === this.id) this.game.localRespawn(s); }
      else if (!alive && s.alive) { s.alive = false; s.deadT = 0; }
      if (i === this.id) { if (hp < s.hp - 0.5 && alive) sim.hook('hurt', s, s.hp - hp, -1); s.hp = hp; s.human = true; continue; }
      s.hp = hp; s.human = !!(fl & 4); s.stance = fl & 2 ? 1 : 0; s.reloadT = fl & 8 ? 0.3 : 0; s.aimT = fl & 16 ? 1 : 0; s.ctrl = 'remote';
      const n = s.net || (s.net = { x, y, z, yaw: a[o + 3] / 1000, pitch: a[o + 4] / 1000 });
      n.px = s.pos.x; n.py = s.pos.y; n.pz = s.pos.z; n.pyaw = s.yaw; n.pp = s.pitch; n.x = x; n.y = y; n.z = z; n.yaw = a[o + 3] / 1000; n.pitch = a[o + 4] / 1000; n.sp = a[o + 6] / 100; n.t = 0;
    }
  }
  /** interpolate remote soldiers; send our own state */
  tick(dt, me) {
    const sim = this.sim;
    for (let i = 0; i < 100; i++) {
      const s = sim.soldiers[i], n = s.net; if (!n || i === this.id) continue;
      s.aim += ((s.aimT || 0) - s.aim) * Math.min(1, dt * 8);
      if (!s.alive) continue;
      n.t += dt; const k = Math.min(1.15, n.t / this.dtSnap);
      s.pos.set(n.px + (n.x - n.px) * k, n.py + (n.y - n.py) * k, n.pz + (n.z - n.pz) * k); s.yaw = lerpA(n.pyaw, n.yaw, Math.min(1, k)); s.pitch = n.pp + (n.pitch - n.pp) * Math.min(1, k); s.speed = n.sp;
    }
    this.t += dt;
    if (this.t >= 0.05 && me && me.alive) { this.t = 0; const r = (v) => Math.round(v * 100) / 100; this.c.send({ t: 'u', sr: me.spawnSerial, p: [r(me.pos.x), r(me.pos.y), r(me.pos.z), Math.round(me.yaw * 1000) / 1000, Math.round(me.pitch * 1000) / 1000, me.stance, r(me.speed), me.reloadT > 0 ? 1 : 0, me.aim > 0.5 ? 1 : 0] }); }
  }
  fire(a) { this.c.send({ t: 'f', a }); } melee() { this.c.send({ t: 'm' }); } nade(a) { this.c.send({ t: 'g', a }); }
  close() { if (this.c) this.c.close(); }
}

/** Look for public battles. Resolves with [{room, host, us, ger, ph, tm}] */
export async function browse(loopback) {
  const found = [];
  await Promise.all(Array.from({ length: PUBLIC_SLOTS }, (_, i) => (async () => {
    try {
      const c = await (loopback ? joinLoop(pubId(i + 1), 500) : joinPeer(pubId(i + 1), 5000));
      await new Promise((res) => { const to = setTimeout(res, 2500); c.onData = (m) => { if (m.t === 'i') { found.push({ room: pubId(i + 1), ...m }); clearTimeout(to); res(); } }; c.send({ t: 'q' }); });
      c.close();
    } catch (e) { /* slot empty */ }
  })()));
  return found.sort((a, b) => a.room.localeCompare(b.room));
}
