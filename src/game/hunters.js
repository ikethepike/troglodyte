// The ones that hunt alone: the bobcat, the red fox, the great horned owl. Each is one animal with a country of
// its own, living there whether you know it or not: it goes where the rabbits are thick (population.js), eats
// what it catches out of the same map the pack eats from, thins when they fail, and holds its ground against
// its own kind. The young of a good year go off to find empty country; in a rabbit crash there is none that
// will feed them.
//   What you get of them is mostly sign. A cat's prints, round, no claws, each set in the last. A deer raked
// over with leaves, that something means to come back to. A scream in the last of the winter. Crows going round a
// hemlock in broad day, because the owl is in it. The cat itself has nearly always seen you first.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeBobcat, makeFox } from './creatures.js';
import { HALF, CHUNK, groundAt, waterAt, forestDensity } from '../world/worldgen.js';
import { M, prep, jitter } from '../world/geometries.js';
import { TREES } from '../world/floraDefs.js';
import { MATS } from '../render/materials.js';
import { MASK_LAYER } from '../render/post.js';
import { DAY_SECONDS } from '../render/environment.js';
import { clamp, lerp, mulberry32 } from '../util/noise.js';

const K = {
  bobcat: { n: 6, cap: 9, gap: 900, beat: 700, need: 1.6, speed: 0.4, print: 4, kits: 2 },
  fox: { n: 11, cap: 16, gap: 520, beat: 480, need: 0.9, speed: 0.6, print: 5, kits: 3 },     // (the other half of it mice)
  owl: { n: 8, cap: 12, gap: 700, beat: 600, need: 0.9, speed: 1.6, print: 0, kits: 1 },
};
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz), TAU = Math.PI * 2;
const lerpAngle = (a, b, t) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;

export class Hunters {
  constructor(game) {
    this.game = game; this.list = []; this.acc = 0; this.t = 0; this.prints = []; this.callT = 20; this.mobT = 5; this.nid = 1;
    const s = game.scene, mark = (o) => { o.traverse((c) => { if (c.isMesh) c.layers.enable(MASK_LAYER); }); o.visible = false; s.add(o); return o; };
    const act = (m) => ({ m: mark(m), pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, seed: Math.random() * 10, H: null, act: 0 });
    this.cat = act(makeBobcat(1)); this.fox = act(makeFox(2)); this.owl = act(owlModel()); this.owl.from = new THREE.Vector3(); this.owl.to = new THREE.Vector3();
    // leaves and dirt raked over a kill
    const P = [], rnd = mulberry32(5); for (let i = 0; i < 70; i++) { const a = rnd() * TAU, r = Math.sqrt(rnd()) * 1.15, g = new THREE.CircleGeometry(0.09 + rnd() * 0.1, 5); P.push(prep(g, rnd() < 0.6 ? [0.38, 0.26, 0.15] : [0.5, 0.36, 0.2], M(Math.cos(a) * r, 0.05 + (1.15 - r) * 0.32 * (0.7 + rnd() * 0.5), Math.sin(a) * r * 0.7, -1.57 + (rnd() - 0.5) * 0.9, 0, rnd() * 3), 0.2)); }
    const d = new THREE.SphereGeometry(1, 10, 5, 0, TAU, 0, Math.PI / 2); jitter(d, 0.2, 4); P.push(prep(d, [0.3, 0.21, 0.13], M(0, -0.03, 0, 0, 0, 0, 1.05, 0.34, 0.75), 0.2));
    const rake = mergeGeometries(P); this.rakes = [0, 1].map(() => { const m = new THREE.Mesh(rake, MATS.build); m.visible = false; s.add(m); return m; });
  }
  get eco() { return this.game.eco; }

  // (set down once the ecology is - it is built on its first step, out of the save if there is one: building it here,
  // before a save is read, would lose the save's animals for a fresh world's)
  init() { this.ready = false; this.saved = null; this.list = []; }
  ensure(force = false) {
    if (this.ready) return true;
    const E = this.eco; if (!E.built) { if (!force) return false; E.build(); }
    this.ready = true; E.hunters = true; const d = this.saved; this.saved = null; if (d) this.restore(d); else this.people(); return true;
  }
  people() {
    const rnd = mulberry32(((this.game.seed | 0) * 29 + 77) | 0); this.list = [];
    for (const k in K) for (let i = 0; i < K[k].n; i++) { const p = this.room(k, null, 0, rnd); if (p) this.add(k, p.x, p.z, 0.55 + rnd() * 0.3); }
  }
  add(k, x, z, fat) { const H = { id: this.nid++, k, x, z, hx: x, hz: z, tx: x, tz: z, fat, cache: null, live: false, lay: 0 }; this.list.push(H); return H; }
  // empty country worth having: the rabbits, the cover each likes, and none of its own kind too near
  room(k, from, within, rnd = Math.random) {
    const E = this.eco; let best = null, bs = 0.25;
    for (let t = 0; t < 60; t++) {
      const x = from ? from.x + (rnd() - 0.5) * 2 * within : (rnd() - 0.5) * (HALF * 2 - 400), z = from ? from.z + (rnd() - 0.5) * 2 * within : (rnd() - 0.5) * (HALF * 2 - 400), u = rnd();
      if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 180 || waterAt(x, z)) continue;
      if (this.list.some((H) => H.k === k && hyp(H.hx, H.hz, x, z) < K[k].gap) || (k === 'fox' && E.groups.some((G) => G.k === 'coyote' && G.n > 0 && hyp(G.hx, G.hz, x, z) < 380))) continue;   // (coyotes kill foxes)
      const s = this.worth(k, x, z) + u * 0.25; if (s > bs) { bs = s; best = { x, z }; }
    }
    return best;
  }
  worth(k, x, z) {
    const E = this.eco, n = E.block(E.ci(x, z), 3), B = E._blk; let r = 0, h = 0, o = 0; for (let i = 0; i < n; i++) { r += E.rab[B[i]]; h += E.hem[B[i]]; o += E.open[B[i]] + E.edge(B[i]) * 0.6; }
    return Math.min(1.2, r / n) + (k === 'bobcat' ? 0.3 * E.dens[E.ci(x, z)] : k === 'fox' ? o / n * 0.8 : h / n * 0.6);
  }
  // abroad now? the cat at both ends of the day and by night, the fox the same and on a winter's day, the owl by night
  out(k) { const e = this.game.env, hr = e.time * 24, edge = hr < 9 && hr > 4.5 || hr > 16 && hr < 21; return k === 'owl' ? e.dayFactor < 0.35 : e.dayFactor < 0.35 || edge || (k === 'fox' && e.season === 'winter'); }

  // ---- their lives, ten seconds at a time (days: of the game's)
  step(days) {
    const g = this.game, E = this.eco, P = g.player.pos, S = E.S, dt = days * DAY_SECONDS, now = g.absTime();
    for (const H of [...this.list]) {
      const c = K[H.k], out = this.out(H.k);
      if (H.cache && (H.cache.until < now || H.cache.c.gone || H.cache.c.meat < 0.2)) H.cache = null;
      if (hyp(H.x, H.z, H.tx, H.tz) < 12 || Math.random() < days * 3) {
        let bs = -9; for (let i = 0; i < 9; i++) { const a = Math.random() * TAU, r = Math.sqrt(Math.random()) * c.beat, x = clamp(H.hx + Math.cos(a) * r, -HALF + 60, HALF - 60), z = clamp(H.hz + Math.sin(a) * r, -HALF + 60, HALF - 60); if (waterAt(x, z)) continue; const ck = E.ci(x, z); let q = E.rab[ck] + (H.k === 'bobcat' ? E.sqr[ck] * 0.25 : 0) + Math.random() * 0.5; if (E.hot[ck]) q -= 5; if (H.k !== 'owl') for (const G of E.packs) if (hyp(G.x, G.z, x, z) < 380) q -= H.k === 'fox' ? 1.5 : 0.6; if (q > bs) { bs = q; H.tx = x; H.tz = z; } }
        if (H.cache && Math.random() < 0.6) { H.tx = H.cache.c.x + 3; H.tz = H.cache.c.z; }                 // (back to what it has hidden)
      }
      if (out && !H.live) { const d = hyp(H.x, H.z, H.tx, H.tz), m = Math.min(d, c.speed * dt); if (d > 1) { H.x += (H.tx - H.x) / d * m; H.z += (H.tz - H.z) / d * m; } if (c.print) this.lay(H, P); }
      // what it catches, out of the cells about it, as fast as it can find them
      const n = E.block(E.ci(H.x, H.z), 1), B = E._blk; let R = 0, Sq = 0; for (let i = 0; i < n; i++) { R += E.rab[B[i]]; Sq += E.sqr[B[i]]; } R /= n; Sq /= n;   // (a cat takes squirrels too: enough to blunt a bad rabbit year, not to live on)
      const deep = E.sn(E.ci(H.x, H.z)) > 0.6 ? (H.k === 'bobcat' ? 0.6 : 0.8) : 1, sat = R / (R + 0.28) * deep, got = c.need * sat * days; let ate = sat; if (H.k === 'bobcat') { const R2 = R + Sq * 0.05, s2 = R2 / (R2 + 0.28) * deep; ate = s2; for (let i = 0; i < n; i++) if (Sq > 0) E.sqr[B[i]] = Math.max(0, E.sqr[B[i]] - c.need * (s2 - sat) * days * E.sqr[B[i]] / (Sq * n)); }
      if (E.hot[E.ci(H.x, H.z)] && !H.live) { const a = Math.random() * TAU; H.x = clamp(H.x + Math.sin(a) * 260, -HALF + 60, HALF - 60); H.z = clamp(H.z + Math.cos(a) * 260, -HALF + 60, HALF - 60); H.tx = H.x; H.tz = H.z; }   // (out ahead of a fire)
      // a fox the pack catches on its ground is a dead fox
      if (H.k === 'fox' && !H.live && out && E.packs.some((G) => G.n > 1 && hyp(G.x, G.z, H.x, H.z) < 160) && Math.random() < days * 0.12) { this.list.splice(this.list.indexOf(H), 1); E.count('died', 'fox (coyotes)'); continue; }
      for (let i = 0; i < n; i++) if (R > 0) E.rab[B[i]] = Math.max(0, E.rab[B[i]] - got * E.rab[B[i]] / (R * n));
      if (H.k === 'fox') ate = 0.45 * ate + 0.55 * clamp(0.35 + E.open[E.ci(H.x, H.z)] + (S.season === 'summer' || S.season === 'autumn' ? 0.3 : 0), 0, 0.9) * (deep < 1 ? 0.75 : 1);
      if (H.cache && hyp(H.x, H.z, H.cache.c.x, H.cache.c.z) < 40) { H.cache.c.meat = Math.max(0, H.cache.c.meat - days * 1.5); ate = 1; }
      H.fat = clamp(H.fat + (ate - 0.52) * days * 0.22, 0, 1);
      // a big tom will take a deer: a fawn, or a thin one floundering in the snow; and rake leaves over what it can't eat
      if (H.k === 'bobcat' && !H.cache && out && Math.random() < days * 0.5) {
        const D = E.nearest('deer', H.x, H.z, 260); if (D && !D.live && (E.vuln(D) > 1.8 || (H.fat < 0.4 && E.vuln(D) > 0.9)) && Math.random() < 0.35) this.kill(H, D, now);
      }
      if (!H.live && Math.random() < days * (0.008 + Math.max(0, 0.18 - H.fat) * 2.5)) { this.list.splice(this.list.indexOf(H), 1); E.count('died', H.k + (H.fat < 0.18 ? ' (starved)' : ' (age and accident)')); }
    }
    // the last of a kind gone, and game enough here: before the season is out one has wandered in from the next range over
    for (const k in K) if (Math.random() < days * 0.5 && !this.list.some((H) => H.k === k)) { const p = this.room(k, null, 0); if (p && E.rab[E.ci(p.x, p.z)] > 0.2) { this.add(k, p.x, p.z, 0.6); E.count('born', k + ' (came in)'); } }
    // the young of the year go off in the autumn; and into country that is empty, one comes from outside
    const yr = g.env.yearN || 0;
    if (S.season === 'autumn' && this.yr !== yr) {
      const first = this.yr === undefined; this.yr = yr;
      if (!first || g.env.day > 3) for (const k in K) {
        for (const H of this.list.filter((q) => q.k === k && q.fat > 0.45)) for (let i = 0; i < K[k].kits; i++) if (this.list.filter((q) => q.k === k).length < K[k].cap && Math.random() < 0.5) { const p = this.room(k, H, 1500); if (p) { this.add(k, p.x, p.z, 0.5); E.count('born', k); } }
        for (let i = this.list.filter((q) => q.k === k).length; i < Math.ceil(K[k].n / 2); i++) { const p = this.room(k, null, 0); if (p) this.add(k, p.x, p.z, 0.6); } // (and where there are few left, strays from the next range over)
      }
    }
  }
  kill(H, D, now = this.game.absTime()) {
    const c = this.eco.die(D, H.k, H.x + 2, H.z); if (!c) return null;
    c.cached = true; H.cache = { c, id: c.id, until: now + 3 }; H.fat = Math.min(1, H.fat + 0.15);
    return c;
  }
  // its line of prints, if it has just gone by where you are and the ground will take one
  lay(H, P) {
    const g = this.game, d = hyp(H.x, H.z, P.x, P.z), now = g.time; if (g.sleeping || d > 130 || d < 22 || now < H.lay || g.inCave) return;
    const y = g.groundY(H.x, H.z); if (!g.printable(H.x, H.z, y)) return;
    H.lay = now + 70; const yaw = Math.atan2(H.tx - H.x, H.tz - H.z);
    g.tracks.trail(K[H.k].print, H.x, H.z, yaw, 26 + Math.random() * 14, g.groundY.bind(g), 0.1);
    this.prints.push({ k: H.k, x: H.x - Math.sin(yaw) * 14, z: H.z - Math.cos(yaw) * 14, yaw }); if (this.prints.length > 12) this.prints.shift();
  }

  update(dt) {
    if (!this.ensure()) return;
    if ((this.acc += dt) >= 10) { const s = this.acc; this.acc = 0; this.step(s / DAY_SECONDS); }
    if (this.game.sleeping) return;
    this.stepCat(this.cat, dt); this.stepFox(this.fox, dt); this.stepOwl(this.owl, dt); this.voices(dt);
    if ((this.t -= dt) <= 0) { this.t = 1.5; this.signs(); }
  }
  // ---- sign: what you come on
  signs() {
    const g = this.game, P = g.player.pos, E = this.eco;
    for (let i = this.prints.length - 1; i >= 0; i--) {
      const q = this.prints[i], d = hyp(q.x, q.z, P.x, P.z);
      if (d > 260) this.prints.splice(i, 1);
      else if (d < 9 && !g.inCave) { this.prints.splice(i, 1); if (!(this.said ||= {})[q.k]) { this.said[q.k] = true; g.toast(q.k === 'bobcat' ? 'Round prints, four toes and no claw marks, each set exactly in the last, a line as straight as a string. A cat.' : 'Small neat dog prints in a dead straight line. A fox, going somewhere.'); } g.learn(q.k === 'bobcat' ? 'catprints' : 'foxprints', { x: q.x, y: g.groundY(q.x, q.z) + 0.1, z: q.z }); }
    }
    let r = 0; const near = E.carcasses.filter((c) => c.cached && c.k === 'deer' && hyp(c.x, c.z, P.x, P.z) < 120).slice(0, 2);
    for (const c of near) {
      const m = this.rakes[r++]; m.position.set(c.x, groundAt(c.x, c.z), c.z); m.rotation.y = c.id * 1.7; m.visible = c.cut === 0 && c.meat > 0.2;
      if (m.visible && hyp(c.x, c.z, P.x, P.z) < 9 && !c.told) { c.told = true; g.toast('A dead deer with the leaves raked up over it from a metre all round. Something killed this, and means to come back.'); g.learn('cache', { x: c.x, y: m.position.y + 0.3, z: c.z }); const H = this.list.find((q) => q.cache?.c === c); if (H) { H.tx = c.x + 3; H.tz = c.z; } }
    }
    for (; r < 2; r++) this.rakes[r].visible = false;
  }
  voices(dt) {
    const g = this.game, env = g.env, P = g.player.pos, A = g.audio; if (g.inCave || env.weather.rain > 0.4 || env.weather.wind > 0.8) return;
    if ((this.callT -= dt) <= 0) {
      this.callT = 14 + Math.random() * 26; const night = env.dayFactor < 0.3, win = env.season === 'winter', y = env.year ?? 0;
      const pick = (k, r) => { const L = this.list.filter((H) => H.k === k && hyp(H.x, H.z, P.x, P.z) < r); return L[Math.floor(Math.random() * L.length)]; };
      // the owls court in the dead of winter, two and two; the fox a little after; the cat in the last of the snow
      if (night && Math.random() < (win ? 0.75 : 0.3)) { const O = pick('owl', 1100); if (O) { A.hoot(O, P); g.fauna.shock?.(O, 700); this.heard = 'owl'; if (win || Math.random() < 0.4) g.later(3.4, () => A.hoot({ x: O.x + 70, z: O.z + 40 }, P, true)); if (hyp(O.x, O.z, P.x, P.z) < 500) g.learn('owl'); } }
      else if (night && win && Math.random() < 0.35) { const F = pick('fox', 650); if (F) { A.foxBark(F, P, Math.random() < 0.5); this.heard = 'fox'; } }
      else if (night && (y > 3.45 || y < 0.25) && Math.random() < 0.4) { const C = pick('bobcat', 900); if (C) { A.bobcat(C, P); this.heard = 'bobcat'; if (hyp(C.x, C.z, P.x, P.z) < 500) g.learn('catscream'); } }
    }
    if ((this.mobT -= dt) <= 0) {
      this.mobT = 7 + Math.random() * 9;
      if (this.owl.state === 'perch' && env.dayFactor > 0.5) { const d = hyp(this.owl.pos.x, this.owl.pos.z, P.x, P.z); if (d < 190) { A.scold('crow', this.owl.pos, P); if (d < 110) g.learn('mobbing', { x: this.owl.pos.x, y: this.owl.pos.y, z: this.owl.pos.z }); } }
    }
  }

  // ---- in the flesh
  // one of k near enough to be here, and somewhere to put it that you are not looking at from up close
  bring(A, k, r0, r1, odds, ok = null) {
    const g = this.game, P = g.player.pos; A.wait = (A.wait || 0) - 1; if (A.wait > 0 || g.inCave || Math.random() > odds) return false;
    let H = null, bd = 120; for (const q of this.list) if (q.k === k) { const d = hyp(q.x, q.z, P.x, P.z); if (d < bd) { bd = d; H = q; } } if (!H) return false;
    for (let t = 0; t < 10; t++) { const a = Math.atan2(H.x - P.x, H.z - P.z) + (Math.random() - 0.5) * (0.6 + t * 0.3), d = r0 + Math.random() * (r1 - r0), x = P.x + Math.sin(a) * d, z = P.z + Math.cos(a) * d; if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 30 || waterAt(x, z) || (ok && !ok(x, z))) continue;
      A.H = H; H.live = true; A.pos.set(x, g.groundY(x, z), z); A.yaw = Math.random() * TAU; A.m.visible = true; A.t = 0; A.speed = 0; A.lk = 0; return true; }
    return false;
  }
  off(A, wait = 20) { this.drop(A); A.threat = null; A.act = 0; A.strike = false; if (A.H) { A.H.x = A.pos.x; A.H.z = A.pos.z; A.H.live = false; A.H = null; } A.state = 'off'; A.m.visible = false; A.wait = wait; }
  go(A, yaw, spd, dt, turn = 3) {
    const g = this.game; A.speed += clamp(spd - A.speed, -14 * dt, 9 * dt); A.yaw = lerpAngle(A.yaw, yaw, Math.min(1, dt * turn));
    let x = A.pos.x + Math.sin(A.yaw) * A.speed * dt, z = A.pos.z + Math.cos(A.yaw) * A.speed * dt;
    if (A.speed > 0.05 && waterAt(x + Math.sin(A.yaw) * 1.2, z + Math.cos(A.yaw) * 1.2)) { A.yaw += dt * 5 * (A.seed > 5 ? 1 : -1); x = A.pos.x; z = A.pos.z; }
    A.pos.x = x; A.pos.z = z; A.pos.y = g.groundY(x, z);
    if (A.H) { A.gone = (A.gone || 0) + A.speed * dt; const st = K[A.H.k].print === 4 ? 0.42 : A.speed > 4 ? 1.1 : 0.36; if (A.gone > st) { A.gone = 0; A.sd = -(A.sd || 1); if (g.printable(x, z, A.pos.y)) g.tracks.add(K[A.H.k].print, x + Math.cos(A.yaw) * 0.02 * A.sd, A.pos.y, z - Math.sin(A.yaw) * 0.02 * A.sd, A.yaw, A.sd); } }
  }
  // has it got wind of you? (your noise, your scent on the wind, a fire, how low you keep)
  aware(A, r) { const g = this.game, P = g.player; return hyp(A.pos.x, A.pos.z, P.pos.x, P.pos.z) < r * (P.crouch ? 0.5 : 1) * (P.noise > 0.3 ? 1.5 : 1) * g.fauna.scentFactor(P.pos, A.pos); }
  pose(A, dt) { this.game.fauna.animCoyote(A, dt); }

  // ---- what they hunt, and what hunts them, when you are there to see it
  // something it could take, within r of it: the nearest rabbit out in the open, a squirrel on the ground, a turkey with
  // its head down, a fawn
  quarry(A, k, r) {
    const F = this.game.fauna; let b = null, bd = r; const D = (o, w = 1) => { const d = hyp(o.pos.x, o.pos.z, A.pos.x, A.pos.z) * w; if (d < bd) { bd = d; b = o; } };
    for (const c of F.critters) if (!c.chased && (c.state === 'idle' || c.state === 'hop') && (c.kind === 'rabbit' || k === 'bobcat')) D(c, c.kind === 'rabbit' ? 1 : 1.3);
    if (k === 'bobcat') { for (const T of F.turkeys) if (T.state === 'feed') D(T, 1.2); if (F.lying) for (const d of F.deer) if (d.m.userData.kind === 'fawn' && (d.state === 'graze' || d.state === 'hide')) D(d, 1.4); }
    else if (k === 'fox') for (const T of F.turkeys) if (T.kind === 'poult' && T.state === 'feed') D(T, 1.2);
    return b;
  }
  // it has it: off the ground, off the map, and into the cat
  take(A, q) {
    const g = this.game, F = g.fauna, P = g.player.pos, d = hyp(A.pos.x, A.pos.z, P.x, P.z), H = A.H; A.prey = null; let what = 'rabbit';
    if (q.kind === 'rabbit' || q.kind === 'squirrel') { what = q.kind; q.chased = null; q.state = 'off'; q.m.visible = false; g.eco.took?.(q.kind, q.pos.x, q.pos.z); g.audio?.chitter?.(q.kind); }
    else if (F.turkeys.includes(q)) { what = 'turkey'; F.loseTurkey(q); g.audio?.flush?.(q.pos, P); }
    else { what = 'fawn'; const c = F.killDeer(q, H?.k || 'bobcat'); if (H && c) { c.cached = true; H.cache = { c, id: c.id, until: g.absTime() + 3 }; } }
    if (H) H.fat = Math.min(1, H.fat + (what === 'squirrel' ? 0.05 : 0.1));
    const k = A === this.owl ? 'owl' : A === this.fox ? 'fox' : 'bobcat';
    if (d < 85 && this.seen(A, 85)) { g.learn('hunting', { x: A.pos.x, y: A.pos.y + 0.4, z: A.pos.z }); if (!(this.took ||= {})[k]) { this.took[k] = true; g.toast(k === 'owl' ? 'Something wide and silent drops out of the dark on to the grass, and goes up again with a rabbit.' : k === 'fox' ? `The fox closes the last few metres flat out, and stands up out of it with a ${what} across its jaws.` : `One bound, two, and the cat has it: a ${what}. It looks round once before it lowers its head.`); } }
    return what;
  }
  // give it up
  drop(A) { if (A.prey) { if (A.prey.chased === A) A.prey.chased = null; A.prey = null; } A.crouch = 0; }
  // seen off: by a doe, by a pack, by a fire
  rout(A, p) { if (A.state === 'off' || A.state === 'up' || (A.state === 'run' && A.t < 1)) return; this.drop(A); A.state = 'run'; A.t = 0; A.act = 0; A.goal = Math.atan2(A.pos.x - p.x, A.pos.z - p.z) + (Math.random() - 0.5) * 0.5; }
  // what a fox gives the road to, what a cat will not wait for: → it has gone (up a tree, if it is a cat and there is one)
  yields(A, k) {
    const g = this.game, F = g.fauna, M = F.menace(A.pos, k, A), fa = F.fireAway(A.pos);
    if (fa !== null && A.state !== 'up') { if (A.state !== 'run') { this.drop(A); A.state = 'run'; A.t = 0; } A.goal = fa; A.threat = null; return true; }
    if (!M || A.state === 'up' || M.d > M.bolt) return false;
    if (A.state !== 'run' && A.state !== 'totree') {
      this.drop(A); A.act = 0; A.state = 'run'; A.t = 0; A.threat = M.A;
      if (k === 'bobcat' && M.k === 'coyote') { let b = null, bd = 28; g.colliders.query(A.pos.x, A.pos.z, 28, (c) => { if (c.kind !== 2) return; const d = hyp(c.x, c.z, A.pos.x, A.pos.z); if (d < bd && d > 0.5 && hyp(c.x, c.z, M.pos.x, M.pos.z) > d) { bd = d; b = c; } }); if (b) { A.state = 'totree'; A.tree = { x: b.x, z: b.z, r: (b.r || 0.5) * 0.35 + 0.18 }; } }
    }
    if (A.state === 'run') A.goal = Math.atan2(A.pos.x - M.pos.x, A.pos.z - M.pos.z) + Math.sin(A.t * 2) * 0.3;
    return true;
  }

  stepCat(A, dt) {
    const g = this.game, P = g.player.pos; A.t += dt;
    if (A.state === 'off') { if ((A.ck = (A.ck || 0) - dt) > 0) return; A.ck = 2; if (this.out('bobcat') && this.bring(A, 'bobcat', 34, 70, 0.25, (x, z) => forestDensity(x, z) > 0.3)) { A.state = Math.random() < 0.6 ? 'watch' : 'walk'; A.goal = Math.random() * TAU; } return; }
    const d = hyp(A.pos.x, A.pos.z, P.x, P.z), to = Math.atan2(P.x - A.pos.x, P.z - A.pos.z);
    if (d > 130) return this.off(A, 30);
    this.yields(A, 'bobcat'); A.act = 0;
    if ((A.state === 'walk' || A.state === 'watch') && (A.lookT = (A.lookT ?? 2) - dt) < 0) { A.lookT = 1.5; if ((A.H?.fat ?? 0.5) < 0.96 && Math.random() < 0.6) { const q = this.quarry(A, 'bobcat', 30); if (q) { A.prey = q; A.state = 'stalk'; A.t = 0; } } }
    if (A.state === 'walk') { this.go(A, A.goal + Math.sin(A.t * 0.4) * 0.4, 0.9, dt, 2); if (A.t > 14) { A.t = 0; A.state = 'watch'; } }
    else if (A.state === 'watch') { this.go(A, to, 0, dt, 1.2); if (A.t > 22) { A.t = 0; A.state = 'walk'; A.goal = to + Math.PI * (0.6 + Math.random() * 0.8); } }
    else if (A.state === 'stalk') {
      // flat to the ground, a few steps, stop, a few steps; still as a stone when the other's head comes up; then all of it at once
      const q = A.prey, qd = q ? hyp(q.pos.x, q.pos.z, A.pos.x, A.pos.z) : 0, up = q && (q.state === 'alert' || (q.kind && q.sitT > 0.5)); A.crouch = 1;
      if (!q || q.state === 'off' || q.state === 'run' || q.state === 'flee' || q.state === 'climb' || q.state === 'fly' || qd > 40 || A.t > 70) { this.drop(A); A.state = 'watch'; A.t = 0; A.lookT = 6; }
      else { this.go(A, Math.atan2(q.pos.x - A.pos.x, q.pos.z - A.pos.z), up || Math.sin(A.t * 1.7) < -0.55 ? 0 : qd > 14 ? 1.1 : 0.6, dt, 3); if (qd < 5.2) { A.crouch = 0; A.state = 'rush'; A.t = 0; if (q.kind) q.chased = A; } }
    } else if (A.state === 'rush') {
      const q = A.prey, qd = q ? hyp(q.pos.x, q.pos.z, A.pos.x, A.pos.z) : 99; A.speed = Math.max(A.speed, 7);
      if (!q || q.state === 'off' || q.state === 'climb' || A.t > 2.4 || (q.alt || 0) > 1.2) { this.drop(A); A.state = 'watch'; A.t = 0; A.lookT = 8; }
      else { this.go(A, Math.atan2(q.pos.x - A.pos.x, q.pos.z - A.pos.z), 11.5, dt, 9); if (qd < 1.2) { if (Math.random() < 0.4) { this.take(A, q); A.state = 'eat'; A.t = 0; } else { this.drop(A); A.state = 'watch'; A.t = 0; A.lookT = 12; } }   // (one pounce; it does not run after what it misses)
        }
    } else if (A.state === 'eat') { this.go(A, A.yaw, 0, dt); A.act = Math.sin(A.t * 0.9) > -0.7 ? 1 : 0; if (A.t > 16) { A.state = 'walk'; A.t = 0; A.goal = to + Math.PI; } }
    else if (A.state === 'totree') { const T = A.tree, td = hyp(T.x, T.z, A.pos.x, A.pos.z); this.go(A, Math.atan2(T.x - A.pos.x, T.z - A.pos.z), 10.5, dt, 8); if (td < T.r + 0.6) { A.state = 'up'; A.t = 0; A.up = 0; } else if (A.t > 6) { A.state = 'run'; A.t = 0; } }
    else if (A.state === 'up') {
      // up the trunk with the pack under it, till they have lost interest
      const T = A.tree, a = Math.atan2(T.x - P.x, T.z - P.z), M = g.fauna.menace({ x: T.x, z: T.z }, 'bobcat', A); if (M || (d < 20 && A.t > 8)) A.t = Math.min(A.t, 8); A.up = clamp(A.up + dt * (A.t > 22 ? -2 : 3.2), 0, 4.6); A.speed = 0;
      A.pos.set(T.x + Math.sin(a) * T.r, g.groundY(T.x, T.z), T.z + Math.cos(a) * T.r); this.pose(A, dt); A.m.position.set(A.pos.x, A.pos.y + A.up, A.pos.z); A.m.rotation.set(-1.35, a + Math.PI, 0, 'YXZ');
      if (A.t > 22 && A.up <= 0) { A.state = 'walk'; A.t = 0; A.goal = a; A.m.rotation.x = 0; } return;
    }
    else { A.crouch = 0; this.go(A, A.goal, A.t < 5 ? 9.5 : 5, dt, 4); if (A.t > 3 && d > 60) return this.off(A, 60); if (A.t > 7 && A.threat) { A.threat = null; A.state = 'walk'; A.t = 0; } }
    if (A.state !== 'run' && A.state !== 'totree' && this.aware(A, A.state === 'stalk' || A.state === 'eat' ? 24 : 32)) { // it looks at you for as long as it takes to be sure, and is not there
      if (A.state !== 'watch' && A.state !== 'rush') { this.drop(A); A.state = 'watch'; A.t = 0; } A.sure = (A.sure || 0) + dt;
      if (A.sure > 0.9 || d < 12) { this.drop(A); A.state = 'run'; A.t = 0; A.sure = 0; A.threat = null; A.goal = to + Math.PI + (Math.random() - 0.5) * 0.9; if (this.seen(A, 45)) { g.learn('bobcat'); g.tell?.('a bobcat looked at you, and was gone.', 'bobcat'); } }
    }
    // (sitting to watch: haunches down)
    A.sit = lerp(A.sit || 0, A.state === 'watch' && A.speed < 0.1 ? 1 : 0, Math.min(1, dt * 3)); this.pose(A, dt);
    if (A.sit > 0.02) { const b = A.m.userData.body; b.rotation.x -= A.sit * 0.45; b.position.y -= A.sit * 0.1; A.m.userData.legs.forEach((J, i) => { if (i > 1) { J[0].rotation.x -= A.sit * 0.75; J[1].rotation.x += A.sit * 1.1; } else J[0].rotation.x += A.sit * 0.45; }); }
  }
  stepFox(A, dt) {
    const g = this.game, P = g.player.pos; A.t += dt;
    if (A.state === 'off') { if ((A.ck = (A.ck || 0) - dt) > 0) return; A.ck = 2; if (this.out('fox') && this.bring(A, 'fox', 40, 80, 0.4)) { A.state = 'trot'; A.goal = Math.random() * TAU; } return; }
    const d = hyp(A.pos.x, A.pos.z, P.x, P.z), to = Math.atan2(P.x - A.pos.x, P.z - A.pos.z); let arc = 0, tip = 0; A.act = 0;
    if (d > 140) return this.off(A, 20);
    this.yields(A, 'fox');
    if ((A.state === 'trot' || A.state === 'listen') && (A.lookT = (A.lookT ?? 2) - dt) < 0) {
      A.lookT = 1.5; const q = Math.random() < 0.5 ? this.quarry(A, 'fox', 20) : null;
      if (q) { A.prey = q; if (q.kind === 'rabbit') q.chased = A; A.state = 'chase'; A.t = 0; }
      else { const C = this.eco.carrion(A.pos.x, A.pos.z, 90); if (C && !C.cached && hyp(C.x, C.z, P.x, P.z) > 26 && !(g.fauna.wild || []).some((w) => w.A !== A && hyp(w.A.pos.x, w.A.pos.z, C.x, C.z) < 40)) { A.state = 'scrounge'; A.t = 0; A.c = C; } }   // (what the pack has left, when the pack has left it)
    }
    if (A.state === 'chase') {
      const q = A.prey, qd = q ? hyp(q.pos.x, q.pos.z, A.pos.x, A.pos.z) : 99;
      if (!q || q.state === 'off' || q.state === 'climb' || A.t > 7 || qd > 34 || (q.alt || 0) > 1) { this.drop(A); A.state = 'trot'; A.t = 0; A.goal = A.yaw; A.lookT = 9; }
      else { this.go(A, Math.atan2(q.pos.x - A.pos.x, q.pos.z - A.pos.z), qd < 2.5 ? 9.2 : 10.6, dt, 8); A.snap = (A.snap || 0) - dt; if (qd < 1.6 && A.snap < 0) { A.snap = 1.3; if (Math.random() < 0.15) { this.take(A, q); A.state = 'eat'; A.t = 0; } }   // (a snap at it every second or so, and the rabbit jinks)
        }
    } else if (A.state === 'scrounge') {
      const C = A.c, cd = hyp(C.x, C.z, A.pos.x, A.pos.z); if (C.gone || C.meat < 0.2 || A.t > 60) { A.state = 'trot'; A.t = 0; A.lookT = 12; }
      else if (cd > 1) this.go(A, Math.atan2(C.x - A.pos.x, C.z - A.pos.z), cd > 6 ? 2.6 : 1, dt, 4); else { this.go(A, Math.atan2(C.x - A.pos.x, C.z - A.pos.z), 0, dt); A.act = Math.sin(A.t * 1.6) > -0.2 ? 1 : 0; C.meat = Math.max(0, C.meat - dt * 0.004); if (A.H) A.H.fat = Math.min(1, A.H.fat + dt * 0.0015); }
    } else if (A.state === 'eat') { this.go(A, A.yaw, 0, dt); A.act = Math.sin(A.t * 1.4) > -0.6 ? 1 : 0; if (A.t > 10) { A.state = 'trot'; A.t = 0; A.goal = to + Math.PI; } }
    else if (A.state === 'trot') { this.go(A, A.goal + Math.sin(A.t * 0.7) * 0.3, 2.3, dt); if (A.t > 5 + A.seed * 0.5) { A.t = 0; if (forestDensity(A.pos.x, A.pos.z) < 0.45 && Math.random() < 0.75) A.state = 'listen'; else A.goal += (Math.random() - 0.5) * 1.6; } }
    else if (A.state === 'listen') { this.go(A, A.goal, 0, dt); if (A.t > 2.6) { A.t = 0; A.state = 'pounce'; if (this.seen(A, 80)) g.learn('fox', { x: A.pos.x, y: A.pos.y + 0.5, z: A.pos.z }); } }
    else if (A.state === 'pounce') { // up off all four feet, over, and down on the mouse with the forepaws
      const p = clamp(A.t / 0.75, 0, 1); this.go(A, A.goal, p < 1 ? 2.6 : 0, dt, 0); arc = Math.sin(p * Math.PI) * 0.95; tip = p < 1 ? lerp(-0.7, 1.0, p) : 0; if (A.t > 0.75) A.act = 1; if (A.t > 3) { A.t = 0; A.state = Math.random() < 0.5 ? 'listen' : 'trot'; A.goal += (Math.random() - 0.5) * 2; } }
    else if (A.state === 'look') { this.go(A, A.yaw, 0, dt); if (A.t > 1.4) { A.state = 'run'; A.t = 1; } }
    else { this.go(A, A.goal, A.threat ? 11.8 : 8.5, dt, 4); if (A.threat && A.t > 6) { A.threat = null; A.state = 'trot'; A.t = 0; } if (!A.threat && A.t > 1 && A.t < 1.1 && d > 38 && Math.random() < 0.3) { A.state = 'look'; A.t = 0; } if (A.t > 4 && d > 70) return this.off(A, 40); }
    if (A.state !== 'run' && A.state !== 'look' && this.aware(A, 38)) { this.drop(A); A.state = 'run'; A.t = 0; A.threat = null; A.goal = to + Math.PI + (Math.random() - 0.5) * 0.8; if (this.seen(A, 60)) g.learn('fox'); }
    this.pose(A, dt); if (arc) A.m.position.y += arc; A.m.rotation.x = tip;
  }
  // were you looking its way when it went?
  seen(A, r) { const g = this.game, P = g.player, d = hyp(A.pos.x, A.pos.z, P.pos.x, P.pos.z); if (d > r || (g.env.dayFactor < 0.12 && !P.lightLevel && (g.env.moonLight || 0) < 0.3)) return false; const f = (-Math.sin(P.yaw) * (A.pos.x - P.pos.x) - Math.cos(P.yaw) * (A.pos.z - P.pos.z)) / (d || 1); return f > 0.72; }

  // ---- the owl: a shape up against a trunk; and if you come under it, a bigger shape going away between the trees without a sound
  tree(x, z, r0, r1) {
    const g = this.game, c = g.chunks.chunks.get(g.chunks.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK))), I = c?.data?.inst; if (!I) return null; let b = null, bs = 0;
    for (const t of TREES) { const it = I[t]; if (!it) continue; const ever = /hemlock|pine|spruce/.test(t); for (let i = 0; i < it.m.length / 16; i += 1) { const o = i * 16; if (it.m[o + 15] === 0) continue; const tx = it.m[o + 12], tz = it.m[o + 14], d = hyp(tx, tz, x, z), sc = Math.hypot(it.m[o], it.m[o + 2]); if (d < r0 || d > r1 || sc < 0.75) continue; const s = Math.random() + (ever ? 0.7 : 0) + sc * 0.3; if (s > bs) { bs = s; b = { x: tx, z: tz, sc }; } } }
    return b;
  }
  stepOwl(A, dt) {
    const g = this.game, P = g.player.pos; A.t += dt; const u = A.m.userData;
    if (A.state === 'off') {
      if ((A.ck = (A.ck || 0) - dt) > 0) return; A.ck = 3; if (!this.bring(A, 'owl', 28, 75, 0.35)) return;
      const T = this.tree(A.pos.x, A.pos.z, 0, 45); if (!T || hyp(T.x, T.z, P.x, P.z) < 16) return this.off(A, 2); this.sit(A, T); A.state = 'perch'; return;
    }
    const d = hyp(A.pos.x, A.pos.z, P.x, P.z);
    if (d > 170) return this.off(A, 15);
    if (A.state === 'perch') {
      const hd = lerpAngle(0, Math.atan2(P.x - A.pos.x, P.z - A.pos.z) - A.yaw, 1); u.head.rotation.y = lerp(u.head.rotation.y, clamp(hd, -2.4, 2.4), Math.min(1, dt * 1.5)); // (it turns its head and nothing else)
      u.wings.forEach((w, i) => { w.rotation.set(0.1, (i ? -1 : 1) * 1.4, 0); w.scale.set(0.42, 1.15, 1); }); A.m.rotation.set(0, A.yaw, 0); A.m.position.copy(A.pos);
      // after dark: a rabbit out on the grass below, and it lets go of the limb and comes down on it without a sound
      if (g.env.dayFactor < 0.25 && A.t > 6 && (A.lookT = (A.lookT ?? 3) - dt) < 0) { A.lookT = 3; const q = Math.random() < 0.5 ? this.quarry(A, 'owl', 42) : null; if (q) { A.prey = q; A.from.copy(A.pos); A.to.copy(q.pos); A.T = Math.max(1.2, A.from.distanceTo(A.to) / 12); A.t = 0; A.state = 'fly'; A.strike = true; return; } }
      if (this.aware(A, 17) || (g.env.dayFactor < 0.3 && A.t > 50)) {
        const a = Math.atan2(A.pos.x - P.x, A.pos.z - P.z), T = this.tree(A.pos.x + Math.sin(a) * 45, A.pos.z + Math.cos(a) * 45, 0, 40);
        A.from.copy(A.pos); A.t = 0; if (this.seen(A, 60)) { g.learn('owl', null); if (!this.flew) { this.flew = true; g.toast('Something big lets go of the tree and goes off through the timber on wide wings. It makes no sound at all.'); } }
        if (T) { const q = this.perchAt(T); A.to.set(q.x, q.y, q.z); A.nyaw = q.yaw; A.land = true; } else { A.to.set(A.pos.x + Math.sin(a) * 90, A.pos.y + 6, A.pos.z + Math.cos(a) * 90); A.land = false; }
        A.T = A.from.distanceTo(A.to) / 8; A.state = 'fly';
      }
    } else {
      if (A.strike && A.prey && A.prey.state !== 'off') A.to.copy(A.prey.pos);
      const p = clamp(A.t / A.T, 0, 1), dip = A.strike ? 0 : Math.sin(p * Math.PI) * Math.min(3, A.from.y - groundAt(A.from.x, A.from.z) - 2);
      A.pos.lerpVectors(A.from, A.to, p); A.pos.y -= dip; A.pos.y = Math.max(A.pos.y, groundAt(A.pos.x, A.pos.z) + (A.strike ? 0.25 : 1.6));
      const yaw = Math.atan2(A.to.x - A.from.x, A.to.z - A.from.z), beat = Math.sin(A.t * 13) * (Math.sin(A.t * 1.7) > -0.2 ? 0.5 : 0.08); A.m.position.copy(A.pos); A.m.rotation.set(1.15, yaw, 0, 'YXZ'); u.head.rotation.y = 0;
      u.wings.forEach((w, i) => { w.rotation.set(0, 0, (i ? -1 : 1) * beat); w.scale.set(1, 1, 1); });
      if (p >= 1 && A.strike) {
        const q = A.prey; A.strike = false; if (q && q.state !== 'off' && Math.random() < 0.5) this.take(A, q); this.drop(A);
        const T = this.tree(A.pos.x, A.pos.z, 8, 45); A.from.copy(A.pos); if (T) { const w = this.perchAt(T); A.to.set(w.x, w.y, w.z); A.nyaw = w.yaw; A.land = true; } else { A.to.set(A.pos.x + 70, A.pos.y + 14, A.pos.z + 40); A.land = false; } A.T = Math.max(1.5, A.from.distanceTo(A.to) / 8); A.t = 0; return;
      }
      if (p >= 1) { if (!A.land) return this.off(A, 40); A.state = 'perch'; A.t = 0; A.yaw = A.nyaw; }
    }
  }
  perchAt(T) { const a = Math.random() * TAU, r = 0.42 * T.sc; return { x: T.x + Math.sin(a) * r, y: groundAt(T.x, T.z) + 5.2 + 1.8 * T.sc, z: T.z + Math.cos(a) * r, yaw: a }; }
  sit(A, T) { const q = this.perchAt(T); A.pos.set(q.x, q.y, q.z); A.yaw = q.yaw; A.m.rotation.set(0, q.yaw, 0); A.m.position.copy(A.pos); }

  // a stone thrown, a shot: which it hit, or passed near
  spook(x, z, r = 25) { for (const A of [this.cat, this.fox]) if (A.state !== 'off' && A.state !== 'run' && A.state !== 'up' && hyp(A.pos.x, A.pos.z, x, z) < r) { this.drop(A); A.threat = null; A.state = 'run'; A.t = 0; A.goal = Math.atan2(A.pos.x - x, A.pos.z - z); } }
  census() { const o = {}; for (const k in K) { const L = this.list.filter((H) => H.k === k); o[k] = `${L.length} (${(L.reduce((a, H) => a + H.fat, 0) / (L.length || 1)).toFixed(2)})`; } return o; }
  toJSON() { if (!this.ready) return this.saved; return { l: this.list.map((H) => [H.k, Math.round(H.x), Math.round(H.z), Math.round(H.hx), Math.round(H.hz), +H.fat.toFixed(2), H.cache ? H.cache.id : 0, H.cache ? +H.cache.until.toFixed(2) : 0]), yr: this.yr, cached: this.eco.carcasses.filter((c) => c.cached).map((c) => [Math.round(c.x), Math.round(c.z)]) }; }
  fromJSON(d) { if (!d) return; if (this.ready) this.restore(d); else this.saved = d; }
  restore(d) {
    for (const A of [this.cat, this.fox, this.owl]) if (A.state !== 'off') this.off(A);
    this.list = []; this.yr = d.yr; for (const [x, z] of d.cached || []) { const c = this.eco.carcasses.find((q) => hyp(q.x, q.z, x, z) < 2); if (c) c.cached = c.told = true; }
    for (const [k, x, z, hx, hz, fat, id, until] of d.l) { const H = this.add(k, x, z, fat); H.hx = hx; H.hz = hz; if (id) { const c = this.eco.carcasses.filter((q) => q.cached).sort((a, b) => hyp(a.x, a.z, x, z) - hyp(b.x, b.z, x, z))[0]; if (c) H.cache = { c, id: c.id, until }; } }
  }
}

// a great horned owl, half a metre tall: barred grey-brown, white at the throat, two horns of feather, yellow eyes
export function owlModel() {
  const BR = [0.36, 0.29, 0.22], DK = [0.22, 0.18, 0.14], PL = [0.62, 0.54, 0.43], root = new THREE.Group(), mat = MATS.build;
  const ball = (c, x, y, z, sx, sy, sz, seed) => { const g = new THREE.SphereGeometry(1, 9, 7); jitter(g, 0.06, seed); return prep(g, c, M(x, y, z, 0, 0, 0, sx, sy, sz), 0.22); };
  const body = new THREE.Mesh(mergeGeometries([ball(BR, 0, 0.2, 0, 0.125, 0.22, 0.115, 1), ball(PL, 0, 0.19, 0.03, 0.1, 0.17, 0.1, 2), prep(new THREE.BoxGeometry(0.12, 0.2, 0.02), DK, M(0, -0.06, -0.06, 0.25), 0.2)]), mat);
  const head = new THREE.Mesh(mergeGeometries([ball(BR, 0, 0.06, 0, 0.105, 0.09, 0.095, 3), ball(PL, 0, 0.045, 0.035, 0.085, 0.065, 0.07, 4), ball([0.85, 0.82, 0.75], 0, -0.02, 0.06, 0.05, 0.025, 0.04, 5),
    ...[-1, 1].flatMap((s) => [prep(new THREE.ConeGeometry(0.022, 0.09, 4), DK, M(s * 0.065, 0.16, 0.01, 0, 0, -s * 0.3), 0.1), prep(new THREE.SphereGeometry(0.02, 6, 5), [0.95, 0.72, 0.1], M(s * 0.038, 0.06, 0.098), 0), prep(new THREE.SphereGeometry(0.011, 5, 4), [0.02, 0.02, 0.02], M(s * 0.038, 0.06, 0.112), 0)]), prep(new THREE.ConeGeometry(0.012, 0.04, 4), DK, M(0, 0.03, 0.115, 2.6), 0)]), mat);
  head.position.y = 0.42;
  const wing = (s) => { const P = []; for (let i = 0; i < 9; i++) { const f = i / 8, L = 0.3 - Math.abs(f - 0.45) * 0.14; P.push(prep(new THREE.BoxGeometry(0.075, L, 0.012), i % 2 ? BR : DK, M(s * (0.05 + f * 0.56), -L * 0.32 + 0.05, 0, 0, 0, s * f * 0.35), 0.2)); } P.push(prep(new THREE.BoxGeometry(0.5, 0.09, 0.03), BR, M(s * 0.3, 0.09, 0), 0.2)); const m = new THREE.Mesh(mergeGeometries(P), mat); m.position.set(s * 0.09, 0.28, -0.02); return m; };
  const wings = [wing(1), wing(-1)]; root.add(body, head, ...wings); root.userData = { head, wings, body };
  root.traverse((c) => { if (c.isMesh) c.castShadow = true; });
  return root;
}
