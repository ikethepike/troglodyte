import * as THREE from 'three';
import { mulberry32, hash2i } from '../util/noise.js';
import { W, height, waterAt, roadDist, forestDensity, inWorld, nearestWaterDist } from '../world/worldgen.js';

// Snakes. Two of them, and neither comes after you.
//
// The timber rattlesnake dens in rocky ground that faces south, a few dens to the whole map and a handful
// of snakes to a den. It is cold-blooded and it shows: what matters to it is not the hour but how warm the
// rock is. On a cool bright morning it lies out on its stone in the sun; in the heat of a summer day it is
// under the ledge; on a warm night it is abroad a little way off; from the cold of late autumn until the
// spring is well on it is below ground. It lies coiled and still and is hard to see. Come within a few
// metres and it rattles: that is the whole of the danger and the whole of the warning. Stop, find it, go
// round. Step on it, or put a hand down beside it, and it strikes.
//
// The copperhead lives in the leaves of the low woods, lies out on warm evenings and nights in summer,
// has no rattle and is the colour of what it lies on. A light carried low shows it in time and it slides
// off; in the dark you find it with your foot. Its bite is the milder.
//
// A bite is serious and not the end: a share are dry; the rest swell and sicken over most of a day, worse
// for every step you run on it, better for lying still and for water.

const _v = new THREE.Vector3();
const KIND = {
  rattler: { warn: 4.2, strike: 0.8, dose: 1, dry: 0.25, hit: 9, name: 'rattlesnake' },
  copper: { warn: 0, strike: 0.62, dose: 0.4, dry: 0.3, hit: 5, name: 'copperhead' },
};

// a coiled snake as one skin: a tube of changing girth along a coil, banded along its length
function coil(kind) {
  const N = 96, K = 9, pos = [], col = [], idx = [];
  const at = (u) => { // tail (u=0) outside and lowest, the coils closing and climbing, the neck lifting the head over them
    const a = u * Math.PI * 2 * 2.35, neck = Math.max(0, (u - 0.84) / 0.16), R = (0.23 - 0.13 * u) * (1 - neck * 0.55);
    return _v.set(Math.cos(a) * R, 0.03 + 0.045 * u + neck * neck * 0.07 + Math.max(0, 0.07 - u) * 0.9, Math.sin(a) * R).clone();
  };
  const girth = (u) => 0.04 * Math.min(1, 0.22 + u * 7) * (u > 0.9 ? 1 - 0.3 * Math.sin(Math.min(1, (u - 0.9) / 0.055) * Math.PI) : 1) * (u > 0.955 ? 1 + 0.45 * Math.sin((u - 0.955) / 0.045 * Math.PI * 0.82) : 1) * (u > 0.985 ? 1 - (u - 0.985) / 0.015 * 0.75 : 1) * (u < 0.035 ? 1.25 : 1);
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= N; i++) {
    const u = i / N, c = at(u), t = at(Math.min(1, u + 0.004)).sub(at(Math.max(0, u - 0.004))).normalize(), side = new THREE.Vector3().crossVectors(up, t).normalize(), top = new THREE.Vector3().crossVectors(t, side), r = girth(u);
    for (let k = 0; k < K; k++) {
      const f = k / K * Math.PI * 2, cs = Math.cos(f), sn = Math.sin(f);
      pos.push(c.x + side.x * cs * r + top.x * sn * r * 0.78, c.y + side.y * cs * r + top.y * sn * r * 0.78, c.z + side.z * cs * r + top.z * sn * r * 0.78);
      let q;
      if (kind === 'rattler') {
        const band = Math.sin(u * Math.PI * 2 * 21 + Math.abs(cs) * 1.6) > 0.3; // (chevrons: the band runs back down the sides)
        q = u < 0.035 ? [0.34, 0.3, 0.2] : u < 0.13 ? [0.03, 0.025, 0.02] : sn < -0.45 ? [0.3, 0.27, 0.18] : band ? [0.045, 0.03, 0.02] : sn > 0.85 ? [0.24, 0.12, 0.06] : [0.25, 0.21, 0.11];
        if (u > 0.955) q = [0.22, 0.19, 0.1];
      } else {
        const band = Math.sin(u * Math.PI * 2 * 15) > 0.55 - Math.abs(cs) * 0.75; // (hourglasses: narrow over the back, wide on the sides)
        q = sn < -0.45 ? [0.32, 0.23, 0.16] : band ? [0.13, 0.06, 0.03] : [0.3, 0.17, 0.09];
        if (u > 0.955) q = [0.33, 0.17, 0.08];
        if (u < 0.06) q = [0.27, 0.24, 0.1];
      }
      col.push(q[0], q[1], q[2]);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) { const a = i * K + k, b = i * K + (k + 1) % K, c = a + K, d = b + K; idx.push(a, c, b, b, c, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

export class Snakes {
  constructor(game) { this.game = game; this.s = []; this.acc = 0; this.venom = 0; this.bit = null; this.last = null; this.spd = 0; this.objs = []; }

  // where they live: dens on steep, open, south-facing ground away from water and roads; copperheads in low thick woods
  place(seed = this.game.seed) {
    const rnd = mulberry32(((seed | 0) * 131 + 4409) | 0), dens = [], out = [];
    const dry = (x, z) => !waterAt(x, z) && nearestWaterDist(x, z) > 6;
    for (let i = 0; i < 6000 && dens.length < 5; i++) {
      const x = (rnd() - 0.5) * 3300, z = (rnd() - 0.5) * 3300;
      if (!inWorld(x, z) || !dry(x, z) || roadDist(x, z) < 45 || forestDensity(x, z) > 0.8) continue;
      const gz = (height(x, z + 6) - height(x, z - 6)) / 12, gx = (height(x + 6, z) - height(x - 6, z)) / 12, sl = Math.hypot(gx, gz);
      if (gz > -0.2 || sl < 0.25 || sl > 0.85 || dens.some((d) => Math.hypot(d.x - x, d.z - z) < 380)) continue; // (the sun stands to the south, +z: ground falling that way faces it)
      dens.push({ x, z });
    }
    dens.forEach((d, di) => {
      for (let k = 0, n = 0; k < 30 && n < 3; k++) {
        const a = rnd() * 6.28, r = 4 + rnd() * 20, x = d.x + Math.cos(a) * r, z = d.z + Math.sin(a) * r, b = rnd() * 6.28, r2 = 7 + rnd() * 9;
        if (!dry(x, z) || Math.abs(height(x + 0.6, z) - height(x - 0.6, z)) > 1.1) continue;
        out.push({ kind: 'rattler', den: di, x, z, nx: x + Math.cos(b) * r2, nz: z + Math.sin(b) * r2, yaw: rnd() * 6.28 }); n++;
      }
    });
    const lo = W ? W.lo : 0;
    for (let i = 0, n = 0; i < 6000 && n < 12; i++) {
      const x = (rnd() - 0.5) * 3300, z = (rnd() - 0.5) * 3300, h = height(x, z);
      if (!inWorld(x, z) || !dry(x, z) || h > lo + 70 || forestDensity(x, z) < 0.5 || roadDist(x, z) < 6 || Math.abs(height(x + 3, z) - height(x - 3, z)) > 1.8) continue;
      out.push({ kind: 'copper', den: -1, x, z, nx: x, nz: z, yaw: rnd() * 6.28 }); n++;
    }
    return out;
  }

  init() {
    const g = this.game;
    for (const o of this.objs) g.scene.remove(o);
    this.objs = [];
    this.mat ||= new THREE.MeshLambertMaterial({ vertexColors: true });
    this.geo ||= { rattler: coil('rattler'), copper: coil('copper') };
    this.rock ||= new THREE.DodecahedronGeometry(0.5, 0);
    this.rockMat ||= new THREE.MeshLambertMaterial({ color: 0x4a463f, flatShading: true });
    this.s = this.place().map((p, id) => {
      const s = { ...p, id, K: KIND[p.kind], state: 'den', gone: -1, cool: 0, rat: 0, seen: -1 };
      s.y = height(s.x, s.z); s.ny = height(s.nx, s.nz);
      s.mesh = new THREE.Mesh(this.geo[p.kind], this.mat); s.mesh.visible = false; s.mesh.rotation.y = s.yaw; g.scene.add(s.mesh); this.objs.push(s.mesh);
      if (p.kind === 'rattler') { // its stone: a flat slab bedded in the slope, in the sun
        const r = new THREE.Mesh(this.rock, this.rockMat); r.position.set(s.x, s.y - 0.02, s.z); r.scale.set(1.7, 0.42, 1.25); r.rotation.set(0.12, s.yaw * 1.7, 0.08); g.scene.add(r); this.objs.push(r); s.top = s.y + 0.17;
      }
      return s;
    });
  }

  // what one snake is doing now: lying out ('bask'), abroad at night ('night'), under the ledge ('shade') or below ground ('den')
  stateOf(s) {
    const g = this.game, e = g.env, y = e.year ?? 1.5, air = e.tempAt(s.y), W_ = e.weather, day = e.dayFactor > 0.3;
    if (g.absTime() < s.gone || W_.rain > 0.35) return 'den';
    if (hash2i(Math.floor(g.absTime()), s.id * 13 + 5, g.seed) > (s.kind === 'rattler' ? 0.6 : 0.65)) return 'den'; // (not every snake, every day)
    if (s.kind === 'rattler') {
      if (y >= 2.8 || y < 0.3 || air < 9) return 'den';                       // late autumn until the spring is well on
      const sun = e.dayFactor * (1 - W_.cloud * 0.8), rock = air + sun * 11;   // the stone in the sun is a good deal warmer than the air
      if (!day) return air >= 18 ? 'night' : 'den';
      if (air > 27) return 'shade';
      return rock >= 17 ? 'bask' : 'den';
    }
    if (y < 0.8 || y >= 2.5 || air < 17) return 'den';
    return !day || e.dayFactor < 0.55 ? 'night' : hash2i(Math.floor(g.absTime()), s.id * 7 + 1, g.seed) < 0.2 ? 'bask' : 'den';
  }
  isOut(s) { return s.state === 'bask' || s.state === 'night'; }
  where(s) { return s.state === 'night' ? [s.nx, s.ny + 0.01, s.nz] : [s.x, s.top ?? s.y + 0.01, s.z]; }

  decide() {
    for (const s of this.s) {
      s.state = this.stateOf(s);
      const out = this.isOut(s); s.mesh.visible = out;
      if (out) { const [x, y, z] = this.where(s); s.mesh.position.set(x, y, z); s.px = x; s.pz = z; }
    }
  }
  away(s, say) { s.gone = Math.floor(this.game.absTime()) + 1; s.state = 'den'; s.mesh.visible = false; if (say) this.game.toast(say); }

  // your hand goes down beside one (main.js interact): it strikes the hand
  hand() {
    const P = this.game.player.pos;
    for (const s of this.s) if (this.isOut(s) && s.cool <= 0 && Math.hypot(s.px - P.x, s.pz - P.z) < 1.25) { this.strike(s, true); return true; }
    return false;
  }
  strike(s, hand) {
    const g = this.game, P = g.player, K = s.K, dry = Math.random() < K.dry;
    s.cool = 1e9; s.leave = 4; g.audio?.hiss?.(); // (it has struck once, and in a moment it is gone)
    P.hurt(dry ? 3 : K.hit, 'snake');
    if (!dry) { this.venom = Math.min(1.3, this.venom + K.dose); this.bit = { kind: s.kind, hand, told: 0 }; }
    g.toast(s.kind === 'rattler'
      ? (hand ? 'Your hand goes down beside it and it hits you before you see it move.' : 'It hits you above the boot before you see it move.') + (dry ? ' Two punctures, and no burning after: it kept its venom. You were let off.' : ' Two punctures, and already it burns. Rattlesnake.')
      : (hand ? 'Something in the leaves strikes your hand.' : 'Something in the leaves strikes your ankle.') + (dry ? ' A copperhead. The marks are there but the burning does not come.' : ' A copperhead. It burns, and the swelling starts.'), true);
    g.learn?.('snakebite'); if (s.kind === 'copper') g.learn?.('copperhead');
  }

  update(dt) {
    const g = this.game, P = g.player, pp = P.pos, now = g.absTime();
    if (!this.s.length) return;
    if ((this.acc -= dt) <= 0) { this.acc = 0.5; this.decide(); }
    if (this.lx !== undefined && dt > 0) this.spd = this.spd * 0.8 + Math.min(12, Math.hypot(pp.x - this.lx, pp.z - this.lz) / dt) * 0.2;
    this.lx = pp.x; this.lz = pp.z;
    const lit = P.torchLit || P.lanternLit, prod = P.thrustT > 0 && g.hotbar?.held === 'torch';
    if (!P.dead && g.state === 'playing') for (const s of this.s) {
      s.rat = Math.max(0, s.rat - dt);
      if (s.leave > 0 && (s.leave -= dt) <= 0) { s.cool = 0; this.away(s); continue; }
      if (!this.isOut(s)) continue;
      const d = Math.hypot(s.px - pp.x, s.pz - pp.z);
      if (d > 30 || Math.abs(pp.y - s.mesh.position.y) > 4) continue;
      const K = s.K, today = Math.floor(now);
      if (prod && d < 2.6) { this.away(s, s.kind === 'rattler' ? 'It gives ground before the torch, uncoils and pours itself away under the rock.' : 'It slides off through the leaves ahead of the torch.'); continue; }
      if (s.kind === 'rattler') {
        // going slow and low you see it before it minds you; walking, it tells you first
        if (P.crouch && d < 5.5 && s.seen !== today) { s.seen = today; g.toast('A rattlesnake, coiled on the stone ahead: you had almost not seen it. It has not moved.'); g.learn?.('rattler', { x: s.px, y: height(s.px, s.pz) + 0.15, z: s.pz }); }
        if (d < (P.crouch && this.spd < 2 ? 2 : K.warn) && s.rat <= 0) {
          s.rat = 1.45; g.audio?.rattle?.({ x: s.px, z: s.pz }, pp);
          if (s.told !== today) { s.told = today; g.toast('A dry buzzing, close. Stop. Find it before you take another step.', true); g.learn?.('rattler', { x: s.px, y: height(s.px, s.pz) + 0.15, z: s.pz }); }
        }
      } else if (lit && d < 3 && d > K.strike && e_night(g)) { this.away(s, 'Something slides off through the leaves ahead of your light.'); g.learn?.('copperhead'); continue; }
      if (d < K.strike && s.cool <= 0) this.strike(s, false);
    }
    this.sicken(dt, now);
  }

  // venom: it comes on over an hour, lasts most of a day, is driven round by every hard step and eased by lying still and by water
  sicken(dt, now) {
    const g = this.game, P = g.player, st = P.stats, el = this.last == null ? 0 : Math.max(0, now - this.last) * 1200; this.last = now;
    if (this.venom <= 0) { P.venom = 0; return; }
    const skip = el > Math.max(2, dt * 4), T = skip ? el : dt * (g.timeScale || 1) || dt; // (a stretch slept through counts as rest)
    const rest = skip || this.spd < 0.3, run = !skip && this.spd > 4, rate = (1 / 520) * (rest ? 1.6 : run ? 0.5 : 1) * (st.thirst > 50 ? 1.3 : 0.85);
    const v0 = this.venom, v1 = v0 * Math.exp(-rate * T), hurt = 0.05 * (v0 - v1) / rate * (run ? 2.4 : rest ? 0.6 : this.spd > 1.5 ? 1.5 : 1);
    this.venom = v1; P.venom = v1;
    if (!g.godMode && !P.dead) { st.health = skip ? Math.max(5, st.health - hurt) : st.health - hurt; if (st.health <= 0) { st.health = 0; P.dead = true; g.onDeath('snake'); } }
    st.stamina = Math.min(st.stamina, 100 - 55 * Math.min(1, v1));
    const b = this.bit;
    if (b && b.told === 0 && v1 < v0 && (b.t = (b.t || 0) + T) > 50) { b.told = 1; g.toast(`Your ${b.hand ? 'hand and wrist are' : 'ankle and calf are'} swelling tight and hot, and your mouth tastes of metal. Keep still, keep it low, drink water. Do not run on it.`, true); }
    if (b && b.told === 1 && run && (b.r = (b.r || 0) + T) > 12) { b.told = 2; g.toast('Every running step drives it further up the limb. Your heart is going like a hammer.'); }
    if (v1 < 0.04) { this.venom = 0; P.venom = 0; this.bit = null; g.toast('The swelling is going down, and the sickness has let go. You will carry the marks a while.'); }
  }

  // for the almanac: are they lying out today
  outlook() {
    const e = this.game.env, y = e.year ?? 1.5, air = e.valleyTemp;
    if (y >= 2.8 || y < 0.3) return 'The rattlesnakes are below ground until the spring is well on.';
    if (air > 27) return 'Too hot for a snake to lie out at noon: they will be under the ledges by day and abroad after dark.';
    if (air < 12) return 'Cold. The snakes will keep to their holes unless the sun gets on the rocks.';
    return 'Snake weather: they will be lying out on the south rocks in the sun' + (y >= 0.8 && y < 2.5 ? ', and the copperheads in the leaves of the low woods after sundown.' : '.');
  }
  report() { const c = (k, f) => this.s.filter((s) => s.kind === k && f(s)).length; return { rattlers: c('rattler', () => true), copper: c('copper', () => true), bask: c('rattler', (s) => s.state === 'bask'), night: c('rattler', (s) => s.state === 'night'), shade: c('rattler', (s) => s.state === 'shade'), copperOut: c('copper', (s) => this.isOut(s)), venom: +this.venom.toFixed(3) }; }
  toJSON() { return { v: +this.venom.toFixed(3), bit: this.bit && { kind: this.bit.kind, hand: this.bit.hand, told: this.bit.told } }; }
  fromJSON(d) { this.venom = d?.v || 0; this.bit = d?.bit || null; this.last = null; }
}
const e_night = (g) => g.env.dayFactor < 0.55;
