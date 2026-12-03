import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { resolveCircle } from '../util/spatial.js';
import { forestDensity, nearestWaterDist, HALF, W, trailDist, openAt, cellIndex, stainAt } from '../world/worldgen.js';
import { clamp, lerp } from '../util/noise.js';
import { MASK_LAYER } from '../render/post.js';
// (on the mask layer: the ink pass outlines animals harder and hatches them less - post.js)
const marked = (o) => { o.traverse((c) => { if (c.isMesh && !c.userData.noMask) c.layers.enable(MASK_LAYER); }); return o; };
import { makeDeer, makeBear, makeTurkey, makeSquirrel, makeRabbit, GAITS, gait, stride, pose, tube, blob, mix, hash3 } from './creatures.js';

const mat = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

// ------------------------------------------------------------------ meshes (the four-footed ones: creatures.js)
const TAU = Math.PI * 2;
const _st = { sw: 0, lift: 0, p: 0 }, _v = new THREE.Vector3();

// birds: one instanced mesh, wings beating in the vertex shader. A body with a head and a fanned tail,
// wings in two panels (the hand lags the arm through the beat) with fingered tips. Per bird: aKind
// (0 crow, 1 turkey vulture: soaring, wings held up in a shallow V; 2 small songbird: fast wingbeats)
// and aFold (1: on the ground, wings folded along the back).
function makeBirdMesh(n) {
  const D = [0.11, 0.1, 0.1], L = [0.3, 0.28, 0.27];
  const parts = [tube([
    { x: 0, y: 0.0, z: -0.13, w: 0.022, t: 0.02, b: 0.02 },
    { x: 0, y: 0.0, z: -0.04, w: 0.05, t: 0.045, b: 0.055 },
    { x: 0, y: 0.005, z: 0.07, w: 0.045, t: 0.045, b: 0.05 },
    { x: 0, y: 0.02, z: 0.15, w: 0.03, t: 0.033, b: 0.03 },
    { x: 0, y: 0.02, z: 0.2, w: 0.022, t: 0.024, b: 0.022 },
    { x: 0, y: 0.012, z: 0.27, w: 0.004, t: 0.004, b: 0.004 },
  ], () => D, { n: 6, capA: 0, capB: 0, vary: 0.05 })];
  const flat = (pts, cols) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); return g; };
  const tris = [], cols = [];
  const T = (a, b, c, k) => { tris.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) cols.push(...k); };
  // tail fan
  T([-0.02, 0, -0.1], [0.02, 0, -0.1], [-0.07, 0, -0.3], D); T([0.02, 0, -0.1], [0.07, 0, -0.3], [-0.07, 0, -0.3], D);
  for (const s of [-1, 1]) {
    const X = (p) => [p[0] * s, p[1], p[2]];
    const r0 = X([0.03, 0.01, 0.07]), r1 = X([0.03, 0, -0.08]), e0 = X([0.29, 0.01, 0.06]), e1 = X([0.29, 0, -0.12]), w0 = X([0.48, 0, 0.0]), tip = X([0.62, 0, -0.07]), f1 = X([0.56, 0, -0.14]), f2 = X([0.46, 0, -0.16]);
    T(r0, e0, r1, D); T(e0, e1, r1, L);          // arm: dark coverts, paler flight feathers behind
    T(e0, w0, e1, D); T(w0, tip, f1, L); T(w0, f1, e1, L); T(e1, f1, f2, L); // hand, the primaries splayed
  }
  parts.push(flat(tris, cols));
  const g = mergeGeoms(parts);
  g.computeVertexNormals();
  const kind = new THREE.InstancedBufferAttribute(new Float32Array(n), 1), fold = new THREE.InstancedBufferAttribute(new Float32Array(n), 1);
  g.setAttribute('aKind', kind); g.setAttribute('aFold', fold);
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const flap = { value: 0 };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = flap;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;\nattribute float aKind;\nattribute float aFold;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
        float ax = abs(position.x), wing = step(0.035, ax);
        // crows row along, gliding now and then; vultures hardly beat at all; small birds whir and dip
        float rate = aKind > 1.5 ? 15.0 + mod(ph, 3.0) : aKind > 0.5 ? 3.2 : 5.5 + mod(ph, 1.5);
        float glide = aKind > 0.5 && aKind < 1.5 ? 0.97 - 0.97 * step(0.93, sin(uT * 0.21 + ph)) : step(0.4, sin(uT * (aKind > 1.5 ? 1.6 : 0.6) + ph));
        float beat = (1.0 - glide * 0.92) * (1.0 - aFold);
        float arm = sin(uT * rate + ph), hand = sin(uT * rate + ph - 0.7);
        transformed.y += wing * (arm * min(ax, 0.29) * 0.95 + hand * max(ax - 0.29, 0.0) * 1.25) * beat;
        transformed.y += wing * (aKind > 0.5 && aKind < 1.5 ? ax * 0.28 : glide * ax * 0.06) * (1.0 - aFold);
        // folded: the wings drawn in along the back
        transformed.x *= mix(1.0, 0.16, aFold * wing);
        transformed.z -= aFold * wing * ax * 0.35;
        transformed.y += aFold * wing * 0.03;`);
  };
  const mesh = new THREE.InstancedMesh(g, m, n);
  mesh.frustumCulled = false;
  mesh.userData.flap = flap; mesh.userData.kind = kind; mesh.userData.fold = fold;
  return mesh;
}
const mergeGeoms = (parts) => { const out = new THREE.BufferGeometry(); const P = [], C = []; for (const g of parts) { P.push(...g.attributes.position.array); C.push(...g.attributes.color.array); } out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return out; };

// brook trout: dark olive back marbled pale, red-orange belly, the lower fins edged white
function troutGeometry() {
  const OL = [0.2, 0.22, 0.13], PALE = [0.55, 0.52, 0.36], BELLY = [0.72, 0.36, 0.16];
  const body = tube([
    { x: 0, y: 0, z: -0.12, w: 0.008, t: 0.012, b: 0.012 },
    { x: 0, y: 0, z: -0.07, w: 0.018, t: 0.026, b: 0.026 },
    { x: 0, y: 0.002, z: 0.0, w: 0.026, t: 0.036, b: 0.034 },
    { x: 0, y: 0.002, z: 0.07, w: 0.024, t: 0.032, b: 0.03 },
    { x: 0, y: 0, z: 0.11, w: 0.014, t: 0.018, b: 0.018 },
    { x: 0, y: -0.002, z: 0.13, w: 0.004, t: 0.006, b: 0.005 },
  ], (u, a, sx, c) => (Math.abs(a) > 2.1 ? BELLY : Math.abs(a) < 1.4 && hash3(c[0] * 60, c[1] * 60, c[2] * 60, 9) > 0.62 ? PALE : OL), { n: 8, capA: 0, capB: 0, vary: 0.08 });
  const P = [], C = [];
  const T = (a, b, c, k) => { P.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) C.push(...k); };
  T([0, 0, -0.11], [0, 0.04, -0.17], [0, -0.04, -0.17], OL);                       // tail
  T([0, 0.03, 0.02], [0, 0.065, -0.02], [0, 0.03, -0.04], OL);                      // dorsal
  for (const s of [-1, 1]) T([s * 0.02, -0.025, 0.06], [s * 0.05, -0.04, 0.03], [s * 0.02, -0.03, 0.03], [0.85, 0.8, 0.7]); // pectorals
  const f = new THREE.BufferGeometry(); f.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); f.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  const g = mergeGeoms([body, f]); g.computeVertexNormals(); g.scale(1.6, 1.6, 1.6);
  return g;
}

// ------------------------------------------------------------------ getting about
// Animals pick a heading by probing the ground ahead: no running off ledges, no wading into deep
// water, around trunks and boulders, and — given the choice — along the trails their kind made.
function steer(g, a, want, speed, opt = {}) {
  const p = a.pos, L = Math.max(2.2, Math.min(7, speed * 0.7));
  let best = want, bs = -1e9;
  for (const off of [0, 0.35, -0.35, 0.75, -0.75, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6]) {
    const h = want + off, x = p.x + Math.sin(h) * L, z = p.z + Math.cos(h) * L;
    let sc = Math.cos(off) * 2.2;
    if (Math.abs(x) > HALF - 25 || Math.abs(z) > HALF - 25) sc -= 20;
    const h1 = g.groundY(x, z), grade = (h1 - p.y) / L;
    if (grade > (opt.climb ?? 0.85) || grade < -(opt.drop ?? 1.1)) sc -= 12;  // a ledge, a cliff
    else sc -= Math.abs(grade) * 0.8;
    const w = g.waterAt(x, z);
    if (w && w.level - h1 > (opt.wade ?? 0.7) && !(w.ice > 5)) sc -= 8;
    let hit = 0;
    g.colliders.query(x, z, 1.2, (c) => { if (c.kind === 0 && !c.box && (c.y1 === undefined || c.y1 - p.y > 0.6)) { const d = Math.hypot(c.x - x, c.z - z); if (d < c.r + 0.6) hit++; } else if (c.box) { hit += 0.3; } });
    sc -= hit * 2.5;
    if (opt.trail && trailDist(x, z) < 1.6) sc += 1.0;
    if (sc > bs) { bs = sc; best = h; }
  }
  return best;
}
// a point some way along the nearest game trail, in the direction of travel
function trailAhead(x, z, dirX, dirZ, look = 18) {
  let best = null, bd = 30;
  for (const t of W.trails || []) for (let i = 0; i < t.length; i += 3) {
    const d = Math.hypot(t[i].x - x, t[i].z - z);
    if (d < bd) { bd = d; best = [t, i]; }
  }
  if (!best) return null;
  const [t, i] = best;
  const j1 = Math.min(t.length - 1, i + 12), j0 = Math.max(0, i - 12);
  const fwd = (t[j1].x - t[i].x) * dirX + (t[j1].z - t[i].z) * dirZ, back = (t[j0].x - t[i].x) * dirX + (t[j0].z - t[i].z) * dirZ;
  if (Math.max(fwd, back) < 0) return null;
  const step = fwd >= back ? 1 : -1;
  let k = i, dist = 0;
  while (dist < look && k + step >= 0 && k + step < t.length) { dist += Math.hypot(t[k + step].x - t[k].x, t[k + step].z - t[k].z); k += step; }
  return { x: t[k].x, z: t[k].z, onTrail: bd < 3 };
}
const timeOfDay = (env) => env.time * 24;

// ------------------------------------------------------------------ system
export class Fauna {
  constructor(game) {
    this.game = game;
    const s = game.scene;
    this.deer = [];
    for (let i = 0; i < 6; i++) this.deer.push({ m: null, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, gait: 0, graze: Math.random() * 5, seed: Math.random() * 10 });
    this.herdT = 10;
    this.bear = { m: makeBear(), pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, gait: 0, seed: 3 };
    this.bear.m.visible = false; s.add(marked(this.bear.m));
    this.critters = [];
    for (let i = 0; i < 8; i++) {
      const kind = i < 5 ? 'squirrel' : 'rabbit';
      const m = kind === 'squirrel' ? makeSquirrel() : makeRabbit(); m.visible = false; s.add(marked(m));
      this.critters.push({ m, kind, pos: new THREE.Vector3(), state: 'off', t: 0, vx: 0, vz: 0, hop: 0, climb: 0, yaw: 0, speed: 0, seed: Math.random() * 10 });
    }
    this.turkeys = [];
    for (let i = 0; i < 7; i++) this.turkeys.push({ m: null, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, alt: 0, seed: Math.random() * 10 });
    this.dress(game.season || 'autumn');
    this.turkeyT = 20;
    // a beaver working its pond at dawn and dusk: just a dark head above the water and a V of wake
    {
      // (the back awash, the blunt head and small round ears up, the nose pushing the wake)
      const BC = [0.2, 0.14, 0.09], WET = [0.13, 0.09, 0.06];
      const B = mergeGeoms([
        tube([{ x: 0, y: -0.02, z: -0.3, w: 0.08, t: 0.04, b: 0.06 }, { x: 0, y: 0.0, z: -0.14, w: 0.17, t: 0.08, b: 0.1 }, { x: 0, y: 0.01, z: 0.06, w: 0.15, t: 0.08, b: 0.1 }, { x: 0, y: 0.0, z: 0.16, w: 0.09, t: 0.06, b: 0.08 }], (u, a) => (Math.abs(a) < 0.9 ? WET : BC), { n: 10, vary: 0.1 }),
        tube([{ x: 0, y: 0.03, z: 0.13, w: 0.07, t: 0.06, b: 0.05 }, { x: 0, y: 0.05, z: 0.22, w: 0.075, t: 0.065, b: 0.055 }, { x: 0, y: 0.04, z: 0.3, w: 0.05, t: 0.045, b: 0.04 }, { x: 0, y: 0.03, z: 0.35, w: 0.03, t: 0.028, b: 0.025 }], (u, a, sx, c) => (c[2] > 0.33 ? [0.06, 0.05, 0.04] : BC), { n: 8, capB: 0.01, vary: 0.08 }),
        ...[-1, 1].map((s) => blob(s * 0.055, 0.1, 0.19, 0.016, 0.016, 0.01, WET, { n: 5, rings: 2 })),
        ...[-1, 1].map((s) => blob(s * 0.05, 0.07, 0.28, 0.009, 0.009, 0.009, [0.02, 0.02, 0.02], { n: 5, rings: 2 })),
      ]);
      B.computeVertexNormals();
      const m = new THREE.Group(); m.add(new THREE.Mesh(B, mat()));
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.01, 0.15, -1.6, 0.01, -3.2, -1.3, 0.01, -3.3, 0, 0.01, 0.15, 1.6, 0.01, -3.2, 1.3, 0.01, -3.3], 3));
      const wake = new THREE.Mesh(wg, new THREE.MeshLambertMaterial({ color: 0xcfc6b0, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }) /* (lit: a pale wake doesn't glow at dusk) */);
      wake.userData.noMask = true;
      m.add(wake); m.visible = false; s.add(marked(m));
      this.beaver = { m, wake, state: 'off', t: 0, a: 0, dive: 0, pond: null };
    }
    // brook trout holding in the creek pools
    this.trout = new THREE.InstancedMesh(troutGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), 10); this.trout.count = 0; this.trout.frustumCulled = false; s.add(this.trout);
    this.fish = []; this.fishT = 0;
    this.NB = 40;
    this.birdMesh = makeBirdMesh(this.NB);
    s.add(this.birdMesh);
    this.birds = [];
    for (let i = 0; i < this.NB; i++) this.birds.push({ p: new THREE.Vector3(0, -999, 0), v: new THREE.Vector3(), flock: Math.floor(i / 10), state: 'sky' });
    this.flocks = [0, 1, 2, 3].map((i) => ({ c: new THREE.Vector3(), a: Math.random() * 6.28, kind: [1, 0, 2, 0][i], r: [35, 50, 18, 40][i] + Math.random() * [20, 40, 12, 30][i], h: [55, 30, 14, 30][i] + Math.random() * [30, 20, 10, 20][i], ground: i === 3, t: 0 }));
    this.m4 = new THREE.Matrix4();
  }

  // who is about this time of year: does with spotted fawns in summer, bucks in velvet, then in hard
  // antler through the rut; gobblers strutting in spring, hens with poults in summer
  dress(season) {
    if (this.dressed === season) return;
    this.dressed = season;
    const sc = this.game.scene;
    const swap = (A, m) => { if (A.m) { sc.remove(A.m); A.m.traverse((o) => o.geometry?.dispose()); } A.m = m; m.visible = A.state !== 'off'; sc.add(marked(m)); };
    const deer = { summer: ['doe', 'fawn', 'doe', 'fawn', 'buck', 'doe'], autumn: ['doe', 'yearling', 'buck', 'doe', 'doe', 'buck'], winter: ['doe', 'yearling', 'doe', 'buck', 'doe', 'yearling'], spring: ['doe', 'yearling', 'doe', 'buck', 'doe', 'yearling'] }[season] || ['doe', 'doe', 'buck', 'doe', 'yearling', 'doe'];
    this.deer.forEach((D, i) => swap(D, makeDeer(deer[i], season, i)));
    const tk = { spring: ['tom', 'hen', 'hen', 'tom', 'hen', 'hen', 'hen'], summer: ['hen', 'poult', 'poult', 'hen', 'poult', 'poult', 'poult'], autumn: ['hen', 'hen', 'poult', 'hen', 'poult', 'hen', 'poult'], winter: ['tom', 'tom', 'tom', 'hen', 'hen', 'hen', 'hen'] }[season] || ['hen', 'hen', 'tom', 'hen', 'hen', 'hen', 'hen'];
    this.turkeys.forEach((T, i) => { const m = makeTurkey(tk[i] === 'tom'); if (tk[i] === 'poult') m.userData.mesh.scale.setScalar(0.7); T.kind = tk[i]; swap(T, m); });
  }

  reset() {
    for (const d of this.deer) { d.state = 'off'; d.m.visible = false; }
    for (const t of this.turkeys) { t.state = 'off'; t.m.visible = false; }
    this.bear.state = 'off'; this.bear.m.visible = false;
    for (const c of this.critters) { c.state = 'off'; c.m.visible = false; }
  }

  // ---- white-tailed deer: crepuscular. They feed at dawn and dusk in openings and along edges,
  // move between bedding cover and feeding ground single file on their trails, and lie up in
  // thick cover through the middle of the day — invisible until you nearly step on them.
  spawnHerd() {
    const g = this.game, P = g.player.pos, hr = timeOfDay(g.env);
    const midday = hr > 9.5 && hr < 16.5;
    const n = 2 + Math.floor(Math.random() * 4);
    for (let tries = 0; tries < 24; tries++) {
      const a = Math.random() * 6.28, d = midday ? 40 + Math.random() * 40 : 60 + Math.random() * 60;
      const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
      if (Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40 || g.waterAt(x, z)) continue;
      const dens = forestDensity(x, z);
      let mode;
      if (midday) { if (dens < 0.65) continue; mode = 'bedded'; }            // lying up in the thick stuff
      else if ((hr > 17.5 || hr < 7) && Math.random() < 0.35) {            // down to the water at dusk
        const wd = nearestWaterDist(x, z);
        if (wd > 6 || wd < 0.5) continue;
        mode = 'graze';
      }
      else if (trailDist(x, z) < 4 && Math.random() < 0.45) mode = 'travel'; // filing along a trail
      else { if (dens > 0.6 && openAt(x, z) < 0.3 && Math.random() < 0.75) continue; mode = 'graze'; }
      let k = 0;
      const goalA = Math.random() * 6.28;
      for (const D of this.deer) {
        if (k >= n) break;
        const off = mode === 'travel' ? k * 3.5 : 0;
        D.pos.set(x + (mode === 'travel' ? -Math.sin(goalA) * off : (Math.random() - 0.5) * 12), 0, z + (mode === 'travel' ? -Math.cos(goalA) * off : (Math.random() - 0.5) * 12));
        D.pos.y = g.groundY(D.pos.x, D.pos.z);
        D.yaw = mode === 'travel' ? goalA : Math.random() * 6.28; D.state = mode; D.t = 0; D.m.visible = true; D.speed = 0;
        D.leader = k === 0 ? null : this.deer[this.deer.indexOf(D) - 1]; D.heading = goalA; D.decide = 0;
        if (k === 0 && g.tracks && g.printable(D.pos.x, D.pos.z, D.pos.y)) { g.tracks.trail(1, D.pos.x, D.pos.z, mode === 'travel' ? goalA : D.yaw, 30 + Math.random() * 25, g.groundY.bind(g), 0.05 + Math.random() * 0.3); if (g.env.snowCover > 0.25) g.later?.(20, () => g.learn?.('tracks')); }
        k++;
      }
      return;
    }
  }

  updateDeer(dt) {
    const g = this.game, P = g.player;
    const hr = timeOfDay(g.env);
    const active = hr < 9.5 || hr > 16.5 || Math.random() < 0.6;
    this.herdT -= dt;
    if (this.herdT < 0 && !this.deer.some((d) => d.state !== 'off')) { this.herdT = 35 + Math.random() * 60; if (g.season !== 'winter' || Math.random() < 0.7) this.spawnHerd(); }
    for (const D of this.deer) {
      if (D.state === 'off') continue;
      const dx = D.pos.x - P.pos.x, dz = D.pos.z - P.pos.z, dist = Math.hypot(dx, dz);
      D.t += dt; D.decide -= dt;
      // they hear a running person a long way off; a quiet one gets close — and they smell you
      // from twice as far if the wind is carrying your scent to them
      const scent = this.scentFactor(P.pos, D.pos);
      const fear = (P.noise > 0.8 ? 32 : P.noise > 0.3 ? 20 : 12) * scent + (g.fire.nearest < 200 ? 60 : 0);
      let want = D.yaw, spd = 0;
      // one deer bolting puts the whole group up
      if (D.state !== 'flee' && this.deer.some((o) => o !== D && o.state === 'flee' && o.t > 0.25 + (D.graze % 0.4) && Math.hypot(o.pos.x - D.pos.x, o.pos.z - D.pos.z) < 45)) { D.state = 'flee'; D.t = 0; }
      if (D.state === 'bedded') {
        if (dist < fear * 1.1 || g.fire.nearest < 150) { D.state = 'flee'; D.t = 0; g.audio?.snort(D.pos, P.pos); g.audio?.flush?.(D.pos, P.pos); }
      } else if (D.state === 'graze') {
        spd = Math.sin(D.t * 0.3 + D.graze) > 0.6 ? 0.6 : 0;
        want = D.yaw + Math.sin(D.t * 0.2 + D.graze) * 0.4;
        if (dist < fear * 1.6) { D.state = 'alert'; D.t = 0; }
      } else if (D.state === 'travel') {
        // the lead doe follows the trail; the rest follow her
        spd = 1.5;
        if (D.leader && D.leader.state === 'travel') {
          const lx = D.leader.pos.x - D.pos.x, lz = D.leader.pos.z - D.pos.z, ld = Math.hypot(lx, lz);
          want = Math.atan2(lx, lz); spd = ld > 3.5 ? 1.8 : ld < 2.5 ? 0 : 1.2;
        } else {
          if (D.decide <= 0) { D.decide = 1.5; const t = trailAhead(D.pos.x, D.pos.z, Math.sin(D.heading), Math.cos(D.heading)); D.goal = t; }
          if (D.goal) want = Math.atan2(D.goal.x - D.pos.x, D.goal.z - D.pos.z);
          else want = D.heading;
          D.heading = lerpAngle(D.heading, want, dt * 0.3);
        }
        if (dist < fear * 1.5) { for (const o of this.deer) if (o.state === 'travel') { o.state = 'alert'; o.t = 0; } }
        if (D.t > 90) { D.state = 'graze'; D.t = 0; }
      } else if (D.state === 'alert') {
        D.yaw = lerpAngle(D.yaw, Math.atan2(-dx, -dz), dt * 3); want = D.yaw;
        if (dist < fear || (D.t > 6 + Math.random() * 4 && dist < fear * 1.3)) { D.state = 'flee'; D.t = 0; g.audio?.snort(D.pos, P.pos); }
        else if (D.t > 8 && dist > fear * 1.6) D.state = active ? 'graze' : 'bedded';
      } else if (D.state === 'flee') {
        spd = D.t < 0.4 ? 3 : 11;
        // away from you (and the fire), bending onto a trail or downhill where it can
        let away = Math.atan2(dx, dz);
        if (g.fire.nearestCell && g.fire.nearest < 200) away = Math.atan2(D.pos.x - g.fire.nearestCell.x, D.pos.z - g.fire.nearestCell.z);
        want = away + Math.sin(D.t * 1.3 + D.graze) * 0.35;
        if (dist > 150 && D.t > 4) { D.state = 'off'; D.m.visible = false; continue; }
      }
      if (spd > 0.05 || D.state === 'flee') {
        if (D.decide <= 0 || D.state === 'flee') { D.steerYaw = steer(g, D, want, spd, { trail: D.state !== 'graze', wade: 0.9 }); D.decide = Math.max(D.decide, 0.25); }
        D.yaw = lerpAngle(D.yaw, D.steerYaw ?? want, dt * (D.state === 'flee' ? 5 : 2.5));
      } else if (D.state !== 'bedded') D.yaw = lerpAngle(D.yaw, want, dt * 1.5);
      D.speed = lerp(D.speed, spd, dt * (D.state === 'flee' ? 3 : 1.5));
      const nx = D.pos.x + Math.sin(D.yaw) * D.speed * dt, nz = D.pos.z + Math.cos(D.yaw) * D.speed * dt;
      const r = resolveCircle(g.colliders, nx, nz, 0.5, D.pos.y);
      D.pos.x = r.x; D.pos.z = r.z;
      D.pos.y = g.groundY(D.pos.x, D.pos.z);
      this.prints(D, 1, D.state === 'flee' ? 1.6 : 0.55, dt);
      if (dist > 240) { D.state = 'off'; D.m.visible = false; continue; }
      this.animDeer(D, dt);
    }
  }
  // prints in snow and mud, laid as the animal goes (a bounding deer lands in groups, far apart)
  prints(A, kind, stride, dt) {
    const g = this.game, T = g.tracks; if (!T) return;
    A.prAcc = (A.prAcc || 0) + (A.speed || 0) * dt;
    if (A.prAcc < stride) return;
    A.prAcc = 0; A.prSide = -(A.prSide || 1);
    if (!g.printable(A.pos.x, A.pos.z, A.pos.y)) return;
    const s = A.prSide, c = Math.cos(A.yaw), sn = Math.sin(A.yaw), off = kind === 2 ? 0.2 : 0.08;
    T.add(kind, A.pos.x + c * off * s, A.pos.y, A.pos.z - sn * off * s, A.yaw, s);
  }
  // stand an animal on the ground: the body pitched to the slope between its fore and hind feet.
  // Returns the pitch (+ nose up) and how far the hips sit below the middle (world metres).
  // Across a slope it leans too (A.roll, + right side up), the legs kept plumb under it.
  place(A, L, dt, Wd = L * 0.3) {
    const g = this.game, s = Math.sin(A.yaw), c = Math.cos(A.yaw);
    const gF = g.groundY(A.pos.x + s * L * 0.5, A.pos.z + c * L * 0.5), gH = g.groundY(A.pos.x - s * L * 0.5, A.pos.z - c * L * 0.5);
    const gR = g.groundY(A.pos.x + c * Wd * 0.5, A.pos.z - s * Wd * 0.5), gL = g.groundY(A.pos.x - c * Wd * 0.5, A.pos.z + s * Wd * 0.5);
    const pitch = clamp(Math.atan2(gF - gH, L), -0.55, 0.55), roll = clamp(Math.atan2(gR - gL, Wd), -0.4, 0.4);
    A.pitch = lerp(A.pitch ?? pitch, pitch, Math.min(1, dt * 6));
    A.roll = lerp(A.roll ?? roll, roll, Math.min(1, dt * 6));
    A.m.position.set(A.pos.x, (gF + gH) / 2, A.pos.z); A.m.rotation.set(0, A.yaw, 0);
    return Math.sin(A.pitch) * L * 0.5;
  }
  // Feet down: after posing, raise or lower the body so the feet that are planted (in the stance part of
  // their stride, or all of them standing still) sit on the drawn ground on average. Takes effect next
  // frame (A.fix, world metres, added to the body's height by the anim).
  settle(A, legs, sole, dt) {
    const u = A.m.userData, sk = u.mesh.scale.x, moving = (A.speed || 0) > 0.2;
    A.m.updateMatrixWorld(true);
    if (!A.fold) A.fold = [0, 0, 0, 0];
    let top = -1e9, n = 0;
    const e = this._e || (this._e = [0, 0, 0, 0]);
    for (let i = 0; i < u.legs.length; i++) {
      e[i] = null;
      if (!legs.includes(i)) continue;
      if (moving && A.gOff) { const p = A.gPh + A.gOff[i]; if (p - Math.floor(p) >= A.gDuty) { A.fold[i] *= 1 - Math.min(1, dt * 8); continue; } }
      const J = u.legs[i]; J[J.length - 1].getWorldPosition(_v);
      e[i] = _v.y - this.game.groundY(_v.x, _v.z) - sole * sk;
      if (e[i] > top) top = e[i];
      n++;
    }
    if (!n) { A.fix = (A.fix || 0) * (1 - Math.min(1, dt * 2)); return; }
    // the body comes down till the foot over the lowest ground is on it; the others fold to their footing
    A.fix = clamp((A.fix || 0) - top * Math.min(1, dt * 18), -0.45, 0.35);
    if (u.fold) for (let i = 0; i < u.legs.length; i++) if (e[i] !== null) A.fold[i] = clamp(A.fold[i] - (e[i] * 60 / sk + 0.6) * dt, 0, 1.3); // (and always easing back straight)
  }
  // fold leg i's joints by the amount settle() found (a zig-zag: shorter, the foot kept under it)
  // (plus the give a planted leg needs as it sweeps under the body: a rigid leg would lift the body
  // at mid-stride by legLen·(1 - cos) — so it flexes by that much instead)
  bend(A, J, i, k = 1) {
    const u = A.m.userData;
    stride(A, i, _st);
    const ff = _st.lift === 0 && A.gAmp > 0.05 ? ((Math.cos(_st.sw * A.gAmp) - Math.cos(A.gAmp)) * (u.legLen || 0.45)) / ((u.legLen || 0.45) * 0.34) : 0;
    const f = ((A.fold?.[i] || 0) + ff) * k, c = u.fold[i < 2 ? 0 : 1];
    for (let j = 0; j < c.length && j < J.length; j++) J[j].rotation.x += c[j] * f;
  }
  // a breath of life: ears flick, tails swish, heads turn now and then (t: the animal's clock)
  twitch(A, dt, rate = 1) {
    A.tw = (A.tw ?? Math.random() * 3) - dt * rate;
    if (A.tw < 0) { A.tw = 1.5 + Math.random() * 4; A.twK = Math.floor(Math.random() * 4); A.twT = 0; }
    A.twT = (A.twT || 0) + dt;
    return A.twT < 0.35 ? Math.sin((A.twT / 0.35) * Math.PI) : 0;
  }
  animDeer(D, dt) {
    const u = D.m.userData, sk = u.mesh.scale.x, g = this.game;
    const spd = D.speed / sk;
    gait(D, GAITS.deer, spd, dt, u.legLen);
    const run = D.gKind === 2 ? clamp((spd - 4) / 3, 0, 1) : 0, walk = clamp(spd / 1.2, 0, 1) * (1 - run);
    const bed = D.state === 'bedded' ? 1 : 0;
    D.bedT = lerp(D.bedT ?? bed, bed, Math.min(1, dt * 3));
    const drop = this.place(D, u.L * sk, dt, 0.22 * sk), ph = D.gPh * TAU, B = D.bedT;
    // the bound: up and over, the back rocking; a walk just nods
    const rock = run * 0.2 * Math.sin(ph + 0.4) + walk * 0.02 * Math.sin(ph * 2);
    u.body.position.y = u.body.userData.p0[1] + (-drop + (D.fix || 0) * (1 - B)) / sk - B * 0.5;
    pose(u.body, -D.pitch + rock + (D.grT || 0) * 0.07, 0, D.roll);
    const comp = D.pitch - rock - (D.grT || 0) * 0.07;
    // stamping a forefoot at something it can't make out
    const stomp = D.state === 'alert' && D.t > 1 ? Math.max(0, Math.sin(D.t * 2.6 + D.graze)) ** 4 : 0;
    u.legs.forEach((J, i) => {
      stride(D, i, _st);
      const sw = _st.sw * D.gAmp, l = _st.lift * clamp(spd / 0.4, 0, 1);
      if (i < 2) {
        const st = i === 0 ? stomp : 0;
        pose(J[0], sw + comp - l * (0.2 + run * 0.3) + B * 0.65 - st * 0.4, 0, -D.roll);
        pose(J[1], -l * 0.25 - B * 2.15 - st * 0.3);
        pose(J[2], l * (1.3 + run * 0.7) + B * 2.9 + st * 1.4);
      } else {
        pose(J[0], sw + comp - l * 0.2 - B * 0.85, 0, -D.roll);
        pose(J[1], l * (0.45 + run * 0.3) + B * 1.58);
        pose(J[2], -l * (1.1 + run * 0.6) - B * 2.13);
      }
      this.bend(D, J, i, 1 - B);
    });
    // neck and head: down in the grass, up and staring, stretched out running
    const look = D.state === 'alert' || D.state === 'bedded' ? clamp(lerpAngle(0, Math.atan2(g.player.pos.x - D.pos.x, g.player.pos.z - D.pos.z) - D.yaw, 1), -1.1, 1.1) : 0;
    const grazing = D.state === 'graze' && D.speed < 0.25 ? 1 : 0;
    D.grT = lerp(D.grT ?? grazing, grazing, Math.min(1, dt * 2));
    const tw = this.twitch(D, dt), chew = Math.sin(D.t * 9) * 0.04 * D.grT;
    const nx = D.grT * 1.65 + (D.state === 'alert' ? -0.3 : D.state === 'flee' ? 0.35 * run : 0.15 * walk) + B * -0.1 + walk * 0.06 * Math.sin(ph * 2 + 1) + run * 0.12 * Math.sin(ph + 2.2);
    D.lk = lerp(D.lk ?? 0, look * (1 - D.grT), Math.min(1, dt * 3));
    pose(u.neck, nx, D.lk * 0.6 + (D.twK === 0 ? tw * 0.3 : 0));
    pose(u.head, D.grT * 0.85 + chew - (D.state === 'flee' ? 0.4 * run : 0) - (D.state === 'alert' ? 0.2 : 0), D.lk * 0.4);
    // ears: up and forward when alert, laid back running; a flick now and then
    const back = D.state === 'flee' ? run : 0, fw = D.state === 'alert' ? 1 : 0;
    u.ears.forEach((e, i) => pose(e, back * 0.9 - fw * 0.3 + (D.twK === 1 + i ? -tw * 0.5 : 0), fw * (i ? -0.2 : 0.2), back * (i ? 0.5 : -0.5) + fw * (i ? 0.25 : -0.25)));
    // the flag: up and white when she runs; half up and twitching when alert
    const flag = D.state === 'flee' ? 1 : D.state === 'alert' ? 0.35 + 0.15 * Math.sin(D.t * 7) : 0;
    D.flag = lerp(D.flag ?? 0, flag, Math.min(1, dt * 6));
    pose(u.tail, D.flag * 2.4 + (D.twK === 3 ? tw * 0.4 : 0), 0, (D.twK === 3 ? Math.sin(D.t * 14) * tw * 0.5 : 0));
    // eyeshine in torchlight at night
    const shine = g.env.dayFactor < 0.3 && g.player.lightLevel > 0 ? 1 : 0;
    u.eyeMat.color.setRGB(shine * 2.2, shine * 2.0, shine * 1.4);
    if (B < 0.1) this.settle(D, [0, 1, 2, 3], 0.04, dt); else D.fix = 0;
  }

  animBear(B, dt) {
    const u = B.m.userData, g = this.game;
    gait(B, GAITS.bear, B.speed, dt, u.legLen);
    const run = B.gKind === 2 ? clamp((B.speed - 4) / 3, 0, 1) : 0, walk = clamp(B.speed / 1, 0, 1) * (1 - run);
    const bed = B.state === 'den' ? 1 : 0;
    B.bedT = lerp(B.bedT ?? bed, bed, Math.min(1, dt * 3));
    const drop = this.place(B, u.L, dt, 0.4), ph = B.gPh * TAU, D = B.bedT;
    // rearing up to look and smell, popping its jaws
    const rear = B.state === 'huff' ? clamp(B.t * 1.6, 0, 1) * clamp((2.4 - B.t) * 2, 0, 1) : 0;
    B.rr = lerp(B.rr ?? 0, rear, Math.min(1, dt * 5));
    const R = B.rr, rock = run * 0.12 * Math.sin(ph + 0.5);
    u.body.position.y = u.body.userData.p0[1] - drop + (B.fix || 0) * (1 - D) - D * 0.36;
    pose(u.body, -B.pitch - R * 1.12 + rock, 0, walk * 0.04 * Math.sin(ph) + B.roll * (1 - R));
    const comp = B.pitch + R * 1.12 - rock;
    u.legs.forEach((J, i) => {
      stride(B, i, _st);
      const sw = _st.sw * B.gAmp, l = _st.lift * clamp(B.speed / 0.4, 0, 1);
      if (i < 2) {
        pose(J[0], sw + comp - l * 0.25 - R * 0.9 + D * 1.3 - (i ? 0.1 : 0) * R, 0, -B.roll * (1 - R));
        pose(J[1], -l * 0.4 - R * 0.6 - D * 1.5);
        pose(J[2], l * 1.1 + R * 0.9 + D * 0.3, 0, (i ? -0.15 : 0.15) * (1 - R));
      } else {
        pose(J[0], sw + comp - l * 0.15 - D * 1.2, 0, -B.roll * (1 - R));
        pose(J[1], l * 0.7 + D * 1.9);
        pose(J[2], -l * 0.3 + Math.max(0, _st.sw) * 0.3 * walk - D * 0.6);
      }
      this.bend(B, J, i, (1 - D) * (i < 2 ? 1 - R : 1));
    });
    // head low and swinging as it walks, nose working the air; up and out when it rears
    const tw = this.twitch(B, dt, 0.6), sniff = Math.sin(B.t * 11) * 0.03 * (B.state === 'huff' ? 1 : 0.3);
    pose(u.neck, (B.state === 'forage' && B.speed < 0.3 ? 0.55 : 0.05) + R * 0.75 + D * 0.5 + run * 0.1 * Math.sin(ph + 2), walk * 0.14 * Math.sin(ph) + (B.twK === 0 ? tw * 0.4 : 0));
    pose(u.head, sniff + R * 0.4 - D * 0.3 - run * 0.25);
    pose(u.tail, R * -0.6);
    if (D < 0.1) this.settle(B, R > 0.1 ? [2, 3] : [0, 1, 2, 3], 0.05, dt); else B.fix = 0;
  }

  // ---- black bear: usually avoids you; surprise it up close and it may bluff-charge — or worse
  updateBear(dt) {
    const g = this.game, P = g.player, B = this.bear;
    if (B.state === 'off') return;
    const dx = P.pos.x - B.pos.x, dz = P.pos.z - B.pos.z, dist = Math.hypot(dx, dz);
    const toP = Math.atan2(dx, dz);
    B.t += dt;
    let spd = 0, want = B.yaw;
    const fireNear = g.safeRadiusAt(P.pos.x, P.pos.z) > 0 || g.fire.nearest < 60;
    switch (B.state) {
      case 'den': {
        // asleep: a light, a fire, noise or a long stay will wake it
        const inside = g.inCave && g.inCave.cave === B.den;
        B.disturb += dt * (inside ? (P.noise > 0.8 ? 3 : P.lightLevel ? 0.8 : 0.4) : -0.5) * (dist < 8 ? 2 : 1);
        B.disturb = Math.max(0, B.disturb);
        if (inside && !B.warned && dist < 14) { B.warned = true; g.toast('At the back of the cave, a black mound rises and falls. Breathing. Back out — slowly.'); }
        if (B.disturb > 12) { B.state = 'huff'; B.t = 0; g.audio?.bearHuff(B.pos, P.pos); g.toast('The bear lifts its head. It is awake, and you are between it and the way out.'); }
        B.speed = 0; this.animBear(B, dt);
        return;
      }
      case 'forage':
        spd = Math.sin(B.t * 0.4) > 0.2 ? 1.0 : 0; want = B.yaw + Math.sin(B.t * 0.3) * 0.5;
        if (dist < 22 * this.scentFactor(P.pos, B.pos)) {
          B.state = Math.random() < (dist < 12 ? 0.55 : 0.25) && !fireNear ? 'huff' : 'leave'; B.t = 0;
          g.audio?.bearHuff(B.pos, P.pos);
          if (B.state === 'huff') g.toast('A black bear rears up, popping its jaws. Stand your ground — don\'t run.');
        }
        break;
      case 'huff':
        want = toP;
        if (P.noise > 0.8 && dist < 30) { B.state = 'charge'; B.t = 0; g.audio?.bearRoar(B.pos, P.pos); }
        else if (B.t > 3 + Math.random() * 2) { B.state = Math.random() < 0.35 ? 'bluff' : 'leave'; B.t = 0; if (B.state === 'bluff') g.audio?.bearRoar(B.pos, P.pos); }
        break;
      case 'bluff':
        want = toP; spd = 8;
        if (dist < 5 || B.t > 2) { B.state = 'leave'; B.t = 0; }
        break;
      case 'charge':
        want = toP; spd = 9.5;
        if (dist < 1.8) {
          P.hurt(30, 'bear'); P.bleeding = Math.min(1, (P.bleeding || 0) + 0.6);
          const kl = dist || 1; P.vel.x += dx / kl * 6; P.vel.z += dz / kl * 6;
          g.audio?.bearRoar(B.pos, P.pos);
          B.state = 'leave'; B.t = 0;
        }
        if (B.t > 6) { B.state = 'leave'; B.t = 0; }
        break;
      case 'leave':
        want = toP + Math.PI; spd = 5;
        if (dist > 120) { B.state = 'off'; B.m.visible = false; return; }
        break;
    }
    if (spd > 0.3) { B.decide = (B.decide || 0) - dt; if (B.decide <= 0) { B.decide = 0.3; B.steerYaw = steer(g, B, want, spd, { trail: B.state === 'forage' || B.state === 'leave', wade: 1.2 }); } want = B.steerYaw ?? want; }
    B.yaw = lerpAngle(B.yaw, want, dt * 4);
    B.speed = lerp(B.speed, spd, dt * 3);
    let nx = B.pos.x + Math.sin(B.yaw) * B.speed * dt, nz = B.pos.z + Math.cos(B.yaw) * B.speed * dt;
    const r = resolveCircle(g.colliders, nx, nz, 0.7, B.pos.y);
    B.pos.x = r.x; B.pos.z = r.z; B.pos.y = g.groundY(B.pos.x, B.pos.z);
    this.prints(B, 2, 0.75, dt);
    if (dist > 260) { B.state = 'off'; B.m.visible = false; return; }
    this.animBear(B, dt);
  }
  spawnBear(near = false) {
    const g = this.game, P = g.player.pos, B = this.bear;
    if (g.season === 'winter' && !near) return; // denned up
    // where a bear would be is where the food is this season: the first green in the meadows,
    // bottoms and wet coves in spring; berries in the openings, heath and forest edges in summer;
    // acorns under the oaks on the dry ridges in autumn (hard mast — they gorge before denning)
    const k = (x, z) => cellIndex(x, z);
    const food = (x, z) => {
      const c = k(x, z), tpi = W.tpi[c], m = W.moist[c], open = openAt(x, z), dens = forestDensity(x, z);
      if (g.season === 'spring') return open * 1.2 + (m > 0.6 && tpi < 0 ? 0.8 : 0);
      if (g.season === 'summer') return open * 1.0 + (dens > 0.3 && dens < 0.65 ? 0.7 : 0) + (m > 0.5 ? 0.2 : 0);
      return (tpi > 2 ? 0.9 : 0) + (dens > 0.5 ? 0.5 : 0) + (m < 0.5 ? 0.3 : 0);
    };
    let best = null, bs = -1;
    for (let tries = 0; tries < 18; tries++) {
      const a = g.player.yaw + Math.PI + (Math.random() - 0.5) * 2.4;
      const d = near ? 26 + Math.random() * 10 : 50 + Math.random() * 40;
      const x = P.x - Math.sin(a) * d, z = P.z - Math.cos(a) * d;
      if (g.waterAt(x, z) || Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) continue;
      const sc = food(x, z) + Math.random() * 0.3;
      if (sc > bs) { bs = sc; best = [x, z]; }
    }
    if (!best) return;
    const [x, z] = best;
    B.pos.set(x, g.groundY(x, z), z);
    B.yaw = Math.random() * 6.28; B.state = 'forage'; B.t = 0; B.m.visible = true; B.den = null;
  }
  // a winter den at the back of a cave: the bear sleeps until something wakes it
  denBear(cave) {
    const B = this.bear, u = cave.len * 0.85;
    const x = cave.x + cave.ux * u + cave.vx * cave.bend(u), z = cave.z + cave.uz * u + cave.vz * cave.bend(u);
    B.pos.set(x, cave.floorAt(u), z); B.yaw = Math.atan2(-cave.ux, -cave.uz);
    B.state = 'den'; B.t = 0; B.m.visible = true; B.den = cave; B.disturb = 0;
  }
  scareBear() {
    const B = this.bear;
    if (B.state === 'off') return false;
    const P = this.game.player.pos;
    if (Math.hypot(B.pos.x - P.x, B.pos.z - P.z) < 7) { B.state = 'leave'; B.t = 0; return true; }
    return false;
  }

  // ---- squirrels & rabbits
  updateCritters(dt) {
    const g = this.game, P = g.player.pos;
    if (g.env.dayFactor < 0.15) { for (const c of this.critters) if (c.state !== 'off') { c.state = 'off'; c.m.visible = false; } return; }
    for (const c of this.critters) {
      if (c.state === 'off') {
        if (Math.random() < dt * 0.05) {
          const a = Math.random() * 6.28, d = 12 + Math.random() * 25;
          const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
          if (g.waterAt(x, z)) continue;
          if (c.kind === 'squirrel' && forestDensity(x, z) < 0.5) continue;
          c.pos.set(x, g.groundY(x, z), z); c.state = 'idle'; c.t = 0; c.climb = 0; c.m.visible = true;
        }
        continue;
      }
      c.t += dt;
      const dx = c.pos.x - P.x, dz = c.pos.z - P.z, d = Math.hypot(dx, dz);
      if (c.state === 'idle') {
        c.yaw += Math.sin(c.t * 1.3 + c.seed) * dt * 0.5;
        if (d < (g.player.noise > 0.8 ? 12 : 7)) {
          c.state = 'run'; c.t = 0;
          const a = Math.atan2(dx, dz) + (Math.random() - 0.5) * 1.2;
          const sp = c.kind === 'rabbit' ? 7 : 5.5;
          c.vx = Math.sin(a) * sp; c.vz = Math.cos(a) * sp;
          g.audio?.chitter(c.kind);
        } else if (Math.random() < dt * 0.4) { c.state = 'hop'; c.t = 0; const a = Math.random() * 6.28; c.vx = Math.sin(a) * 1.5; c.vz = Math.cos(a) * 1.5; }
      } else if (c.state !== 'climb') {
        c.pos.x += c.vx * dt; c.pos.z += c.vz * dt;
        c.yaw = Math.atan2(c.vx, c.vz);
        if (c.state === 'hop' && c.t > 0.6) c.state = 'idle';
        if (c.state === 'run' && c.kind === 'squirrel' && c.t > 0.6) {
          // dart up the nearest trunk: on the bark, head up, on the side away from you
          let tree = null;
          g.colliders.query(c.pos.x, c.pos.z, 3, (o) => { if (!tree && o.kind === 0 && !o.box && o.r < 0.8) tree = o; });
          if (tree) {
            const a = Math.atan2(c.pos.x - P.x, c.pos.z - P.z) + (Math.random() - 0.5) * 1.2, r = tree.r + 0.07;
            c.state = 'climb'; c.tree = tree; c.pos.x = tree.x + Math.sin(a) * r; c.pos.z = tree.z + Math.cos(a) * r; c.vx = c.vz = 0;
            c.yaw = Math.atan2(tree.x - c.pos.x, tree.z - c.pos.z); c.climb = 0.1;
          }
        }
        if (c.state === 'run' && c.t > 2.5) { c.state = 'off'; c.m.visible = false; continue; }
      }
      if (c.state === 'climb') { c.climb = Math.min(7, c.climb + dt * 3.5 * (c.climb < 6 ? 1 : 0.2)); if (c.t > 8) { c.state = 'off'; c.m.visible = false; continue; } }
      c.speed = c.state === 'climb' ? (c.climb < 7 ? 3.5 : 0) : Math.hypot(c.vx, c.vz) * (c.state === 'idle' ? 0 : 1);
      c.pos.y = g.groundY(c.pos.x, c.pos.z);
      this.animCritter(c, dt);
      if (d > 70) { c.state = 'off'; c.m.visible = false; }
    }
  }
  animCritter(c, dt) {
    const u = c.m.userData, sq = c.kind === 'squirrel', climb = c.state === 'climb';
    gait(c, GAITS.small, c.speed, dt, sq ? 0.09 : 0.11);
    const ph = c.gPh * TAU, mv = clamp(c.speed / 0.5, 0, 1);
    if (climb) {
      // flat to the bark, head up (the body's belly to the trunk)
      c.m.position.set(c.pos.x, c.pos.y + c.climb, c.pos.z); c.m.rotation.set(-Math.PI / 2, c.yaw, 0, 'YXZ'); c.pitch = 0;
    } else this.place(c, sq ? 0.12 : 0.16, dt);
    // a bounding run: hind feet together, the back arching and stretching; a hop arcs off the ground
    const hp = c.gPh + c.gOff[2] - Math.floor(c.gPh + c.gOff[2]), arc = hp > c.gDuty ? mv * Math.sin(((hp - c.gDuty) / (1 - c.gDuty)) * Math.PI) * (sq ? 0.05 : 0.08) * (climb ? 0 : 1) : 0;
    const sit = !climb && c.state === 'idle' && Math.sin(c.t * 0.5 + c.seed) > (sq ? -0.3 : 0.4) ? 1 : 0;
    c.sitT = lerp(c.sitT ?? sit, sit, Math.min(1, dt * 5));
    const S = c.sitT, flex = mv * 0.35 * Math.sin(ph + 0.4);
    c.m.position.y += arc;
    u.body.position.y = u.body.userData.p0[1] + S * (sq ? 0.03 : 0.04) + (climb ? 0 : c.fix || 0);
    pose(u.body, -(c.pitch || 0) + flex - S * (sq ? 1.15 : 0.6));
    const comp = (c.pitch || 0) - flex + S * (sq ? 1.15 : 0.6);
    u.legs.forEach((J, i) => {
      stride(c, i, _st);
      const sw = _st.sw * c.gAmp * 1.2, l = _st.lift * mv;
      if (i < 2) { pose(J[0], sw + comp * (1 - S) - l * 0.4 - S * (sq ? 0.9 : 0.2)); pose(J[1], l * 0.8 + S * (sq ? 1.2 : 0)); }
      else { pose(J[0], sw + comp - l * 0.3 + S * (sq ? 0.4 : 0.15)); pose(J[1], l * 0.4); if (J[2]) pose(J[2], -l * 0.4 - comp * 0.5 - S * (sq ? 0.4 : 0.15)); }
    });
    const tw = this.twitch(c, dt, 2);
    pose(u.head, S * (sq ? 1.0 : 0.5) - flex * 0.5 + (c.twK === 2 ? Math.sin(c.t * 30) * 0.06 : 0), c.twK === 0 ? tw * 0.7 : 0);
    if (sq) {
      // the brush: curled up over the back sitting, streaming and waving running, flicking when it scolds
      const flick = c.twK === 1 ? Math.sin(c.t * 18) * tw : 0;
      u.tail.forEach((b, i) => pose(b, (i === 0 ? S * 1.9 + mv * 1.1 : S * 0.15 - mv * 0.42 + (climb ? -0.2 : 0)) + Math.sin(ph - i * 0.9) * 0.3 * mv + flick * 0.35));
    } else {
      u.ears.forEach((e, i) => pose(e, (c.state === 'run' ? 0.9 : 0) + (c.twK === 1 + i ? -tw * 0.4 : 0), 0, 0));
      pose(u.tail, c.state === 'run' ? -0.6 : 0);
    }
    if (!climb) { c.m.position.y -= arc; this.settle(c, [2, 3], 0, dt); c.m.position.y += arc; }
  }

  // ---- birds: flocks wheel over the ridges by day; a ground flock (turkeys/crows) flushes when you come near
  updateBirds(dt) {
    const g = this.game, P = g.player.pos;
    const day = g.env.dayFactor;
    this.birdMesh.userData.flap.value = g.time;
    const storm = g.env.weather.storm > 0.5 || g.env.weather.rain > 0.5; // birds sit tight in the rain
    for (let fi = 0; fi < this.flocks.length; fi++) {
      const F = this.flocks[fi];
      F.t += dt;
      F.a += dt * [0.2, 0.1, 0.45, 0.12][fi] * (fi % 2 ? 1 : -1);
      const far = Math.hypot(F.c.x - P.x, F.c.z - P.z);
      if (far > 260 || F.c.y === 0) {
        F.c.set(P.x + (Math.random() - 0.5) * 300, 0, P.z + (Math.random() - 0.5) * 300);
        F.c.y = g.groundY(F.c.x, F.c.z) + F.h;
        F.landed = F.ground;
      }
      F.c.x += Math.cos(F.a * 0.3) * dt * 3; F.c.z += Math.sin(F.a * 0.3) * dt * 3;
      if (F.ground && F.landed && Math.hypot(F.c.x - P.x, F.c.z - P.z) < 14) { F.landed = false; F.t = 0; g.audio?.flush(); }
      if (F.ground && !F.landed && F.t > 25) { F.c.set(P.x + (Math.random() - 0.5) * 200, 0, P.z + (Math.random() - 0.5) * 200); F.c.y = 1; F.landed = true; }
    }
    const BM = this.birdMesh.userData, e = this._eu || (this._eu = new THREE.Euler(0, 0, 0, 'YXZ')), q = this._q || (this._q = new THREE.Quaternion()), sv = this._sv || (this._sv = new THREE.Vector3());
    for (let i = 0; i < this.NB; i++) {
      const b = this.birds[i], F = this.flocks[b.flock], j = i % 10;
      // a kettle of five vultures, six crows, a scatter of small birds, crows down in the fields
      const kind = F.kind, here = kind === 1 ? j < 5 : kind === 0 && !F.ground ? j < 6 : true;
      let tx, ty, tz;
      const visible = here && day > 0.2 && !(storm && !F.ground);
      const landed = F.ground && F.landed;
      if (landed) {
        const a = i * 2.4;
        tx = F.c.x + Math.cos(a) * (2 + (i % 5)); tz = F.c.z + Math.sin(a) * (2 + (i % 4));
        // walking about and pecking
        const pk = Math.max(0, Math.sin(g.time * 3 + i * 1.7)) ** 3;
        ty = g.groundY(tx, tz) + 0.07 - pk * 0.03;
        b.p.set(tx, ty, tz); b.v.set(Math.cos(a + g.time * 0.2), 0, Math.sin(a + g.time * 0.2)).multiplyScalar(0.01);
        b.pk = pk;
      } else {
        const a = F.a + i * 0.63;
        const rr = F.r * (kind === 1 ? 0.45 + (j % 5) * 0.08 : 0.6 + (i % 5) * 0.1);
        tx = F.c.x + Math.cos(a) * rr; tz = F.c.z + Math.sin(a) * rr;
        ty = (F.ground ? g.groundY(F.c.x, F.c.z) + 8 + F.t * 2 : F.c.y) + Math.sin(F.t * (kind === 1 ? 0.2 : 1) + i) * (kind === 1 ? 6 : 3);
        const ax = (tx - b.p.x) * 0.8 - b.v.x * 0.6, ay = (ty - b.p.y) * 0.8 - b.v.y * 0.6, az = (tz - b.p.z) * 0.8 - b.v.z * 0.6;
        if (b.p.y < -500) b.p.set(tx, ty, tz);
        b.v.x += ax * dt; b.v.y += ay * dt; b.v.z += az * dt;
        b.p.addScaledVector(b.v, dt);
        b.pk = 0;
      }
      const yaw = Math.atan2(b.v.x, b.v.z), turn = lerpAngle(0, yaw - (b.yaw ?? yaw), 1) / Math.max(dt, 1e-3);
      b.yaw = yaw;
      // banking into the turn; a vulture teeters side to side on the air
      b.bank = lerp(b.bank || 0, landed ? 0 : clamp(-turn * 0.5, -0.7, 0.7) + (kind === 1 ? Math.sin(g.time * 1.1 + i * 2.3) * 0.16 : 0), Math.min(1, dt * 3));
      const climb = landed ? b.pk * 0.5 : clamp(-b.v.y / (Math.hypot(b.v.x, b.v.z) + 0.5), -0.5, 0.5);
      const sz = visible ? (kind === 1 ? 1.45 : kind === 2 ? 0.32 : F.ground ? 0.85 : 0.9) : 0;
      e.set(climb, yaw, b.bank); q.setFromEuler(e); sv.set(sz, sz, sz);
      this.m4.compose(b.p, q, sv);
      this.birdMesh.setMatrixAt(i, this.m4);
      BM.kind.array[i] = kind; BM.fold.array[i] = landed ? 1 : 0;
    }
    BM.kind.needsUpdate = true; BM.fold.needsUpdate = true;
    this.birdMesh.instanceMatrix.needsUpdate = true;
  }

  // how much the wind carries your scent from you toward an animal: 0.55 (you are downwind) .. 2 (upwind)
  scentFactor(from, to) {
    const w = this.game.windVec, wl = Math.hypot(w.x, w.z);
    if (wl < 0.2) return 1;
    const dx = to.x - from.x, dz = to.z - from.z, dl = Math.hypot(dx, dz) || 1;
    const along = (dx * w.x + dz * w.z) / (dl * wl);
    return along > 0 ? 1 + along * Math.min(1, wl) : 1 + along * 0.45;
  }

  // ---- wild turkeys: a flock scratching through the leaves for mast in open woods; startled,
  // they run, and then burst up into the trees
  updateTurkeys(dt) {
    const g = this.game, P = g.player;
    this.turkeyT -= dt;
    const day = g.env.dayFactor > 0.4 && g.env.weather.rain < 0.5;
    if (this.turkeyT < 0 && day && !this.turkeys.some((t) => t.state !== 'off')) {
      this.turkeyT = 60 + Math.random() * 90;
      for (let tries = 0; tries < 16; tries++) {
        const a = Math.random() * 6.28, d = 45 + Math.random() * 45, x = P.pos.x + Math.cos(a) * d, z = P.pos.z + Math.sin(a) * d;
        const dens = forestDensity(x, z);
        if (dens < 0.25 || dens > 0.85 || g.waterAt(x, z) || Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40) continue;
        const n = 3 + Math.floor(Math.random() * 5);
        this.turkeys.forEach((T, i) => { if (i >= n) return; T.pos.set(x + (Math.random() - 0.5) * 10, 0, z + (Math.random() - 0.5) * 10); T.pos.y = g.groundY(T.pos.x, T.pos.z); T.state = 'feed'; T.t = Math.random() * 5; T.yaw = Math.random() * 6.28; T.alt = 0; T.m.visible = true; T.speed = 0; });
        break;
      }
    }
    for (const T of this.turkeys) {
      if (T.state === 'off') continue;
      T.t += dt;
      const dx = T.pos.x - P.pos.x, dz = T.pos.z - P.pos.z, dist = Math.hypot(dx, dz);
      const fear = P.noise > 0.8 ? 40 : P.noise > 0.3 ? 26 : 16;
      let want = T.yaw, spd = 0;
      if (T.state === 'feed') {
        spd = Math.sin(T.t * 0.7 + T.seed) > 0.1 ? 0.5 : 0; want = T.yaw + Math.sin(T.t * 0.4 + T.seed) * 0.8;
        if (dist < fear || this.turkeys.some((o) => o.state === 'run' || o.state === 'fly')) { T.state = 'run'; T.t = 0; }
      } else if (T.state === 'run') {
        spd = 5.5; want = Math.atan2(dx, dz) + Math.sin(T.seed) * 0.5;
        if (T.t > 1.2 + T.seed % 1 || dist < 8) { T.state = 'fly'; T.t = 0; g.audio?.flush?.(T.pos, P.pos); }
      } else if (T.state === 'fly') {
        spd = 13; want = Math.atan2(dx, dz) + Math.sin(T.seed) * 0.3; T.alt = Math.min(14, T.alt + dt * 7);
        if (T.t > 4) { T.state = 'off'; T.m.visible = false; continue; }
      }
      if (T.state !== 'fly' && spd > 0) { T.decide = (T.decide || 0) - dt; if (T.decide <= 0) { T.decide = 0.4; T.sy = steer(g, T, want, spd, { wade: 0.3 }); } want = T.sy ?? want; }
      T.yaw = lerpAngle(T.yaw, want, dt * 4);
      T.speed = lerp(T.speed, spd, dt * 3);
      let nx = T.pos.x + Math.sin(T.yaw) * T.speed * dt, nz = T.pos.z + Math.cos(T.yaw) * T.speed * dt;
      if (T.state !== 'fly') { const r = resolveCircle(g.colliders, nx, nz, 0.3, T.pos.y); nx = r.x; nz = r.z; }
      T.pos.x = nx; T.pos.z = nz; T.pos.y = g.groundY(nx, nz);
      if (!T.alt) this.prints(T, 3, 0.3, dt);
      this.animTurkey(T, dt);
      if (dist > 160) { T.state = 'off'; T.m.visible = false; }
    }
  }

  animTurkey(T, dt) {
    const u = T.m.userData, k = u.k * u.mesh.scale.x, fly = T.state === 'fly' ? 1 : 0;
    gait(T, GAITS.bird, T.speed / k, dt, 0.48);
    const ph = T.gPh * TAU;
    T.flyT = lerp(T.flyT ?? fly, fly, Math.min(1, dt * 5));
    const F = T.flyT;
    this.place(T, 0.3 * k, dt);
    T.m.position.y += T.alt;
    u.body.position.y = u.body.userData.p0[1] + (T.fix || 0) * (1 - F) / u.mesh.scale.x;
    // a gobbler in spring, strutting: fanned, puffed, wings dragging, head drawn back
    const strut = T.state === 'strut' || (T.state === 'feed' && T.kind === 'tom' && this.game.season === 'spring' && Math.sin(T.t * 0.25 + T.seed) > 0.2) ? 1 : 0;
    T.sT = lerp(T.sT ?? strut, strut, Math.min(1, dt * 2.5));
    const S = T.sT, run = T.state === 'run' ? 1 : 0;
    u.puff.scale.setScalar(1 + S * 0.16);
    pose(u.body, -T.pitch * (1 - F) + F * -0.25 + run * 0.12 + S * -0.08);
    const comp = T.pitch * (1 - F) - run * 0.12 + S * 0.08;
    for (let i = 0; i < 2; i++) {
      stride(T, i, _st);
      const sw = _st.sw * T.gAmp, l = _st.lift * clamp(T.speed / 0.3, 0, 1) * (1 - F);
      pose(u.legs[i][0], sw * (1 - F) + comp - l * 0.5 + F * 1.3);
      pose(u.legs[i][1], l * 1.1 + F * 0.9);
      pose(u.legs[i][2], -l * 0.6 + F * 0.8);
      this.bend(T, u.legs[i], i, 1 - F);
    }
    // pecking through the leaves; the head held still and thrust forward as it walks
    const peck = T.state === 'feed' && T.speed < 0.2 && !S ? Math.max(0, Math.sin(T.t * 4 + T.seed)) ** 2 : 0;
    const bob = T.speed > 0.1 && !F ? Math.sin(ph * 2) * 0.12 : 0;
    const tw = this.twitch(T, dt, 1.5);
    pose(u.neck, peck * 1.9 + bob + run * 0.55 + F * 1.0 - S * 0.45, T.twK === 0 ? tw * 0.6 : 0);
    pose(u.head, peck * 0.4 - run * 0.4 - F * 0.9 + S * 0.35);
    // wings: folded; dragged in a strut; out and beating in flight, gliding between bursts
    const beat = F * (Math.sin(T.t * 3) > -0.3 ? Math.sin(T.t * 22) : 0.15);
    u.wings.forEach((w, i) => {
      const s = i ? 1 : -1;
      pose(w, -S * 0.35, -s * F * 1.45, 0);
      w.userData.flap.rotation.set(0, 0, s * (beat * 0.7 + F * 0.1) + s * run * 0.15);
      w.userData.flap.position.y = w.userData.flap.userData.p0[1] - S * 0.04;
    });
    // the fan: spread and stood up in the strut, a little spread in flight, closed otherwise
    pose(u.tail, S * 1.95 + F * 0.35 - run * 0.15);
    const NF = u.fan.length;
    u.fan.forEach((f, i) => { const x = (i - (NF - 1) / 2) / ((NF - 1) / 2); pose(f, 0, x * (S * 1.35 + F * 0.5)); });
    if (F < 0.1) this.settle(T, [0, 1], 0, dt); else T.fix = 0;
  }

  updateTrout(dt) {
    const g = this.game, P = g.player.pos;
    this.fishT -= dt;
    if (this.fishT <= 0) {
      // look for a pool: deep enough, slow, unfrozen, near the player
      this.fishT = 4;
      this.fish = this.fish.filter((f) => !f.gone && Math.hypot(f.x - P.x, f.z - P.z) < 45);
      if (this.fish.length < 3 && (g.env.ice || 0) < 1) {
        for (let t = 0; t < 12; t++) {
          const a = Math.random() * 6.28, d = 8 + Math.random() * 22, x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
          const w = g.waterAt(x, z);
          if (!w || w.lake || (w.w || 0) > 6 || w.speed > 1.2) continue;
          if (stainAt(x, z) > 0.12) continue; // (nothing lives in mine water)
          const depth = w.level - g.groundY(x, z);
          if (depth < 0.25) continue;
          const n = 2 + Math.floor(Math.random() * 3);
          for (let i = 0; i < n; i++) this.fish.push({ x: x + (Math.random() - 0.5) * 1.2, z: z + (Math.random() - 0.5) * 1.2, y: w.level - Math.min(depth * 0.6, 0.35), yaw: Math.atan2(-(w.fx || 0), -(w.fz || 1)), ph: Math.random() * 6, vx: 0, vz: 0, dart: 0, gone: false });
          break;
        }
      }
    }
    let n = 0;
    for (const f of this.fish) {
      if (f.gone) continue;
      const d = Math.hypot(f.x - P.x, f.z - P.z);
      if (!f.dart && d < (g.player.noise > 0.3 ? 6 : 3.5)) { f.dart = 0.01; const a = Math.atan2(f.x - P.x, f.z - P.z) + (Math.random() - 0.5); f.vx = Math.sin(a) * 4; f.vz = Math.cos(a) * 4; f.yaw = a; }
      if (f.dart) { f.dart += dt; f.x += f.vx * dt; f.z += f.vz * dt; if (f.dart > 0.6) { f.gone = true; continue; } }
      f.ph += dt * 6;
      const sway = Math.sin(f.ph) * 0.12;
      this.m4.makeRotationY(f.yaw + sway).setPosition(f.x + Math.sin(f.ph * 0.3) * 0.05, f.y, f.z);
      this.trout.setMatrixAt(n++, this.m4);
      if (n >= 10) break;
    }
    this.trout.count = n;
    this.trout.instanceMatrix.needsUpdate = true;
  }

  // (tools/faunaview.mjs: one animal held in a state, in place, with its animation running)
  stage(s, dt) {
    this.dress(this.game.season);
    if (Array.isArray(s)) { this._staged = new Set(); for (const o of s) { this._many = true; this.stage(o, dt); } this._many = false; for (const o of [...this.deer, this.bear, ...this.turkeys, ...this.critters]) if (!this._staged.has(o)) { o.m.visible = false; o.state = 'off'; } return; }
    const deer = /buck|doe|fawn|yearling/.test(s.what), turkey = /turkey|tom|hen|poult/.test(s.what);
    const free = (o) => !this._staged || !this._staged.has(o);
    const A = deer ? this.deer.find((d) => d.m.userData.kind === s.what && free(d)) || this.deer.find(free) : /bear/.test(s.what) ? this.bear : turkey ? this.turkeys.find((t) => t.kind === (s.what === 'turkey' ? 'hen' : s.what) && free(t)) || this.turkeys.find(free) : this.critters.find((c) => c.kind === s.what && free(c));
    if (this._many) this._staged.add(A);
    else for (const o of [...this.deer, this.bear, ...this.turkeys, ...this.critters]) if (o !== A) { o.m.visible = false; o.state = 'off'; }
    A.pos.set(s.x, this.game.groundY(s.x, s.z), s.z); A.yaw = s.yaw; A.state = s.state === 'walk' ? (turkey ? 'feed' : deer ? 'travel' : 'forage') : s.state === 'run' && !turkey && !deer && /bear/.test(s.what) ? 'charge' : s.state; A.t = s.state === 'huff' ? 1.2 : (A.t || 0) + dt; A.m.visible = true;
    if (s.state === 'strut') A.state = 'strut';
    A.speed = s.speed ?? { walk: deer ? 1.4 : turkey ? 0.6 : 1.1, flee: 10, run: turkey ? 5.5 : /bear/.test(s.what) ? 8 : 5, hop: 1.5, climb: 3.5 }[s.state] ?? 0;
    if (deer) this.animDeer(A, dt);
    else if (A === this.bear) this.animBear(A, dt);
    else if (turkey) { A.alt = s.state === 'fly' ? 3 : 0; this.animTurkey(A, dt); }
    else {
      if (s.state === 'climb') { A.climb = 1.2; A.vx = A.vz = 0; } else { A.climb = 0; A.vx = Math.sin(A.yaw) * A.speed; A.vz = Math.cos(A.yaw) * A.speed; }
      this.animCritter(A, dt);
    }
  }

  update(dt) {
    this.dress(this.game.season);
    this.updateTrout(dt);
    this.updateTurkeys(dt);
    this.updateDeer(dt);
    this.updateBear(dt);
    this.updateCritters(dt);
    this.updateBirds(dt);
    this.updateBeaver(dt);
  }

  updateBeaver(dt) {
    const g = this.game, B = this.beaver, P = g.player.pos, hr = timeOfDay(g.env);
    const ponds = (W.dams || []).filter((d) => d.kind === 'beaver');
    const out = (hr > 18.3 || hr < 6.8) && g.env.season !== 'winter' && !(g.env.ice > 2);
    if (B.state === 'off') {
      B.dive = Math.max(0, B.dive - dt);
      if (!out || B.dive > 0) return;
      const D = ponds.find((d) => Math.hypot(d.x - P.x, d.z - P.z) < 140);
      if (!D) return;
      B.pond = D; B.state = 'swim'; B.t = 0; B.a = Math.random() * 6.28; B.m.visible = true;
    }
    const D = B.pond, lu = Math.min(18, D.len * 0.4);
    // circling between the lodge and the dam, towing a branch now and then
    B.t += dt; B.a += dt * 0.09;
    const cx = D.x - D.dx * (lu * 0.7), cz = D.z - D.dz * (lu * 0.7), R = Math.max(3, D.pw * 0.55);
    const x = cx + Math.cos(B.a) * R, z = cz + Math.sin(B.a) * R * 0.8;
    const w = g.waterAt(x, z);
    if (!w || !out || Math.hypot(D.x - P.x, D.z - P.z) > 170) { B.state = 'off'; B.m.visible = false; return; }
    const yaw = Math.atan2(-Math.sin(B.a), Math.cos(B.a) * 0.8);
    B.m.position.set(x, w.level - 0.06 + Math.sin(B.t * 2.1) * 0.015, z); B.m.rotation.y = yaw;
    B.wake.material.opacity = 0.3 + Math.sin(B.t * 3) * 0.1;
    // too close, and not careful about it: the tail comes down like a gunshot and it's gone
    const dist = Math.hypot(x - P.x, z - P.z);
    if (dist < (g.player.crouch ? 9 : 24) * this.scentFactor(P, B.m.position)) {
      g.audio?.thud?.(); g.audio?.splash?.();
      if (!this.slapToast) { this.slapToast = true; g.toast('A crack like a rifle shot from the pond — a beaver\'s tail. Then nothing but rings on the water.'); }
      B.state = 'off'; B.m.visible = false; B.dive = 90;
    }
  }

  thrust(origin, dir) {
    const B = this.bear;
    if (B.state === 'off') return;
    const v = B.pos.clone().sub(origin); v.y = 0;
    if (v.length() < 5 && v.normalize().dot(new THREE.Vector3(dir.x, 0, dir.z).normalize()) > 0.4) {
      B.state = 'leave'; B.t = 0;
      this.game.toast('The bear wheels away from the fire.');
    }
  }
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, t);
}
