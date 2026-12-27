import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { resolveCircle } from '../util/spatial.js';
import { riverRaw, forestDensity, nearestWaterDist, HALF, W, trailDist, openAt, cellIndex } from '../world/worldgen.js';
import { clamp, lerp } from '../util/noise.js';
import { MASK_LAYER } from '../render/post.js';
// (on the mask layer: the ink pass outlines animals harder and hatches them less - post.js)
const marked = (o) => { o.traverse((c) => { if (c.isMesh && !c.userData.noMask) c.layers.enable(MASK_LAYER); }); return o; };
import { roster, menace } from './wary.js';
import { Trout } from './trout.js';
import { makeDeer, makeBear, makeTurkey, makeSquirrel, makeRabbit, makeCoyote, makeRaccoon, makeBeaver, CUB, bonesGeometry, GAITS, gait, stride, pose, tube, blob, mix } from './creatures.js';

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
const hyp = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const alive = (a) => a.state !== 'off' && a.state !== 'dead';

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
    // a sow's cubs: the same bear, small (her first year), at her heels or up a tree
    this.cubs = [];
    for (let i = 0; i < 2; i++) { const m = makeBear(CUB); m.visible = false; s.add(marked(m)); this.cubs.push({ m, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, gait: 0, seed: 7 + i * 5, up: 0 }); }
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
    // the coyote pack (up to four), a raccoon for the camp, and bodies to draw what lies dead nearby:
    // all in the scene from the start, so the first one you meet costs nothing to draw
    this.coyotes = [];
    for (let i = 0; i < 4; i++) { const m = makeCoyote(i); m.visible = false; s.add(marked(m)); this.coyotes.push({ m, i, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, seed: Math.random() * 10 }); }
    this.pack = { mode: 'off', t: 0, g: null, tgt: null, x: 0, z: 0, think: 0, huntCool: 0, dartT: 15, push: 0, scared: false, a0: 0 };
    { const m = makeRaccoon(); m.visible = false; s.add(marked(m)); this.coon = { m, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, seed: 1, cool: 30, grab: 0, bag: false }; }
    this.dead = [0, 1].map((i) => {
      const m = makeDeer(i ? 'buck' : 'doe', 'autumn', 7 + i), u = m.userData;
      pose(u.neck, 0.6, 0.15); pose(u.neck2, 0.4, 0.1); pose(u.head, 0.4); u.legs.forEach((J, k) => { pose(J[0], k < 2 ? 0.5 : -0.3); pose(J[1], k < 2 ? -0.3 : 0.4); });
      m.visible = false; s.add(marked(m));
      return { m, c: null };
    });
    { const B = bonesGeometry(); this.boneM = [0, 1].map(() => { const m = new THREE.Mesh(B, mat()); m.visible = false; s.add(m); return { m, c: null }; }); }
    this.herd = null; this.flockG = null; this.alarmT = 6; this.carcT = 0; this.bearT = 5; this.carr = null; this.carrT = 0;
    // a beaver working its pond at dawn and dusk: just a dark head above the water and a V of wake
    {
      // (the back awash, the blunt head and small round ears up, the paddle of the tail sculling behind; and, some
      // laps, a cut branch in its teeth, trailing down its side)
      const m = new THREE.Group(), bv = makeBeaver(), GR = [0.3, 0.36, 0.16], BK = [0.32, 0.25, 0.17]; m.add(bv);
      const br = new THREE.Mesh(mergeGeoms([tube([{ x: 0.02, y: 0.03, z: 0.42, w: 0.012, t: 0.012, b: 0.012 }, { x: 0.16, y: 0.0, z: 0.1, w: 0.014, t: 0.014, b: 0.014 }, { x: 0.24, y: -0.02, z: -0.5, w: 0.009, t: 0.009, b: 0.009 }, { x: 0.22, y: -0.02, z: -0.95, w: 0.004, t: 0.004, b: 0.004 }], (u) => (u < 0.06 ? [0.8, 0.7, 0.5] : BK), { n: 5 }), ...[0, 1, 2, 3, 4, 5, 6].map((i) => blob(0.24 + (i % 2 ? 1 : -1) * (0.09 + (i % 3) * 0.03), 0.0, -0.25 - i * 0.11, 0.07, 0.012, 0.045, i % 3 ? GR : [0.4, 0.42, 0.2], { n: 5, rings: 2 }))]), mat());
      br.geometry.computeVertexNormals(); br.position.y = 0.17; br.visible = false; m.add(br);
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.01, 0.15, -1.6, 0.01, -3.2, -1.3, 0.01, -3.3, 0, 0.01, 0.15, 1.6, 0.01, -3.2, 1.3, 0.01, -3.3], 3));
      const wake = new THREE.Mesh(wg, new THREE.MeshLambertMaterial({ color: 0xcfc6b0, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }) /* (lit: a pale wake doesn't glow at dusk) */);
      wake.userData.noMask = true;
      m.add(wake); m.visible = false; s.add(marked(m));
      this.beaver = { m, bv, br, wake, state: 'off', t: 0, a: 0, dive: 0, pond: null, pos: m.position, lap: 0 };
    }
    // the trout in the creeks (trout.js), and the one a bear or a raccoon has in its mouth
    this.shoal = new Trout(game); this.trout = this.shoal.mesh;
    this.bear.fish = this.shoal.carried(1); this.bear.fish.position.set(0, -0.1, 0.34); this.bear.m.userData.head.add(this.bear.fish);
    this.coon.fish = this.shoal.carried(0.62); this.coon.fish.position.set(0, -0.02, 0.09); this.coon.m.userData.head.add(this.coon.fish);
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
    this.bear.state = 'off'; this.bear.m.visible = false; this.den = null; this.dropFish(this.bear);
    for (const c of this.critters) { c.state = 'off'; c.m.visible = false; }
    if (this.pack.mode !== 'off') this.packOff();
    this.coon.state = 'off'; this.coon.m.visible = false; this.shoal.clear(); this.shoal.fresh = true;
    this.release();
  }
  // give the groups that had bodies back to the map, where they stand now
  release() {
    const now = this.game.absTime(), B = this.bear;
    if (this.herd && !this.deer.some(alive)) { const G = this.herd; if (this.herdN) { G.x = this.herdX; G.z = this.herdZ; } G.live = false; G.cool = now + 0.03; this.herd = null; }
    if (this.flockG && !this.turkeys.some(alive)) { const G = this.flockG; if (this.flockN) { G.x = this.flockX; G.z = this.flockZ; } G.live = false; G.cool = now + 0.04; this.flockG = null; }
    if (B.grp && B.state === 'off') { B.grp.x = B.pos.x; B.grp.z = B.pos.z; B.grp.live = false; B.grp.cool = now + 0.05; B.grp = null; }
  }

  // ---- white-tailed deer: crepuscular. They feed at dawn and dusk in openings and along edges,
  // move between bedding cover and feeding ground single file on their trails, and lie up in
  // thick cover through the middle of the day — invisible until you nearly step on them.
  // A herd is one of the map's (ecology.js): it gets its bodies where that herd is, on the best ground
  // there for the hour. force: bring the nearest herd in if none is close (tools, events).
  spawnHerd(force = true) {
    const g = this.game, eco = g.eco, P = g.player.pos, hr = timeOfDay(g.env);
    for (const D of this.deer) { D.state = 'off'; D.m.visible = false; }
    this.release();
    let G = eco.nearest('deer', P.x, P.z, 230, true);
    if (!G && force) { G = eco.nearest('deer', P.x, P.z, 1e9, true); const s = G && eco.pick('deer', P.x, P.z, 60, 110); if (s) { G.x = s.x; G.z = s.z; } }
    if (!G) return false;
    const midday = hr > 9.5 && hr < 16.5;
    // the bodies, as the herd is: its grown deer, and as many fawns as it has raised this year (ecology.js)
    const fawnSlots = this.deer.filter((D) => D.m.userData.kind === 'fawn'), grown = this.deer.filter((D) => D.m.userData.kind !== 'fawn');
    const nf = Math.min(fawnSlots.length, G.young || 0), slots = [...grown.slice(0, Math.max(1, G.n - (G.young || 0))), ...fawnSlots.slice(0, nf)];
    const n = Math.min(slots.length, G.n);
    let bx = 0, bz = 0, bs = -1e9, mode = '';
    for (let tries = 0; tries < 24; tries++) {
      const a = Math.random() * 6.28, d = Math.random() * 70;
      const x = G.x + Math.cos(a) * d, z = G.z + Math.sin(a) * d;
      if (Math.hypot(x - P.x, z - P.z) < (midday ? 38 : 55) || Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40 || g.waterAt(x, z)) continue;
      const dens = forestDensity(x, z);
      let m, sc = eco.at('deer', x, z) + Math.random() * 0.4;
      if (midday) { m = 'bedded'; sc += dens; }                                   // lying up in the thick stuff
      else if ((hr > 17.5 || hr < 7) && nearestWaterDist(x, z) < 6 && nearestWaterDist(x, z) > 0.5) { m = 'graze'; sc += 0.5; }   // down to the water at dusk
      else if (trailDist(x, z) < 4 && Math.random() < 0.45) { m = 'travel'; sc += 0.3; }   // filing along a trail
      else { m = 'graze'; sc += openAt(x, z) - (dens > 0.6 ? 0.4 : 0); }
      if (sc > bs) { bs = sc; bx = x; bz = z; mode = m; }
    }
    if (!mode) return false;
    const x = bx, z = bz;
    let k = 0;
    const goalA = Math.random() * 6.28;
    for (const D of slots) {
      if (k >= n) break;
      const off = mode === 'travel' ? k * 3.5 : 0;
      D.pos.set(x + (mode === 'travel' ? -Math.sin(goalA) * off : (Math.random() - 0.5) * 12), 0, z + (mode === 'travel' ? -Math.cos(goalA) * off : (Math.random() - 0.5) * 12));
      D.pos.y = g.groundY(D.pos.x, D.pos.z);
      D.yaw = mode === 'travel' ? goalA : Math.random() * 6.28; D.state = mode; D.t = 0; D.m.visible = true; D.speed = 0;
      D.leader = k === 0 ? null : slots[k - 1]; D.heading = goalA; D.decide = 0; D.from = null; D.watch = null; D.up = false;
      if (k === 0 && g.tracks && g.printable(D.pos.x, D.pos.z, D.pos.y)) { g.tracks.trail(1, D.pos.x, D.pos.z, mode === 'travel' ? goalA : D.yaw, 30 + Math.random() * 25, g.groundY.bind(g), 0.05 + Math.random() * 0.3); if (g.env.snowAt(D.pos.x, D.pos.z) > 0.25) g.later?.(20, () => g.learn?.('tracks')); }
      k++;
    }
    this.herd = G; G.live = true; this.herdN = 0; g.moment?.("deer");
    // somewhere better within a walk, to drift toward as they feed
    const q = mode === 'graze' ? eco.pick('deer', x, z, 20, 90, 8) : null;
    this.herdGoal = q && q.s > eco.at('deer', x, z) + 0.3 ? { x: q.x, z: q.z } : null;
    return true;
  }
  // what is near p that `who` minds (wary.js): asked of the hunters with bodies, listed once a frame
  menace(p, who, self = null) { return menace(this.wild || (this.wild = roster(this.game)), p, who, self); }
  get lying() { const y = this.game.env.year ?? 2.5; return y > 0.9 && y < 1.55; }   // (the weeks a fawn lies still rather than runs)
  // a deer goes: flag up, blowing, and the turkeys in earshot look up at it. A fawn in its first weeks drops where it is
  bolt(D, from, loud = true) {
    const g = this.game, young = D.m.userData.kind === 'fawn' && this.lying && D.state !== 'hide' && g.fire.nearest >= 200 && (!from || Math.hypot(from.pos.x - D.pos.x, from.pos.z - D.pos.z) > 5);
    D.state = young ? 'hide' : 'flee'; D.t = 0; D.from = from; D.up = false; D.foe = null;
    if (loud && !young) { g.audio?.snort(D.pos, g.player.pos); for (const T of this.turkeys) if (T.state === 'feed' && hyp(T.pos, D.pos) < 60) { T.state = 'alert'; T.t = 0; } }
  }
  // a deer dies where it stands: one fewer in its herd, and a carcass on the ground
  killDeer(D, by) {
    const G = this.herd;
    D.state = 'off'; D.m.visible = false;
    const fawn = D.m.userData.kind === 'fawn';
    if (G) { G.n = Math.max(0, G.n - 1); G.young = Math.max(0, Math.min(G.n, (G.young || 0) - (fawn ? 1 : 0))); if (G.n <= 0) G.back = this.game.absTime() + 3; }
    const c = this.game.eco.addCarcass('deer', D.pos.x, D.pos.z, by);
    if (fawn && c) { c.fawn = 1; c.meat = 1.5; c.hide = 0; c.st = -1; this.game.eco.relabel(c); }   // (there is not much of one)
    return c;
  }
  // the way up out of rising water: the highest ground a few strides off
  uphill(p) {
    let best = 0, bh = -1e9;
    for (let i = 0; i < 8; i++) { const a = i * 0.785, h = this.game.groundY(p.x + Math.sin(a) * 9, p.z + Math.cos(a) * 9); if (h > bh) { bh = h; best = a; } }
    return best;
  }

  updateDeer(dt) {
    const g = this.game, P = g.player;
    const hr = timeOfDay(g.env);
    const active = hr < 9.5 || hr > 16.5 || Math.random() < 0.6;
    this.herdT -= dt;
    if (!this.deer.some(alive)) { this.release(); if (this.herdT < 0) { this.herdT = 5 + Math.random() * 8; this.spawnHerd(false); } }
    const snow = clamp((g.env.snowAt(P.pos.x, P.pos.z) - 0.5) * 2, 0, 1), fl = W.flood || {}, rising = (fl.fast || 0) > 0.6 || ((r) => r.d < 60 && ((q) => q.fast > 0.6 || q.e > 0.15)(g.runoff.at(r.ri, r.i)))(riverRaw(P.pos.x, P.pos.z));
    this.herdN = 0;
    // the last weeks of autumn: two bucks on the same does will try each other
    const y = g.env.year ?? 2.5; this.rutting = y > 2.3 && y < 3;
    if (this.rutting && (this.sparT = (this.sparT ?? 12) - dt) < 0) {
      this.sparT = 25 + Math.random() * 50; const B = this.deer.filter((D) => D.m.userData.kind === 'buck' && D.state === 'graze');
      if (B.length > 1 && hyp(B[0].pos, B[1].pos) < 60) B.slice(0, 2).forEach((D, i) => { D.state = 'spar'; D.t = 0; D.foe = B[1 - i]; D.lead = i === 0; D.lock = false; });
    }
    for (const D of this.deer) {
      if (D.state === 'off') continue;
      const dx = D.pos.x - P.pos.x, dz = D.pos.z - P.pos.z, dist = Math.hypot(dx, dz);
      D.t += dt; D.decide -= dt;
      this.herdX = D.pos.x; this.herdZ = D.pos.z; this.herdN++;
      // what else it minds (wary.js): it looks up at what is near, and goes from what is too near. A herd with fawns
      // gives a bear a wide berth; a doe will go for a fox or a cat that comes at hers, and see it off
      const fawn = D.m.userData.kind === 'fawn', M = D.state === 'flee' || D.state === 'drive' ? null : this.menace(D.pos, fawn ? 'fawn' : 'deer');
      if (M && D.state === 'hide') { if (M.d < 2.6 && M.k !== 'fox') this.bolt(D, M.A); }
      else if (M) {
        const small = M.k === 'fox' || M.k === 'bobcat', kid = small && D.m.userData.kind === 'doe' && (this.herd?.young || 0) > 0 && !this.deer.some((o) => o.state === 'drive') && this.deer.find((o) => alive(o) && o.m.userData.kind === 'fawn' && hyp(o.pos, M.pos) < 22);
        if (kid) { D.state = 'drive'; D.t = 0; D.foe = M.A; g.audio?.snort(D.pos, P.pos); }
        else if (M.d < M.bolt * (M.k === 'bear' && (this.herd?.young || 0) > 0 ? 1.7 : 1)) this.bolt(D, M.A);
        else if (D.state === 'graze' || D.state === 'travel' || D.state === 'spar') { D.state = 'alert'; D.t = 0; D.watch = M.pos; }
        else if (D.state === 'alert') { D.watch = M.pos; D.t = Math.min(D.t, 5); }
      }
      if (g.fire.active && g.fire.nearest < 300 && (D.hc = (D.hc || 0) - dt) < 0) { D.hc = 0.5; if (g.fire.heatAt(D.pos.x, D.pos.z) > 0.5 && Math.random() < 0.3) { this.killDeer(D, 'fire'); continue; } }
      if (rising && D.state !== 'flee' && nearestWaterDist(D.pos.x, D.pos.z) < 16) { D.state = 'flee'; D.t = 0; D.from = null; D.up = true; }
      // they hear a running person a long way off; a quiet one gets close — and they smell you
      // from twice as far if the wind is carrying your scent to them
      const scent = this.scentFactor(P.pos, D.pos);
      const fear = (P.noise > 0.8 ? 32 : P.noise > 0.3 ? 20 : 12) * scent * (1 + Math.min(0.4, g.eco.scent * 0.3)) + (g.fire.nearest < 200 ? 60 : 0);
      let want = D.yaw, spd = 0;
      // one deer bolting puts the whole group up
      if (D.state !== 'flee' && D.state !== 'hide' && D.state !== 'drive' && this.deer.some((o) => o !== D && o.state === 'flee' && o.t > 0.25 + (D.graze % 0.4) && Math.hypot(o.pos.x - D.pos.x, o.pos.z - D.pos.z) < 45)) this.bolt(D, this.deer.find((o) => o.state === 'flee' && o.from)?.from || null, false);
      if (D.state === 'bedded') {
        if (dist < fear * 1.1 || g.fire.nearest < 150) { this.bolt(D, null); g.audio?.flush?.(D.pos, P.pos); }
        // (up again to feed as the day goes over, one and then the rest)
        else if ((hr > 16.5 || hr < 9.5) && D.t > 15 && Math.random() < dt * (this.deer.some((o) => o.state === 'graze') ? 0.2 : 0.03)) { D.state = 'graze'; D.t = 0; }
      } else if (D.state === 'graze') {
        spd = Math.sin(D.t * 0.3 + D.graze) > 0.6 ? 0.6 : 0;
        want = D.yaw + Math.sin(D.t * 0.2 + D.graze) * 0.4;
        // feeding their way toward better ground, if there is some in reach
        const q = this.herdGoal;
        if (q && Math.hypot(q.x - D.pos.x, q.z - D.pos.z) > 14) want = Math.atan2(q.x - D.pos.x, q.z - D.pos.z) + Math.sin(D.t * 0.2 + D.graze) * 0.6;
        // the rut: a buck with his neck stretched out, at the heels of a doe who keeps walking
        const doe = this.rutting && D.m.userData.kind === 'buck' ? this.deer.find((o) => o.m.userData.kind === 'doe' && o.state === 'graze' && hyp(o.pos, D.pos) < 45) : null; D.tend = 0;
        if (doe) { const w = hyp(doe.pos, D.pos); if (w > 3.4) { D.tend = 1; want = Math.atan2(doe.pos.x - D.pos.x, doe.pos.z - D.pos.z); spd = w > 12 ? 2.6 : 1.3; } }
        // the middle of the day: one lies down, and then the others
        if (hr > 10 && hr < 16 && D.t > 40 && Math.random() < dt * (this.deer.some((o) => o.state === 'bedded') ? 0.12 : 0.015)) { D.state = 'bedded'; D.t = 0; }
        if (dist < fear * 1.6) { D.state = 'alert'; D.t = 0; D.watch = null; }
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
        if (dist < fear * 1.5) { for (const o of this.deer) if (o.state === 'travel') { o.state = 'alert'; o.t = 0; o.watch = null; } }
        if (D.t > 90) { D.state = 'graze'; D.t = 0; }
      } else if (D.state === 'alert') {
        // (staring at you, or at whatever the jays are shouting about)
        const w = D.watch || P.pos;
        D.yaw = lerpAngle(D.yaw, Math.atan2(w.x - D.pos.x, w.z - D.pos.z), dt * 3); want = D.yaw;
        if (dist < fear || (D.t > 6 + Math.random() * 4 && dist < fear * 1.3)) this.bolt(D, null);
        else if (D.t > 8 && dist > fear * 1.6) { D.state = active ? 'graze' : 'bedded'; D.t = 0; }
      } else if (D.state === 'hide') {
        // flat in the grass, not a hair moving, till everything has gone by; or till you all but tread on it
        if (dist < 2 || g.fire.nearest < 150) this.bolt(D, null);
        else if (dist < 7 && !D.told) { D.told = true; g.learn?.('fawn', { x: D.pos.x, y: D.pos.y + 0.2, z: D.pos.z }); if (!this.fawnSaid) { this.fawnSaid = true; g.toast('A fawn, flat in the grass, spots and dead leaves all one. It does not so much as blink. The doe will be watching you.'); } }
        else if (D.t > 25 && dist > 18 && !M) { D.state = 'graze'; D.t = 0; const o = this.deer.find((q) => q.state === 'graze' && q.m.userData.kind === 'doe'); if (o) D.yaw = Math.atan2(o.pos.x - D.pos.x, o.pos.z - D.pos.z); }
      } else if (D.state === 'drive') {
        // a doe with a fawn in the grass, ears back, straight at the fox
        const A = D.foe; if (!A || A.state === 'off' || D.t > 6 || dist < fear * 0.7) { D.state = 'alert'; D.t = 0; D.watch = A?.pos || null; }
        else { want = Math.atan2(A.pos.x - D.pos.x, A.pos.z - D.pos.z); spd = 8.5; if (hyp(A.pos, D.pos) < 7) g.hunters?.rout?.(A, D.pos); }
      } else if (D.state === 'spar') {
        // two bucks with their heads down, antlers locked, shoving; one gives, and goes
        const O = D.foe; if (!O || O.state !== 'spar' || dist < fear) { D.state = 'alert'; D.t = 0; D.watch = null; D.foe = null; }
        else {
          const ox = O.pos.x - D.pos.x, oz = O.pos.z - D.pos.z, od = Math.hypot(ox, oz) || 1, gap = 2.5; want = Math.atan2(ox, oz);
          if (od > gap + 0.5) spd = 1.8;
          else {
            D.lock = true; const T = Math.min(D.t, O.t), shove = (D.lead ? 1 : -1) * (T > 11 ? 1.1 : Math.sin(T * 1.3) * 0.55), k = (od - gap) * 1.5 * dt;
            D.pos.x += ox / od * (shove * dt + k); D.pos.z += oz / od * (shove * dt + k); D.shove = Math.abs(shove);
            if (D.lead && (D.clk = (D.clk || 0) - dt) < 0) { D.clk = 0.5 + Math.random() * 1.2; g.audio?.antlers?.(D.pos, P.pos); if (dist < 90) g.learn?.('rut', { x: D.pos.x, y: D.pos.y + 1, z: D.pos.z }); }
            if (T > 14 && D.lead) { O.state = 'yield'; O.t = 0; O.from = D; D.state = 'graze'; D.t = 0; D.foe = O.foe = null; }
          }
        }
      } else if (D.state === 'yield') {
        spd = D.t < 3 ? 5 : 2; const F = D.from; if (F) want = Math.atan2(D.pos.x - F.pos.x, D.pos.z - F.pos.z); if (D.t > 6) { D.state = 'graze'; D.t = 0; D.from = null; }
      } else if (D.state === 'flee') {
        spd = D.t < 0.4 ? 3 : 11 * (1 - snow * 0.22);   // (belly-deep snow slows a deer, and not much else)
        // away from you (or the pack, the fire, the water), bending onto a trail or downhill where it can
        const F = D.from && D.from.state !== 'off' ? D.from.pos : null;
        let away = F ? Math.atan2(D.pos.x - F.x, D.pos.z - F.z) : Math.atan2(dx, dz);
        if (g.fire.nearestCell && g.fire.nearest < 200) away = Math.atan2(D.pos.x - g.fire.nearestCell.x, D.pos.z - g.fire.nearestCell.z);
        if (D.up) { away = this.uphill(D.pos); spd = 7; if (D.t > 9 || nearestWaterDist(D.pos.x, D.pos.z) > 45) { D.state = 'alert'; D.t = 0; D.up = false; D.watch = null; } }
        want = away + Math.sin(D.t * 1.3 + D.graze) * 0.35;
        if (dist > 150 && D.t > 4) { D.state = 'off'; D.m.visible = false; continue; }
      }
      if (spd > 0.05 || D.state === 'flee') {
        if (D.decide <= 0 || D.state === 'flee' || D.state === 'drive') { D.steerYaw = steer(g, D, want, spd, { trail: D.state !== 'graze', wade: 0.9 }); D.decide = Math.max(D.decide, 0.25); }
        D.yaw = lerpAngle(D.yaw, D.steerYaw ?? want, dt * (D.state === 'flee' || D.state === 'drive' ? 5 : 2.5));
      } else if (D.state !== 'bedded' && D.state !== 'hide') D.yaw = lerpAngle(D.yaw, want, dt * 1.5);
      D.speed = lerp(D.speed, spd, dt * (D.state === 'flee' || D.state === 'drive' ? 3 : 1.5));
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
  // the mouth to the ground: what the neck and the forequarters have still to give (or give back) for the muzzle to be on
  // it, found a frame at a time, on any slope. k: how much one unit of it brings the mouth down is up to the pose
  mouth(A, u, h, dt, lo, hi) {
    u.head.updateWorldMatrix(true, false); _v.set(...u.muzzle).applyMatrix4(u.head.matrixWorld); const sk = u.mesh.scale.x;
    A.low = clamp((A.low || 0) + clamp((_v.y - this.game.groundY(_v.x, _v.z) - h) / sk, -0.2, 0.2) * Math.min(1, dt * 9), lo, hi);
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
    const hide = D.state === 'hide' ? 1 : 0, bed = D.state === 'bedded' || hide ? 1 : 0, spar = D.state === 'spar' ? 1 : 0;
    D.bedT = lerp(D.bedT ?? bed, bed, Math.min(1, dt * 3));
    const drop = this.place(D, u.L * sk, dt, 0.22 * sk), ph = D.gPh * TAU, B = D.bedT;
    // the bound: up and over, the back rocking; a walk just nods
    const rock = run * 0.2 * Math.sin(ph + 0.4) + walk * 0.02 * Math.sin(ph * 2);
    u.body.position.y = u.body.userData.p0[1] + (-drop + (D.fix || 0) * (1 - B)) / sk - B * (0.5 + (D.hdT || 0) * 0.03);
    pose(u.body, -D.pitch + rock + (D.grT || 0) * 0.13, 0, D.roll);
    const comp = D.pitch - rock - (D.grT || 0) * 0.13;
    // stamping a forefoot at something it can't make out
    const stomp = D.state === 'alert' && D.t > 1 ? Math.max(0, Math.sin(D.t * 2.6 + D.graze)) ** 4 : 0;
    u.legs.forEach((J, i) => {
      stride(D, i, _st);
      const sw = _st.sw * D.gAmp, l = _st.lift * clamp(spd / 0.4, 0, 1);
      if (i < 2) {
        const st = i === 0 ? stomp : 0;
        pose(J[0], sw + comp - l * (0.2 + run * 0.3) + B * 0.65 - st * 0.4 + (D.grT || 0) * (i ? 0.15 : -0.24), 0, -D.roll);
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
    const nx = (D.hdT || 0) * 1.5 + (D.spT || 0) * (1.25 + 0.06 * Math.sin(D.t * 5)) + (D.tdT || 0) * 0.75 + (D.state === 'alert' ? -0.3 : D.state === 'flee' ? 0.35 * run : 0.15 * walk) + B * -0.1 + walk * 0.06 * Math.sin(ph * 2 + 1) + run * 0.12 * Math.sin(ph + 2.2);
    D.lk = lerp(D.lk ?? 0, look * (1 - D.grT), Math.min(1, dt * 3));
    // grazing: the neck comes down in a curve and the muzzle finds the grass, uphill or down (D.low: what it still has to
    // give for that, found a frame at a time), the face held a little off plumb and working at what it has
    const G = D.grT, gn = G * (1.75 + (D.low || 0)), yw = D.lk * 0.5 + (D.twK === 0 ? tw * 0.2 : 0) + G * Math.sin(D.t * 0.23 + D.graze) * 0.22;
    pose(u.neck, nx * 0.6 + gn * 0.86, yw * 0.6); pose(u.neck2, nx * 0.4 + gn * 0.14, yw * 0.6);
    D.hdT = lerp(D.hdT ?? 0, hide, Math.min(1, dt * 5)); D.spT = lerp(D.spT ?? 0, spar, Math.min(1, dt * 3)); D.tdT = lerp(D.tdT ?? 0, D.tend && D.state === 'graze' ? 1 : 0, Math.min(1, dt * 3));
    pose(u.head, D.hdT * -2.1 + D.spT * -0.62 - D.tdT * 0.65 + G * (1.2 - 0.7 - gn + comp) + chew - (D.state === 'flee' ? 0.4 * run : 0) - (D.state === 'alert' ? 0.2 : 0), D.lk * 0.4);
    if (G > 0.6) this.mouth(D, u, 0.02 * sk, dt, -0.75, 0.5);
    // ears: up and forward when alert, laid back running; a flick now and then
    const back = D.state === 'flee' || D.state === 'drive' ? Math.max(run, 0.6) : D.hdT + D.spT * 0.8, fw = D.state === 'alert' ? 1 : 0;
    u.ears.forEach((e, i) => pose(e, back * 0.9 - fw * 0.3 - G * 0.1 + (D.twK === 1 + i ? -tw * 0.5 : 0), fw * (i ? -0.2 : 0.2), back * (i ? 0.5 : -0.5) + (fw * 0.25 - G * 0.5) * (i ? 1 : -1)));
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
    const u = B.m.userData, g = this.game, sk = u.mesh.scale.x, spd = B.speed / sk;
    gait(B, GAITS.bear, spd, dt, u.legLen);
    const run = B.gKind === 2 ? clamp((spd - 4) / 3, 0, 1) : 0, walk = clamp(spd / 1, 0, 1) * (1 - run);
    const bed = B.state === 'den' ? 1 : 0;
    B.bedT = lerp(B.bedT ?? bed, bed, Math.min(1, dt * 3));
    const drop = this.place(B, u.L * sk, dt, 0.4 * sk), ph = B.gPh * TAU, D = B.bedT;
    // rearing up to look and smell, popping its jaws
    const rear = B.state === 'huff' ? clamp(B.t * 1.6, 0, 1) * clamp((2.4 - B.t) * 2, 0, 1) : 0;
    B.rr = lerp(B.rr ?? 0, rear, Math.min(1, dt * 5));
    const R = B.rr, rock = run * 0.12 * Math.sin(ph + 0.5);
    u.body.position.y = u.body.userData.p0[1] + (-drop + (B.fix || 0) * (1 - D)) / sk - D * 0.36;
    B.fdT = lerp(B.fdT ?? 0, B.state === 'forage' && (B.speed < 0.3 && B.fp !== 'carry' || B.fp === 'rush') ? 1 : 0, Math.min(1, dt * 3)); const fdB = B.fdT * (0.16 + (B.low || 0) * 0.3);
    pose(u.body, -B.pitch - R * 1.12 + rock + fdB, 0, walk * 0.04 * Math.sin(ph) + B.roll * (1 - R));
    const comp = B.pitch + R * 1.12 - rock - fdB;
    u.legs.forEach((J, i) => {
      stride(B, i, _st);
      const sw = _st.sw * B.gAmp, l = _st.lift * clamp(spd / 0.4, 0, 1);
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
    const fn = B.fdT * (0.85 + (B.low || 0));
    pose(u.neck, fn + 0.05 + R * 0.75 + D * 0.5 + run * 0.1 * Math.sin(ph + 2), walk * 0.14 * Math.sin(ph) + (B.twK === 0 ? tw * 0.4 : 0));
    pose(u.head, sniff + (B.eat ? Math.sin(B.t * 5) * 0.1 : 0) + B.fdT * (1.0 - 0.27 - fn + comp) + R * 0.4 - D * 0.3 - run * 0.25);
    pose(u.tail, R * -0.6);
    if (B.fdT > 0.6) this.mouth(B, u, B.fp === 'stand' ? 0.42 : (B.eat ? 0.12 : 0.03) * sk, dt, -0.7, 0.8); // (over the water, watching it, and not in it)
    const shine = g.env.dayFactor < 0.3 && g.player.lightLevel > 0 && D < 0.5 ? 1 : 0; u.eyeMat.color.setRGB(shine * 2.1, shine * 1.3, shine * 0.7);   // (a bear's eyes come back red-orange)
    if (D < 0.1) this.settle(B, R > 0.1 ? [2, 3] : [0, 1, 2, 3], 0.05, dt); else B.fix = 0;
  }

  // ---- black bear: usually avoids you; surprise it up close and it may bluff-charge — or worse
  updateBear(dt) {
    const g = this.game, P = g.player, B = this.bear;
    if (B.state === 'off') {
      if (B.grp) this.release();
      // (denned in a cave you know: asleep there again when you come back to it, till the spring)
      if (this.den && g.season === 'winter' && this.den.home) { const q = this.den.home; if (Math.hypot(q.x - P.pos.x, q.z - P.pos.z) < 120) { this.denBear(this.den.cave); return; } }
      // one of the map's bears, when its wandering has brought it near
      if ((this.bearT -= dt) < 0) { this.bearT = 4; if (g.season !== 'winter' && g.eco.nearest('bear', P.pos.x, P.pos.z, 200, true)) this.spawnBear(false); }
      return;
    }
    if (B.grp) { B.grp.x = B.pos.x; B.grp.z = B.pos.z; }
    const dx = P.pos.x - B.pos.x, dz = P.pos.z - B.pos.z, dist = Math.hypot(dx, dz);
    const toP = Math.atan2(dx, dz);
    B.t += dt; if (B.den && B.state !== 'den') { B.den = null; this.den = null; }   // (woken, it is gone from that den: it does not lie down there again behind you)
    let spd = 0, want = B.yaw; const ate = B.eat; B.eat = false;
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
        // (spring, and it is up and gone about its business; or you are, and it is only a bear on the map again)
        if (g.season !== 'winter' || dist > 170) { B.state = 'off'; B.m.visible = false; if (g.season !== 'winter') this.den = null; }
        return;
      }
      case 'forage': {
        spd = Math.sin(B.t * 0.4) > 0.2 ? 1.0 : 0; want = B.yaw + Math.sin(B.t * 0.3) * 0.5;
        // a carcass on the wind, or the smell of your food (or of the bag you hung), and it stops wandering and comes
        if ((B.look = (B.look || 0) - dt) < 0) {
          B.look = 2;
          const C = g.eco.carrion(B.pos.x, B.pos.z, 170), R = C ? null : g.eco.reach(B.pos.x, B.pos.z);
          B.goal = !!(C || R); B.gx = C ? C.x : R ? R.x : 0; B.gz = C ? C.z : R ? R.z : 0; B.camp = !C && !!R && !R.bag; B.atBag = !C && !!R && R.bag;
          if (C && this.pack.mode === 'feed' && this.pack.tgt === C && dist < 130 && !this.robSaid) { this.robSaid = true; g.toast('The coyotes lift their heads from the carcass, all at once. A bear is walking in on them, and not hurrying.'); }
          if (B.camp && !B.told && dist < 90) { B.told = true; g.toast('A bear, nose up, working the wind toward you. It smells what you are carrying.'); g.learn?.('scent', { x: B.pos.x, y: B.pos.y + 0.8, z: B.pos.z }); }
        }
        // trout on their beds: down into the water after them (creek.js)
        let eating = false;
        if (!B.goal && !B.fawn) { const F = this.bearFish(B, dt, dist); if (F) { want = F.want; spd = F.spd; eating = true; } } else this.dropFish(B);
        if (B.goal) {
          const gd = Math.hypot(B.gx - B.pos.x, B.gz - B.pos.z);
          want = Math.atan2(B.gx - B.pos.x, B.gz - B.pos.z);
          if (gd > (B.camp ? 9 : ate ? 3.2 : 2.1)) spd = B.camp ? 1.7 : Math.min(1.7, 0.7 + gd * 0.35) * (Math.abs(lerpAngle(0, want - B.yaw, 1)) > 1 ? 0.3 : 1);   // (it slows as it comes up to it, and turns before it walks)
          else { spd = 0; eating = !B.camp; B.eat = eating && !B.atBag; if (B.atBag && (B.bagT = (B.bagT || 0) + dt) > 18) { B.state = 'leave'; B.t = 0; B.bagT = 0; } }   // (it cannot reach the bag, and gives it up)
        }
        // early summer: it quarters the grass for fawns lying up in it, and runs at one that gets up
        if (!B.goal && !B.bed && this.lying && (B.fawnT = (B.fawnT ?? 15) - dt) <= 0) {
          let F = B.fawn; if (!F || !alive(F) || hyp(F.pos, B.pos) > 60) { F = B.fawn = this.deer.find((D) => alive(D) && D.m.userData.kind === 'fawn' && hyp(D.pos, B.pos) < 45) || null; B.runT = 0; if (!F) B.fawnT = 6; }
          if (F) {
            const fd = hyp(F.pos, B.pos), run = F.state === 'flee'; want = Math.atan2(F.pos.x - B.pos.x, F.pos.z - B.pos.z) + (run || fd < 6 ? 0 : Math.sin(B.t * 0.5) * 0.7); spd = run ? 9.5 : 1.4;
            if (run) B.runT += dt; if (B.runT > 5) { B.fawn = null; B.fawnT = 60 + Math.random() * 60; }
            else if (fd < 1.7 && Math.random() < dt * 3) { const c = this.killDeer(F, 'bear'); B.fawn = null; B.fawnT = 150; B.goal = true; B.camp = B.atBag = false; B.gx = c.x; B.gz = c.z; B.look = 2; g.audio?.bearHuff(B.pos, P.pos); if (dist < 110) g.toast('The bear drops its head into the grass and there is one thin bleat. That is what it was looking for.'); }
          }
        }
        // a coyote nipping in behind it while it eats; or any of them near her cubs: round, and at it
        if (this.pack.mode !== 'off') {
          const Q = this.nearCoyote(B.pos), kd = this._kd, cub = B.cubs > 0 && this.cubs.some((C) => C.state !== 'off' && this.nearCoyote(C.pos) && this._kd < 24);
          B.crossT = (B.crossT || 0) - dt; if (Q && dist > 24 && ((ate || B.eat) && kd < 3 && B.crossT < 0 || (cub && kd < 45))) { B.state = 'drive'; B.t = 0; B.crossT = 16 + Math.random() * 10; B.foe = Q; B.long = cub; g.audio?.bearHuff(B.pos, P.pos); break; }
        }
        // a sow with her cubs about will not give way at all: come near them and she rears to face you
        const close = dist < 22 * this.scentFactor(P.pos, B.pos), cubNear = B.cubs > 0 && this.cubs.some((C) => C.state !== 'off' && (hyp(P.pos, C.pos) < 30 || (close && hyp(B.pos, C.pos) < 45)));   // (or near her, with them up a tree behind her)
        if (cubNear && !fireNear) {
          B.state = 'huff'; B.t = 0; B.defend = true; B.lastD = dist; g.audio?.bearHuff(B.pos, P.pos);
          if (!B.cubsTold) { B.cubsTold = true; g.toast('Cubs! They go up a tree like squirrels, and the sow turns, rears and pops her jaws at you. Back away. Slowly.', true); g.learn?.('cubs', { x: B.pos.x, y: B.pos.y + 1, z: B.pos.z }); g.tell?.('you came between a sow and her cubs.', 'bear'); }
          break;
        }
        // a bear with something to lose, or something to gain, does not give way so easily
        if (dist < (B.camp ? 11 : 22 * this.scentFactor(P.pos, B.pos) * (B.bed && !P.torchLit ? 0.7 : 1))) { // (its head down over loud water, it is slow to know you are there)
          B.state = Math.random() < (B.camp || eating ? 0.75 : dist < 12 ? 0.55 : 0.25) && !fireNear ? 'huff' : 'leave'; B.t = 0;
          B.defend = eating; B.lastD = dist; // (on a carcass it has something to keep: come on at it and it comes for you)
          g.audio?.bearHuff(B.pos, P.pos);
          if (B.state === 'huff') g.toast(B.bed ? 'The bear comes up out of the creek with water pouring off it, and pops its jaws. It means to keep its fishing. Back away — don\'t run.' : 'A black bear rears up, popping its jaws. Stand your ground — don\'t run.');
        }
        if (g.fire.nearest < 180) { B.state = 'leave'; B.t = 0; }
        break;
      }
      case 'drive': {
        // at the coyotes: a short rush, and back to its meat; a sow means it, and they go
        const Q = B.foe; if (!Q || Q.state === 'off' || B.t > (B.long ? 5 : 0.75) || dist < 16) { B.state = 'forage'; B.t = 2; break; }
        want = Math.atan2(Q.pos.x - B.pos.x, Q.pos.z - B.pos.z); spd = B.long ? 9 : 6.5; if (B.long && hyp(Q.pos, B.pos) < 9 && this.pack.mode !== 'flee') { g.audio?.bearRoar(B.pos, P.pos); this.scatter(); }
        break;
      }
      case 'huff':
        want = toP;
        if (P.noise > 0.8 && dist < 30) { B.state = 'charge'; B.t = 0; g.audio?.bearRoar(B.pos, P.pos); }
        else if (B.defend && dist < (B.cubs > 0 ? 24 : 9) && dist < (B.lastD = Math.max(B.lastD ?? dist, dist)) - 0.4) { B.state = 'charge'; B.t = 0; g.audio?.bearRoar(B.pos, P.pos); g.toast(B.cubs > 0 ? 'She comes for you, low and fast!' : B.bed ? 'It will not be moved off its fishing. It comes for you!' : 'It will not give up its meat. It comes for you!', true); }
        else if (B.defend && B.cubs > 0 && dist > 40 && B.t > 2.5) { B.state = 'forage'; B.t = 0; B.defend = false; } // (you have backed off: she lets you go, and till then she stands)
        else if (B.t > 3 + Math.random() * 2 && !(B.defend && B.cubs > 0)) { B.state = Math.random() < 0.35 ? 'bluff' : 'leave'; B.t = 0; if (B.state === 'bluff') g.audio?.bearRoar(B.pos, P.pos); }
        break;
      case 'bluff':
        want = toP; spd = 8;
        if ((P.noise > 0.8 && dist < 15) || (B.defend && dist < (B.lastD ?? dist) - 0.4)) { B.state = 'charge'; B.t = 0; } // (run from a bluff, or come on at one defending, and it is not a bluff)
        else if (dist < 5 || B.t > 2) { B.state = 'leave'; B.t = 0; }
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
        if (g.fire.nearestCell && g.fire.nearest < 220) want = Math.atan2(B.pos.x - g.fire.nearestCell.x, B.pos.z - g.fire.nearestCell.z);   // (ahead of the front, whatever you are doing)
        if (dist > 120) { B.state = 'off'; B.m.visible = false; return; }
        break;
    }
    if (spd > 0.3) { B.decide = (B.decide || 0) - dt; if (B.decide <= 0) { B.decide = 0.3; B.steerYaw = steer(g, B, want, spd, { trail: B.state === 'forage' || B.state === 'leave', wade: 1.2 }); } want = B.steerYaw ?? want; }
    if (B.bed && B.state !== 'forage' && B.state !== 'huff' && B.state !== 'bluff' && B.state !== 'charge') this.dropFish(B);
    B.yaw = lerpAngle(B.yaw, want, dt * 4);
    B.speed = lerp(B.speed, spd, dt * (B.fp === 'rush' ? 10 : 3));
    let nx = B.pos.x + Math.sin(B.yaw) * B.speed * dt, nz = B.pos.z + Math.cos(B.yaw) * B.speed * dt;
    const r = resolveCircle(g.colliders, nx, nz, 0.7, B.pos.y);
    B.pos.x = r.x; B.pos.z = r.z; B.pos.y = g.groundY(B.pos.x, B.pos.z);
    this.prints(B, 2, 0.75, dt);
    if (dist > 260) { B.state = 'off'; B.m.visible = false; return; }
    this.animBear(B, dt);
  }
  // A bear on the spawning beds: it wades in and stands over the gravel with its head low, rushes, and one time in a few
  // comes up with a trout, which it carries out to the bank to eat. Every one is a fish out of the creek; when they are
  // thinned, or it has had its fill, it goes on. → where it wants to go and how fast, or null
  bearFish(B, dt, dist) {
    const g = this.game, C = g.creek, S = this.shoal, P = g.player.pos;
    B.fishCool = (B.fishCool || 0) - dt;
    if (!B.bed) {
      if (B.fishCool > 0) return null; B.fishCool = 3;
      const q = C.bedNear(B.pos.x, B.pos.z, 170, 4); if (!q || q === B.badBed || g.env.ice > 1 || g.runoff.near(q.bx, q.bz).up > 0.7) return null; // (not in a flood)
      B.bed = q; B.fp = 'go'; B.ft = 0; B.had = 0;
    }
    const q = B.bed; B.ft += dt; let want = B.yaw, spd = 0;
    if (dist < 75 && !g.sleeping && B.fp !== 'go') g.learn?.('bearfish', { x: B.pos.x, y: B.pos.y + 0.8, z: B.pos.z });
    if (B.fp === 'go') {
      const d = Math.hypot(q.bx - B.pos.x, q.bz - B.pos.z), r = W.rivers[q.ri];
      // straight there; and if a bank or a ledge has it stopped, down to the creek where it can and along the bed of it
      if (B.ft < dt * 1.5) { B.via = -1; B.stk = 0; B.sx = B.pos.x; B.sz = B.pos.z; }
      if ((B.stk += dt) > 9) {
        if (Math.hypot(B.sx - B.pos.x, B.sz - B.pos.z) < 3 && d > 1.3) {
          let b = 1e9, bi = -1; for (let i = Math.max(0, q.bi - 40); i < Math.min(r.length, q.bi + 40); i++) { const e = Math.hypot(r[i].x - B.pos.x, r[i].z - B.pos.z), up = Math.abs(g.groundY(r[i].x, r[i].z) - B.pos.y) / Math.max(e, 1), s = e + Math.max(0, up - 0.4) * 80 + Math.random() * 12; if (s < b && Math.hypot(r[i].x - q.bx, r[i].z - q.bz) < 60) { b = s; bi = i; } } B.via = bi;
        }
        B.stk = 0; B.sx = B.pos.x; B.sz = B.pos.z;
      }
      let tx = q.bx, tz = q.bz; if (B.via >= 0) { const p = r[B.via]; tx = p.x; tz = p.z; if (Math.hypot(tx - B.pos.x, tz - B.pos.z) < 2) { if (B.via === q.bi) B.via = -1; else B.via += Math.sign(q.bi - B.via); } }
      want = Math.atan2(tx - B.pos.x, tz - B.pos.z); spd = Math.min(1.7, 0.5 + d * 0.3);
      if (d < 1.3 || (d < 5 && B.ft > 45 && g.waterAt(B.pos.x, B.pos.z))) { B.fp = 'stand'; B.ft = 0; B.wait = 3 + Math.random() * 5; S.scatter(B.pos.x, B.pos.z, 1.6); }
      else if (B.ft > 140) { B.badBed = q; this.dropFish(B); B.fishCool = 200; return null; } // (no way down to it)
    } else if (B.fp === 'stand') {
      const f = S.nearest(B.pos.x, B.pos.z, 5); if (f) { const a = Math.atan2(f.x - B.pos.x, f.z - B.pos.z); want = B.yaw + clamp(lerpAngle(0, a - B.yaw, 1), -0.6, 0.6); B.at = a; } else B.at = B.yaw + (Math.random() - 0.5) * 0.4;
      if (B.ft > B.wait) { B.fp = 'rush'; B.ft = 0; B.wet = false; }
    } else if (B.fp === 'rush') {
      want = B.at; spd = B.ft < 0.55 ? 5 : 0;
      if (B.ft > 0.25 && !B.wet) {
        B.wet = true; const w = g.waterAt(B.pos.x, B.pos.z); g.audio?.plop?.(B.pos, P, 1.6);
        if (w) for (let i = 0; i < 4; i++) g.hatch?.ring(B.pos.x + (Math.random() - 0.5) * 1.6, w.level, B.pos.z + (Math.random() - 0.5) * 1.6, 0.7 + Math.random() * 0.6);
      }
      if (B.ft > 0.8) {
        const x = B.pos.x + Math.sin(B.yaw), z = B.pos.z + Math.cos(B.yaw), got = Math.random() < 0.1 + 0.4 * clamp(q.n / 16, 0, 1); B.ft = 0;
        if (got) { q.n = Math.max(0, q.n - 1); S.taken(x, z, 4); B.had++; B.fish.visible = true; B.fp = 'carry'; if (B.grp) B.grp.fat = Math.min(1, (B.grp.fat ?? 0.5) + 0.012); } else B.fp = 'go';
        S.scatter(x, z, 3.2);
      }
    } else if (B.fp === 'carry') {
      // out to dry ground by it (looked for all round, the flattest near side first), and down with it there
      if (!B.bank) { let b = 1e9; for (let a = 0; a < TAU; a += 0.5) for (let r = 2.5; r < 9; r += 1.5) { const x = B.pos.x + Math.sin(a) * r, z = B.pos.z + Math.cos(a) * r; if (g.waterAt(x, z)) continue; const s = r + Math.abs(g.groundY(x, z) - B.pos.y) * 4 + (Math.hypot(x - P.x, z - P.z) < 15 ? 20 : 0); if (s < b) { b = s; B.bank = { x, z }; } } if (!B.bank) B.bank = { x: B.pos.x, z: B.pos.z }; }
      const d = Math.hypot(B.bank.x - B.pos.x, B.bank.z - B.pos.z); want = Math.atan2(B.bank.x - B.pos.x, B.bank.z - B.pos.z); spd = 1.5; if (d < 0.8 || B.ft > 9) { B.fp = 'eat'; B.ft = 0; B.bank = null; }
    } else if (B.fp === 'eat') {
      B.eat = true; if (B.ft > 7) { B.fish.visible = false; B.fp = 'go'; B.ft = 0; if (B.had >= 5 + (B.seed % 3) || q.n < 3) { this.dropFish(B); B.fishCool = 240; return null; } }
    }
    return { want, spd };
  }
  dropFish(B) { if (!B.bed) return; B.bed = null; B.fp = null; B.bank = null; B.fish.visible = false; }
  // near: an encounter dealt by the country (the nearest of the map's bears is brought in behind you);
  // otherwise one whose own wandering has brought it close gets its body where it stands
  spawnBear(near = false) {
    const g = this.game, P = g.player.pos, B = this.bear, eco = g.eco;
    if (g.season === 'winter' && !near) return; // denned up
    if (B.state === 'den') return;
    if (B.grp) { B.grp.live = false; B.grp = null; }
    const G = eco.nearest('bear', P.x, P.z, near ? 1e9 : 240, !near);
    if (!G) return;
    // where a bear would be is where the food is this season (ecology.js: the first green in spring, berries
    // in the openings and old burns in summer, acorns under the oaks in autumn if the oaks bore)
    let best = null, bs = -1e9;
    for (let tries = 0; tries < 18; tries++) {
      let x, z;
      if (near) { const a = g.player.yaw + Math.PI + (Math.random() - 0.5) * 2.4, d = 26 + Math.random() * 10; x = P.x - Math.sin(a) * d; z = P.z - Math.cos(a) * d; }
      else { const a = Math.random() * 6.28, d = Math.random() * 50; x = G.x + Math.sin(a) * d; z = G.z + Math.cos(a) * d; if (Math.hypot(x - P.x, z - P.z) < 60) continue; }
      if (g.waterAt(x, z) || Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) continue;
      const sc = eco.at('bear', x, z) + Math.random() * 0.3;
      if (sc > bs) { bs = sc; best = [x, z]; }
    }
    if (!best) return;
    const [x, z] = best;
    B.pos.set(x, g.groundY(x, z), z);
    B.yaw = Math.random() * 6.28; B.state = 'forage'; B.t = 0; B.m.visible = true; B.den = null;
    B.grp = G; G.live = true; B.goal = false; B.told = false; B.bagT = 0; B.look = 0; this.dropFish(B); B.fishCool = 0; this.game.moment?.("bear");
    this.cubsOut(G);
  }
  // A sow (some of the map's bears: ecology.js cubsOf) has her cubs with her from spring to autumn
  cubsOut(G) {
    const g = this.game, B = this.bear, n = g.eco?.cubsOf?.(G) || 0;
    B.cubs = n; B.cubsTold = false;
    this.cubs.forEach((C, i) => {
      if (i >= n) { C.state = 'off'; C.m.visible = false; return; }
      const a = B.yaw + Math.PI + (i - 0.5) * 0.9, x = B.pos.x + Math.sin(a) * 2.5, z = B.pos.z + Math.cos(a) * 2.5;
      C.pos.set(x, g.groundY(x, z), z); C.yaw = B.yaw; C.state = 'follow'; C.t = 0; C.up = 0; C.tree = null; C.m.visible = true; C.m.rotation.x = 0;
    });
  }
  // the cubs: at her heels, and when she is alarmed or you come near them, up the nearest tree like squirrels,
  // where they stay until she has gone on and calls them down
  updateCubs(dt) {
    const g = this.game, B = this.bear, P = g.player.pos;
    for (const C of this.cubs) {
      if (C.state === 'off') continue;
      if (B.state === 'off') { C.state = 'off'; C.m.visible = false; continue; }
      C.t += dt;
      const dP = Math.hypot(P.x - C.pos.x, P.z - C.pos.z), alarmed = B.state === 'huff' || B.state === 'charge' || B.state === 'bluff' || dP < 30 || (this.pack.mode !== 'off' && !!this.nearCoyote(C.pos) && this._kd < (this.pack.mode === 'flee' ? 18 : 34));
      if (C.state === 'follow' && alarmed) {
        let best = null, bd = 30; g.colliders.query(C.pos.x, C.pos.z, 30, (c) => { if (c.kind !== 2) return; const d = Math.hypot(c.x - C.pos.x, c.z - C.pos.z); if (d < bd && d > 0.5) { bd = d; best = c; } });
        if (best) { C.state = 'totree'; C.tree = { x: best.x, z: best.z, r: (best.r || 0.5) * 0.35 + 0.25 }; C.t = 0; g.audio?.bearHuff?.(C.pos, P, 0.4); }
      }
      let spd = 0, want = C.yaw;
      if (C.state === 'follow') {
        const a = B.yaw + Math.PI + (this.cubs.indexOf(C) - 0.5) * 0.8, tx = B.pos.x + Math.sin(a) * 2.6, tz = B.pos.z + Math.cos(a) * 2.6, d = Math.hypot(tx - C.pos.x, tz - C.pos.z);
        if (d > 0.6) { want = Math.atan2(tx - C.pos.x, tz - C.pos.z); spd = Math.min(5, d * 1.4); }
      } else if (C.state === 'totree') {
        const T = C.tree, d = Math.hypot(T.x - C.pos.x, T.z - C.pos.z);
        want = Math.atan2(T.x - C.pos.x, T.z - C.pos.z); spd = 6;
        if (d < T.r + 0.5) { C.state = 'up'; C.t = 0; }
      } else if (C.state === 'up') {
        // up the trunk, clinging on its far side from you; down when she has gone on without fuss
        C.up = Math.min(5 + this.cubs.indexOf(C) * 1.5, C.up + dt * 2.2);
        if (!alarmed && B.state !== 'leave' && C.t > 20) C.up = Math.max(0, C.up - dt * 3);
        if (!alarmed && C.up <= 0 && C.t > 20) { C.state = 'follow'; C.m.rotation.x = 0; }
      }
      C.yaw = lerpAngle(C.yaw, want, dt * 6); C.speed = lerp(C.speed, spd, dt * 4);
      if (C.state !== 'up') {
        C.pos.x += Math.sin(C.yaw) * C.speed * dt; C.pos.z += Math.cos(C.yaw) * C.speed * dt;
        const r = resolveCircle(g.colliders, C.pos.x, C.pos.z, 0.3, C.pos.y); C.pos.x = r.x; C.pos.z = r.z;
        C.pos.y = g.groundY(C.pos.x, C.pos.z);
        this.animBear(C, dt);
      } else {
        const T = C.tree, away = Math.atan2(T.x - P.x, T.z - P.z);
        C.pos.set(T.x + Math.sin(away) * T.r, g.groundY(T.x, T.z) + C.up, T.z + Math.cos(away) * T.r);
        C.speed = 0; this.animBear(C, dt); C.m.position.copy(C.pos); C.m.rotation.x = -1.35; C.m.rotation.y = away + Math.PI; // (head up the trunk)
      }
    }
  }
  // woken by one with its head in your satchel
  bearAtCamp(G) {
    const g = this.game, P = g.player, B = this.bear;
    if (B.state === 'den') return;
    if (B.grp && B.grp !== G) B.grp.live = false;
    const a = Math.random() * 6.28, x = P.pos.x + Math.sin(a) * 7, z = P.pos.z + Math.cos(a) * 7;
    B.pos.set(x, g.groundY(x, z), z); B.yaw = Math.atan2(P.pos.x - x, P.pos.z - z);
    B.state = 'forage'; B.t = 0; B.m.visible = true; B.den = null; B.grp = G; G.live = true; B.goal = false; B.eat = false; B.look = 3; this.cubsOut(G); this.game.moment?.("bear");
    g.audio?.bearHuff(B.pos, P.pos);
  }
  // a winter den at the back of a cave: the bear sleeps until something wakes it
  denBear(cave) {
    const B = this.bear, u = cave.len * 0.85;
    const p = cave.at(u), q = cave.at(u - 2);
    B.pos.set(p.x, p.f, p.z); B.yaw = Math.atan2(q.x - p.x, q.z - p.z);
    B.state = 'den'; B.t = 0; B.m.visible = true; B.den = cave; B.disturb = 0; B.warned = false; B.eat = false; B.cubs = 0; this.den = { cave, home: { x: p.x, z: p.z } };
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
    const dark = g.env.dayFactor < 0.15;   // (the squirrels are in their holes; the rabbits are not, and nor is what hunts them)
    // with a fire coming, the small things come through ahead of it, and do not stop for you
    const fc = g.fire.nearest < 240 ? g.fire.nearestCell : null;
    // how thick they are about you (ecology.js: a rabbit year, the ground a pack has hunted out, the squirrels
    // after a good mast), looked up every few seconds
    if ((this.smallT = (this.smallT || 0) - dt) <= 0) { this.smallT = 3; const e = g.eco; this.thick = { rabbit: clamp((e.small?.('rabbit', P.x, P.z) ?? 0.8) / 0.8, 0.06, 2.5), squirrel: clamp((e.small?.('squirrel', P.x, P.z) ?? 1) / 1, 0.06, 2.5) }; }
    for (const c of this.critters) {
      if (c.state === 'dead') continue;
      if (dark && c.kind === 'squirrel') { if (c.state !== 'off') { c.state = 'off'; c.m.visible = false; } continue; }
      if (c.state === 'off') {
        if (Math.random() < dt * (fc ? 0.35 : 0.05 * (this.thick?.[c.kind] ?? 1))) {
          const a = fc ? Math.atan2(fc.z - P.z, fc.x - P.x) + (Math.random() - 0.5) * 1.4 : Math.random() * 6.28, d = 12 + Math.random() * 25;
          const x = P.x + Math.cos(a) * d, z = P.z + Math.sin(a) * d;
          if (g.waterAt(x, z)) continue;
          if (c.kind === 'squirrel' && forestDensity(x, z) < 0.5) continue;
          c.pos.set(x, g.groundY(x, z), z); c.state = 'idle'; c.t = 0; c.climb = 0; c.m.visible = true;
          if (fc) { const r = Math.atan2(x - fc.x, z - fc.z) + (Math.random() - 0.5) * 0.6, sp = c.kind === 'rabbit' ? 7 : 5.5; c.state = 'run'; c.vx = Math.sin(r) * sp; c.vz = Math.cos(r) * sp; }
        }
        continue;
      }
      c.t += dt;
      const dx = c.pos.x - P.x, dz = c.pos.z - P.z, d = Math.hypot(dx, dz);
      // a coyote close, or one coming for it: away, jinking, and it does not stop while it is chased
      if (c.chased && (c.chased.state === 'off' || c.chased.prey !== c)) c.chased = null;
      const M = c.chased ? null : this.menace(c.pos, c.kind), K = c.chased || M?.A || null, kd = K ? Math.hypot(K.pos.x - c.pos.x, K.pos.z - c.pos.z) : 1e9;
      if (K && (c.chased ? kd < 16 || c.state === 'run' : kd < M.bolt) && c.state !== 'climb') {
        if (c.state !== 'run') { c.state = 'run'; c.t = 0; g.audio?.chitter(c.kind); }
        const a = Math.atan2(c.pos.x - K.pos.x, c.pos.z - K.pos.z) + Math.sin(c.t * 5 + c.seed) * 0.9, sp = c.kind === 'rabbit' ? 7.5 : 6;
        c.vx = Math.sin(a) * sp; c.vz = Math.cos(a) * sp; if (c.chased) c.t = Math.min(c.t, 1.5);
        // (into the laurel or a brush pile, where a coyote cannot follow at speed: it is gone)
        if (c.chased && kd > 2 && Math.random() < dt * 0.35 * clamp((forestDensity(c.pos.x, c.pos.z) - 0.35) * 2.5, 0, 1)) { c.gone = 'brush'; c.chased.prey = null; c.chased.preyT = 8; c.chased = null; c.state = 'off'; c.m.visible = false; continue; }
      }
      if (c.state === 'idle') {
        c.yaw += Math.sin(c.t * 1.3 + c.seed) * dt * 0.5;
        if (d < (g.player.noise > 0.8 ? 12 : 7)) {
          c.state = 'run'; c.t = 0;
          const a = Math.atan2(dx, dz) + (Math.random() - 0.5) * 1.2;
          const sp = c.kind === 'rabbit' ? 7 : 5.5;
          c.vx = Math.sin(a) * sp; c.vz = Math.cos(a) * sp;
          g.audio?.chitter(c.kind);
        } else if (!M && Math.random() < dt * 0.4) { c.state = 'hop'; c.t = 0; const a = Math.random() * 6.28; c.vx = Math.sin(a) * 1.5; c.vz = Math.cos(a) * 1.5; }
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
      if (d > (c.chased ? 120 : 70)) { c.state = 'off'; c.m.visible = false; }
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
    const S = c.sitT, bound = c.state === 'run' ? 1 : 0, flex = mv * (sq ? 0.3 : 0.24) * Math.sin(ph + 0.4), long = mv * bound * (0.5 - 0.5 * Math.cos((hp > c.gDuty ? (hp - c.gDuty) / (1 - c.gDuty) : 0) * TAU));   // (long: all four off the ground and the whole animal stretched out)
    c.m.position.y += arc;
    u.body.position.y = u.body.userData.p0[1] + S * (sq ? 0.03 : 0.04) + (climb ? 0 : c.fix || 0);
    pose(u.body, -(c.pitch || 0) + flex - S * (sq ? 1.15 : 0.6)); u.body.scale.set(1 - long * 0.08, 1 - long * 0.12 + mv * bound * (1 - long) * 0.05, 1 + long * 0.2 - mv * bound * (1 - long) * 0.05);
    const comp = (c.pitch || 0) - flex + S * (sq ? 1.15 : 0.6);
    u.legs.forEach((J, i) => {
      stride(c, i, _st);
      const sw = _st.sw * c.gAmp * 1.2, l = _st.lift * mv;
      if (i < 2) { pose(J[0], sw + comp * (1 - S) - l * 0.4 - S * (sq ? 0.9 : 0.2) - long * 0.75); pose(J[1], l * 0.8 + S * (sq ? 1.2 : 0)); }
      else { pose(J[0], sw + comp - l * 0.3 + S * (sq ? 0.4 : 0.15) + long * 0.9); pose(J[1], l * 0.4); if (J[2]) pose(J[2], -l * 0.4 - comp * 0.5 - S * (sq ? 0.4 : 0.15)); }
    });
    const tw = this.twitch(c, dt, 2);
    pose(u.head, S * (sq ? 1.0 : 0.5) - flex * 0.5 + (c.twK === 2 ? Math.sin(c.t * 30) * 0.06 : 0), c.twK === 0 ? tw * 0.7 : 0);
    if (sq) {
      // the brush: curled up over the back sitting, streaming and waving running, flicking when it scolds
      const flick = c.twK === 1 ? Math.sin(c.t * 18) * tw : 0;
      u.tail.forEach((b, i) => pose(b, (i === 0 ? S * 1.9 + mv * (c.state === 'run' ? 0.1 : 0.3) : S * 0.15 - mv * (i === 1 ? 0.4 : 0.34) + (climb ? -0.1 : 0)) + Math.sin(ph - i * 0.9) * 0.3 * mv + flick * 0.35));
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
    if ((this.carrT -= dt) < 0) { this.carrT = 2; this.carr = g.eco.carrion(P.x, P.z, 600, true); }
    const C = this.carr && !this.carr.gone ? this.carr : null;
    for (let fi = 0; fi < this.flocks.length; fi++) {
      const F = this.flocks[fi];
      F.t += dt;
      F.a += dt * [0.2, 0.1, 0.45, 0.12][fi] * (fi % 2 ? 1 : -1);
      const far = Math.hypot(F.c.x - P.x, F.c.z - P.z);
      // Something dead within reach of their eyes and noses: the vultures come and turn low over it, and the
      // ground crows are on it till you walk up. A kettle that holds one place is a signpost.
      const cd = C ? Math.hypot(C.x - P.x, C.z - P.z) : 1e9, bound = C && (fi === 0 || (fi === 3 && cd < 320));
      F.tight = bound && fi === 0 ? 0.5 : 1;
      if (bound && fi === 0) {
        if (far > 700 || F.c.y === 0) F.c.set(C.x, 1, C.z);
        F.c.x += (C.x - F.c.x) * Math.min(1, dt * 0.3); F.c.z += (C.z - F.c.z) * Math.min(1, dt * 0.3); F.c.y = C.y + 30;
        if (cd < 260 && day > 0.5 && !g.inCave) g.learn?.('carrion', { x: F.c.x, y: F.c.y, z: F.c.z }); // (the kettle turning over it)
      } else if (bound) {
        if (F.landed) F.c.set(C.x, 1, C.z);
        else if (F.t > 20 && cd > 26) { F.landed = true; F.c.set(C.x, 1, C.z); }
        // (while a bear or the pack is on it they walk about a little way off, waiting for what is left)
        const kept = (this.wild || []).some((w) => Math.hypot(w.A.pos.x - C.x, w.A.pos.z - C.z) < 12), a = C.id * 2.1; F.aside = F.landed ? clamp((F.aside ?? 0) + dt * (kept ? 4 : -1.2), 0, 15) : kept ? 15 : 0;
        if (F.landed) { F.c.x += Math.sin(a) * F.aside; F.c.z += Math.cos(a) * F.aside; }
      } else {
        if (far > 260 || F.c.y === 0) {
          F.c.set(P.x + (Math.random() - 0.5) * 300, 0, P.z + (Math.random() - 0.5) * 300);
          F.c.y = g.groundY(F.c.x, F.c.z) + F.h;
          F.landed = F.ground;
        }
        F.c.x += Math.cos(F.a * 0.3) * dt * 3; F.c.z += Math.sin(F.a * 0.3) * dt * 3;
      }
      if (F.ground && F.landed && Math.hypot(F.c.x - P.x, F.c.z - P.z) < 14) { F.landed = false; F.t = 0; g.audio?.flush(); }
      if (F.ground && !F.landed && F.t > 25 && !bound) { F.c.set(P.x + (Math.random() - 0.5) * 200, 0, P.z + (Math.random() - 0.5) * 200); F.c.y = 1; F.landed = true; }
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
        const rr = F.r * (F.tight || 1) * (kind === 1 ? 0.45 + (j % 5) * 0.08 : 0.6 + (i % 5) * 0.1);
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
    const day = g.env.dayFactor > 0.4 && g.env.weather.rain < 0.5, dusk = g.env.dayFactor < 0.38, evening = timeOfDay(g.env) > 12;
    if (!this.turkeys.some(alive)) {
      this.release();
      // one of the map's flocks (ecology.js), if it is scratching about within a couple of hundred metres
      const G = this.turkeyT < 0 && (day || dusk) ? g.eco.nearest('turkey', P.pos.x, P.pos.z, 200, true) : null;
      if (this.turkeyT < 0) this.turkeyT = 6 + Math.random() * 8;
      if (G) for (let tries = 0; tries < 16; tries++) {
        const a = Math.random() * 6.28, d = Math.random() * 60, x = G.x + Math.cos(a) * d, z = G.z + Math.sin(a) * d;
        const dens = forestDensity(x, z);
        if (Math.hypot(x - P.pos.x, z - P.pos.z) < 45 || dens < 0.25 || dens > 0.85 || g.waterAt(x, z) || Math.abs(x) > HALF - 40 || Math.abs(z) > HALF - 40) continue;
        // (hens and toms as the flock has them, poults as many as the hens have raised: ecology.js)
        let n = Math.min(7, G.n), np = G.young || 0, na = Math.max(1, G.n - np);
        this.turkeys.forEach((T) => { if (n <= 0 || T.state === 'dead') return; if (T.kind === 'poult' && this.game.season === 'summer') { if (np <= 0) return; np--; } else { if (na <= 0) return; na--; } n--; T.pos.set(x + (Math.random() - 0.5) * 10, 0, z + (Math.random() - 0.5) * 10); T.pos.y = g.groundY(T.pos.x, T.pos.z); T.state = 'feed'; T.t = Math.random() * 5; T.yaw = Math.random() * 6.28; T.alt = 0; T.m.visible = true; T.speed = 0;
          // (after dark a flock is up in the trees, a bird or two to a limb, and has been since sundown)
          if (dusk) { const q = g.hunters?.tree?.(T.pos.x, T.pos.z, 0, 24), b = q && g.hunters.perchAt(q); if (b) { T.pos.set(b.x, g.groundY(b.x, b.z), b.z); T.alt = b.y - T.pos.y; T.yaw = T.nyaw = b.yaw; T.state = 'perch'; T.night = true; } }
        });
        this.flockG = G; G.live = true; this.game.moment?.("turkeys");
        break;
      }
    }
    const fc = g.fire.nearest < 200 ? g.fire.nearestCell : null;
    this.flockN = 0;
    for (const T of this.turkeys) {
      if (!alive(T)) continue;
      T.t += dt;
      this.flockX = T.pos.x; this.flockZ = T.pos.z; this.flockN++;
      const dx = T.pos.x - P.pos.x, dz = T.pos.z - P.pos.z, dist = Math.hypot(dx, dz);
      const fear = P.noise > 0.8 ? 40 : P.noise > 0.3 ? 26 : 16;
      const up = T.state === 'fly' || T.state === 'perch', M = up ? null : this.menace(T.pos, 'turkey'), hunted = M && M.d < M.bolt;
      const away = fc ? Math.atan2(T.pos.x - fc.x, T.pos.z - fc.z) : M ? Math.atan2(T.pos.x - M.pos.x, T.pos.z - M.pos.z) : Math.atan2(dx, dz);
      let want = T.yaw, spd = 0;
      if (T.state === 'feed' || T.state === 'alert') {
        // heads up at an alarm call, standing tall and still; back to scratching if nothing comes of it
        if (T.state === 'feed') { spd = Math.sin(T.t * 0.7 + T.seed) > 0.1 ? 0.5 : 0; want = T.yaw + Math.sin(T.t * 0.4 + T.seed) * 0.8; if (M) { T.state = 'alert'; T.t = 0; } }
        else if (M) { T.t = Math.min(T.t, 4); want = Math.atan2(M.pos.x - T.pos.x, M.pos.z - T.pos.z); }
        else if (T.t > 6) T.state = 'feed';
        if (dist < fear * (T.state === 'alert' ? 1.3 : 1) || fc || hunted || this.turkeys.some((o) => o.state === 'run' || (o.state === 'fly' && !o.night && !o.down))) { T.state = 'run'; T.t = 0; }
        // sundown: up into the trees for the night, one and then another
        else if (dusk && evening && T.t > 1 && Math.random() < dt * 0.14) { this.wing(T, T.seed * 6, 0, 26, true); if (dist < 90) g.learn?.('roost', { x: T.pos.x, y: T.pos.y + 2, z: T.pos.z }); }
      } else if (T.state === 'run') {
        spd = 5.5; want = away + Math.sin(T.seed) * 0.5;
        if (T.t > 1.2 + T.seed % 1 || dist < 8 || hunted) { this.wing(T, away + Math.sin(T.seed) * 0.6, 46, 34); g.audio?.flush?.(T.pos, P.pos); }
      } else if (T.state === 'fly') {
        if (T.to) {
          // up hard, across, and in to a limb (or, coming down, to the ground)
          const k = clamp(T.t / T.dur, 0, 1), e = k * k * (3 - 2 * k), lift = Math.sin(k * Math.PI) * (T.down ? 0.6 : 2.2), x = lerp(T.fx, T.to.x, k), z = lerp(T.fz, T.to.z, k);
          T.pos.set(x, g.groundY(x, z), z); T.alt = Math.max(0, lerp(T.fy, T.to.y, e) + lift - T.pos.y); want = Math.atan2(T.to.x - T.fx, T.to.z - T.fz); T.yaw = lerpAngle(T.yaw, want, dt * 6); T.speed = 11;
          if (k >= 1) { T.speed = 0; T.t = 0; if (T.down) { T.state = 'feed'; T.alt = 0; T.down = false; } else { T.state = 'perch'; T.nyaw = T.to.yaw; } }
          this.animTurkey(T, dt); if (dist > 190) { T.state = 'off'; T.m.visible = false; } continue;
        }
        spd = 13; want = away + Math.sin(T.seed) * 0.3; T.alt = Math.min(16, T.alt + dt * 7);       // (no tree to go to: away over them, till it is out of sight)
        if (T.t > 9 && dist > 90) { T.state = 'off'; T.m.visible = false; continue; }
      } else if (T.state === 'perch') {
        // sitting it out on a limb: down again when whatever it was has gone, or when it is day
        T.yaw = lerpAngle(T.yaw, T.nyaw ?? T.yaw, dt * 3); T.speed = 0;
        const under = dist < (P.noise > 0.8 ? 16 : P.noise > 0.3 ? 9 : 4) && T.t > 2;
        if (under || (fc && g.fire.nearest < 60)) { this.wing(T, away, 40, 34, T.night); g.audio?.flush?.(T.pos, P.pos); }
        else if (g.env.dayFactor > 0.45 && T.t > (T.night ? 4 : 40) && dist > 26 && Math.random() < dt * 0.12 && !this.menace(T.pos, 'turkey')) { const a = Math.random() * 6.28, r = 12 + Math.random() * 12, x = T.pos.x + Math.sin(a) * r, z = T.pos.z + Math.cos(a) * r; if (!g.waterAt(x, z)) { this.wing(T, a, 0, 0, false, { x, y: g.groundY(x, z), z, yaw: a }); } }
        if (T.state === 'perch') {
          // a tom gobbles from the limb before he comes down (and at an owl, or anything else loud, he cannot help it)
          if (T.kind === 'tom' && g.season === 'spring' && !evening && g.env.dayFactor > 0.12 && g.env.dayFactor < 0.8 && (T.gob = (T.gob ?? Math.random() * 12) - dt) < 0) this.gobble(T);
          this.animTurkey(T, dt); if (dist > 190) { T.state = 'off'; T.m.visible = false; } continue;
        }
        continue;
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

  gobble(T) { T.gob = 9 + Math.random() * 16; T.gobT = 1; const P = this.game.player.pos; this.game.audio?.gobble?.(T.pos, P); if (hyp(T.pos, P) < 160) this.game.learn?.('roost', { x: T.pos.x, y: T.pos.y + T.alt, z: T.pos.z }); }
  // an owl hoots, a crow calls: any tom about in the spring answers it before he can stop himself
  shock(p, r = 320) { if (this.game.season !== 'spring') return; for (const T of this.turkeys) if (T.kind === 'tom' && (T.state === 'feed' || T.state === 'perch' || T.state === 'strut') && hyp(T.pos, p) < r) { this.game.later?.(0.5 + Math.random() * 0.5, () => alive(T) && this.gobble(T)); return; } }
  // up off the ground: to a limb about r out along a (r0: how far round there it will look), or down to `to`
  wing(T, a, r, r0, night = false, to = null) {
    const g = this.game, H = g.hunters; T.fx = T.pos.x; T.fz = T.pos.z; T.fy = T.pos.y + (T.alt || 0); T.down = !!to; T.night = night;
    if (!to && H?.tree) for (let i = 0; i < 3 && !to; i++) { const q = H.tree(T.pos.x + Math.sin(a + i * 0.5) * r, T.pos.z + Math.cos(a + i * 0.5) * r, 0, r0); if (q && Math.hypot(q.x - g.player.pos.x, q.z - g.player.pos.z) > 14) to = H.perchAt(q); }
    T.to = to; T.dur = to ? Math.max(1.6, Math.hypot(to.x - T.fx, to.z - T.fz) / 10.5) : 0; T.state = 'fly'; T.t = 0;
  }
  // one taken off the ground by something that eats turkeys
  loseTurkey(T) { T.state = 'off'; T.m.visible = false; const G = this.flockG; if (G) { G.n = Math.max(0, G.n - 1); if (T.kind === 'poult') G.young = Math.max(0, (G.young || 0) - 1); G.young = Math.min(G.young || 0, G.n); } for (const o of this.turkeys) if (o.state === 'feed' || o.state === 'alert') { o.state = 'run'; o.t = 0; } }

  animTurkey(T, dt) {
    const u = T.m.userData, k = u.k * u.mesh.scale.x, fly = T.state === 'fly' ? 1 : 0;
    gait(T, GAITS.bird, T.speed / k, dt, 0.48);
    const ph = T.gPh * TAU;
    T.flyT = lerp(T.flyT ?? fly, fly, Math.min(1, dt * 5));
    const F = T.flyT;
    this.place(T, 0.3 * k, dt);
    T.m.position.y += T.alt; if (T.alt > 0.5) T.pitch = 0;
    const perch = T.state === 'perch' ? 1 : 0; T.pcT = lerp(T.pcT ?? perch, perch, Math.min(1, dt * 3)); const Q = T.pcT;
    u.body.position.y = u.body.userData.p0[1] + ((T.fix || 0) * (1 - F)) * (1 - Q) / u.mesh.scale.x - Q * 0.2 * u.k;   // (squatted down over its feet on the limb)
    // a gobbler in spring, strutting: fanned, puffed, wings dragging, head drawn back
    const strut = T.state === 'strut' || (T.state === 'feed' && T.kind === 'tom' && this.game.season === 'spring' && Math.sin(T.t * 0.25 + T.seed) > 0.2) ? 1 : 0;
    T.sT = lerp(T.sT ?? strut, strut, Math.min(1, dt * 2.5));
    const S = T.sT, run = T.state === 'run' ? 1 : 0;
    u.puff.scale.setScalar(1 + S * 0.16);
    // pecking through the leaves: the whole bird tips over to it, a few quick ones, then the head comes up for a look round
    const pk = T.state === 'feed' && T.speed < 0.2 && !S ? 1 : 0, look = Math.sin(T.t * 0.9 + T.seed) > 0.55 ? 0 : 1, peck = (T.pkT = lerp(T.pkT ?? 0, pk * look, Math.min(1, dt * 5))) * (0.82 + 0.18 * Math.sin(T.t * 7 + T.seed));
    pose(u.body, -T.pitch * (1 - F) + F * -0.25 + run * 0.12 + S * -0.08 + peck * 0.72);
    const comp = T.pitch * (1 - F) - run * 0.12 + S * 0.08 - peck * 0.72;
    for (let i = 0; i < 2; i++) {
      stride(T, i, _st);
      const sw = _st.sw * T.gAmp, l = _st.lift * clamp(T.speed / 0.3, 0, 1) * (1 - F);
      pose(u.legs[i][0], sw * (1 - F) + comp - l * 0.5 + F * 1.0);
      pose(u.legs[i][1], l * 1.1 + F * 0.9);
      pose(u.legs[i][2], -l * 0.6 + F * 0.8);
      if (Q > 0.01) { u.legs[i][0].rotation.x -= Q * 1.0; u.legs[i][1].rotation.x += Q * 2.0; u.legs[i][2].rotation.x -= Q * 1.0; }
      this.bend(T, u.legs[i], i, (1 - F) * (1 - Q));
    }
    // the head held still and thrust forward as it walks
    const bob = T.speed > 0.1 && !F ? Math.sin(ph * 2) * 0.12 : 0;
    const tw = this.twitch(T, dt, 1.5);
    T.gobT = Math.max(0, (T.gobT || 0) - dt * 1.2); const gb = Math.sin(Math.min(1, T.gobT * 1.6) * Math.PI * 0.5) * (T.gobT > 0 ? 1 : 0), asleep = Q * (T.night && this.game.env.dayFactor < 0.12 ? 1 : 0);
    pose(u.neck, gb * 1.0 - asleep * 0.75 + peck * (1.95 + (T.low || 0)) + bob + run * 0.55 + F * 1.0 - S * 0.45 - (T.state === 'alert' ? 0.3 : 0), T.twK === 0 ? tw * 0.6 : 0);
    pose(u.head, gb * -0.9 + asleep * 1.2 + (gb ? Math.sin(T.t * 60) * 0.08 : 0) + peck * -(1.25 + (T.low || 0)) - run * 0.4 - F * 0.9 + S * 0.35);
    // wings: folded; dragged in a strut; out and beating in flight, gliding between bursts
    if (T.pkT > 0.9) this.mouth(T, u, 0.01, dt, -0.6, 0.6);
    const beat = F * (Math.sin(T.t * 3) > -0.3 ? Math.sin(T.t * 22) : 0.15);
    u.wings.forEach((w, i) => {
      const s = i ? 1 : -1;
      // (in the air: swung out, rolled flat to it, and opened to twice the length they have folded; the beat is at the shoulder)
      pose(w, -S * 0.35, -s * F * 1.35, -s * F * 1.5); w.scale.set(1 - F * 0.3, 1 + F * 0.9, 1 + F * 0.75);
      w.userData.flap.rotation.set(0, 0, -s * (beat * 0.75 + F * 0.12) + s * run * 0.15);
      w.userData.flap.position.y = w.userData.flap.userData.p0[1] - S * 0.04;
    });
    // the fan: spread and stood up in the strut, a little spread in flight, closed otherwise
    pose(u.tail, S * 1.95 + F * 0.35 - run * 0.15);
    const NF = u.fan.length;
    u.fan.forEach((f, i) => { const x = (i - (NF - 1) / 2) / ((NF - 1) / 2); pose(f, 0, x * (S * 1.35 + F * 0.5)); });
    if (F < 0.1 && Q < 0.1) this.settle(T, [0, 1], 0, dt); else T.fix = 0;
  }


  // (tools/faunaview.mjs: one animal held in a state, in place, with its animation running)
  stage(s, dt) {
    this.dress(this.game.season);
    if (Array.isArray(s)) { this._staged = new Set(); for (const o of s) { this._many = true; this.stage(o, dt); } this._many = false; for (const o of [...this.deer, this.bear, ...this.turkeys, ...this.critters, ...this.coyotes, this.coon]) if (!this._staged.has(o)) { o.m.visible = false; o.state = 'off'; } return; }
    const deer = /buck|doe|fawn|yearling/.test(s.what), turkey = /turkey|tom|hen|poult/.test(s.what);
    const free = (o) => !this._staged || !this._staged.has(o);
    const coy = /coyote/.test(s.what), coon = /raccoon/.test(s.what);
    const A = coy ? this.coyotes.find(free) : coon ? this.coon : deer ? this.deer.find((d) => d.m.userData.kind === s.what && free(d)) || this.deer.find(free) : /bear/.test(s.what) ? this.bear : turkey ? this.turkeys.find((t) => t.kind === (s.what === 'turkey' ? 'hen' : s.what) && free(t)) || this.turkeys.find(free) : this.critters.find((c) => c.kind === s.what && free(c));
    if (this._many) this._staged.add(A);
    else for (const o of [...this.deer, this.bear, ...this.turkeys, ...this.critters, ...this.coyotes, this.coon]) if (o !== A) { o.m.visible = false; o.state = 'off'; }
    A.pos.set(s.x, this.game.groundY(s.x, s.z), s.z); A.yaw = s.yaw; A.state = s.state === 'walk' ? (turkey ? 'feed' : deer ? 'travel' : 'forage') : s.state === 'run' && !turkey && !deer && /bear/.test(s.what) ? 'charge' : s.state; A.t = s.state === 'huff' ? 1.2 : (A.t || 0) + dt; A.m.visible = true;
    if (s.state === 'strut') A.state = 'strut';
    A.speed = s.speed ?? { walk: deer ? 1.4 : turkey ? 0.6 : 1.1, flee: 10, run: turkey ? 5.5 : /bear/.test(s.what) ? 8 : 5, hop: 1.5, climb: 3.5 }[s.state] ?? 0;
    if (coy) { A.state = 'on'; A.act = s.state === 'feed' ? 1 : 0; if (s.state === 'howl') A.howlT = 1; A.speed = s.speed ?? { walk: 1.4, trot: 3.4, run: 12 }[s.state] ?? 0; this.animCoyote(A, dt); }
    else if (coon) { A.state = s.state === 'paw' ? 'paw' : 'sneak'; A.speed = s.speed ?? (s.state === 'walk' ? 0.9 : s.state === 'run' ? 4.5 : 0); this.animCoon(A, dt); }
    else if (deer) this.animDeer(A, dt);
    else if (A === this.bear) this.animBear(A, dt);
    else if (turkey) { A.alt = s.state === 'fly' ? 3 : 0; this.animTurkey(A, dt); }
    else {
      if (s.state === 'climb') { A.climb = 1.2; A.vx = A.vz = 0; } else { A.climb = 0; A.vx = Math.sin(A.yaw) * A.speed; A.vz = Math.cos(A.yaw) * A.speed; }
      this.animCritter(A, dt);
    }
  }

  update(dt) {
    this.dress(this.game.season); this.wild = roster(this.game, this.wild || []);
    this.shoal.update(dt);
    this.updateTurkeys(dt);
    this.updateDeer(dt);
    this.updateBear(dt); this.updateCubs(dt);
    this.updateCritters(dt);
    this.updateCoyotes(dt);
    this.updateCoon(dt);
    this.updateBirds(dt);
    this.updateBeaver(dt);
    this.updateAlarm(dt);
    if ((this.carcT -= dt) < 0) { this.carcT = 0.5; this.syncCarcasses(); }
  }

  updateBeaver(dt) {
    const g = this.game, B = this.beaver, P = g.player.pos, hr = timeOfDay(g.env);
    const ponds = g.beavers.homes(); // (the ponds with a colony on them now)
    const out = (hr > 18.3 || hr < 6.8) && g.env.season !== 'winter' && !(g.env.ice > 2);
    if (B.state === 'off') {
      B.dive = Math.max(0, B.dive - dt);
      if (!out || B.dive > 0) return;
      const D = ponds.find((d) => Math.hypot(d.x - P.x, d.z - P.z) < 140);
      if (!D) return;
      B.pond = D; B.state = 'swim'; B.t = 0; B.a = Math.random() * 6.28; B.lap = Math.random() < 0.5 ? 0 : 6.28; B.m.visible = true;
    }
    const D = B.pond, lu = Math.min(18, D.len * 0.4), swim = B.state === 'swim';
    B.t += dt; if (swim) { B.a += dt * 0.09; B.lap += dt * 0.09; }
    B.br.visible = swim && B.lap % 12.56 > 6.28;                                          // (every other lap it has a branch for the lodge)
    const cx = D.x - D.dx * (lu * 0.7), cz = D.z - D.dz * (lu * 0.7), R = Math.max(3, D.pw * 0.55);
    const x = cx + Math.cos(B.a) * R, z = cz + Math.sin(B.a) * R * 0.8;
    const w = g.waterAt(x, z);
    if (!w || !out || Math.hypot(D.x - P.x, D.z - P.z) > 170) { B.state = 'off'; B.m.visible = false; return; }
    B.m.position.set(x, w.level + Math.sin(B.t * 2.1) * 0.015, z); B.m.rotation.y = Math.atan2(-Math.sin(B.a), Math.cos(B.a) * 0.8);
    B.wake.visible = swim; B.wake.material.opacity = 0.3 + Math.sin(B.t * 3) * 0.1;
    this.animBeaver(B, dt);
    if (B.state === 'slap') {
      // the tail comes down (a third of a second after it goes up) and it goes down after it
      if (!B.hit && B.t > 0.34) { B.hit = true; g.audio?.slap?.(B.m.position, P); this.alarm(x, z, B.about || P, 110); }
      if (B.t > 1.15) { B.state = 'off'; B.m.visible = false; B.dive = 90; }
      return;
    }
    // too close, and not careful about it; or something on the bank it likes even less: the tail comes down like a gunshot and it's gone
    const dist = Math.hypot(x - P.x, z - P.z), M = this.menace(B.m.position, 'beaver');
    if (dist < (g.player.crouch ? 9 : 24) * this.scentFactor(P, B.m.position)) { B.about = P; if (!this.slapToast) { this.slapToast = true; g.toast('A crack like a rifle shot from the pond — a beaver\'s tail. Then nothing but rings on the water.'); } }
    else if (M && M.d < M.see) { B.about = M.pos; if (dist < 90 && !this.slapToast2) { this.slapToast2 = true; g.toast('The beaver\'s tail cracks down on the pond, and not at you. It has seen something on the bank.'); } g.learn?.('slap', dist < 90 ? { x, y: w.level, z } : null); }
    else return;
    B.state = 'slap'; B.t = 0; B.hit = false;
  }
  animBeaver(B, dt) {
    const u = B.bv.userData, S = B.state === 'slap', t = B.t, up = S ? clamp(t / 0.26, 0, 1) - clamp((t - 0.28) / 0.06, 0, 1) * 1.12 : 0, dive = S ? clamp((t - 0.36) / 0.6, 0, 1) : 0;
    const kick = S ? 6 : 3.4, ph = t * kick;
    u.body.position.y = u.body.userData.p0[1] - 0.22 - dive * 0.5; pose(u.body, S ? up * 0.12 + dive * 0.95 : 0.06);     // (0.22: the back just awash)
    pose(u.head, S ? dive * 0.3 : -0.22 + Math.sin(t * 0.7) * 0.05, S ? 0 : Math.sin(t * 0.43) * 0.25);
    pose(u.tail[0], up * 1.25 - dive * 0.4, S ? 0 : Math.sin(ph) * 0.22); pose(u.tail[1], up * 0.55, S ? 0 : Math.sin(ph - 0.9) * 0.3);
    u.legs.forEach((J, i) => { const k = Math.sin(ph + (i % 2) * Math.PI); if (i < 2) { pose(J[0], 0.9); pose(J[1], -0.6); } else { pose(J[0], 0.7 + k * 0.55); pose(J[1], 0.3 - k * 0.3); } });   // (the forepaws tucked, the webbed feet kicking turn about)
  }

  // ---- coyotes: one pack, two to four. Laid up by day; from dusk they travel, hunt deer in earnest,
  // come to anything dead, and will keep pace with a person who is hurt, bleeding or carrying meat,
  // just outside the light. Fire they will not come near.
  nearCoyote(p) {
    let b = null, bd = 1e9;
    for (const C of this.coyotes) { if (C.state === 'off') continue; const d = Math.hypot(C.pos.x - p.x, C.pos.z - p.z); if (d < bd) { bd = d; b = C; } }
    this._kd = bd;
    return b;
  }
  spawnPack(G) {
    const g = this.game, P = g.player.pos, K = this.pack;
    let x = G.x, z = G.z; const d = Math.hypot(x - P.x, z - P.z);
    if (d < 60) { const k = 60 / (d || 1); x = d ? P.x + (x - P.x) * k : P.x + 60; z = P.z + (z - P.z) * k; }   // (never out of thin air beside you)
    if (g.waterAt(x, z) || Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30) return false;
    let i = 0;
    for (const C of this.coyotes) {
      if (i++ >= G.n) break;
      C.pos.set(x + (Math.random() - 0.5) * 10, 0, z + (Math.random() - 0.5) * 10); C.pos.y = g.groundY(C.pos.x, C.pos.z);
      C.yaw = Math.random() * 6.28; C.state = 'on'; C.t = Math.random() * 5; C.speed = 0; C.m.visible = true; C.dart = 0; C.act = 0; C.howlT = 0; C.prey = null; C.run = null; C.eatT = 0; C.preyT = 2;
    }
    K.g = G; G.live = true; K.mode = 'roam'; K.t = 0; K.tgt = null; K.think = 0; K.huntCool = 4; K.push = 0; K.scared = false; K.x = x; K.z = z;
    return true;
  }
  packOff() {
    const K = this.pack;
    for (const C of this.coyotes) { C.state = 'off'; C.m.visible = false; if (C.prey) { C.prey.chased = null; C.prey = null; } }
    if (K.g) { K.g.x = K.x; K.g.z = K.z; K.g.live = false; K.g.cool = this.game.absTime() + (K.scared ? 0.12 : 0.02); }
    K.g = null; K.mode = 'off'; K.t = 3; K.tgt = null;
  }
  // driven off: a brand in the face, a stone, a person running at them
  scatter() { const K = this.pack; if (K.mode === 'off') return; K.mode = 'flee'; K.scared = true; K.t = 0; K.tgt = null; for (const C of this.coyotes) C.dart = 0; }
  howling() { for (const C of this.coyotes) if (C.state !== 'off' && C.speed < 1) C.howlT = 2.5 + Math.random() * 2; }
  // the one they will try for: the nearest, and a fawn or a yearling before a grown deer
  pickPrey(p) {
    let best = null, bs = 140;
    for (const D of this.deer) {
      if (D.state === 'off') continue;
      const k = D.m.userData.kind, s = Math.hypot(D.pos.x - p.x, D.pos.z - p.z) * (D.state === 'hide' ? 2.4 : k === 'fawn' ? 0.5 : k === 'yearling' ? 0.75 : 1);
      if (s < bs) { bs = s; best = D; }
    }
    return best;
  }
  // which way is away from fire, if it is near enough to matter (a campfire's light, a wildfire's front)
  fireAway(p) {
    const g = this.game;
    for (const f of g.fires) if (f.burn > 0 && Math.hypot(p.x - f.x, p.z - f.z) < 13) return Math.atan2(p.x - f.x, p.z - f.z);
    const n = g.fire.nearestCell;
    if (n && g.fire.nearest < 300 && Math.hypot(p.x - n.x, p.z - n.z) < 110) return Math.atan2(p.x - n.x, p.z - n.z);
    return null;
  }
  updateCoyotes(dt) {
    const g = this.game, eco = g.eco, P = g.player, K = this.pack;
    const night = g.env.dayFactor < 0.5;
    if (K.mode === 'off') {
      if ((K.t -= dt) > 0) return;
      K.t = 3;
      const G = eco.pack;
      if (!G || G.n <= 0 || G.live || G.cool > g.absTime()) return;
      // the map's pack, when it is close: after dark, or by day only if it is on a carcass, or starving
      if (Math.hypot(G.x - P.pos.x, G.z - P.pos.z) < 190 && (night || eco.carrion(G.x, G.z, 60) || (G.fat ?? 1) < 0.2)) this.spawnPack(G);
      return;
    }
    const G = K.g, L = this.coyotes[0], snow = g.env.snowAt(L.pos.x, L.pos.z) > 0.5;
    K.t += dt; K.push = Math.max(0, K.push - dt * 1.5);
    K.x = L.pos.x; K.z = L.pos.z; G.x = K.x; G.z = K.z;
    const pd = Math.hypot(L.pos.x - P.pos.x, L.pos.z - P.pos.z);
    const lit = P.lightLevel > 0, fireNear = g.nearFire(12), bold = !lit && !fireNear;
    // how hungry the pack is (ecology.js: a rabbit year feeds it, a crash and a hard winter starve it), and how
    // much nearer than a fed pack it comes for that
    const hungry = clamp(1 - (G.fat ?? 0.5), 0, 1);
    if ((K.think -= dt) <= 0) {
      K.think = 1; K.huntCool -= 1;
      if (K.mode === 'flee') { if (K.t > 14 || pd > 190) { this.packOff(); return; } }
      else if (K.mode !== 'hunt') {
        const C = eco.carrion(L.pos.x, L.pos.z, 220), B = this.bear;
        const bearOn = C && B.state !== 'off' && Math.hypot(B.pos.x - C.x, B.pos.z - C.z) < 25;      // (the bear eats first)
        const tooNear = C && Math.hypot(P.pos.x - C.x, P.pos.z - C.z) < (bold ? 20 : 34);             // (and so, for now, do you)
        const prey = !C && K.huntCool <= 0 && g.absTime() > (G.fed || 0) ? this.pickPrey(L.pos) : null;
        const weak = P.stats.health < 45 + hungry * 30 || (P.bleeding || 0) > 0.05 || eco.scent > 0.45 - hungry * 0.25;
        const was = K.mode;
        if (prey) { K.mode = 'hunt'; K.t = 0; K.tgt = prey; }
        else if (C && !bearOn && !tooNear) { K.mode = 'feed'; K.tgt = C; K.robT = 0; }
        else if (bearOn && !tooNear && (K.robT = (K.robT || 0) + 1) < 70) { K.mode = 'harry'; K.tgt = C; if (pd < 130) g.learn?.('robbed', { x: B.pos.x, y: B.pos.y + 0.8, z: B.pos.z }); }   // (it has taken it off them: they ring it and wait, and nip)
        else if ((weak || tooNear) && pd < 170 && (night || tooNear)) K.mode = 'shadow';
        else if (!night && hungry < 0.8) { K.mode = 'flee'; K.scared = false; K.t = 0; }                // daylight: they slip away to lie up (unless starving)
        else { K.mode = 'roam'; eco.packPlan(G, 0); }
        if (K.mode === 'shadow' && was !== 'shadow') { K.a0 = Math.atan2(L.pos.x - P.pos.x, L.pos.z - P.pos.z); if (!this.shadowSaid && pd < 60) { this.shadowSaid = true; g.toast(hungry > 0.65 ? (lit ? 'Coyotes at the edge of your light, and thin: you can see the hips on them. Hungry ones come closer.' : 'Something is moving with you in the dark, close, and not shy of you. More than one.') : lit ? 'Eyes at the edge of your light, low, more than one pair. Coyotes, keeping pace.' : 'Something is moving with you in the dark, just out of sight. More than one.'); if (hungry > 0.65) g.learn?.('cycle'); } }
        // a person nearly done, with no fire and no light: one of them will come in and try you
        if (K.mode === 'shadow' && P.stats.health < 30 + hungry * 35 && bold && (K.dartT -= 1) <= 0) { K.dartT = 12 + Math.random() * 14; const C2 = this.nearCoyote(P.pos); if (C2) { C2.dart = 1; C2.dT = 0; } }
      }
      // run at them and they give ground
      if (P.noise > 0.8 && pd < 16 && K.mode === 'shadow') K.push = 22;
    }
    K.a0 += dt * 0.05;
    let caught = false;
    for (const C of this.coyotes) {
      if (C.state === 'off') continue;
      C.t += dt;
      const dx = C.pos.x - P.pos.x, dz = C.pos.z - P.pos.z, dist = Math.hypot(dx, dz);
      const side = (C.i % 2 ? 1 : -1) * (1 + (C.i >> 1));
      let want = C.yaw, spd = 0, face = null;
      C.act = 0;
      if (K.mode === 'roam') {
        // a fox, a cat, a raccoon on their ground: two of them go for it till it is off it
        if (C.run) {
          const A = C.run, rd = hyp(A.pos, C.pos); C.runT -= dt; if (C.runT < 0 || rd > 60 || A.state === 'off' || A.state === 'up') C.run = null; else { want = Math.atan2(A.pos.x - C.pos.x, A.pos.z - C.pos.z); spd = rd < 2 ? 6 : 11.5; }
        } else if ((C.lookT = (C.lookT || Math.random()) - dt) < 0) {
          C.lookT = 1; const A = [g.hunters?.fox, g.hunters?.cat, this.coon].find((q) => q && q.state !== 'off' && q.state !== 'up' && hyp(q.pos, C.pos) < 38);
          if (A && this.coyotes.filter((o) => o.run).length < 2 && Math.random() < 0.6) { C.run = A; C.runT = 6; g.audio?.yelp?.(C.pos, P.pos); if (C.prey) { C.prey.chased = null; C.prey = null; } }
        }
        // a rabbit out near the line of march: one of them breaks off and runs it down (sooner, the hungrier)
        if (C !== L && !C.prey && !C.run && !(C.eatT > 0) && (C.preyT = (C.preyT || 0) - dt) <= 0) {
          C.preyT = 1;
          if (hungry > 0.15) { const r = this.critters.find((q) => q.kind === 'rabbit' && !q.chased && (q.state === 'idle' || q.state === 'hop' || q.state === 'run') && Math.hypot(q.pos.x - C.pos.x, q.pos.z - C.pos.z) < 20 + hungry * 14); if (r) { C.prey = r; C.pT = 0; r.chased = C; } }
        }
        if (C.run) { /* (as above) */ }
        else if (C.eatT > 0) { C.eatT -= dt; C.act = 1; }                                                    // (head down over it, crunching)
        else if (C.prey) {
          const r = C.prey, rd = Math.hypot(r.pos.x - C.pos.x, r.pos.z - C.pos.z); C.pT += dt;
          // (leading it a little, and in the last strides straight at it, turning as it turns)
          const lead = Math.min(0.5, rd / 14);
          want = Math.atan2(r.pos.x + r.vx * lead - C.pos.x, r.pos.z + r.vz * lead - C.pos.z); spd = rd < 3 ? 9 : 14; C.close = rd < 8;
          if (r.state === 'off' || r.state === 'dead' || C.pT > 9 || rd > 45) { r.chased = null; C.prey = null; C.preyT = 8; }   // (into the brush, or outrun)
          else if (rd < 1.4 && Math.random() < dt * 4) {
            r.chased = null; r.state = 'off'; r.m.visible = false; C.prey = null; C.eatT = 5 + Math.random() * 3;
            eco.took?.('rabbit', r.pos.x, r.pos.z); G.ate = (G.ate || 0) + 1;
            g.audio?.chitter?.('rabbit'); g.audio?.yelp?.(C.pos, P.pos);
            if (pd < 90 && !this.mouseSaid) { this.mouseSaid = true; g.toast('One of the coyotes peels off at a dead run, jinks once, twice, and comes up with a rabbit. The others do not even stop.'); g.learn?.('cycle', { x: C.pos.x, y: C.pos.y + 0.5, z: C.pos.z }); }
          }
        } else if (C === L) {
          // the leader makes for wherever the pack is bound tonight; the rest trail it in a loose file
          const gx = G.tx ?? G.hx, gz = G.tz ?? G.hz, d = Math.hypot(gx - C.pos.x, gz - C.pos.z);
          if (d > 14) { want = Math.atan2(gx - C.pos.x, gz - C.pos.z); spd = 3.3; } else spd = Math.sin(C.t * 0.5) > 0.3 ? 1.2 : 0;
        } else {
          const fx = L.pos.x - Math.sin(L.yaw) * 3 * Math.abs(side) + Math.cos(L.yaw) * side * 1.5, fz = L.pos.z - Math.cos(L.yaw) * 3 * Math.abs(side) - Math.sin(L.yaw) * side * 1.5;
          const d = Math.hypot(fx - C.pos.x, fz - C.pos.z);
          if (d > 2.5) { want = Math.atan2(fx - C.pos.x, fz - C.pos.z); spd = d > 12 ? 5 : L.speed > 0.5 ? 3.5 : 1.5; }
        }
      } else if (K.mode === 'hunt') {
        // the leader runs it straight down; the others swing wide and ahead, to turn it
        const D = K.tgt, ed = Math.hypot(D.pos.x - C.pos.x, D.pos.z - C.pos.z);
        const lead = C === L ? 0 : Math.min(18, ed * 0.6), wide = C === L ? 0 : side * 7;
        const fx = D.pos.x + Math.sin(D.yaw) * lead + Math.cos(D.yaw) * wide, fz = D.pos.z + Math.cos(D.yaw) * lead - Math.sin(D.yaw) * wide;
        want = Math.atan2(fx - C.pos.x, fz - C.pos.z); spd = 12.6;
        const k = D.m.userData.kind;
        if (ed < 1.8 && D.state !== 'off' && Math.random() < dt * 0.22 * (k === 'fawn' ? 3 : k === 'yearling' ? 1.5 : 1)) caught = true;
      } else if (K.mode === 'feed') {
        const T = K.tgt, a = C.i * 1.6, fx = T.x + Math.sin(a) * 1.1, fz = T.z + Math.cos(a) * 1.1, d = Math.hypot(fx - C.pos.x, fz - C.pos.z);
        if (d > 0.8) { want = Math.atan2(fx - C.pos.x, fz - C.pos.z); spd = d > 20 ? 4.5 : d > 3 ? 2 : 0.8; }
        else { C.act = Math.sin(C.t * 0.4 + C.i) > -0.5 ? 1 : 0; face = T; }                           // (tearing at it, and looking up between)
      } else if (K.mode === 'harry') {
        // round the bear, just outside its reach; one at a time slips in behind it for a mouthful of heel
        const B = this.bear, bd = hyp(B.pos, C.pos), a = K.t * 0.14 + C.i * 1.7 + Math.sin(C.t * 0.6 + C.i) * 0.35; C.nipT = (C.nipT ?? 3 + C.i * 3) - dt;
        if (C.nipT < -2.6 || (C.nipT < 0 && bd < 2.3) || (C.nipT < 0 && this.coyotes.some((o) => o !== C && o.state !== 'off' && o.nipT < C.nipT))) C.nipT = 14 + Math.random() * 16;
        const R = C.nipT < 0 ? 1.9 : 7.5 + (C.i % 2) * 1.8, h = C.nipT < 0 ? B.yaw + Math.PI : a, fx = B.pos.x + Math.sin(h) * R, fz = B.pos.z + Math.cos(h) * R, d = Math.hypot(fx - C.pos.x, fz - C.pos.z);
        if (B.state === 'drive' && bd < 10) { want = Math.atan2(C.pos.x - B.pos.x, C.pos.z - B.pos.z); spd = 10.5; if (C.nipT < 0) { C.nipT = 7; g.audio?.yelp?.(C.pos, P.pos); } }
        else if (bd < 1.8) { want = Math.atan2(C.pos.x - B.pos.x, C.pos.z - B.pos.z); spd = 5; }
        else if (d > 1.2) { want = Math.atan2(fx - C.pos.x, fz - C.pos.z); spd = C.nipT < 0 ? 5 : d > 8 ? 6 : 2; } else face = B.pos;
      } else if (K.mode === 'shadow') {
        // spread round you at the edge of what you can see, moving when you move, standing when you stand
        const R = (bold ? 22 : 36) + C.i * 3 + K.push, a = K.a0 + C.i * 1.15;
        const fx = P.pos.x + Math.sin(a) * R, fz = P.pos.z + Math.cos(a) * R, d = Math.hypot(fx - C.pos.x, fz - C.pos.z);
        if (d > 3) { want = Math.atan2(fx - C.pos.x, fz - C.pos.z); spd = d > 14 ? 6.5 : 2.6; } else face = P.pos;
        if (C.dart) {
          C.dT += dt; want = Math.atan2(-dx, -dz); spd = 9; face = null;
          if (!bold || C.dT > 5) C.dart = 0;
          else if (dist < 1.5) { C.dart = 0; K.push = 16; P.hurt(7, 'coyote'); P.bleeding = Math.min(1, (P.bleeding || 0) + 0.2); g.audio?.yelp?.(C.pos, P.pos, true); g.toast('Teeth in your calf, and gone again before you can turn. Get a light. Get a fire.'); }
        }
      } else {
        // away: from you, and from a bear, whichever is nearer counting for more (seen off by a sow, they do not run back past her cubs)
        const B = this.bear, bx = C.pos.x - B.pos.x, bz = C.pos.z - B.pos.z, bd = Math.hypot(bx, bz) || 1, pl = Math.hypot(dx, dz) || 1, w = B.state !== 'off' && B.state !== 'den' && bd < 80 ? (pl / bd) ** 2 : 0;
        want = Math.atan2(dx / pl + bx / bd * w, dz / pl + bz / bd * w) + side * 0.25; spd = K.scared ? 11.5 : 4;
      }
      const fa = C.dart ? null : this.fireAway(C.pos);
      if (fa !== null) { want = fa; spd = Math.max(spd, 6); face = null; }
      const close = C.prey && C.close; C.close = false;
      if (spd > 0.3 && !close) { C.decide = (C.decide || 0) - dt; if (C.decide <= 0) { C.decide = 0.25; C.sy = steer(g, C, want, spd, { trail: K.mode === 'roam', wade: 0.6 }); } want = C.sy ?? want; }
      else if (face) want = Math.atan2(face.x - C.pos.x, face.z - C.pos.z);
      C.yaw = lerpAngle(C.yaw, want, dt * (close ? 12 : spd > 6 ? 5 : 3.5));
      C.speed = lerp(C.speed, spd, dt * 3);
      const r = resolveCircle(g.colliders, C.pos.x + Math.sin(C.yaw) * C.speed * dt, C.pos.z + Math.cos(C.yaw) * C.speed * dt, 0.35, C.pos.y);
      C.pos.x = r.x; C.pos.z = r.z; C.pos.y = g.groundY(C.pos.x, C.pos.z);
      this.animCoyote(C, dt);
    }
    if (K.mode === 'hunt') {
      const D = K.tgt;
      if (caught) {
        const near = Math.hypot(D.pos.x - P.pos.x, D.pos.z - P.pos.z);
        K.tgt = this.killDeer(D, 'coyote'); K.mode = 'feed'; K.huntCool = 120; G.fed = g.absTime() + 1.0;
        g.audio?.yelp?.(D.pos, P.pos);
        g.later(5 + Math.random() * 4, () => eco.howl(true));
        if (near < 110) g.toast('The deer goes down in a knot of grey backs. It is over quickly.');
        g.learn?.('carrion', near < 300 ? { x: D.pos.x, y: D.pos.y + 0.5, z: D.pos.z } : null);
      } else if (D.state === 'off') {
        // out of your sight the chase ends one way or the other
        if (this.herd && Math.random() < (snow ? 0.5 : 0.25)) { K.tgt = eco.die(this.herd, 'coyote', D.pos.x, D.pos.z); K.mode = 'feed'; G.fed = g.absTime() + 1.0; g.later(8, () => eco.howl(true)); }
        else { K.mode = 'roam'; K.tgt = null; }
        K.huntCool = 70;
      } else if (K.t > 24) { K.mode = 'roam'; K.tgt = null; K.huntCool = 70; }                       // winded: most chases end like this
    }
    if (pd > 260) this.packOff();
  }
  animCoyote(C, dt) {
    const u = C.m.userData, sk = u.mesh.scale.x, g = this.game, spd = C.speed / sk;
    gait(C, u.cat ? GAITS.cat : GAITS.coyote, spd, dt, u.legLen);
    const run = C.gKind === 2 ? clamp((spd - 5.5) / 4, 0, 1) : 0, walk = clamp(spd / 1.2, 0, 1) * (1 - run);
    const drop = this.place(C, u.L * sk, dt, 0.16 * sk), ph = C.gPh * TAU;
    const rock = run * 0.16 * Math.sin(ph + 0.4) + walk * 0.02 * Math.sin(ph * 2);
    u.body.position.y = u.body.userData.p0[1] + (-drop + (C.fix || 0)) / sk;
    const fdB = (C.fdT || 0) * ((u.cat ? 0.34 : 0.4) + (C.low || 0) * 0.35);                    // (elbows bent, chest down to it, the haunches up)
    pose(u.body, -C.pitch + rock + fdB, 0, C.roll);
    const comp = C.pitch - rock - fdB;
    u.legs.forEach((J, i) => {
      stride(C, i, _st);
      const sw = _st.sw * C.gAmp, l = _st.lift * clamp(spd / 0.4, 0, 1);
      if (i < 2) { pose(J[0], sw + comp - l * (0.2 + run * 0.3), 0, -C.roll); pose(J[1], -l * 0.25); pose(J[2], l * (1.2 + run * 0.6)); }
      else { pose(J[0], sw + comp - l * 0.2, 0, -C.roll); pose(J[1], l * (0.45 + run * 0.3)); pose(J[2], -l * (1.0 + run * 0.5)); }
      this.bend(C, J, i);
      if (C.skT > 0.01) for (let j = 0; j < J.length && j < 3; j++) J[j].rotation.x += u.fold[i < 2 ? 0 : 1][j] * C.skT * 0.55;      // (flat to the ground, stalking)
    });
    // head low on a trot, down in the carcass, thrown back to howl; watching you when it stands
    C.howlT = Math.max(0, (C.howlT || 0) - dt);
    C.fdT = lerp(C.fdT ?? 0, C.act === 1 ? 1 : 0, Math.min(1, dt * 3)); C.hwT = lerp(C.hwT ?? 0, C.howlT > 0 ? 1 : 0, Math.min(1, dt * 4));
    const look = spd < 0.5 && C.act !== 1 ? clamp(lerpAngle(0, Math.atan2(g.player.pos.x - C.pos.x, g.player.pos.z - C.pos.z) - C.yaw, 1), -1.2, 1.2) : 0;
    C.lk = lerp(C.lk ?? 0, look, Math.min(1, dt * 3));
    const tw = this.twitch(C, dt);
    const stalk = C.crouch ? 1 : 0; C.skT = lerp(C.skT ?? 0, stalk, Math.min(1, dt * 4));
    const fn = C.fdT * ((u.cat ? 0.95 : 1.25) + (C.low || 0));
    pose(u.neck, fn + C.skT * 0.3 - C.hwT * 0.8 + run * 0.25 + walk * 0.18 + walk * 0.04 * Math.sin(ph * 2 + 1), C.lk * 0.6 + (C.twK === 0 ? tw * 0.3 : 0));
    pose(u.head, C.fdT * (1.15 - u.head.userData.rest[0] - u.neck.userData.rest[0] - fn + comp) - C.skT * 0.3 - C.hwT * 0.7 - run * 0.2 + Math.sin(C.t * 9) * 0.06 * C.fdT, C.lk * 0.4);
    if (C.fdT > 0.6) this.mouth(C, u, 0.05 * sk, dt, -0.8, 0.45);
    u.ears.forEach((e, i) => pose(e, run * 0.7 + C.fdT * 0.9 + C.hwT * 0.5 + (C.twK === 1 + i ? -tw * 0.4 : 0)));
    pose(u.tail, run * 0.8 + (C.twK === 3 ? tw * 0.2 : 0), 0, walk * 0.15 * Math.sin(ph));
    const shine = g.env.dayFactor < 0.3 && g.player.lightLevel > 0 ? 1 : 0;
    u.eyeMat.color.setRGB(shine * 2.0, shine * 2.2, shine * 1.2);
    this.settle(C, [0, 1, 2, 3], 0.03, dt);
  }

  // ---- a raccoon: after dark, where you have stopped with food, or under the bag you hung. It comes in a
  // few steps at a time; sit still and it will have its hands in your satchel. Stand up and it is gone.
  coonRun(gone = false) {
    const R = this.coon;
    if (gone) { R.state = 'off'; R.m.visible = false; R.cool = 200; return; }
    if (R.state === 'off' || R.state === 'run') return;
    R.state = 'run'; R.t = 0; R.grab = 0; R.from = null;
    this.game.audio?.coon?.(R.pos, this.game.player.pos);
  }
  updateCoon(dt) {
    const g = this.game, eco = g.eco, P = g.player, R = this.coon;
    const bag = eco.bag && Math.hypot(eco.bag.x - P.pos.x, eco.bag.z - P.pos.z) < 60 ? eco.bag : null;
    if (R.state === 'off') {
      if ((R.cool -= dt) > 0) return;
      R.cool = 6;
      if (g.env.dayFactor > 0.25 || g.season === 'winter' || g.env.indoor) return;       // (denned up through the cold months)
      if (!(bag || (eco.still > 25 && eco.scent > 0.2)) || Math.random() > 0.3) {
        // or about its own business: along the edge of the water, feeling under the stones for crayfish
        const bed = g.creek.bedNear(P.pos.x, P.pos.z, 55); // (or, while the trout are on their beds, for something better)
        if (Math.random() < (bed ? 0.7 : 0.25) && nearestWaterDist(P.pos.x, P.pos.z) < 45) for (let t = 0; t < 14; t++) { const a = Math.random() * 6.28, d = bed ? 1 + Math.random() * 5 : 24 + Math.random() * 22, x = (bed ? bed.bx : P.pos.x) + Math.sin(a) * d, z = (bed ? bed.bz : P.pos.z) + Math.cos(a) * d; if (bed && Math.hypot(x - P.pos.x, z - P.pos.z) < 14) continue; if (g.waterAt(x, z) || nearestWaterDist(x, z) > 2.2) continue; R.pos.set(x, g.groundY(x, z), z); R.yaw = a; R.state = 'dabble'; R.t = 0; R.grab = 0; R.speed = 0; R.bag = false; R.m.visible = true; R.hd = a; break; }
        return;
      }
      const tx = bag ? bag.x : P.pos.x, tz = bag ? bag.z : P.pos.z;
      for (let t = 0; t < 8; t++) {
        const a = Math.random() * 6.28, d = 22 + Math.random() * 10, x = tx + Math.sin(a) * d, z = tz + Math.cos(a) * d;
        if (Math.hypot(x - P.pos.x, z - P.pos.z) < 18 || g.waterAt(x, z)) continue;
        R.pos.set(x, g.groundY(x, z), z); R.yaw = Math.atan2(tx - x, tz - z); R.state = 'sneak'; R.t = 0; R.grab = 0; R.speed = 0; R.bag = !!bag; R.m.visible = true;
        break;
      }
      return;
    }
    R.t += dt;
    const T = R.bag && eco.bag ? eco.bag : P.pos;
    const dx = R.pos.x - P.pos.x, dz = R.pos.z - P.pos.z, dist = Math.hypot(dx, dz), ed = Math.hypot(T.x - R.pos.x, T.z - R.pos.z);
    const seen = P.noise > 0.3 && dist < 9;
    let want = R.yaw, spd = 0; const M = R.state === 'run' ? null : this.menace(R.pos, 'raccoon');
    if (M && M.d < M.bolt) { this.coonRun(); R.from = M.A; }
    if (R.state !== 'dabble' && R.ate > 0) { R.ate = 0; R.fish.visible = false; }
    if (R.state === 'dabble') {
      // a few steps along the bank, then hands in the water, looking at nothing
      const q = g.creek.bedNear(R.pos.x, R.pos.z, 9), on = R.ate > 0 ? false : Math.sin(R.t * 0.55 + R.seed) > (q ? 0.7 : 0.25); R.feel = !on;
      if (R.ate > 0) { if ((R.ate -= dt) <= 0) R.fish.visible = false; }
      else if (q && R.feel && Math.random() < dt * 0.07) { q.n = Math.max(0, q.n - 1); this.shoal.taken(R.pos.x, R.pos.z, 4); this.shoal.scatter(R.pos.x, R.pos.z, 2.5); g.audio?.plop?.(R.pos, P.pos, 0.5); R.ate = 9; R.fish.visible = true; }
      if (on) { spd = 0.7; if ((R.hdT = (R.hdT || 0) - dt) < 0) { R.hdT = 0.7; let b = 1e9; for (const o of [0, 0.5, -0.5, 1.1, -1.1, 2, -2]) { const h = R.hd + o, x = R.pos.x + Math.sin(h) * 2, z = R.pos.z + Math.cos(h) * 2, s = (g.waterAt(x, z) ? 4 : 0) + Math.abs(nearestWaterDist(x, z) - 0.6) + Math.abs(o) * 0.5; if (s < b) { b = s; R.nh = h; } } R.hd = R.nh; } want = R.hd; }
      if (seen || dist < 5) this.coonRun(); else if (R.t > 90 || dist > 70) { R.state = 'off'; R.m.visible = false; R.cool = 90; return; }
      else if (bag || (eco.still > 25 && eco.scent > 0.2)) { R.state = 'sneak'; R.t = 0; R.bag = !!bag; }
    } else if (R.state === 'sneak') {
      want = Math.atan2(T.x - R.pos.x, T.z - R.pos.z);
      spd = Math.sin(R.t * 0.9 + R.seed) > -0.2 ? 0.9 : 0;                                // a few steps, a look, a few steps
      if (seen || R.t > 120) this.coonRun();
      else if (ed < (R.bag ? 1.0 : 1.4)) {
        spd = 0;
        if (R.bag) { R.state = 'paw'; R.t = 0; if (dist < 30 && !this.pawSaid) { this.pawSaid = true; g.toast('Something small is scrabbling at the tree where the bag hangs. It can\'t reach.'); } }
        else if ((R.grab += dt) > 2.5) { const what = eco.steal(1); if (what) g.toast(`A raccoon has had its hands in your satchel, and is gone with ${what}.`); this.coonRun(); }
      }
    } else if (R.state === 'paw') { if (seen || R.t > 14 || !eco.bag) this.coonRun(); }
    else { const F = R.from && R.from.state !== 'off' ? R.from.pos : null; spd = F ? 6 : 4.5; want = F ? Math.atan2(R.pos.x - F.x, R.pos.z - F.z) : Math.atan2(dx, dz); if (R.t > 6 || dist > 45) { R.state = 'off'; R.m.visible = false; R.cool = 150; return; } }
    if (spd > 0.3) { R.decide = (R.decide || 0) - dt; if (R.decide <= 0) { R.decide = 0.3; R.sy = steer(g, R, want, spd, { wade: 0.3 }); } want = R.sy ?? want; }
    R.yaw = lerpAngle(R.yaw, want, dt * 4);
    R.speed = lerp(R.speed, spd, dt * 4);
    const r = resolveCircle(g.colliders, R.pos.x + Math.sin(R.yaw) * R.speed * dt, R.pos.z + Math.cos(R.yaw) * R.speed * dt, 0.2, R.pos.y);
    R.pos.x = r.x; R.pos.z = r.z; R.pos.y = g.groundY(R.pos.x, R.pos.z);
    this.animCoon(R, dt);
  }
  animCoon(R, dt) {
    const u = R.m.userData, g = this.game;
    gait(R, GAITS.raccoon, R.speed, dt, u.legLen);
    this.place(R, u.L, dt);
    const ph = R.gPh * TAU, mv = clamp(R.speed / 0.5, 0, 1), up = R.state === 'paw' ? 1 : 0;
    R.upT = lerp(R.upT ?? 0, up, Math.min(1, dt * 4));
    const U = R.upT, flex = mv * 0.12 * Math.sin(ph * 2);
    u.body.position.y = u.body.userData.p0[1] + (R.fix || 0);
    pose(u.body, -(R.pitch || 0) + flex - U * 1.05);                                      // (reared against the trunk)
    const comp = (R.pitch || 0) - flex + U * 1.05;
    u.legs.forEach((J, i) => {
      stride(R, i, _st);
      const sw = _st.sw * R.gAmp, l = _st.lift * mv;
      if (i < 2) { pose(J[0], sw + comp * (1 - U) - l * 0.4 - U * (0.9 + Math.sin(R.t * 7 + i * 3) * 0.4)); pose(J[1], l * 0.8 + U * 0.5); }
      else { pose(J[0], sw + comp - l * 0.3); pose(J[1], l * 0.5); }
    });
    const tw = this.twitch(R, dt, 1.5);
    const dab = (R.dbT = lerp(R.dbT ?? 0, R.state === 'dabble' && R.feel ? 1 : 0, Math.min(1, dt * 4))); if (dab > 0.01) u.legs.forEach((J, i) => { if (i < 2) { J[0].rotation.x -= dab * (0.5 + Math.sin(R.t * 8 + i * 2.6) * 0.3); J[1].rotation.x += dab * 0.35; } });
    pose(u.head, -dab * 0.2 + 0.15 * (1 - mv) + U * 0.55 + (R.grab > 0 ? Math.sin(R.t * 12) * 0.08 + 0.3 : 0), R.twK === 0 ? tw * 0.6 : 0);
    u.tail.forEach((b, i) => pose(b, i ? U * 0.12 : U * 1.0, Math.sin(ph - i * 0.8) * 0.12 * mv));
    const shine = g.env.dayFactor < 0.3 && g.player.lightLevel > 0 ? 1 : 0;
    u.eyeMat.color.setRGB(shine * 2.2, shine * 1.9, shine * 1.0);
    this.settle(R, U > 0.3 ? [2, 3] : [0, 1, 2, 3], 0, dt);
  }

  // ---- what lies dead: the carcasses near you get a body (a deer on its side; later, its bones;
  // small game lies where it dropped), and lose it when you go
  layDead(S, c) {
    S.state = 'dead'; S.c = c; c.vis = S; S.pos.set(c.x, c.y, c.z); S.alt = 0; S.climb = 0;
    S.m.visible = true; S.m.position.set(c.x, c.y + (c.k === 'turkey' ? 0.14 : 0.05), c.z); S.m.rotation.set(0, c.id * 1.7, Math.PI / 2);
  }
  syncCarcasses() {
    const g = this.game, P = g.player.pos;
    const far = (c) => c.gone || Math.hypot(c.x - P.x, c.z - P.z) > 190;
    const bones = (c) => c.meat < 0.5 || c.rot > 3.5;
    for (const V of this.dead) if (V.c && (far(V.c) || bones(V.c))) { V.m.visible = false; V.c.vis = null; V.c = null; }
    for (const V of this.boneM) if (V.c && far(V.c)) { V.m.visible = false; V.c.vis = null; V.c = null; }
    for (const S of this.critters) if (S.state === 'dead' && (!S.c || far(S.c))) { if (S.c) S.c.vis = null; S.c = null; S.state = 'off'; S.m.visible = false; }
    for (const S of this.turkeys) if (S.state === 'dead' && (!S.c || far(S.c))) { if (S.c) S.c.vis = null; S.c = null; S.state = 'off'; S.m.visible = false; }
    for (const c of g.eco.carcasses) {
      if (c.vis || Math.hypot(c.x - P.x, c.z - P.z) > 170) continue;
      if (c.k === 'deer') {
        const b = bones(c), V = (b ? this.boneM : this.dead).find((v) => !v.c);
        if (!V) continue;
        V.c = c; c.vis = V; V.m.visible = true;
        V.m.scale.setScalar(c.fawn ? 0.55 : 1); V.m.position.set(c.x, c.y + (b ? 0.02 : 0.17) * (c.fawn ? 0.55 : 1), c.z); V.m.rotation.set(0, c.id * 2.4, b ? 0 : Math.PI / 2);
      } else {
        const S = (c.k === 'turkey' ? this.turkeys : this.critters).find((s) => s.state === 'off' && (c.k === 'turkey' || s.kind === c.k));
        if (S) this.layDead(S, c);
      }
    }
  }

  // ---- the alarm network. By day the woods have sentries: a squirrel up a trunk, the crows, a jay. They
  // scold whatever is hunting under them, from where they sit, and follow it as it goes; deer and turkeys
  // in earshot stop feeding and look that way. You are scolded too, unless you go quietly. And while a
  // bear or the pack is close, nothing sings at all.
  updateAlarm(dt) {
    const g = this.game, eco = g.eco, P = g.player, env = g.env, B = this.bear;
    let near = 1e9, T = null;
    if (B.state !== 'off' && B.state !== 'den') { near = hyp(B.pos, P.pos); T = B; }
    const C = this.nearCoyote(P.pos);
    if (C && this._kd < near) { near = this._kd; T = C; }
    if (near < 80) eco.hush = Math.min(1, eco.hush + dt * 0.8);
    if ((this.alarmT -= dt) > 0) return;
    this.alarmT = 3 + Math.random() * 4;
    if (env.dayFactor < 0.35 || env.weather.rain > 0.6 || env.underground) return;        // (the sentries sleep too)
    let who = null; const H = g.hunters;
    for (const A of H ? [H.cat, H.fox] : []) if (A.state !== 'off' && A.state !== 'up' && A.speed > 0.3 && !A.crouch) { const d = hyp(A.pos, P.pos); if (d < near) { near = d; T = A; } }   // (a cat walking gets it as a bear does; a cat gone flat, they have not seen)
    if (T && near < 170 && T.speed > 0.4) who = T;
    else if (P.noise > 0.3 && !g.inCave && !env.indoor && Math.random() < (P.noise > 0.8 ? 0.7 : 0.3)) who = P;
    if (!who) return;
    const wp = who.pos;
    if (forestDensity(wp.x, wp.z) < 0.3) return;                                          // (nothing to sit in)
    let kind = 'jay', sx = 0, sz = 0;
    const sq = this.critters.find((c) => c.kind === 'squirrel' && alive(c) && hyp(c.pos, wp) < 30), F = this.flocks[1];
    if (sq) { kind = 'squirrel'; sx = sq.pos.x; sz = sq.pos.z; sq.twK = 1; sq.twT = 0; }
    else if (hyp(F.c, wp) < 90 && Math.random() < 0.6) { kind = 'crow'; sx = F.c.x; sz = F.c.z; }
    else { const a = Math.random() * 6.28, d = 8 + Math.random() * 16; sx = wp.x + Math.sin(a) * d; sz = wp.z + Math.cos(a) * d; if (g.season !== 'winter' && Math.random() < 0.35) kind = 'squirrel'; }
    _v.set(sx, 0, sz);
    g.audio?.scold?.(kind, _v, P.pos);
    const heard = this.alarm(sx, sz, wp);
    if ((who !== P && near < 150) || (heard && Math.hypot(sx - P.pos.x, sz - P.pos.z) < 60)) g.learn?.('alarm', { x: sx, y: (kind === 'crow' ? F.c.y : g.groundY(sx, sz) + 6), z: sz }); // (where the scolding comes from)
  }
  // an alarm call at (x, z) about something at wp: who hears it and looks up
  alarm(x, z, wp, r = 75) {
    let n = 0; wp = wp.pos || wp;
    for (const D of this.deer) {
      if ((D.state !== 'graze' && D.state !== 'travel') || Math.hypot(D.pos.x - x, D.pos.z - z) > r) continue;
      D.state = 'alert'; D.t = 0; D.watch = wp; n++;
    }
    for (const T of this.turkeys) if (T.state === 'feed' && Math.hypot(T.pos.x - x, T.pos.z - z) < r * 0.8) { T.state = 'alert'; T.t = 0; n++; }
    return n;
  }

  // ---- a thrown stone, asked every frame of its flight: what did it hit? (pos, vel: THREE.Vector3)
  // Small game can be killed and lies where it fell, to pick up; a deer bolts; a coyote yelps and the pack
  // goes; a bear may decide it has had enough of you.
  stoneHit(pos, vel) {
    const g = this.game, P = g.player, sp = vel ? vel.length() : 12;
    const hit = (A, h, r) => alive(A) && Math.abs(pos.y - (A.m.position.y + h)) < r + 0.12 && Math.hypot(pos.x - A.pos.x, pos.z - A.pos.z) < r;
    const out = this._hit || (this._hit = { kind: '', killed: false });
    out.killed = false;
    for (const c of this.critters) if (hit(c, 0.09, 0.3)) {
      out.kind = c.kind; out.killed = sp > 5 && Math.random() < 0.7;
      if (out.killed) { this.layDead(c, g.eco.addCarcass(c.kind, c.pos.x, c.pos.z, 'stone')); g.eco.took?.(c.kind, c.pos.x, c.pos.z); }
      else { const a = Math.atan2(c.pos.x - P.pos.x, c.pos.z - P.pos.z) + (Math.random() - 0.5); c.state = 'run'; c.t = 0; c.vx = Math.sin(a) * 6.5; c.vz = Math.cos(a) * 6.5; g.audio?.chitter(c.kind); }
      return out;
    }
    for (const T of this.turkeys) if (hit(T, 0.4 * T.m.userData.k, 0.42)) {
      out.kind = 'turkey'; out.killed = sp > 7 && T.state !== 'fly' && Math.random() < 0.5;
      if (out.killed) { this.layDead(T, g.eco.addCarcass('turkey', T.pos.x, T.pos.z, 'stone')); const G = this.flockG; if (G) { G.n = Math.max(0, G.n - 1); G.young = Math.max(0, Math.min(G.n, (G.young || 0) - (T.kind === 'poult' ? 1 : 0))); } }
      else { this.wing(T, Math.atan2(T.pos.x - P.pos.x, T.pos.z - P.pos.z), 46, 34); g.audio?.flush?.(T.pos, P.pos); }
      for (const o of this.turkeys) if (o.state === 'feed' || o.state === 'alert') { o.state = 'run'; o.t = 0; }
      return out;
    }
    for (const D of this.deer) if (hit(D, 0.75, 0.6)) { out.kind = 'deer'; D.state = 'flee'; D.t = 0; D.from = null; D.up = false; g.audio?.snort(D.pos, P.pos); return out; }
    for (const C of this.coyotes) if (hit(C, 0.45, 0.45)) { out.kind = 'coyote'; g.audio?.yelp?.(C.pos, P.pos); this.scatter(); return out; }
    for (const A of [g.hunters.cat, g.hunters.fox]) if (hit(A, 0.35, 0.35)) { out.kind = A === g.hunters.cat ? 'bobcat' : 'fox'; g.audio?.yelp?.(A.pos, P.pos); g.hunters.spook(P.pos.x, P.pos.z, 200); return out; }
    const B = this.bear;
    if (hit(B, 0.6, 0.8)) {
      out.kind = 'bear';
      if (B.state === 'den') B.disturb += 8;
      else if (B.state !== 'charge') { B.state = Math.random() < 0.45 ? 'charge' : 'leave'; B.t = 0; if (B.state === 'charge') { g.audio?.bearRoar(B.pos, P.pos); g.toast('The stone thumps off its shoulder. The bear turns, and comes.'); } }
      return out;
    }
    if (hit(this.coon, 0.15, 0.3)) { out.kind = 'raccoon'; this.coonRun(); return out; }
    return null;
  }

  thrust(origin, dir) {
    const B = this.bear;
    // (a brand, or a hatchet, swung at a coyote or a raccoon inside five metres: it goes)
    const fx = dir.x, fz = dir.z, fl = Math.hypot(fx, fz) || 1;
    const front = (p) => { const x = p.x - origin.x, z = p.z - origin.z, d = Math.hypot(x, z); return d < 5 && (x * fx + z * fz) / ((d || 1) * fl) > 0.4; };
    if (this.pack.mode !== 'off' && this.coyotes.some((C) => C.state !== 'off' && front(C.pos))) { this.scatter(); this.game.toast('They break and go, low and fast, into the dark.'); }
    if (this.coon.state !== 'off' && front(this.coon.pos)) this.coonRun();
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
