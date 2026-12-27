import * as THREE from 'three';
import { MATS, G, DEPTH } from '../render/materials.js';
import { MASK_LAYER, MASKED } from '../render/post.js';
import { TREES, UNDER, ROCKS, GROUND, PICKUPS, MAT_OF, SEASONAL } from './floraDefs.js';

// Everything that grows or lies on the ground, drawn from one pool: a mesh for each kind of thing at each level of
// detail, for the whole country round you, holding just the ones that can be seen from where you stand.
//
// The chunks keep what stands on them (chunkWorker.js: c.data.inst, a matrix and a colour each). Whenever the eye has
// moved a step or turned a few degrees the pool goes through them: what is outside the view (with a margin, so the
// lists hold till the next time) or past the distance at which its kind is let go is left out, and each tree goes to
// the model its own distance asks for:
//   near    every limb and spray             to about 48 m
//   light   a fifth of the triangles         to about 120 m
//   card    a picture of the tree on a quad  beyond (render/impostors.js), every kind of tree in one draw
// The shrubs that fill the understory, and the trees long fallen, have the first two, meeting at half that distance.
// Where two models meet both are drawn for a few metres of distance, one through a stipple and the other through its
// complement (materials.js vBand): no tree is ever switched, whichever way you walk, and nothing keeps time for it.
// The nearest chunks are written first, so what hides is drawn before what it hides.
//
// Shadows are cast by meshes of their own, drawn into the shadow map alone: the light model of each tree, only as
// far out as the map reaches, all the way round you (what stands behind you throws its shadow in front).

const ROCK_OUT = { outcrop: 245, windthrow: 200, rock: 150, mrock: 150, slabrock: 150, roundrock: 150, tornlog: 160, oldstump: 110, fencepost: 130, fencewire: 130 };
const STEP = 1.5, TURN = Math.cos(3 * Math.PI / 180), SLACK = Math.sin(4.5 * Math.PI / 180);
const _pv = new THREE.Matrix4(), _fr = new THREE.Frustum(), _dir = new THREE.Vector3(), _eye = new THREE.Vector3();

export class FloraPool {
  constructor(scene, flora, impostors, shadowMap) {
    this.scene = scene; this.flora = flora; this.imp = impostors;
    this.lists = new Map(); // what is drawn: key -> a list
    this.casts = new Map(); // what throws a shadow
    this.lod = { near: 48, mid: 120 };
    this.moved = true; this.at = new THREE.Vector3(1e9, 0, 0); this.look = new THREE.Vector3(); this.pv = 0; this.shown = true;
    this.aside = new Map(); // (an instance array -> the offsets in it drawn by something else just now: a tree being cut, treecut.js)
    this.trimmed = new WeakMap(); // (an instance array -> the offsets in it of trees with limbs lopped off, each { key, geo(bare) }: limbcut.js)
    this.without = null; // (tools: kinds to leave out, a pattern)
    this.kinds = [
      ...TREES.map((t) => ({ t, k: 0 })), ...UNDER.map((t) => ({ t, k: 1 })), ...ROCKS.map((t) => ({ t, k: 2 })),
      ...GROUND.map((t) => ({ t, k: 3 })), ...PICKUPS.map((t) => ({ t, k: 4 })),
    ];
    this.stats = { n: 0, ms: 0, builds: 0 };
    // (three draws the shadow map from inside render(), when it has already sorted out what the eye sees: the
    // casters are there for just that long)
    const draw = shadowMap.render; this.shadowMap = shadowMap;
    shadowMap.render = (...a) => { this.showCasts(true); draw.apply(shadowMap, a); this.showCasts(false); };
  }
  showCasts(on) { for (const L of this.casts.values()) if (L.mesh) L.mesh.visible = on && this.shown && L.n > 0; }
  get meshes() { const out = []; for (const L of this.lists.values()) if (L.mesh) out.push(L.mesh); return out; }
  // something stands, or no longer stands, that didn't
  touch() { this.moved = true; }

  list(map, key, geo, mat, t, cast) {
    let L = map.get(key);
    if (!L) map.set(key, (L = { key, geo, mat, t, cast, n: 0, cap: 0, m: null, c: null, mesh: null }));
    else if (L.geo !== geo) { L.geo = geo; if (L.mesh) L.mesh.geometry = geo; } // (the season's model)
    return L;
  }
  // room for n more: the arrays double, on a new mesh (a buffer's size is fixed once it is on the GPU)
  room(L, need) {
    let cap = Math.max(32, L.cap); while (cap < need) cap *= 2;
    const m = new Float32Array(cap * 16), c = new Float32Array(cap * 3);
    if (L.m) { m.set(L.m); c.set(L.c); }
    if (L.mesh) this.lose(L.mesh);
    const M = new THREE.InstancedMesh(L.geo, L.mat, 0);
    M.instanceMatrix = new THREE.InstancedBufferAttribute(m, 16).setUsage(THREE.DynamicDrawUsage);
    if (!L.cast) M.instanceColor = new THREE.InstancedBufferAttribute(c, 3).setUsage(THREE.DynamicDrawUsage);
    M.frustumCulled = false; M.matrixAutoUpdate = false; M.visible = false; M.userData.type = L.t; M.userData.pool = true;
    M.renderOrder = L.key === 'cards' ? 2 : L.key.endsWith(':1') ? 1 : 0; // (what is near first: the graphics card skips what it hides)
    if (L.cast) { M.castShadow = true; M.customDepthMaterial = DEPTH[L.mat.userData.depth]; }
    else { M.receiveShadow = true; if (MAT_OF[L.t] === 'pickup') { M.layers.enable(MASK_LAYER); if (L.mat.userData.mask) MASKED.set(M, { mat: L.mat.userData.mask }); } } // (things to pick up: outlined firmly by the ink - post.js)
    this.scene.add(M);
    L.mesh = M; L.m = m; L.c = c; L.cap = cap;
  }
  // a lopped tree's own lists
  forget(key) { for (const map of [this.lists, this.casts]) { const L = map.get('trim:' + key); if (L) { if (L.mesh) this.lose(L.mesh); map.delete('trim:' + key); } } this.moved = true; }
  lose(M) { this.scene.remove(M); MASKED.delete(M); M.dispose(); }
  put(L, m, o, c, q, mode, rand) {
    if (L.n >= L.cap) this.room(L, L.n + 1);
    const D = L.m, d = L.n * 16;
    for (let i = 0; i < 16; i++) D[d + i] = m[o + i];
    D[d + 11] = mode; if (rand !== undefined) D[d + 7] = rand;
    if (!L.cast) { const C = L.c, e = L.n * 3; C[e] = c[q]; C[e + 1] = c[q + 1]; C[e + 2] = c[q + 2]; }
    L.n++;
  }
  send(map) {
    for (const L of map.values()) {
      if (!L.mesh) continue;
      const M = L.mesh, I = M.instanceMatrix, K = M.instanceColor;
      M.count = L.n; if (!L.cast) M.visible = this.shown && L.n > 0;
      if (!L.n) continue;
      I.clearUpdateRanges(); I.addUpdateRange(0, L.n * 16); I.needsUpdate = true;
      if (K) { K.clearUpdateRanges(); K.addUpdateRange(0, L.n * 3); K.needsUpdate = true; }
    }
  }

  // before a frame is drawn, with the camera where it will be drawn from
  update(camera, chunks, season) {
    camera.getWorldPosition(_eye); camera.getWorldDirection(_dir);
    // (through a glass the woods come closer: the models with them)
    const zoom = Math.min(4, Math.max(1, 0.7536 / Math.tan(camera.fov * Math.PI / 360)));
    const D1 = this.lod.near * zoom, D2 = this.lod.mid * zoom;
    G.uLod.value.set(D1, 8, D2, 18); G.uImpBare.value = season === 'winter' ? 1 : 0;
    const step = _eye.distanceTo(this.at), still = step < STEP && !this.moved && zoom === this.zoom && season === this.season;
    if (still && _dir.dot(this.look) > TURN) return;
    const t0 = performance.now();
    const all = !still; // (only turned: what throws shadows is the same all round)
    this.at.copy(still ? this.at : _eye); this.look.copy(_dir); this.moved = false; this.zoom = zoom; this.season = season;
    const F = this.flora, winter = season === 'winter', ex = _eye.x, ey = _eye.y, ez = _eye.z;
    _pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _fr.setFromProjectionMatrix(_pv);
    const P = _fr.planes, seen = (x, y, z, r) => { // (left, right, bottom, top, and behind; the far plane is past everything)
      for (let i = 0; i < 6; i++) { if (i === 4) continue; const p = P[i], n = p.normal; if (n.x * x + n.y * y + n.z * z + p.constant < -r) return false; }
      return true;
    };
    for (const L of this.lists.values()) L.n = 0;
    if (all) for (const L of this.casts.values()) L.n = 0;
    const live = [];
    for (const c of chunks.values()) {
      if (!c.tier || !c.data) continue;
      const S = c.sphere, d = Math.hypot(S.center.x - ex, S.center.z - ez);
      live.push(c); c._d = d; c._seen = seen(S.center.x, S.center.y, S.center.z, S.radius + d * SLACK + STEP);
    }
    live.sort((a, b) => a._d - b._d);
    const reach = G.uShadowK.value.x, cast = all && this.shadowMap?.enabled, pop = G.uPopDist.value;
    const n1 = D1 + 4 + STEP, m0 = D1 - 4 - STEP, m1 = D2 + 9 + STEP, f0 = D2 - 9 - STEP;
    const s0 = D1 / 2 - 2.5 - STEP, s1 = D1 / 2 + 2.5 + STEP; // (where a shrub's two models meet)
    let total = 0;
    for (const { t, k } of this.kinds) {
      if (this.without?.test(t)) continue;
      if (k >= 3 && SEASONAL[t] && !SEASONAL[t].includes(season)) continue; // (forage keeps the calendar)
      const bare = winter && F.bare0[t], geo = bare ? F.bare0[t] : F.near[t], mat = k === 4 ? MATS.pickup : MATS[MAT_OF[t]] || MATS.static;
      if (!geo) continue;
      if (!geo.boundingSphere) geo.computeBoundingSphere();
      const gs = geo.boundingSphere, gy = gs.center.y, gr = gs.radius + Math.hypot(gs.center.x, gs.center.z) + 1;
      const two = (k === 1 || k === 2) && !bare && F.lod1[t]; // (a shrub, or a fallen tree, with a light model of its own)
      const lightG = k === 0 ? (bare ? F.bare1[t] : F.lod1[t]) || geo : two || geo;
      const NL = this.list(this.lists, t, geo, mat, t, false), ML = k === 0 || two ? this.list(this.lists, t + ':1', lightG, mat, t, false) : null;
      const CL = cast && k < 3 && mat.userData.depth ? this.list(this.casts, t, lightG, mat, t, true) : null;
      const FL = k === 0 ? this.list(this.lists, 'cards', this.imp.geo, this.imp.mat, 'cards', false) : null, tile = k === 0 ? this.imp.index[t] : 0;
      // how far its kind is drawn at all, and how far out one could still shade what the map covers
      const far = k === 0 ? 1e9 : k === 1 ? pop * 2.6 * 1.25 : k === 2 ? (ROCK_OUT[t] || 150) : pop * 1.25, cr = reach + (k === 0 ? 24 : 4);
      const mode = k === 1 ? 2 : k === 2 ? ((ROCK_OUT[t] || 150) + 1000) : 1;
      for (const c of live) {
        if (!c._seen && !(CL && c._d < cr + 60)) continue;
        if (c._d - 57 > far + STEP) break; // (nearest first: none further on either)
        if (k >= 3 && !c.detail) continue;
        const it = k === 4 ? c.picks?.[t] : c.data.inst[t]; if (!it) continue;
        const m = it.m, col = it.c, aside = k === 0 && this.aside.size ? this.aside.get(m) : null, trim = k === 0 ? this.trimmed.get(m) : null;
        for (let o = 0, q = 0; o < m.length; o += 16, q += 3) {
          if (m[o + 15] === 0 || aside?.has(o)) continue; // (gone: picked, blown down, burnt)
          const dx = m[o + 12] - ex, dy = m[o + 13] - ey, dz = m[o + 14] - ez, d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const cut = trim?.get(o); // (a tree with limbs off it is one of a kind: its own model, at any distance)
          if (cut) {
            const g = cut.geo(!!bare), key = 'trim:' + cut.key;
            if (CL && d < cr) this.put(this.list(this.casts, key, g, mat, t, true), m, o, col, q, 0);
            if (c._seen) { this.put(this.list(this.lists, key, g, mat, t, false), m, o, col, q, 0); total++; }
            continue;
          }
          if (CL && d < cr) this.put(CL, m, o, col, q, k === 1 ? 2 : 0);
          if (d > far + STEP || !c._seen) continue;
          if (k !== 0 && k !== 2 && d > (k === 1 ? pop * 2.6 : pop) * (0.75 + m[o + 7] * 0.5) + STEP) continue;
          const s = Math.max(Math.abs(m[o + 5]), Math.hypot(m[o], m[o + 2]));
          if (!seen(m[o + 12] + m[o + 4] * gy, m[o + 13] + gy * m[o + 5], m[o + 14] + m[o + 6] * gy, gr * s + d * SLACK + STEP)) continue;
          total++;
          if (two) { if (d < s1) this.put(NL, m, o, col, q, k === 2 ? mode + 1000 : 2.1); if (d > s0) this.put(ML, m, o, col, q, k === 2 ? mode + 2000 : 2.2); continue; }
          if (k !== 0) { this.put(NL, m, o, col, q, mode); continue; }
          if (d < n1) this.put(NL, m, o, col, q, 0.1);
          if (d > m0 && d < m1) this.put(ML, m, o, col, q, 0.2);
          if (d > f0) this.put(FL, m, o, col, q, 0.3, tile + m[o + 7] * 0.999);
        }
      }
    }
    this.send(this.lists); if (all) this.send(this.casts);
    const S = this.stats; S.n = total; S.ms = performance.now() - t0; S.builds++;
  }
  setVisible(v) { this.shown = v; for (const L of this.lists.values()) if (L.mesh) L.mesh.visible = v && L.n > 0; }
  clear() { for (const map of [this.lists, this.casts]) { for (const L of map.values()) if (L.mesh) this.lose(L.mesh); map.clear(); } this.moved = true; }
}
