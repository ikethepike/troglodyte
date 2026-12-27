// The pole and line (hotbar slot 6), played out in the water in front of you.
//
//   cast     where you look, 2 to 9 m. The bait goes down among whatever is there (trout.js draws them): drop it on
//            their heads and they scatter, walk up on them and they are gone before it lands
//   wait     the cork goes down the current with the bait under it till the line stops it. How soon one comes is the
//            place, the hour, the weather and how many the creek has (odds), and whether any are lying by it. The clock
//            runs as it always does: half a minute of yours is half an hour of theirs
//   touch    it mouths the bait: the cork dips and comes up. Strike now and you pull it away from it
//   take     the cork goes under and stays. Strike (click) within a second or so
//   fight    hold the button to bring it in, let go when it runs. Hold through a run and the line parts; leave it slack
//            and it shakes the hook out. The pole bends with the strain
//   landed   off the water and into your hand: one fish out of the creek's count (creek.js), and the pool the quieter
import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { clamp, lerp } from '../util/noise.js';
import { waterAt, height, riverAt, waterSource } from '../world/worldgen.js';
import { G } from '../render/materials.js';

const NEAR = 2, FAR = 9, OUT = 11, PTS = 16, TIP = 1.8; // (m; the last up the pole, in its own measure)
const hyp = Math.hypot;

export class Angling {
  constructor(game, pole) {
    this.game = game; this.pole = pole; this.st = 'idle'; this.t = 0; this.bend = 0; this.lift = 0; this.ten = 0;
    this.x = this.y = this.z = 0; this.spent = 0; this.dip = 0; this.H = null; this.hold = null; // (hold: for the tests, in place of the button)
    this.base = pole.geometry.attributes.position.array.slice(); this.bent = 0; this.tip = new THREE.Vector3();
    const PALE = [0.86, 0.8, 0.66], CORK = [0.62, 0.4, 0.22], RED = [0.95, 0.12, 0.05];
    this.cork = new THREE.Mesh(merge([prep(new THREE.CylinderGeometry(0.045, 0.03, 0.09, 7), CORK, M(0, 0.01, 0)), prep(new THREE.CylinderGeometry(0.036, 0.048, 0.045, 7), RED, M(0, 0.055, 0)), prep(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 4), PALE, M(0, 0.05, 0))]), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    this.cork.scale.setScalar(2.8); this.cork.visible = false; game.scene.add(this.cork);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.a = new THREE.BufferAttribute(new Float32Array(PTS * 3), 3)); this.a.setUsage(THREE.DynamicDrawUsage);
    this.line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xcfc8b0, depthWrite: false })); this.line.frustumCulled = false; this.line.renderOrder = 4; this.line.visible = false; game.scene.add(this.line);
  }
  get out() { return this.st !== 'idle'; }
  to(st) { this.st = st; this.t = 0; }
  // in with it, whatever was on it
  reset() { this.free(false); this.to('idle'); this.ten = this.dip = 0; this.cork.visible = this.line.visible = false; }
  // the fish by the bait, or on it, let go: gone in a flash, or back to its lie
  free(fright = true) {
    const f = this.f; this.f = null; this.H = null; if (!f || f.gone || f.st !== 'take' && f.st !== 'hook') return;
    f.air = false; f.hx = f.ox = f.x; f.hz = f.oz = f.z; f.mv = 3; f.look = 0; f.st = 'hold'; f.t = 0;
    if (fright) this.game.fauna.shoal.dart(f, this.game.player.pos);
  }

  // what the water in front of you is worth: 0..1, and what to say of it
  odds(x, z, w) {
    const g = this.game, env = g.env, src = waterSource(x, z, w), r = riverAt(x, z), hr = env.time * 24, tw = env.valleyTemp;
    let p = { spring: 0.12, brook: 0.18, creek: 0.28, river: 0.32, millpond: 0.38, beaver: 0.32, pond: 0.3, quarry: 0.04, flood: 0.06, ash: 0.02 }[src.kind] ?? 0.2, why = '';
    // the pool on the outside of a bend, scoured deep: where a trout lies
    const pool = r.curv * r.side < -0.15 && !r.pool;
    if (pool) { p *= 1.7; why = 'You work the deep water under the cut bank.'; }
    // trout up and feeding on a hatch take almost anything put over them (render/hatch.js)
    const rising = g.hatch?.risingAt(x, z) || 0;
    if (rising > 0.12) { p *= 1 + 1.6 * rising; why = 'Rings on the water: they are up and feeding. You drop the bait above the nearest rise.'; }
    // trout on the gravel are not hungry, but they are many, and they strike at what comes between them
    const bed = g.creek.bedNear(x, z, 9); if (bed) { p *= 1.5; why = 'They lie side by side over the gravel, red as leaves. You drift the bait down among them.'; }
    p *= (hr > 5 && hr < 8.5) || (hr > 17 && hr < 20.5) ? 1.6 : (hr > 11 && hr < 15.5 && env.season === 'summer') ? 0.55 : 1;
    p *= env.season === 'winter' ? 0.5 : tw > 24 ? 0.6 : 1;                       // warm water holds little oxygen
    p *= 1 - Math.min(0.7, ((q) => q.fast + q.slow)(g.runoff.at(r.ri, r.i)) * 0.6); // muddy flood water: they can't see the bait
    p *= env.weather.storm > 0.5 ? 0.5 : env.weather.rain > 0.2 ? 1.25 : 1;       // a light rain washes in food
    p *= 1 - (g.fishedOut?.(x, z) || 0);
    // how many there are to catch: a creek killed out by ash or a hot summer has none, whatever the hour (creek.js)
    const thick = g.creek.thick(x, z); p *= Math.min(1.1, thick * 1.25);
    return { p: Math.min(1, p), why, pool, rising, bed: !!bed, thick };
  }
  // a bite, on the average, in so many seconds (with one or two lying near)
  static wait(p) { return 11 / Math.max(1e-4, p); }

  // left click
  click() {
    const g = this.game;
    switch (this.st) {
      case 'idle': return this.cast();
      case 'soak': case 'come': this.free(false); g.audio?.whoosh?.(false); return this.reset();
      case 'touch': this.free(true); g.hatch?.ring(this.x, this.lv, this.z, 0.4); this.reset(); return g.toast('Too soon. It had only mouthed it, and it felt you.');
      case 'take': return this.hook();
      default:                       // (on: the button is the line, below; in the air: nothing)
    }
  }

  cast() {
    const g = this.game, P = g.player;
    if (g.look || g.time < (this.next || 0)) return;
    const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw), eye = g.camera.position.y; let s = null, bs = 1e9;
    for (let d = NEAR; d <= FAR && !g.inCave; d += 0.25) {
      const x = P.pos.x + fx * d, z = P.pos.z + fz * d, w = waterAt(x, z); if (!w || w.level < height(x, z) + 0.15 || Math.abs(w.level - P.pos.y) > 5) continue;
      const aim = P.pitch < -0.03 ? clamp((eye - w.level) / Math.tan(-P.pitch), NEAR, FAR) : 7, e = Math.abs(d - aim); if (e < bs) { bs = e; s = { x, z, w }; }
    }
    if (!s) return g.toast('Nothing to cast into. Find water deep enough to hold a fish.');
    this.ice = s.w.ice > 3;
    if (this.ice) { // (down the hole, and nowhere else)
      const h = g.iceHole; if (!(h && hyp(h.x - P.pos.x, h.z - P.pos.z) < 7 && g.time < h.until)) return g.toast('Ice. Chop a hole first.');
      const w = waterAt(h.x, h.z); if (w) s = { x: h.x, z: h.z, w };
    }
    this.o = this.odds(s.x, s.z, s.w); this.lv = s.w.level; this.w = s.w; this.look = 0; this.pole.updateWorldMatrix(true, false); this.tipAt();
    this.x0 = this.tip.x; this.y0 = this.tip.y; this.z0 = this.tip.z; this.x = this.x0; this.y = this.y0; this.z = this.z0; this.x1 = s.x; this.z1 = s.z;
    const d = hyp(s.x - P.pos.x, s.z - P.pos.z); this.dur = 0.4 + d * 0.05; this.reach = Math.min(OUT - 1, d + 2.5); this.to('fly');
    if (!this.spot || hyp(this.spot.x - s.x, this.spot.z - s.z) > 15) { this.spot = { x: s.x, z: s.z }; this.spent = 0; this.told = false; if (this.o.why || !this.once) g.toast(this.o.why || 'You bait the hook with a grub from a rotten log. Watch the cork.'); this.once = true; }
    P.thrustT = 0.35; g.audio?.whoosh?.(false);
  }

  // one of those lying by, or one from under the bank you had not seen
  come() {
    const S = this.game.fauna.shoal, seen = this.near(6); let f = seen;
    if (!f && !this.ice) { const a = Math.random() * 6.28, w = S.wet(this.x + Math.cos(a) * 1.4, this.z + Math.sin(a) * 1.4); if (w) f = S.add({ x: this.x + Math.cos(a) * 1.4, z: this.z + Math.sin(a) * 1.4, w, i: 0 }, this.game.creek.reachAt(this.x, this.z)); }
    if (f) { f.st = 'take'; f.t = 0; f.tx = this.x; f.tz = this.z; }
    this.f = f; this.n = Math.floor(Math.random() * 3); this.to('come');
  }
  near(r) { let b = null, bd = r; for (const f of this.game.fauna.shoal.fish) if (f.st === 'hold' && !f.gone && !f.dead) { const d = hyp(f.x - this.x, f.z - this.z); if (d < bd) { bd = d; b = f; } } return b; }

  hook() {
    const g = this.game, S = g.fauna.shoal; let f = this.f;
    if (!f && !this.ice) { const w = S.wet(this.x, this.z, 0.1); if (w) f = S.add({ x: this.x, z: this.z, w, i: 0 }, g.creek.reachAt(this.x, this.z)); }
    if (f) { f.st = 'hook'; f.t = 0; f.in = 1; } this.f = f; this.q = f?.q ?? g.creek.reachAt(this.x, this.z);
    const k = f ? f.k : 0.62 + Math.random() * 0.38; if (f) { this.x = f.x; this.z = f.z; }
    this.H = { k, s: clamp((k - 0.55) / 0.45, 0.1, 1), E: 1, run: true, rt: 0.6, dir: 0, slack: 0, stuck: 0 }; this.turn(); this.ten = 0.2; this.to('fight');
    g.hatch?.ring(this.x, this.lv, this.z, 0.6); g.audio?.plop?.({ x: this.x, z: this.z }, g.player.pos, 0.6);
    if (!this.taught) { this.taught = true; g.toast('It is on! Hold to bring it in, and let go when it runs.'); }
  }
  turn() { const P = this.game.player.pos; this.H.dir = Math.atan2(this.x - P.x, this.z - P.z) + (Math.random() - 0.5) * 2; }
  lost(msg) { const g = this.game; this.free(true); g.hatch?.ring(this.x, this.lv, this.z, 0.7); g.audio?.plop?.({ x: this.x, z: this.z }, g.player.pos, 0.5); this.reset(); this.next = g.time + 0.8; g.toast(msg); }

  // a step along the water, if it is water there
  step(a, l) {
    const x = this.x + Math.sin(a) * l, z = this.z + Math.cos(a) * l, w = waterAt(x + Math.sin(a) * 0.12, z + Math.cos(a) * 0.12);
    if (!w || w.level - this.game.groundY(x, z) < 0.07 || Math.abs(w.level - this.lv) > 0.5) return false;
    this.x = x; this.z = z; this.lv = w.level; return true;
  }

  fight(dt) {
    const g = this.game, P = g.player.pos, H = this.H, f = this.f, pull = this.hold ?? !!(g.input.mouse[0] && g.locked), d = hyp(this.x - P.x, this.z - P.z) || 0.01;
    if (f?.gone) { this.f = null; return this.lost('Something in the creek had it off your line.'); }
    if ((H.rt -= dt) < 0) {
      H.run = !H.run && H.E > 0.22; H.rt = H.run ? 0.7 + Math.random() * (0.5 + 0.7 * H.E) : 0.9 + Math.random() * 1.2;
      if (H.run) { this.turn(); g.hatch?.ring(this.x, this.lv, this.z, 0.55); g.audio?.plop?.({ x: this.x, z: this.z }, P, 0.35); g.fauna.shoal.scatter(this.x, this.z, 1.2); } // (and the others by it go)
    }
    const vig = (0.45 + 0.7 * H.s) * (0.4 + 0.6 * H.E), end = d > OUT - 0.5;
    const want = pull ? (H.run ? 0.9 + 0.7 * vig : 0.42 + 0.14 * H.s) : H.run ? 0.24 + 0.25 * vig + (end ? 0.3 : 0) : 0.05;
    this.ten += (want - this.ten) * Math.min(1, dt * (H.run && pull ? 1.5 : 3.5));
    if (this.ten >= 1) return this.lost('The line parts, and it is gone with your hook.');
    H.slack = this.ten < 0.12 ? H.slack + dt : 0; if (H.slack > 2.2) return this.lost('It shakes its head on the slack line, and the hook comes back bare.');
    H.E = Math.max(0, H.E - dt * (pull ? 0.13 : 0.05) * (H.run ? 1.6 : 1) / (0.5 + 0.6 * H.s));
    if ((H.sq = (H.sq || 0) - dt) < 0 && this.ten > 0.62) { H.sq = 0.16; g.audio?.strain?.((this.ten - 0.62) / 0.38); }
    // where it goes: off, or in to you round whatever is between, or down with the current
    const home = Math.atan2(P.x - this.x, P.z - this.z);
    if (this.ice) { if (pull && !H.run) H.stuck += dt * 0.6; }
    else if (H.run && !end) { const l = dt * (pull ? 0.3 : 1.1 + 0.8 * vig); if (!this.step(H.dir, l)) H.dir += 1.3; if (f) f.yaw = f.yaw + Math.atan2(Math.sin(H.dir - f.yaw), Math.cos(H.dir - f.yaw)) * Math.min(1, dt * 9); }
    else if (pull) {
      const l = dt * (1.35 - 0.5 * H.s); H.stuck = [0, 0.6, -0.6, 1.2, -1.2].some((a) => this.step(home + a, l)) && hyp(this.x - P.x, this.z - P.z) < d ? Math.max(0, H.stuck - dt * 0.5) : H.stuck + dt;
      if (f) f.yaw = f.yaw + Math.atan2(Math.sin(home - f.yaw), Math.cos(home - f.yaw)) * Math.min(1, dt * 5);
    }
    if (f) { f.x = this.x; f.z = this.z; f.lv = this.lv; f.tug = H.run ? 1 : 0.4; }
    // at your feet, or against the bank with nothing left in it: up and out. One with a run in it yet takes it
    if (d < 1.7 || H.stuck > 1) { if (H.E < 0.4) return this.land(); H.stuck = 0; if (!H.run) H.rt = Math.min(H.rt, 0.25); }
  }

  land() {
    const g = this.game, S = g.fauna.shoal;
    if (!this.f) { const w = waterAt(this.x, this.z); if (w) { w.depth = 0.3; this.f = S.add({ x: this.x, z: this.z, w, i: 0 }, null, { k: this.H.k }); } }
    if (this.f) { this.f.st = 'hook'; this.f.in = 1; this.f.air = true; this.f.ay = this.lv; }
    this.x0 = this.x; this.y0 = this.lv; this.z0 = this.z; g.hatch?.ring(this.x, this.lv, this.z, 0.7); g.audio?.plop?.({ x: this.x, z: this.z }, g.player.pos, 0.6); this.to('land');
  }
  got() {
    const g = this.game, o = this.o, cm = Math.round(13 + (this.H.k - 0.62) / 0.38 * 15);
    if (this.f) this.f.gone = true; this.f = null;
    g.inv.add('fish', 1); if (this.q) this.q.n = Math.max(0, this.q.n - 1); // (out of the reach it was lying in, wherever it ran to)
     g.markFished?.(this.x0, this.z0); g.audio?.pickup?.();
    if (o.pool) g.learn?.('pool'); if (o.rising > 0.12) g.learn?.('hatch');
    this.reset(); this.next = g.time + 0.5; this.spent = 0;
    g.toast(cm > 24 ? `A brook trout of ${cm} cm, thick through the shoulder, speckled red and blue. +1` : cm < 17 ? `A brook trout, ${cm} cm: small, cold, beautiful. +1` : `A brook trout of ${cm} cm, speckled red and blue. +1`);
  }

  hint() {
    if (this.st === 'soak' || this.st === 'come') return 'Bring in the line';
    if (this.st === 'touch') return 'Wait for it…';
    if (this.st === 'take') return 'Strike!';
    if (this.st === 'fight') return this.H.run ? 'Let go: it is running' : 'Hold to bring it in';
    return '';
  }

  update(dt, held) {
    const g = this.game, P = g.player;
    this.bend += ((this.st === 'fight' ? this.ten : this.st === 'take' ? 0.25 : this.st === 'land' ? 0.45 : 0) - this.bend) * Math.min(1, dt * 9);
    this.lift += ((this.st === 'fight' ? 0.25 + 0.3 * this.ten : this.st === 'land' ? 0.75 : 0) - this.lift) * Math.min(1, dt * 6);
    if (!this.out) return;
    if (!held || P.dead || g.fly || g.look || g.inCave || g.climbswim.busy) return this.reset();
    this.t += dt; const L = hyp(this.x - P.pos.x, this.z - P.pos.z);
    if (L > OUT + 5 || Math.abs(this.lv - P.pos.y) > 8) return this.reset(); // (you have gone, or been taken, elsewhere)
    if (this.st === 'fight') return this.fight(dt);
    if (this.st === 'fly') {
      const u = Math.min(1, this.t / this.dur); this.x = lerp(this.x0, this.x1, u); this.z = lerp(this.z0, this.z1, u); this.y = lerp(this.y0, this.lv, u) + 4 * u * (1 - u) * 0.9;
      if (u >= 1) { this.to('soak'); g.hatch?.ring(this.x, this.lv, this.z, 0.4); g.audio?.plop?.({ x: this.x, z: this.z }, P.pos, 0.2); g.fauna.shoal.scatter(this.x, this.z, 0.6); this.dip = 0.5; }
      return;
    }
    if (this.st === 'land') {
      const u = Math.min(1, this.t / 0.75), a = P.yaw; this.x = lerp(this.x0, P.pos.x - Math.sin(a) * 0.7, u); this.z = lerp(this.z0, P.pos.z - Math.cos(a) * 0.7, u); this.y = lerp(this.y0, g.camera.position.y - 0.35, u) + 4 * u * (1 - u) * 0.3;
      if (this.f) { this.f.x = this.x; this.f.z = this.z; this.f.ay = this.y - 0.2; this.f.yaw = a + 1.5; }
      if (u >= 1) this.got(); return;
    }
    // the cork, down the current as far as the line lets it
    if ((this.look -= dt) < 0) { this.look = 0.3; const w = waterAt(this.x, this.z); if (!w || !this.ice && w.ice > 3) return this.reset(); this.w = w; this.lv = w.level; }
    if (L > this.reach + 1.5) { const a = Math.atan2(P.pos.x - this.x, P.pos.z - this.z); if (!this.step(a, dt * 2) && L > OUT + 1) return this.reset(); } // (you walked: it comes after you)
    const v = this.ice || this.st === 'take' ? 0 : Math.min(0.5, (this.w.vel ?? 0) * 0.5); this.drift = false;
    if (v > 0.02 && (this.w.fx || this.w.fz)) { const a = Math.atan2(this.w.fx, this.w.fz), x = this.x + Math.sin(a) * v * dt, z = this.z + Math.cos(a) * v * dt; if (hyp(x - P.pos.x, z - P.pos.z) < Math.max(L, this.reach)) this.drift = this.step(a, v * dt); }
    this.dip = Math.max(0, this.dip - dt * 2.2);
    this.y = this.lv + 0.2 + Math.sin(g.time * 2.3) * 0.012 - this.dip * 0.24 - // (a creek is drawn 12 cm over its level, water.js, and ripples on that)
      (this.st === 'take' ? Math.min(0.8, this.t * 4) : 0);
    if (this.f) { if (this.f.gone || this.f.st !== 'take') { this.f = null; if (this.st !== 'soak') this.to('soak'); } else { this.f.tx = this.x; this.f.tz = this.z; } } // (it saw you)
    if (this.st === 'soak') {
      this.spent += dt; if ((this.ck = (this.ck || 0) - dt) < 0) { this.ck = 0.5; let n = 0; for (const f of g.fauna.shoal.fish) if (f.st === 'hold' && !f.dead && hyp(f.x - this.x, f.z - this.z) < 5) n++; this.o = this.odds(this.x, this.z, this.w); this.by = this.ice ? 1 : n ? Math.min(1.5, 0.75 + 0.15 * n) : 0.45; }
      if (this.t > 1.2 && Math.random() < dt / Angling.wait(this.o.p) * (this.by || 0.45) * (this.drift || v <= 0.02 ? 1 : 0.7)) return this.come(); // (a bait hanging in the current is not as good as one going down it)
      if (this.spent > 40 && !this.told) {
        this.told = true; const p = this.o.p; if (this.o.thick < 0.15) { g.learn?.('creeklife'); g.toast('Not a touch. No shadow moves in the pool, nothing turns over a leaf. There are no fish in this water.'); }
        else { if (p < 0.12) g.learn?.('nofish'); g.toast(`Nothing yet. ${p < 0.12 ? 'Wrong water, or wrong time.' : this.by < 0.5 && !this.ice ? 'None are lying near the bait. Look for them, and come up from below, low.' : 'Maybe somewhere deeper, or at dusk.'}`); }
      }
    } else if (this.st === 'come') {
      const f = this.f; if (f ? hyp(f.x - this.x, f.z - this.z) < 0.3 || this.t > 6 : this.t > 1) { this.to('touch'); this.nt = 0.2; }
    } else if (this.st === 'touch') {
      if ((this.nt -= dt) < 0) {
        if (this.n-- > 0) { this.nt = 0.5 + Math.random() * 0.8; this.dip = 0.7; g.hatch?.ring(this.x, this.lv, this.z, 0.18); }
        else { this.to('take'); this.dip = 0; this.win = 1.05 + (this.o.rising > 0.12 || this.o.bed ? 0.25 : 0); g.hatch?.ring(this.x, this.lv, this.z, 0.42); g.audio?.plop?.({ x: this.x, z: this.z }, P.pos, 0.3); }
      }
    } else if (this.st === 'take' && this.t > this.win) { this.free(false); this.reset(); this.next = g.time + 0.3; g.toast('The cork comes up again. It has had the grub off the hook.'); }
  }

  tipAt() { const b = this.bend; return this.pole.localToWorld(this.tip.set(0, TIP - b * b * 0.35, -b * 0.95)); }
  // after the camera has moved: the pole's bend, and the line from the end of it
  late() {
    if (Math.abs(this.bend - this.bent) > 0.002) {
      this.bent = this.bend; const p = this.pole.geometry.attributes.position, A = p.array, B = this.base, b = this.bend;
      for (let i = 0; i < A.length; i += 3) { const u = B[i + 1] / TIP, k = u > 0.08 ? u * u : 0; A[i + 1] = B[i + 1] - b * b * 0.35 * k; A[i + 2] = B[i + 2] - b * 0.95 * k; }
      p.needsUpdate = true;
    }
    const on = this.out && this.pole.visible; this.line.visible = on; this.cork.visible = on && this.st !== 'fight' && this.st !== 'land'; if (!on) return;
    this.cork.position.set(this.x, this.y, this.z); this.cork.rotation.set(Math.sin(this.game.time * 1.7) * 0.1 + this.dip * 0.4, 0, Math.cos(this.game.time * 1.3) * 0.1);
    this.game.camera.updateWorldMatrix(true, false); this.pole.updateWorldMatrix(false, false); const t = this.tipAt(), A = this.a.array, y = this.st === 'fight' ? this.lv + 0.14 : this.st === 'land' ? this.y : Math.max(this.y + 0.42, this.lv + 0.14), d = hyp(t.x - this.x, t.z - this.z);
    const sag = this.st === 'fight' ? 0.12 * Math.max(0, 0.5 - this.ten) * d : this.st === 'fly' || this.st === 'land' ? 0.05 : Math.min(0.025 * d, Math.max(0, (t.y - y) * 0.3)) // (no more: a line hung low lies across the cork);
    for (let i = 0; i < PTS; i++) { const u = i / (PTS - 1); A[i * 3] = lerp(t.x, this.x, u); A[i * 3 + 1] = Math.max(lerp(t.y, y, u) - 4 * u * (1 - u) * sag, Math.min(y, t.y)); A[i * 3 + 2] = lerp(t.z, this.z, u); }
    this.a.needsUpdate = true; this.line.material.color.setRGB(0.8, 0.77, 0.66).multiplyScalar(clamp(G.uAmb.value, 0.1, 1));
  }
}
