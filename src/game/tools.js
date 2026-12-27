// What the hatchet and the torch do to the country.
//   The hatchet, held at a trunk, fells it: a notch opens stroke by stroke on the side you stand, and that is the
//   side it falls to; then it is cut from behind, groans, and goes over (world/treecut.js takes the wood out of the
//   trunk, world/aftermath.js drops it, and keeps it down with the save). Held at a limb, it takes
//   that limb off, with all that grows on it (world/limbcut.js), and it stays off. On a trunk that is down it bucks firewood until there is no more trunk. It clears brush, splits deadwood,
//   prises boards, opens a carcass.
//   The torch, put to something, lights it if it is dry enough: a cold fire, a hearth, the boards of an old house, or
//   the leaves and brush, where a small flame has to live a few seconds before the woods take it (game/wildfire.js).
import * as THREE from 'three';
import { TREES, MAT_OF } from '../world/floraDefs.js';
import { TreeCut, THROUGH } from '../world/treecut.js';
import { MATS } from '../render/materials.js';
import { dirWord } from './navigation.js';
import { CHUNK, cellIndex, groundAt, waterAt } from '../world/worldgen.js';
import { segObb } from '../world/structure/obb.js';
import { MATS as SMATS } from '../world/structure/structure.js';
import { clamp } from '../util/noise.js';

const RESINOUS = /^(whitepine|pitchpine|spruce)/, HEMLOCK = /^hemlock/, BIRCH = /^birch/, DEAD = new Set(['snag', 'chestnut']);
const TREE_NAME = { hemlock: 'hemlock', whitepine: 'white pine', pitchpine: 'pitch pine', spruce: 'spruce', poplar: 'tulip poplar', oak: 'oak', maple: 'maple', beech: 'beech', birch: 'birch', sycamore: 'sycamore', snag: 'dead tree', chestnut: 'dead chestnut', dogwood: 'dogwood' };
export const treeName = (t) => TREE_NAME[t.replace('_o', '')] || 'tree';
// brush: [what it is called, strokes, sticks it gives]
const BRUSH = { sapling: ['sapling', 2, 2], rhodo: ['rhododendron', 3, 2], laurel: ['laurel', 3, 2], bramble: ['brambles', 2, 0], cane: ['cane', 2, 1], sumac: ['sumac', 2, 1], cedar: ['cedar', 3, 2], blueberry: ['blueberry bush', 1, 0] };
const NEED_POLE = 9, REACH = 2.3, STEER = 0.2; // (how deep a face has to be, of the trunk's thickness, for the tree to go its way)
const _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export class Tools {
  constructor(game) {
    this.game = game;
    this.cuts = new Map();  // standing tree -> { n, face, back, dx, dz, T, K }: how far through it you are, from which side (world/treecut.js)
    this.brush = new Map();
    this.lops = new Map();  // limb -> strokes in it so far
    this.spots = [];        // small flames set by the torch, before the woods take them (or don't)
    this.hintT = 0; this.hintText = ''; this.pollT = 0;
    // chips off the bit
    const N = 40; this.chipN = 0; this.chips = Array.from({ length: N }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0, s: 1 }));
    this.chipMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.012, 0.028), new THREE.MeshLambertMaterial({ color: 0xd8b27c }), N);
    this.chipMesh.frustumCulled = false; this.chipMesh.visible = false; game.scene.add(this.chipMesh);

  }
  // the tree drawn from its chunk again, or not at all
  heal(k) {
    const c = this.cuts.get(k); if (!c) return;
    this.cuts.delete(k); const A = this.game.chunks.pool.aside, set = A.get(c.T.m); set?.delete(c.T.o); if (set && !set.size) A.delete(c.T.m);
    c.K.drop(); this.game.chunks.pool.touch();
  }
  // still standing where it was, its chunk built again or not? (a slide lays out what it missed as it was): then it is still the one cut
  kept(T) {
    const m = T.c.data?.inst[T.t]?.m, o = T.o; if (m === T.m) return true;
    if (!m || !m[o + 15] || Math.abs(m[o + 12] - T.x) + Math.abs(m[o + 13] - T.y) + Math.abs(m[o + 14] - T.z) > 0.02) return false;
    const A = this.game.chunks.pool.aside, set = A.get(T.m); set?.delete(o); if (set && !set.size) A.delete(T.m);
    if (!A.has(m)) A.set(m, new Set()); A.get(m).add(o); T.m = m; this.game.chunks.pool.touch(); return true;
  }
  get eye() { const cam = this.game.camera; return { o: cam.position, f: new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion) }; }

  // ------------------------------------------------------------------ what the bit would meet
  // the instances of the given kinds near you: fn(chunk, type, index, matrix array, offset)
  *things(types, r) {
    const P = this.game.player.pos;
    for (const c of this.game.chunks.chunks.values()) {
      if (c.state !== 'ready' || !c.data?.inst || P.x < c.cx * CHUNK - r || P.x > (c.cx + 1) * CHUNK + r || P.z < c.cz * CHUNK - r || P.z > (c.cz + 1) * CHUNK + r) continue;
      for (const t of types) {
        const m = c.data.inst[t]?.m; if (!m) continue;
        for (let o = 0; o < m.length; o += 16) if (m[o + 15] !== 0 && Math.abs(m[o + 12] - P.x) < r && Math.abs(m[o + 14] - P.z) < r) yield { c, t, i: o / 16, m, o, x: m[o + 12], y: m[o + 13], z: m[o + 14] };
      }
    }
  }
  trunkR(T) {
    let r = 0; this.game.colliders.query(T.x, T.z, 0.4, (c) => { if (c.kind === 0 && c.nat && !c.rock && !c.box && Math.hypot(c.x - T.x, c.z - T.z) < 0.25) r = Math.max(r, c.r); });
    return clamp(r || 0.3 * Math.hypot(T.m[T.o], T.m[T.o + 2]), 0.08, 1.1);
  }
  // (a trunk you are square to counts as half a metre nearer: a twig across it is not what you meant)
  // { kind: 'trunk' | 'limb' | 'log' | 'brush', d, p, ... }, the nearest along your eye, or null
  aim() {
    const g = this.game, { o, f } = this.eye, fl = Math.hypot(f.x, f.z) || 1e-3;
    let best = null; const take = (h) => { if (!best || h.d < best.d) best = h; };
    for (const T of this.things(TREES, 4)) {
      const r = this.trunkR(T), dx = T.x - o.x, dz = T.z - o.z, along = (dx * f.x + dz * f.z) / fl, side = Math.abs(dx * f.z - dz * f.x) / fl;
      if (along < 0 || side > r + 0.22) continue;
      const d = Math.max(0.1, along - r) / fl, y = o.y + f.y * d; // (how far along your eye the bark is)
      if (along - r > REACH || y < T.y - 0.6 || y > T.y + 3.2) continue;
      take({ kind: 'trunk', d: side < r ? d - 0.5 : d, r, T, p: new THREE.Vector3(T.x - dx / (Math.hypot(dx, dz) || 1) * r, y, T.z - dz / (Math.hypot(dx, dz) || 1) * r) });
    }
    const L = this.aimLimb(o, f); if (L) take(L);
    // the poles of the telegraph and the camp's telephone (world/linepoles.js): standing, or down and not yet split
    for (const p of g.poles?.list || []) {
      const dx = p.x - o.x, dz = p.z - o.z; if (Math.abs(dx) > 11 || Math.abs(dz) > 11) continue;
      if (!p.down) {
        const along = (dx * f.x + dz * f.z) / fl, side = Math.abs(dx * f.z - dz * f.x) / fl, d = Math.max(0.1, along - p.r) / fl, y = o.y + f.y * d, l = Math.hypot(dx, dz) || 1;
        if (along < 0 || side > p.r + 0.22 || along - p.r > REACH || y < p.y - 0.6 || y > p.y + 3.2) continue;
        take({ kind: 'pole', d: side < p.r ? d - 0.5 : d, P: p, p: new THREE.Vector3(p.x - dx / l * p.r, y, p.z - dz / l * p.r) });
      } else if (p.wood > 0 && p.down.th >= p.down.rest) {
        const a = g.poles.where(p, new THREE.Vector3(0, 0.9, 0)), e = g.poles.where(p, new THREE.Vector3(0, p.h, 0)).sub(a), LL = e.lengthSq();
        for (let s = 0.5; s <= REACH + 0.3; s += 0.15) { const q = o.clone().addScaledVector(f, s), t = clamp(q.clone().sub(a).dot(e) / LL, 0, 1); if (a.clone().addScaledVector(e, t).distanceTo(q) < p.r + 0.25) { take({ kind: 'pole', d: s, P: p, p: q }); break; } }
      }
    }
    for (const L of g.aftermath.live.values()) {
      if (L.ev.gone || !L.cols.length) continue; // (still falling, or cut up)
      const ev = L.ev, len = 9 * Math.hypot(L.orig[0], L.orig[2]);
      for (let s = 0.5; s <= REACH + 0.3; s += 0.15) {
        const x = o.x + f.x * s, y = o.y + f.y * s, z = o.z + f.z * s, a = (x - ev.x) * ev.fx + (z - ev.z) * ev.fz;
        if (a < 0.6 || a > len || Math.abs((x - ev.x) * ev.fz - (z - ev.z) * ev.fx) > 0.75) continue;
        if (y - groundAt(x, z) > 1.1) continue;
        take({ kind: 'log', d: s, p: new THREE.Vector3(x, y, z), L }); break;
      }
    }
    for (const T of this.things(Object.keys(BRUSH), 3)) {
      const sc = Math.hypot(T.m[T.o], T.m[T.o + 2]), dx = T.x - o.x, dz = T.z - o.z, along = (dx * f.x + dz * f.z) / fl, side = Math.abs(dx * f.z - dz * f.x) / fl, r = T.t === 'sapling' ? 0.3 : 0.8 * sc;
      if (along < 0 || along - r * 0.6 > REACH - 0.2 || side > r) continue;
      const d = Math.max(0.4, along - r * 0.6) / fl, y = o.y + f.y * d;
      if (y < T.y - 0.7 || y > T.y + 2.4) continue;
      take({ kind: 'brush', d: d + 0.3, T, p: new THREE.Vector3(o.x + f.x * d, y, o.z + f.z * d) }); // (a trunk behind a sprig is what you meant)
    }
    return best;
  }
  // The limb under the crosshair, of any tree near enough to reach you with one, thick or thin: the one your eye's line passes
  // through, else the one it passes closest by. { kind: 'limb', d, p, r (how thick it is there), T, limb (flora.js wood), size }
  aimLimb(o, f) {
    const F = this.game.chunks.flora; let best = null, bs = 1e9;
    for (const T of this.things(TREES, 16)) {
      const W = F.wood[T.t], sc = Math.hypot(T.m[T.o], T.m[T.o + 2]); if (!W?.length || Math.hypot(T.x - o.x, T.z - o.z) > F.dims[T.t].r * sc + REACH) continue;
      _m.fromArray(T.m, T.o); const e = _m.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; _m.invert();
      const O = _c.copy(o).applyMatrix4(_m), D = _s.copy(f).transformDirection(_m), far = REACH / sc; // (your eye's line, in the tree's own space)
      for (const w of W) {
        if (this.game.limbCuts.gone(T.c, T.t, T.i, w.names)) continue;
        for (let k = 1; k < w.pts.length - 1; k++) { // (from the collar out: what is inside the trunk is the trunk's)
          const a = w.pts[k], b = w.pts[k + 1]; if (Math.min(a.y, b.y) > O.y + far + 0.3 || Math.max(a.y, b.y) < O.y - far - 0.3) continue;
          const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, qx = O.x - a.x, qy = O.y - a.y, qz = O.z - a.z, uu = ux * ux + uy * uy + uz * uz || 1e-9, ud = ux * D.x + uy * D.y + uz * D.z, uq = ux * qx + uy * qy + uz * qz, dq = D.x * qx + D.y * qy + D.z * qz;
          let t = clamp((uq - ud * dq) / Math.max(1e-6, uu - ud * ud), 0, 1); const s = clamp(t * ud - dq, 0.25 / sc, far); t = clamp((uq + ud * s) / uu, 0, 1); // (nearest of the one line to the other)
          const r = w.radii[k] + (w.radii[k + 1] - w.radii[k]) * t, off = Math.hypot(qx + D.x * s - ux * t, qy + D.y * s - uy * t, qz + D.z * s - uz * t) - r;
          if (off > 0.1 / sc) continue;
          const d = s * sc, on = off <= 0.015, rank = d + (on ? 0 : 0.4 + off * 4);
          if (rank < bs) { bs = rank; best = { kind: 'limb', d: on && r * sc > 0.025 ? d - 0.5 : d, p: o.clone().addScaledVector(f, d), r: r * sc, size: w.radii[1] * sc, T, limb: w }; } // (square on it, it counts as near as a trunk does)
        }
      }
    }
    return best;
  }
  limbKey(h) { return `${this.key(h.T)}|${h.limb.names[0]}`; }
  // strokes to take a limb off: by how thick it is at its butt; dead wood goes quicker
  limbNeed(h) { return Math.max(1, Math.round(clamp(1 + h.size * 22, 2, 8) * (DEAD.has(h.T.t) ? 0.6 : 1))); }
  key(T) { return `${T.c.cx},${T.c.cz},${T.t},${T.i}`; }
  // strokes to bring a tree down: by how thick it is; dead wood goes quicker
  need(T, r) { return Math.round(clamp(4 + r * 26, 6, 22) * (DEAD.has(T.t) ? 0.7 : 1)); }

  // ------------------------------------------------------------------ the prompt under the crosshair
  hint(dt = 0.016) {
    if ((this.hintT -= dt) > 0) return this.hintText;
    this.hintT = 0.15;
    const g = this.game, held = g.hotbar.held; let s = '';
    if (held === 'hatchet') {
      const h = this.aim();
      if (h?.kind === 'trunk') { const c = this.cuts.get(this.key(h.T)), left = this.need(h.T, h.r) - (c?.n || 0), S = this.side(c, h.T), name = treeName(h.T.t), end = ` (${left} stroke${left > 1 ? 's' : ''})`;
        if (!c) s = `Notch the ${name}, to fall ${this.whither(S.x, S.z)}${end}`;
        else { const to = this.whither(...this.goes(c)); s = (S.back ? `Cut the back of the ${name}: it falls ` : c.face < STEER ? 'Deepen the notch: it falls ' : `Go round and cut the back: it falls `) + to + end; } }
      else if (h?.kind === 'pole') { const p = h.P, left = NEED_POLE - p.n, S = this.side(p.n ? p : null, p);
        if (p.down) s = g.poles.hot(p) ? 'Its wires are live' : 'Split the pole for the fire'; else { const to = this.whither(...(p.n ? this.goes(p) : [S.x, S.z])), end = `${to} (${left} stroke${left > 1 ? 's' : ''})`; s = !p.n ? `Notch the pole, to fall ${end}` : S.back ? `Cut the back of the pole: it falls ${end}` : p.face < STEER ? `Deepen the notch: it falls ${end}` : `Go round and cut the back: it falls ${end}`; } }
      else if (h?.kind === 'limb') { const left = this.limbNeed(h) - (this.lops.get(this.limbKey(h)) || 0); s = `Lop the limb off the ${treeName(h.T.t)} (${left} stroke${left > 1 ? 's' : ''})`; }
      else if (h?.kind === 'log') s = 'Cut firewood from the trunk';
      else if (h?.kind === 'brush') s = `Clear the ${BRUSH[h.T.t][0]}`;
      else if (!h) { const r = g.firefight.ground(); if (r) s = `Rake the leaves back to bare earth (${r.left} stroke${r.left > 1 ? 's' : ''})`; }
    } else if (held === 'hands') s = g.firefight.hint();
    else if (held === 'torch' && g.player.torchLit) {
      const b = this.torchAim();
      if (b?.m) s = 'Set the boards alight'; else if (b?.ground) s = 'Set the leaves alight';
    }
    return (this.hintText = s);
  }

  // ------------------------------------------------------------------ the hatchet lands
  strike() {
    const g = this.game, P = g.player, inv = g.inv, F = g.focus;
    this.hintT = 0;
    const h = this.aim();
    // (a thing on the ground or a loose board, when that is what is under the crosshair)
    if (F && !(h && h.kind !== 'brush') && ['deadwood', 'salvage', 'fatstump', 'carcass'].includes(F.kind)) {
      this.hit(new THREE.Vector3(F.x, F.y ?? P.pos.y, F.z));
      this.fn = this.fk === F.kind + (F.id ?? '') ? (this.fn || 0) + 1 : 1; this.fk = F.kind + (F.id ?? '');
      if (this.fn < 2) return true;
      this.fn = 0;
      if (F.kind === 'deadwood') { g.harvested.add(F.id); g.work.dryWood(5); inv.add('sticks', 5); g.toast('It splits clean: more than you would have broken off by hand. +5 sticks.'); } else g.interact(F);
      return true;
    }
    if (!h) return g.firefight.rake();
    this.hit(h.p);
    if (h.kind === 'trunk') this.chopTrunk(h); else if (h.kind === 'pole') this.chopPole(h); else if (h.kind === 'limb') this.lop(h); else if (h.kind === 'log') this.buck(h); else this.clear(h);
    return true;
  }
  hit(p) {
    const g = this.game, { f } = this.eye;
    g.audio?.thunk?.(); g.shake = Math.max(g.shake || 0, 0.05);
    for (let k = 0; k < 6; k++) {
      const c = this.chips[this.chipN++ % this.chips.length];
      c.on = true; c.t = 0; c.r = Math.random() * 6; c.s = 0.6 + Math.random();
      c.p.copy(p).addScaledVector(f, -0.05); c.v.set(-f.x * 1.6 + (Math.random() - 0.5) * 3, 1.2 + Math.random() * 1.8, -f.z * 1.6 + (Math.random() - 0.5) * 3);
    }
  }
  // The first strokes open the face, on the side you stand: that is the side it will fall to, and while the face is
  // shallow each stroke turns it toward where you stand now. Strokes from the other side are the back cut. It goes when
  // there is no more than the hinge left: to the face, if there is enough of one to steer it; else toward the deeper cut.
  side(c, T) { const P = this.game.player.pos, dx = P.x - T.x, dz = P.z - T.z, l = Math.hypot(dx, dz) || 1, x = dx / l, z = dz / l; return { x, z, back: !!c && x * c.dx + z * c.dz < 0 }; }
  steered(c) { return c.face >= STEER || c.face >= c.back; }
  goes(c) { const s = this.steered(c) ? 1 : -1; return [c.dx * s, c.dz * s]; }
  // where that is, from where you stand
  whither(x, z) {
    const { f } = this.eye, l = Math.hypot(f.x, f.z) || 1, a = (x * f.x + z * f.z) / l, b = (z * f.x - x * f.z) / l;
    return `${dirWord(x, z)}, ${a > 0.8 ? 'away from you' : a < -0.8 ? 'toward you' : b > 0 ? 'to your right' : 'to your left'}`;
  }
  // the tree as something that can be cut into, less the limbs it has lost
  model(T, y, r) {
    const g = this.game, t = T.t, q = T.i * 3, tint = T.c.data.inst[t].c?.slice(q, q + 3) || [1, 1, 1];
    return new TreeCut(g.scene, g.limbCuts.geo(T.c, t, T.i, g.season === 'winter'), MATS[MAT_OF[t]] || MATS.tree, T.m.subarray(T.o, T.o + 16), tint, y, r, DEAD.has(t));
  }
  recut(c) { const K = this.model(c.T, c.K.y, c.r); if (!K.ok) return; c.K.drop(); c.K = K; K.cut(c); }
  chopTrunk({ T, r, p }) {
    const g = this.game, k = this.key(T), need = this.need(T, r), t = T.t, S = this.side(this.cuts.get(k), T);
    let c = this.cuts.get(k);
    if (!c) {
      const K = this.model(T, clamp(p.y, T.y + 0.45, T.y + 1.1), r); if (!K.ok) return;
      this.cuts.set(k, (c = { n: 0, face: 0, back: 0, dx: S.x, dz: S.z, T, K, r }));
      const A = g.chunks.pool.aside; if (!A.has(T.m)) A.set(T.m, new Set()); A.get(T.m).add(T.o); g.chunks.pool.touch(); // (drawn here now, with the cut in it)
    }
    const step = THROUGH / need, steered = c.face >= STEER; c.n++;
    if (S.back) c.back += step;
    else {
      if (c.face < 0.3 && !c.back) { const w = c.face / step, x = c.dx * w + S.x, z = c.dz * w + S.z, l = Math.hypot(x, z) || 1; c.dx = x / l; c.dz = z / l; }
      c.face += step;
    }
    const [fx, fz] = this.goes(c);
    if (c.n >= need) {
      const hew = [c.K.y - T.y, c.dx, c.dz, c.face, c.back]; this.heal(k);
      g.aftermath.fell({ c: T.c, t, i: T.i, x: T.x, z: T.z, y: T.y }, fx, fz, r, hew);
      const P = g.player.pos, a = (P.x - T.x) * fx + (P.z - T.z) * fz, b = Math.abs((P.x - T.x) * fz - (P.z - T.z) * fx);
      g.toast(a > 0 && b < 2.5 ? 'It goes, and it is coming down on you. Get out from under!' : `It goes. The ${treeName(t)} leans over its hinge, tears, and comes down to the ${dirWord(fx, fz)}.`); g.learn?.('fell');
      return;
    }
    c.K.cut(c);
    if (c.n === 1) g.toast(`You open the ${treeName(t)} on this side, and this is the side it will fall to. ${need < 9 ? 'It is not thick.' : need < 15 ? 'This will take a while.' : 'This will take all you have.'}`);
    else if (!steered && c.face >= STEER && !c.back) g.toast('That is notch enough to steer it. Go round and cut it from behind.');
    if (c.n === need - 2) { g.audio?.creak?.(); g.toast(`It groans over the cut. A stroke or two more, and it goes ${this.whither(fx, fz)}.`); }
    if (c.n === 2) { // what the first cuts let go
      if (RESINOUS.test(t)) { g.inv.add('resin', 1); g.toast('Pitch beads up in the cut, thick and sharp-smelling. +1 pine pitch.'); }
      else if (BIRCH.test(t)) { g.inv.add('tinder', 1); g.toast('The bark comes away in curls: it burns even wet. +1 tinder.'); }
      else if (t === 'snag') { g.inv.add('tinder', 1); g.toast('Dry punk out of the heart of it. +1 tinder.'); }
    }
  }
  // a line pole goes the way a tree does: toward the notch, once it is cut from behind (or through)
  chopPole({ P: p, p: at }) {
    const g = this.game;
    if (p.down) {
      if (g.poles.hot(p)) { g.toast('Not while its wires are live.'); return; }
      p.hits = (p.hits || 0) + 1; if (p.hits % 2) return;
      const n = g.poles.split(p); g.work.dryWood(n); g.inv.add('sticks', n);
      g.toast(p.wood > 0 ? `+${n} sticks, dry: it has stood seasoning thirty years. (${p.wood} left in it)` : `+${n} sticks. That is the last of the pole.`); return;
    }
    const S = this.side(p.n ? p : null, p), step = THROUGH / NEED_POLE;
    if (!p.n) { p.dx = S.x; p.dz = S.z; p.cy = clamp(at.y - p.y, 0.45, 1.1); }
    p.n++; if (S.back) p.back += step; else p.face += step;
    if (p.n >= NEED_POLE) { const [fx, fz] = this.goes(p); g.poles.fell(p, fx, fz); g.audio?.crash?.(); g.toast(`The pole cracks, and the wires sing as it goes over to the ${dirWord(fx, fz)}.`); return; }
    g.poles.cut(p);
    if (p.n === 1) g.toast(p.hv && g.poles.live ? 'It hums under your hand. The wires on this one are live, and they come down with it.' : 'Old chestnut, hard as horn on the outside. This is the side it will fall to.');
    if (p.n === NEED_POLE - 2) { g.audio?.creak?.(); g.toast('It ticks and leans on its wires. A stroke or two more.'); }
  }
  // the very limb you hit comes off, and everything that grows on it (world/limbcut.js)
  lop(h) {
    const g = this.game, { T, limb } = h, t = T.t, k = this.limbKey(h), n = (this.lops.get(k) || 0) + 1;
    if (n < this.limbNeed(h)) { this.lops.set(k, n); return; }
    this.lops.delete(k);
    _m.fromArray(T.m, T.o); { const e = _m.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; } const root = limb.pts[0].clone().applyMatrix4(_m); // (where it hung from)
    g.limbCuts.cut(T.c, t, T.i, limb.names[0], root); g.audio?.creak?.();
    const c = this.cuts.get(this.key(T)); if (c) this.recut(c); // (a trunk half cut through already is drawn here: without the limb, too)
    if (HEMLOCK.test(t)) { g.inv.add('boughs', 2); g.inv.add('sticks', 1); g.toast('A low hemlock limb. +2 boughs, +1 stick.'); }
    else if (DEAD.has(t)) { g.work.dryWood(2); g.inv.add('sticks', 2); g.toast('A dead limb, dry as bone. +2 sticks.'); }
    else if (RESINOUS.test(t)) { g.inv.add('boughs', 1); g.inv.add('sticks', 1); g.toast('A limb off the pine. +1 bough, +1 stick.'); }
    else { g.work.greenWood(1); g.inv.add('sticks', 2); g.toast('You lop a limb. +2 sticks.'); }
  }
  // cutting up what is down: green wood smokes till it has lain some days
  buck({ L }) {
    const g = this.game, ev = L.ev;
    ev.hits = (ev.hits || 0) + 1; if (ev.hits % 2) return;
    if (ev.wood === undefined) ev.wood = Math.round(clamp(16 * Math.hypot(L.orig[0], L.orig[2]), 6, 30));
    const n = Math.min(3, ev.wood), dry = DEAD.has(ev.t) || g.env.day + g.env.time - ev.day > 5;
    ev.wood -= n; if (dry) g.work.dryWood(n); else g.work.greenWood(n);
    g.inv.add('sticks', n);
    let extra = ''; if (HEMLOCK.test(ev.t) || RESINOUS.test(ev.t)) { g.inv.add('boughs', 1); extra = ', +1 bough'; }
    if (ev.wood <= 0) { g.aftermath.cutUp(L); g.toast(`+${n} sticks${extra}. That is the last of the trunk worth carrying.`); }
    else g.toast(`+${n} sticks${extra}, ${dry ? 'dry' : 'green'}. (${ev.wood} left in it)`);
  }
  clear({ T }) {
    const g = this.game, k = this.key(T), n = (this.brush.get(k) || 0) + 1, [name, need, sticks] = BRUSH[T.t];
    g.audio?.rustle?.(); this.brush.set(k, n);
    if (n < need) return;
    this.brush.delete(k); g.aftermath.clearBrush(T.c, T.t, T.i);
    if (sticks) { g.work.greenWood(sticks); g.inv.add('sticks', sticks); }
    g.toast(`You cut the ${name} out of the way.${sticks ? ` +${sticks} stick${sticks > 1 ? 's' : ''}.` : ''}`);
  }

  // ------------------------------------------------------------------ the torch, put to something
  torchAim() {
    const g = this.game, { o, f } = this.eye;
    if (g.player.swimming || g.boat?.aboard) return null;
    const b = o.clone().addScaledVector(f, 2.4); let best = null, bt = 2;
    g.structures.near(o.x, o.z, 3, (S) => {
      S.prepare(); const la = S.toLocal(o, new THREE.Vector3()), lb = S.toLocal(b, new THREE.Vector3());
      for (const m of S.members) { if (m.state !== 0) continue; const t = segObb(m.obb, la, lb, 0.02); if (t >= 0 && t < bt) { bt = t; best = { S, m }; } }
    });
    if (best) return !best.m.burn && (SMATS[best.m.mat]?.fuel ?? 0) > 0.05 ? best : null;
    if (g.env.indoor || g.inCave || g.inUnder || f.y > -0.15) return null; // (swung level, it is a weapon: you have to put it down to the ground)
    for (let s = 0.6; s < 3.6; s += 0.15) {
      const x = o.x + f.x * s, y = o.y + f.y * s, z = o.z + f.z * s, gy = groundAt(x, z);
      if (y > gy + 0.1) continue;
      return waterAt(x, z) || g.fires.some((q) => Math.hypot(q.x - x, q.z - z) < 1.5) ? null : { ground: true, x, y: gy, z };
    }
    return null;
  }
  // true if there was something there to light
  touch() {
    const g = this.game, F = g.focus; this.hintT = 0;
    if (!g.player.torchLit) return false;
    if (F && (F.kind === 'fire' && F.fire.burn <= 0 || F.kind === 'hearth' && !(F.fire?.burn > 0) && g.inv.count('sticks') >= 3)) { g.interact(F); return true; }
    const b = this.torchAim(); if (!b) return false;
    if (b.m) {
      const wet = clamp((b.m.wet || 0) + (g.env.weather.rain || 0) * (b.m.layer === 'outer' ? 0.6 : 0), 0, 1);
      if (wet > 0.75) { g.toast('The boards hiss and steam. Too wet to take.'); g.audio?.hiss?.(); return true; }
      b.m.heat = (b.m.heat || 0) + 0.5 * (1 - wet * 0.7);
      if (b.m.heat >= 1) { g.houseFire.ignite(b.S, b.m, 'torch'); g.audio?.ignite?.(); } else g.toast('The wood blackens and starts to smoke. Hold it there again and it will take.');
      return true;
    }
    const W = g.fire, k = cellIndex(b.x, b.z), st = W.state[k], fuel = W.fuel(k);
    if (this.spots.some((s) => Math.hypot(s.x - b.x, s.z - b.z) < 2)) return true;
    if (st === 1) return true;
    if (st === 2) { g.toast('Black ground. It has burned already.'); return true; }
    if (!fuel) { g.toast('Bare ground, nothing here to carry a flame.'); return true; }
    const damp = W.moisture(k) > W.model(k, fuel).Mx * 1.05 || g.env.weather.rain > 0.5;
    const mesh = W.spot(b.x, b.y, b.z);
    this.spots.push({ x: b.x, z: b.z, t: 0, damp, mesh, light: { pos: new THREE.Vector3(b.x, b.y + 0.5, b.z), color: new THREE.Color(1, 0.5, 0.18), intensity: 6, flicker: 0.4, range: 12 } });
    g.audio?.ignite?.(); if (!damp && W.nearest < 250) g.learn?.('backfire');
    g.toast(damp ? 'The leaves smoke and curl, but there is damp in them.' : 'The leaves take. Stamp it out now, or step back: in a few seconds it will run.');
    return true;
  }
  get lights() { return this.spots.map((s) => s.light); }

  update(dt) {
    const g = this.game;
    this.spots = this.spots.filter((s) => {
      if (s.out) { s.mesh.drop(); return false; } // (stamped out, or water on it: game/firefight.js)
      s.t += dt;
      const life = s.damp ? 3 : 7, k = s.damp ? Math.sin(Math.min(1, s.t / life) * Math.PI) * 0.5 : 0.25 + s.t / life * 1.3;
      s.mesh.lay(Math.max(0.05, k)); s.light.intensity = 10 * k;
      if (s.t < life) return true;
      s.mesh.drop();
      if (s.damp || !g.fire.ignite(s.x, s.z)) { g.audio?.hiss?.(); g.toast('It gutters out. Too damp to run.'); return false; }
      g.toast('It has the woods now.'); g.tell?.('you put a torch to the woods.', 'fire');
      return false;
    });
    // (a tree half cut through that something else has taken, a storm, a slide, the beavers, or whose ground has been laid
    // again without it or gone out of memory: its cut goes with it, not left hanging in the air)
    if ((this.pollT -= dt) <= 0) {
      this.pollT = 0.5;
      for (const [k, c] of this.cuts) if (c.T.m[c.T.o + 15] === 0 || g.chunks.chunks.get(g.chunks.key(c.T.c.cx, c.T.c.cz)) !== c.T.c || !this.kept(c.T)) this.heal(k);
    }
    if (!this.chipMesh.visible && !this.chips.some((c) => c.on)) return;
    let any = false;
    this.chips.forEach((c, i) => {
      if (c.on) {
        c.t += dt; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt);
        const gy = groundAt(c.p.x, c.p.z) + 0.01; if (c.p.y < gy) { c.p.y = gy; c.v.set(0, 0, 0); }
        if (c.t > 5) c.on = false;
      }
      any ||= c.on;
      _q.setFromEuler(_e.set(c.r + Math.min(c.t || 0, 0.6) * 14, c.r * 2, 0)); _m.compose(_c.copy(c.p), _q, _s.setScalar(c.on ? c.s : 0)); this.chipMesh.setMatrixAt(i, _m);
    });
    this.chipMesh.instanceMatrix.needsUpdate = true;
    this.chipMesh.visible = any;
  }
}
