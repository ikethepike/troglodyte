// The tornado. Once in a long while, out of the worst of a great storm in spring or summer (environment.js brew: sy.twist),
// the cloud comes down. The light goes green and the hail stops, there is a sound like a freight train where there is no
// railroad, and it crosses the country at the pace of a good horse on a line of its own. It is not aimed at you. Mostly it
// goes by a few hundred metres off; stand in the way and there is nothing in the open you can do about it but lie flat in a
// low place. Under the ground it cannot reach you at all.
//   the timber   laid flat in its track, thrown in toward the middle and along it from both sides (blowdown.js, patches with t)
//   the houses   taken to pieces from the roof down, by the same members everything else breaks (structures.js)
//   the wires    poles snapped, and what comes of that (linepoles.js)
//   you          shoved, then lifted, and struck by what it carries
// Its track is kept as blowdown is, and burns, sprouts and rots as blowdown does. The thing itself is drawn in volsmoke.js.
import * as THREE from 'three';
import { W, HALF, groundAt, waterAt, site } from '../world/worldgen.js';
import { TREES } from '../world/floraDefs.js';
import { STANDING } from '../world/structure/structure.js';
import { clamp, smoothstep, lerp } from '../util/noise.js';
import { dirWord } from './navigation.js';

const STEP = 12, LAY = 42, VMAX = 82, BITS = 170; // (m between the points of its path, and between the patches it lays; m/s at its worst; pieces in the air)
// how easily each part of a house goes: the wind gets under the roof first
const GOES = { roofing: 1, ridgecap: 1, glass: 1, sash: 0.9, shutter: 1, siding: 0.6, batten: 0.8, gable: 0.7, fascia: 0.9, deck: 0.6, rafter: 0.45, ridge: 0.4, trim: 0.7, casing: 0.5, post: 0.35, stud: 0.28, log: 0.06, beam: 0.15, plate: 0.2, louver: 0.9, spire: 0.6, lath: 0.5 };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();

export class Twister {
  constructor(game) {
    this.game = game; this.on = null; this.seen = 0; this.push = { x: 0, z: 0 }; this.level = 0;
    const mesh = this.bits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), BITS), c = new THREE.Color();
    for (let i = 0; i < BITS; i++) mesh.setColorAt(i, i % 3 ? c.setRGB(0.16 + Math.random() * 0.1, 0.13 + Math.random() * 0.07, 0.09) : c.setRGB(0.12, 0.17, 0.08)); // (boards and limbs, and what had leaves on)
    mesh.frustumCulled = false; mesh.visible = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); game.scene.add(mesh);
    this.b = Array.from({ length: BITS }, () => ({ a: Math.random() * 6.283, h: Math.random(), k: 0.7 + Math.random() * 0.9, w: 0.7 + Math.random() * 0.6, l: 0.4 + 2.6 * Math.random() ** 2, t: 0.05 + Math.random() * 0.16, r: Math.random() * 6 }));
  }
  toJSON() { const T = this.on; return T ? { p: T.path.map((v) => +v.toFixed(1)), s: +T.s.toFixed(1), R: +T.R.toFixed(1), v: +T.v.toFixed(2), laid: +T.laid.toFixed(1), told: T.told } : null; }
  fromJSON(d) { this.on = null; if (d) { this.make(d.p, d.R, d.v); Object.assign(this.on, { s: d.s, laid: d.laid, told: d.told || 0 }); } }

  // ------------------------------------------------------------------ where it goes
  // out of the south-west, past you at a distance of its own; never over the flag stop (there would be nothing to come out to)
  come() {
    const g = this.game, P = g.player.pos, no = [site('town'), site('start')].filter(Boolean);
    for (let n = 0; n < 40; n++) {
      const a = Math.PI * 1.25 + (Math.random() - 0.5) * 0.9, hx = -Math.sin(a), hz = Math.cos(a), R = 26 + Math.random() * 30, v = 10.5 + Math.random() * 4, sd = Math.random() < 0.5 ? -1 : 1;
      const off = sd * (Math.random() < 0.12 ? Math.random() * R : R + 50 + Math.random() * 270), back = 800 + Math.random() * 300, x0 = P.x - hx * back - hz * off, z0 = P.z - hz * back + hx * off;
      const path = this.line(x0, z0, hx, hz, back + 500 + Math.random() * 500); if (path.length < 90) continue; // (too near the edge of the map)
      if (no.some((q) => { for (let i = 0; i < path.length; i += 2) if (Math.hypot(path[i] - q.x, path[i + 1] - q.z) < R + 150) return true; return false; })) continue;
      this.make(path, R, v); return this.on;
    }
    return null;
  }
  // put down at a place, going the way the weather does (game/powers.js)
  at(x, z) { const a = Math.PI * 1.25 + (Math.random() - 0.5) * 0.5, p = this.line(x, z, -Math.sin(a), Math.cos(a), 1400); if (p.length < 8) return null; this.make(p, 34 + Math.random() * 20, 11); return this.on; }
  lift() { const T = this.on; if (T) T.len = Math.min(T.len, T.s + T.v * 9); }
  line(x, z, hx, hz, L) {
    const p = [], w = Math.random() * 6.283; for (let s = 0; s <= L; s += STEP) { if (Math.abs(x) > HALF - 60 || Math.abs(z) > HALF - 60) { if (p.length) break; } else p.push(x, z); const t = Math.sin(s * 0.006 + w) * 0.3 + Math.sin(s * 0.019 + w * 2) * 0.16, c = Math.cos(t), n = Math.sin(t); x += (hx * c - hz * n) * STEP; z += (hz * c + hx * n) * STEP; }
    return p;
  }
  make(path, R, v) {
    const g = this.game, T = this.on = { path, R, v, s: 0, len: (path.length / 2 - 1) * STEP, laid: -LAY, told: 0, k: 0, x: path[0], z: path[1], hx: 0, hz: 1, hitT: 0, tick: 0, throwT: 0, age: 0 };
    // (the houses in its way worked out beforehand, one at a time, not all as it gets to them)
    T.ahead = []; const seen = new Set(); for (let i = 0; i < path.length; i += 4) g.structures.near(path[i], path[i + 1], R * 2, (S) => { if (!seen.has(S)) { seen.add(S); T.ahead.push(S); } });
    return T;
  }
  spot(T, s) { const i = clamp(s / STEP, 0, T.path.length / 2 - 1.001), k = i | 0, f = i - k, p = T.path; return [lerp(p[k * 2], p[k * 2 + 2], f), lerp(p[k * 2 + 1], p[k * 2 + 3], f), (p[k * 2 + 2] - p[k * 2]) / STEP, (p[k * 2 + 3] - p[k * 2 + 1]) / STEP]; }

  // the wind of it at a place, m/s: a core that turns as one, and falls off outside; in toward the middle low down, and along with it
  wind(x, z) {
    const T = this.on; if (!T) return { v: 0, x: 0, z: 0, d: 1e9 };
    const dx = x - T.x, dz = z - T.z, d = Math.hypot(dx, dz) || 1e-3, r = T.R * 0.55, v = VMAX * T.k * (d < r ? 0.35 + 0.65 * d / r : Math.pow(r / d, 1.15)), ux = dx / d, uz = dz / d;
    const vx = (-ux * 0.45 + uz * 0.9) * v + T.hx * T.v * Math.min(1, r / d), vz = (-uz * 0.45 - ux * 0.9) * v + T.hz * T.v * Math.min(1, r / d); return { v: Math.hypot(vx, vz), x: vx, z: vz, d };
  }

  // (returns a reason to wake, asleep)
  update(dt) {
    const g = this.game, T = this.on, P = g.player; this.push.x = this.push.z = 0;
    if (!T) { this.seen = Math.max(0, this.seen - dt * 0.08); this.level = Math.max(0, this.level - dt * 0.3); this.bits.visible = false; return null; }
    let woke = null; for (let left = dt; left > 0 && this.on; left -= 0.5) woke = this.step(Math.min(0.5, left)) || woke;
    return woke;
  }
  step(dt) {
    const g = this.game, T = this.on, P = g.player, pos = P.pos, under = g.inCave || g.inUnder;
    T.age += dt; T.s += T.v * dt; if (T.s >= T.len) { this.on = null; if (Math.hypot(T.x - pos.x, T.z - pos.z) < 900 && !g.sleeping && !under) g.toast('It thins to a rope, and breaks, and goes back up into the cloud. Nothing makes a sound.'); return null; }
    [T.x, T.z, T.hx, T.hz] = this.spot(T, T.s); T.y = Math.max(groundAt(T.x, T.z), waterAt(T.x, T.z)?.level ?? -1e9);
    T.k = smoothstep(0, 9, T.age) * (1 - smoothstep(0.86, 1, T.s / T.len)); // (down out of the cloud, and roped out at the end of it)
    if (T.ahead.length && !g.sleeping) T.ahead.pop().prepare();
    const w = this.wind(pos.x, pos.z), d = w.d; this.seen += (smoothstep(1500, 700, d) * Math.min(1, T.age / 6) - this.seen) * Math.min(1, dt * 0.4); this.level = T.k * clamp(1 - d / 1100, 0, 1) ** 1.6;
    while (T.s - T.laid > LAY) { T.laid += LAY; if (T.k > 0.35) this.flatten(T); }
    if ((T.tick -= dt) <= 0) { T.tick = 0.35; this.break(T); }
    if (g.sleeping) { if (!T.woke && d < 1000) { T.woke = true; return 'You wake to a roar like a train coming through the trees, where there is no railroad. Get under the ground, or get low.'; } return null; }
    this.tell(T, d, under); if (!under && !g.fly && !P.dead) this.onYou(T, w, dt); this.whirl(T, dt, d);
    return null;
  }
  tell(T, d, under) {
    const g = this.game, P = g.player.pos; if (under) return;
    if (T.told < 1 && T.age > 3) { T.told = 1; g.toast(d < 1400 ? `To the ${dirWord(T.x - P.x, T.z - P.z)} the cloud has come down to the ground, and it is turning.` : 'The light has gone green.', true); g.later(5, () => g.toast('Get under the ground if there is anywhere: a cave, a mine. If not, the lowest place you can reach, and lie flat (crouch). A house will not stand it.')); g.moment?.('storm'); }
    if (T.told < 2 && d < 420) { T.told = 2; g.toast('It sounds like a freight train, and there are whole trees in it.', true); }
    if (d < 320 && T.told < 3) { T.told = 3; g.tell?.('a tornado went by you, near enough to see the trees in it.', 'sight'); g.later(25, () => g.learn?.('twister')); }
  }
  // ------------------------------------------------------------------ you, in it
  onYou(T, w, dt) {
    const g = this.game, P = g.player, pos = P.pos; if (w.v < 12 || w.d > T.R * 5) return;
    // (a hollow is out of the worst of it, and lying in one more so; so, as long as it stands, is a house)
    const low = clamp((Math.max(groundAt(pos.x + 9, pos.z), groundAt(pos.x - 9, pos.z), groundAt(pos.x, pos.z + 9), groundAt(pos.x, pos.z - 9)) - pos.y) / 4, 0, 1), roof = g.env.indoor ? 0.3 : 1, flat = P.crouch ? 0.35 - 0.17 * low : 1 - 0.25 * low, e = roof * flat;
    const k = clamp((w.v - 12) / 50, 0, 1) * 8 * e; this.push.x = w.x / w.v * k; this.push.z = w.z / w.v * k; g.shake = Math.max(g.shake || 0, 0.25 * clamp(w.v / 60, 0, 1));
    if ((T.hitT -= dt * clamp((w.v - 24) / 40, 0, 1) * e) <= 0) { T.hitT = 0.7 + Math.random() * 0.8; if (w.v > 24) P.hurt(6 + Math.random() * 8, 'twister'); }
    if ((T.throwT -= dt) <= 0 && w.v > 44 && roof === 1 && !P.crouch && P.onGround) { T.throwT = 2.5; P.vel.y = 6.5; P.onGround = false; P.vel.x += w.x * 0.14; P.vel.z += w.z * 0.14; g.toast('It picks you up.'); P.hurt(10, 'twister'); }
  }
  // ------------------------------------------------------------------ what stands in its way
  flatten(T) {
    const g = this.game, B = g.blowdown, P = g.player.pos;
    // (the few you could see go, go: the rest are behind what it is carrying)
    const near = []; if (Math.hypot(T.x - P.x, T.z - P.z) < 75 + T.R) for (const t of g.tools.things(TREES, 75)) { const d = Math.hypot(t.x - T.x, t.z - T.z); if (d > T.R * 0.5 && d < T.R * 1.35) near.push([Math.hypot(t.x - P.x, t.z - P.z), t]); }
    near.sort((a, b) => a[0] - b[0]); for (const [, t] of near.slice(0, 2)) { const w = this.wind(t.x, t.z), l = Math.hypot(w.x, w.z) || 1; g.aftermath.blowDown(t, [w.x / l, w.z / l], true); }
    B.track({ x: Math.round(T.x), z: Math.round(T.z), fx: +T.hx.toFixed(3), fz: +T.hz.toFixed(3), a: 38, b: Math.round(T.R * (0.75 + 0.35 * T.k)), day: +B.now.toFixed(3), s: +(Math.random() * 100).toFixed(3), t: 1 });
    for (const p of g.poles?.list || []) if (!p.down && Math.hypot(p.x - T.x, p.z - T.z) < T.R * 1.1 + 12) { const w = this.wind(p.x, p.z), l = Math.hypot(w.x, w.z) || 1; g.poles.snap(p, w.x / l, w.z / l); }
    for (const f of g.fires) if (f.burn > 0 && Math.hypot(f.x - T.x, f.z - T.z) < T.R * 1.3 && !f.inside) { f.burn = 0; if (Math.hypot(f.x - P.x, f.z - P.z) < 60) g.toast('It takes the fire with it, stones and all.'); }
  }
  break(T) {
    const g = this.game, P = g.player.pos;
    g.structures.near(T.x, T.z, T.R * 1.6, (S) => {
      if (S.floating || S.gone || S.firm) return; S.prepare(); const c = S.center, w = this.wind(c.x, c.z), f = clamp((w.v - 22) / 45, 0, 1); if (f <= 0) return;
      const up = S.members.filter((m) => m.state === STANDING && GOES[m.kind] && Math.random() < GOES[m.kind] * f * f * 0.34 * (1.5 - clamp(m.cond, 0, 1))).sort((a, b) => b.obb.c.y - a.obb.c.y).slice(0, 14); if (!up.length) return;
      const out = S.sides_ ||= {}; for (const m of up) { const q = S.toWorld(m.obb.c, _p), v = this.wind(q.x, q.z), l = v.v || 1, k = Math.min(16, v.v * 0.22) * (m.mass > 60 ? 0.45 : 1); S.fall(m, 'wind', new THREE.Vector3(v.x / l * k, (2 + Math.random() * 6) * f, v.z / l * k), new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 8)); }
      if (f > 0.6) for (const D of [...(g.doors || [])]) if (D.S === S && Math.random() < 0.3) g.debris.dropDoor(D);
      S.settle('wind'); if ((out.t = (out.t || 0) - 1) <= 0) { out.t = 4; g.audio?.crash?.(); }
      if (!S.twistTold && Math.hypot(c.x - P.x, c.z - P.z) < 260) { S.twistTold = true; g.tell?.('a tornado took an old house to pieces in front of you.', 'wind'); g.moment?.('collapse'); }
    });
  }
  // ------------------------------------------------------------------ what it carries
  whirl(T, dt, d) {
    const on = d < 700 && T.k > 0.1; this.bits.visible = on; if (!on) return;
    const A = this.bits.instanceMatrix.array;
    this.b.forEach((q, i) => {
      const h = q.h * q.h * 130, r = T.R * (0.45 + 0.5 * q.k) * (1 + h * 0.006); q.a -= dt * q.w * 42 / Math.max(14, r); q.r += dt * 3; q.h += dt * 0.03 * q.w; if (q.h > 1) q.h = 0;
      const sh = T.k * smoothstep(0, 0.06, q.h) * (1 - smoothstep(0.85, 1, q.h)), x = T.x + Math.cos(q.a) * r, z = T.z + Math.sin(q.a) * r;
      _m.compose(_p.set(x, Math.max(T.y, groundAt(x, z)) + 0.8 + h, z), _q.setFromEuler(_e.set(q.r, q.r * 0.7 + i, q.r * 0.4)), _s.set(q.l * sh, q.t * sh, q.t * 1.6 * sh)).toArray(A, i * 16);
    });
    this.bits.instanceMatrix.needsUpdate = true;
  }
}
