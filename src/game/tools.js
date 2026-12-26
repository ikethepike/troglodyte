// What the hatchet and the torch do to the country.
//   The hatchet, held at a trunk, fells it: the cut opens stroke by stroke, chips fly, it groans, and goes over the
//   way you were facing (world/aftermath.js drops it, and keeps it down with the save). Looked at a limb, it lops the
//   limb. On a trunk that is down it bucks firewood until there is no more trunk. It clears brush, splits deadwood,
//   prises boards, opens a carcass.
//   The torch, put to something, lights it if it is dry enough: a cold fire, a hearth, the boards of an old house, or
//   the leaves and brush, where a small flame has to live a few seconds before the woods take it (game/wildfire.js).
import * as THREE from 'three';
import { TREES } from '../world/floraDefs.js';
import { CHUNK, cellIndex, groundAt, waterAt } from '../world/worldgen.js';
import { segObb } from '../world/structure/obb.js';
import { MATS as SMATS } from '../world/structure/structure.js';
import { worldCaps } from '../util/spatial.js';
import { Wildfire } from './wildfire.js';
import { clamp } from '../util/noise.js';

const RESINOUS = /^(whitepine|pitchpine|spruce)/, HEMLOCK = /^hemlock/, BIRCH = /^birch/, DEAD = new Set(['snag', 'chestnut']);
const TREE_NAME = { hemlock: 'hemlock', whitepine: 'white pine', pitchpine: 'pitch pine', spruce: 'spruce', poplar: 'tulip poplar', oak: 'oak', maple: 'maple', beech: 'beech', birch: 'birch', sycamore: 'sycamore', snag: 'dead tree', chestnut: 'dead chestnut', dogwood: 'dogwood' };
export const treeName = (t) => TREE_NAME[t.replace('_o', '')] || 'tree';
// brush: [what it is called, strokes, sticks it gives]
const BRUSH = { sapling: ['sapling', 2, 2], rhodo: ['rhododendron', 3, 2], laurel: ['laurel', 3, 2], bramble: ['brambles', 2, 0], cane: ['cane', 2, 1], sumac: ['sumac', 2, 1], cedar: ['cedar', 3, 2], blueberry: ['blueberry bush', 1, 0] };
const REACH = 2.3;
const _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();

export class Tools {
  constructor(game) {
    this.game = game;
    this.cuts = new Map();  // standing tree -> { n, limbs, notch }: how far through it you are
    this.brush = new Map();
    this.spots = [];        // small flames set by the torch, before the woods take them (or don't)
    this.hintT = 0; this.hintText = ''; this.pollT = 0;
    // chips off the bit
    const N = 40; this.chipN = 0; this.chips = Array.from({ length: N }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0, s: 1 }));
    this.chipMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.012, 0.028), new THREE.MeshLambertMaterial({ color: 0xd8b27c }), N);
    this.chipMesh.frustumCulled = false; this.chipMesh.visible = false; game.scene.add(this.chipMesh);
    this.notchOut = new THREE.MeshLambertMaterial({ color: 0xd9b680, side: THREE.DoubleSide }); this.notchIn = new THREE.MeshLambertMaterial({ color: 0x5a3b22, side: THREE.DoubleSide });
  }
  dropNotch(c) { if (c.notch) { this.game.scene.remove(c.notch); for (const m of c.notch.children) m.geometry.dispose(); c.notch = null; } }
  // the drawn trunk at height y, for a cut facing the point (ex, ez): its own centre there (a trunk leans off its foot,
  // so that can be a hand's breadth or more from where the tree is planted) and how far the bark stands from it, felt
  // out along rays over 80 degrees either way. Each tube of the model is an unbroken run of
  // triangles, and the trunk is the stoutest one passing near the foot: the rest are limbs.
  bark(T, y, ex, ez, r) {
    const g = this.game, F = g.chunks.flora, geo = (g.season === 'winter' && F.bare0[T.t]) || F.near[T.t], N = 24, H = [-0.16, 0, 0.16], out = H.map(() => new Float32Array(N + 1));
    let x = T.x, z = T.z, run = [];
    if (geo) {
      const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count, last = { i: -1 };
      _m.fromArray(T.m, T.o); const e = _m.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; // (an instance keeps its sway and colour in the spare row)
      const get = (i) => { const v = new THREE.Vector3().fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(_m); v.y -= y; return v; };
      const runs = [];
      for (let i = 0; i < n; i += 3) {
        const a = get(i), b = get(i + 1), c = get(i + 2);
        if (Math.min(a.y, b.y, c.y) > 0.16 || Math.max(a.y, b.y, c.y) < -0.16) continue;
        if (!runs.length || i - last.i > 30) runs.push([]);
        runs[runs.length - 1].push([a, b, c]); last.i = i;
      }
      let best = 0;
      for (const R of runs) {
        let sx = 0, sz = 0, sn = 0; // (where its sides cross the height itself, weighed by length: its centre and girth)
        for (const t of R) {
          const q = []; for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (a.y > 0 !== b.y > 0) { const f = a.y / (a.y - b.y); q.push([a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f]); } }
          if (q.length === 2) { const l = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]); sx += (q[0][0] + q[1][0]) / 2 * l; sz += (q[0][1] + q[1][1]) / 2 * l; sn += l; }
        }
        if (sn > best && Math.hypot(sx / sn - T.x, sz / sn - T.z) < r * 1.5) { best = sn; x = sx / sn; z = sz / sn; run = R; }
      }
    }
    const yaw = Math.atan2(ex - x, ez - z), ray = new THREE.Ray(), hit = new THREE.Vector3();
    for (let h = 0; h < 3; h++) for (let k = 0; k <= N; k++) {
      const w = yaw + (k / N * 2 - 1) * 1.4; ray.origin.set(x, H[h], z); ray.direction.set(Math.sin(w), 0, Math.cos(w));
      for (const t of run) if (ray.intersectTriangle(t[0], t[1], t[2], false, hit)) out[h][k] = Math.max(out[h][k], Math.hypot(hit.x - x, hit.z - z));
      if (!out[h][k]) out[h][k] = r * 0.85;
    }
    const at = (w, v) => { // (angle off the facing, height off the cut)
      const u = clamp((w / 1.4 + 1) / 2, 0, 1) * N, k = Math.min(N - 1, Math.floor(u)), f = u - k, q = clamp(v / 0.16 + 1, 0, 2), h = Math.min(1, Math.floor(q)), t = q - h;
      return (out[h][k] * (1 - f) + out[h][k + 1] * f) * (1 - t) + (out[h + 1][k] * (1 - f) + out[h + 1][k + 1] * f) * t;
    };
    return { x, z, yaw, at };
  }
  // a cut in the bark: a lens lying on it, so wide (half its angle) and so tall
  lens(R, off, half, tall) {
    const g = new THREE.CylinderGeometry(1, 1, 1, 28, 4, true, -half, half * 2), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const w = Math.atan2(p.getX(i), p.getZ(i)), y = p.getY(i) * tall * Math.cos(w / half * Math.PI / 2), r = R(w, y) + off;
      p.setXYZ(i, Math.sin(w) * r, y, Math.cos(w) * r);
    }
    g.computeVertexNormals(); return g;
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
    g.colliders.query(o.x, o.z, REACH, (c) => {
      if (c.kind !== 2 || c.mat[c.mo + 15] === 0) return;
      const cap = c.cap || (c.cap = worldCaps(c));
      for (let s = 0.4; s <= REACH; s += 0.12) {
        const x = o.x + f.x * s, y = o.y + f.y * s, z = o.z + f.z * s;
        for (let i = 0; i < cap.length; i += 7) {
          const ux = cap[i + 3] - cap[i], uy = cap[i + 4] - cap[i + 1], uz = cap[i + 5] - cap[i + 2], t = clamp(((x - cap[i]) * ux + (y - cap[i + 1]) * uy + (z - cap[i + 2]) * uz) / (ux * ux + uy * uy + uz * uz || 1), 0, 1);
          if (Math.hypot(x - cap[i] - ux * t, y - cap[i + 1] - uy * t, z - cap[i + 2] - uz * t) < cap[i + 6] + 0.1) { take({ kind: 'limb', d: s, p: new THREE.Vector3(x, y, z), col: c }); return; }
        }
      }
    });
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
      if (h?.kind === 'trunk') { const c = this.cuts.get(this.key(h.T)), left = this.need(h.T, h.r) - (c?.n || 0); s = `Fell the ${treeName(h.T.t)} (${left} stroke${left > 1 ? 's' : ''})`; }
      else if (h?.kind === 'limb') s = `Lop a limb off the ${treeName(h.col.t)}`;
      else if (h?.kind === 'log') s = 'Cut firewood from the trunk';
      else if (h?.kind === 'brush') s = `Clear the ${BRUSH[h.T.t][0]}`;
    } else if (held === 'torch' && g.player.torchLit) {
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
    if (!h) return false;
    this.hit(h.p);
    if (h.kind === 'trunk') this.chopTrunk(h); else if (h.kind === 'limb') this.lop(h); else if (h.kind === 'log') this.buck(h); else this.clear(h);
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
  chopTrunk({ T, r, p }) {
    const g = this.game, k = this.key(T), need = this.need(T, r), t = T.t;
    let c = this.cuts.get(k); if (!c) this.cuts.set(k, (c = { n: 0, limbs: 0 }));
    c.n++;
    // the cut, on the side you stand, opening
    if (!c.notch) {
      c.notch = new THREE.Group(); c.notch.add(new THREE.Mesh(new THREE.BufferGeometry(), this.notchOut), new THREE.Mesh(new THREE.BufferGeometry(), this.notchIn));
      const y = clamp(p.y, T.y + 0.45, T.y + 1.1), B = this.bark(T, y, g.player.pos.x, g.player.pos.z, r);
      c.notch.position.set(B.x, y, B.z); c.notch.rotation.y = B.yaw; c.bark = B.at; c.T = T; g.scene.add(c.notch);
    }
    const f = c.n / need, half = 0.45 + 0.55 * f, tall = 0.1 + 0.2 * f;
    c.notch.children.forEach((m, i) => { m.geometry.dispose(); m.geometry = this.lens(c.bark, i ? 0.014 : 0.008, i ? half * 0.85 : half, i ? tall * 0.4 : tall); });
    if (c.n >= need) {
      const { f: d } = this.eye, l = Math.hypot(d.x, d.z) || 1;
      this.dropNotch(c); this.cuts.delete(k);
      g.aftermath.fell({ c: T.c, t, i: T.i, x: T.x, z: T.z, y: T.y }, d.x / l, d.z / l, r);
      g.toast(`It goes. The ${treeName(t)} leans out, tears, and comes down.`); g.learn?.('fell');
      return;
    }
    if (c.n === 1) g.toast(`You set the bit into the ${treeName(t)}. ${need < 9 ? 'It is not thick.' : need < 15 ? 'This will take a while.' : 'This will take all you have.'}`);
    if (c.n === need - 2) { g.audio?.creak?.(); g.toast('It groans over the cut. A stroke or two more. It will fall away from you.'); }
    if (c.n === 2) { // what the first cuts let go
      if (RESINOUS.test(t)) { g.inv.add('resin', 1); g.toast('Pitch beads up in the cut, thick and sharp-smelling. +1 pine pitch.'); }
      else if (BIRCH.test(t)) { g.inv.add('tinder', 1); g.toast('The bark comes away in curls: it burns even wet. +1 tinder.'); }
      else if (t === 'snag') { g.inv.add('tinder', 1); g.toast('Dry punk out of the heart of it. +1 tinder.'); }
    }
  }
  lop({ col }) {
    const g = this.game, t = col.t, n = (col.lops = (col.lops || 0) + 1);
    if (n % 2) return;
    if (n > 8) { g.toast('No more limbs in reach. The trunk is what is left.'); return; }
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
    const damp = W.moisture(k) > Wildfire.MODELS[fuel].Mx * 1.05 || g.env.weather.rain > 0.5;
    const mesh = W.spot(b.x, b.y, b.z);
    this.spots.push({ x: b.x, z: b.z, t: 0, damp, mesh, light: { pos: new THREE.Vector3(b.x, b.y + 0.5, b.z), color: new THREE.Color(1, 0.5, 0.18), intensity: 6, flicker: 0.4, range: 12 } });
    g.audio?.ignite?.();
    g.toast(damp ? 'The leaves smoke and curl, but there is damp in them.' : 'The leaves take. In a few seconds this will be more than you can stamp out: step back.');
    return true;
  }
  get lights() { return this.spots.map((s) => s.light); }

  update(dt) {
    const g = this.game;
    this.spots = this.spots.filter((s) => {
      s.t += dt;
      const life = s.damp ? 3 : 7, k = s.damp ? Math.sin(Math.min(1, s.t / life) * Math.PI) * 0.5 : 0.25 + s.t / life * 1.3;
      s.mesh.lay(Math.max(0.05, k)); s.light.intensity = 10 * k;
      if (s.t < life) return true;
      s.mesh.drop();
      if (s.damp || !g.fire.ignite(s.x, s.z)) { g.audio?.hiss?.(); g.toast('It gutters out. Too damp to run.'); return false; }
      g.toast('It has the woods now.'); g.tell?.('you put a torch to the woods.', 'fire');
      return false;
    });
    // (a tree half cut through that something else has taken, a storm, a slide, the beavers, or whose ground has gone out
    // of memory: its cut goes with it, not left hanging in the air)
    if ((this.pollT -= dt) <= 0) {
      this.pollT = 0.5;
      for (const [k, c] of this.cuts) if (c.notch && (c.T.m[c.T.o + 15] === 0 || g.chunks.chunks.get(g.chunks.key(c.T.c.cx, c.T.c.cz)) !== c.T.c)) { this.dropNotch(c); this.cuts.delete(k); }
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
