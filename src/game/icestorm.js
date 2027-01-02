// The ice storm. Warm air riding in over cold: rain all the way down, and the last yard of it freezes. A little of that is a
// glaze underfoot (player.js). Hours of it is another thing: every twig carries an inch of ice, and a wood was never built to
// hold that up. What it does goes by the weight on it (environment.js load: 1 is about an inch of ice all round):
//   from 0.35  limbs let go. Each cracks first like a rifle shot, over your head if that is where it is: move
//   from 0.65  whole trees, by the roots or the waist, any way their crowns were heavy; often across the trail
//   from 0.7   the wires and the poles that carry them; and roofs already going soft
//   from 0.9   stands of timber at a time (blowdown.js)
// Then it clears, dead still and bitter cold, with the sun on it. It stays till it thaws, and then it all comes down.
// Kept: the limbs off (limbcut.js), the trees down (aftermath.js), and the limbs where they fell (down, here).
import * as THREE from 'three';
import { TREES } from '../world/floraDefs.js';
import { CHUNK, groundAt, trailDist } from '../world/worldgen.js';
import { settle } from '../world/settle.js';
import { obbCorners } from '../world/structure/obb.js';
import { STANDING } from '../world/structure/structure.js';
import { clamp, smoothstep } from '../util/noise.js';

const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
const MOST = 46;             // trees with limbs off them in the loaded country (each is a model of its own to draw: florapool.js)
const KEEP = 400;            // limbs kept lying
const ICICLES = 420;         // to a building

export class IceStorm {
  constructor(game) { this.game = game; this.down = []; this.soon = []; this.limbT = 4; this.treeT = 20; this.poleT = 30; this.standT = 90; this.tickT = 0; this.said = 0; this.eaves = new Map(); this.eaveT = 0; }
  toJSON() { return { d: this.down, said: this.said }; }
  fromJSON(d) { this.down = d?.d || []; this.said = d?.said || 0; }

  update(dt) {
    const g = this.game, env = g.env, L = env.load, P = g.player.pos;
    this.icicles(dt, L);
    for (const q of this.soon) if ((q.t -= dt) <= 0) { q.done = true; q.fn(); } this.soon = this.soon.filter((q) => !q.done);
    if (L < 0.05) { this.said = 0; return; }
    const gust = clamp(env.gust || 0, 0, 1), on = env.icing ? 1 : 0.25 + gust * 0.9, thaw = env.valleyTemp > 0.5; // (after the rain is done, it is the gusts that find what was left hanging by a thread)
    if (L > 0.35 && (this.limbT -= dt * on) <= 0) { const k = smoothstep(0.35, 1.1, L); this.limbT = (1.6 + Math.random() * 7) / (0.35 + 1.5 * k); this.limb(); }
    if (L > 0.65 && (this.treeT -= dt * on) <= 0) { this.treeT = (14 + Math.random() * 40) / (0.5 + 1.2 * smoothstep(0.65, 1.2, L)); this.tree(); }
    if (L > 0.7 && (this.poleT -= dt * on) <= 0) { this.poleT = 50 + Math.random() * 110; this.pole(); if (Math.random() < 0.5) g.weathering.snowLoad(Math.min(1, L), 'ice'); }
    if (L > 0.9 && env.icing && (this.standT -= dt) <= 0) { this.standT = 120 + Math.random() * 160; g.blowdown.blow(1, 'ice'); }
    // the sound of it: far off all over the range, one and then another; ice ticking on ice in any breath of wind; and in a thaw, glass coming down
    if (L > 0.3 && Math.random() < dt * 0.22 * smoothstep(0.3, 1, L) * on) g.audio?.iceCrack?.(0.25 + Math.random() * 0.3, 60 + Math.random() * 400);
    if (!env.indoor && !g.inCave && Math.random() < dt * (env.icing ? 0.25 : 0.5 + gust * 2.5) * Math.min(1, L) * (g.canopyAt?.(P.x, P.z) ?? 0.6)) g.audio?.iceTick?.(thaw ? 1 : 0.35);
    if (L > 0.5 && !env.icing && env.dayFactor > 0.6 && env.weather.cloud < 0.3) g.learn?.('icestorm');
  }
  // asleep: enough to wake you, once in a storm
  sleepTick() {
    const g = this.game, L = g.env.load; if (L < 0.05) { this.said = 0; this.woke = false; return null; }
    if (L < 0.45 || this.woke || !g.env.icing) return null; this.woke = true;
    return 'You wake to a crack like a rifle, and then another. The woods are breaking up under the ice.';
  }

  // ------------------------------------------------------------------ one limb
  // (pick: from a given tree, tools/icestormtest.mjs)
  limb(pick = null) {
    const g = this.game, P = g.player.pos, F = g.chunks.flora, cuts = g.limbCuts; let n = 0; const has = new Set();
    for (const k of cuts.trees.keys()) { const [cx, cz] = k.split(','); if (g.chunks.chunks.has(g.chunks.key(+cx, +cz))) { n++; has.add(k); } }
    let best = null, bs = 0;
    if (!pick) for (const T of g.tools.things(TREES, 42)) {
      if (!F.wood[T.t]?.length) continue; const old = has.has(cuts.key(T.c, T.t, T.i)); if (!old && n >= MOST) continue;
      const d = Math.hypot(T.x - P.x, T.z - P.z), s = Math.random() * (old ? 0.9 : 1) * (1 - d / 75) * Math.min(1.2, Math.hypot(T.m[T.o], T.m[T.o + 2])); if (s > bs) { bs = s; best = T; }
    }
    const T = pick || best; if (!T) return null;
    const sc = Math.hypot(T.m[T.o], T.m[T.o + 2]), W = F.wood[T.t].filter((w) => w.radii[1] * sc > 0.035 && !cuts.gone(T.c, T.t, T.i, w.names) && w.names.length === 1); if (!W.length) return null;
    const w = W[Math.floor(Math.random() * W.length)]; _m.fromArray(T.m, T.o); { const e = _m.elements; e[3] = e[7] = e[11] = 0; e[15] = 1; }
    const root = w.pts[0].clone().applyMatrix4(_m), mid = w.pts[w.pts.length >> 1].clone().applyMatrix4(_m), size = w.radii[1] * sc, d = Math.hypot(mid.x - P.x, mid.z - P.z);
    g.audio?.iceCrack?.(1, d); if (d < 7 && !g.env.indoor && !g.inCave) this.say(1, 'Something cracks like a rifle, right over your head. Move!', true);
    this.soon.push({ t: 0.9 + Math.random() * 0.5, fn: () => this.drop(T, w, root, mid, size) });
    return { T, w, root };
  }
  drop(T, w, root, mid, size) {
    const g = this.game, P = g.player; if (T.c.state !== 'ready' || T.m[T.o + 15] === 0 || T.c.data.inst[T.t]?.m !== T.m) return; // (gone meanwhile)
    g.limbCuts.cut(T.c, T.t, T.i, w.names[0], root);
    const fall = Math.sqrt(2 * Math.max(0.5, mid.y - groundAt(mid.x, mid.z)) / 9.8), s = clamp(0.7 + size * 7, 0.8, 1.7), yaw = Math.atan2(-(mid.z - root.z), mid.x - root.x);
    this.soon.push({ t: fall, fn: () => {
      let roof = false; g.structures.near(mid.x, mid.z, 0.5, () => { roof = true; });
      if (roof) g.structures.sweep({ a: mid.clone(), b: new THREE.Vector3(mid.x, groundAt(mid.x, mid.z), mid.z), radius: 0.25, energy: 3000 + 90000 * size * size, dir: new THREE.Vector3(0, -1, 0), cause: 'tree' });
      const d = Math.hypot(mid.x - P.pos.x, mid.z - P.pos.z); g.audio?.iceFall?.(clamp(1 - d / 60, 0.1, 1)); if (d < 25) g.shake = Math.max(g.shake || 0, 0.08 * (1 - d / 25));
      if (d < 1.7 && P.pos.y < mid.y && !g.env.indoor && !g.inCave && !g.fly) { P.hurt(14 + Math.min(26, size * 190), 'limb'); g.toast('A limb comes down on you, a hundredweight of wood and ice.'); }
      if (!roof) this.lie([+mid.x.toFixed(1), +mid.z.toFixed(1), +yaw.toFixed(2), +s.toFixed(2)], T.c);
    } });
  }
  // left where it fell, firewood for whoever wants it
  lie(q) {
    const g = this.game; this.down.push(q); if (this.down.length > KEEP) this.down.shift();
    const c = g.chunks.chunks.get(g.chunks.key(Math.floor(q[0] / CHUNK), Math.floor(q[1] / CHUNK))); if (c?.state === 'ready') this.lay(c, [q], true);
  }
  applyChunk(c) { const L = this.down.filter(([x, z]) => Math.floor(x / CHUNK) === c.cx && Math.floor(z / CHUNK) === c.cz); if (L.length) this.lay(c, L); }
  lay(c, L, live = false) {
    const g = this.game, D = c.data; if (!D?.inst) return; const it = D.inst.branchfall || { m: new Float32Array(0), c: new Float32Array(0) }, n0 = it.m.length / 16;
    const m = new Float32Array(it.m.length + L.length * 16), col = new Float32Array(it.c.length + L.length * 3), bk = { m, done: new Set() }; m.set(it.m); col.set(it.c);
    L.forEach(([x, z, yaw, s], k) => {
      const cs = Math.cos(yaw) * s, sn = Math.sin(yaw) * s, y = groundAt(x, z); m.set([cs, 0, -sn, 0, 0, s, 0, 0, sn, 0, cs, 0, x, y, z, 1], (n0 + k) * 16); col.set([0.9, 0.88, 0.85], (n0 + k) * 3); settle(bk, 'branchfall', n0 + k, groundAt);
      if (live) { const o = { x, y: y + 0.1, z, r: 0.9, kind: 'deadwood', id: `${c.cx},${c.cz},branchfall,${n0 + k}` }; g.interactables.insert(o); c.interact?.push(o); } // (on a chunk loading, chunks.js does it)
    });
    D.inst.branchfall = { m, c: col }; if (c.detail) g.chunks.dropDetail(c); g.chunks.dirty(c);
  }

  // ------------------------------------------------------------------ a whole tree
  tree() {
    const g = this.game, P = g.player.pos; let best = null, bs = 0;
    for (const T of g.tools.things(TREES, 75)) {
      const d = Math.hypot(T.x - P.x, T.z - P.z), sc = Math.hypot(T.m[T.o], T.m[T.o + 2]); if (d < 9 || sc < 0.7) continue;
      const s = Math.random() * (d < 50 ? 1 : 0.6) * (trailDist(T.x, T.z) < 14 ? 1.5 : 1) * (/pine|birch/.test(T.t) ? 1.3 : 1); if (s > bs) { bs = s; best = T; }
    }
    if (!best) return null;
    // (its crown was heavy to one side, and as like as not that is the side where there was light: over the trail)
    let dir = null, ds = -1; for (let k = 0; k < 8; k++) { const a = Math.random() * 6.283, x = Math.cos(a), z = Math.sin(a), t = trailDist(best.x + x * 9, best.z + z * 9), s = Math.random() + (t < 3 ? 1.1 : 0); if (s > ds) { ds = s; dir = [x, z]; } }
    g.audio?.iceCrack?.(1, Math.hypot(best.x - P.x, best.z - P.z));
    return g.aftermath.blowDown(best, dir, true);
  }
  pole() {
    const g = this.game, P = g.player.pos, L = (g.poles?.list || []).filter((p) => { const d = Math.hypot(p.x - P.x, p.z - P.z); return !p.down && d > 8 && d < 400; }); if (!L.length) return;
    const p = L[Math.floor(Math.random() * L.length)], a = Math.random() * 6.283; g.poles.snap(p, Math.cos(a), Math.sin(a), 'ice');
  }

  // ------------------------------------------------------------------ icicles, along the eaves of the buildings near you
  // where each building's water runs off: the low edge of every course of its roof that has none below it
  edges(S) {
    S.prepare(); const R = [], out = [];
    for (const m of S.members) {
      if (m.state !== STANDING || m.kind !== 'roofing') continue;
      const c = obbCorners(m.obb, []).sort((a, b) => a.y - b.y).slice(0, 4), lo = c[0]; if (!lo) continue;
      let far = c[1], fd = 0; for (const q of c.slice(1)) { const d = Math.hypot(q.x - lo.x, q.z - lo.z); if (d > fd && q.y < lo.y + 0.25) { fd = d; far = q; } }
      R.push({ a: lo, b: far, l: fd, y: (lo.y + far.y) / 2, x: (lo.x + far.x) / 2, z: (lo.z + far.z) / 2 });
    }
    for (const r of R) { if (R.some((q) => q !== r && q.y < r.y - 0.04 && q.y > r.y - 0.9 && Math.hypot(q.x - r.x, q.z - r.z) < 0.75)) continue; out.push(r); }
    return out;
  }
  icicles(dt, L) {
    if ((this.eaveT -= dt) > 0) return; this.eaveT = 0.5;
    const g = this.game, P = g.player.pos;
    if (L < 0.12) { for (const E of this.eaves.values()) { g.scene.remove(E.mesh); E.mesh.dispose(); } this.eaves.clear(); return; }
    for (const [S, E] of this.eaves) if (Math.hypot(S.center.x - P.x, S.center.z - P.z) > 95 || Math.abs(E.L - L) > 0.12 || S.dirty) { g.scene.remove(E.mesh); E.mesh.dispose(); this.eaves.delete(S); }
    let one = null; g.structures.near(P.x, P.z, 70, (S) => { if (!one && !this.eaves.has(S) && !S.floating) one = S; }); if (!one) return; // (one building at a time: each is a good few boards to go through)
    if (!this.geo) { this.geo = new THREE.ConeGeometry(0.5, 1, 5, 1, true); this.geo.rotateX(Math.PI); this.geo.translate(0, -0.5, 0); this.mat = new THREE.MeshLambertMaterial({ color: 0xbfd2dc, emissive: 0x1c262b }); }
    const pts = [], E = this.edges(one), all = E.reduce((a, r) => a + r.l, 0), step = Math.max(0.13, all / ICICLES); let n = 0;
    for (const r of E) for (let u = 0; u < Math.max(r.l, 0.05); u += step) { const h = Math.abs(Math.sin((n++ + one.center.x) * 78.233) * 43758.5453) % 1; if (h < 0.25 || pts.length >= ICICLES) continue; const t = r.l ? clamp((u + h * 0.05) / r.l, 0, 1) : 0; pts.push([r.a.clone().lerp(r.b, t), 0.07 + 0.6 * h * h * h * Math.min(1.2, L) + 0.1 * L]); }
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, Math.max(1, pts.length)); mesh.count = pts.length; mesh.frustumCulled = false;
    pts.forEach(([p, l], i) => { one.toWorld(p, _p); mesh.setMatrixAt(i, _m.compose(_p, _q, _s.set(0.018 + l * 0.05, l, 0.018 + l * 0.05))); });
    mesh.instanceMatrix.needsUpdate = true; g.scene.add(mesh); this.eaves.set(one, { mesh, L });
  }
  say(n, msg, big = false) { if (this.said & n) return; this.said |= n; this.game.toast(msg, big); }
}
