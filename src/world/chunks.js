import * as THREE from 'three';
import { CHUNK, SEG, GRID, CELL, HALF, groundAt } from './worldgen.js';
import { CAP_CELL } from '../util/spatial.js';
import { TOPPED } from './rocktops.js';
import { MATS, G, DEPTH } from '../render/materials.js';
import { hash2i } from '../util/noise.js';
import { MASK_LAYER } from '../render/post.js';
import { TREES, FAR_OF, UNDER, GROUND, ROCKS, PICKUPS, RESIN, MAT_OF, SEASONAL, BIRCH } from './floraDefs.js';
import { FORAGE } from './floraDefs.js';
// forage you reach up for rather than stoop to (how far above its root the hand goes); 0 for the rest
const TALL_PICK = Object.fromEntries(FORAGE.map((t) => [t, t === 'blackberry' || t === 'poke' ? 0.8 : t === 'cattail' ? 0.5 : 0]));

// big conifers have the ladder of branches you can climb to look out
const CLIMB = new Set(['whitepine', 'whitepine_o', 'hemlock', 'hemlock_o', 'spruce', 'spruce_o', 'pitchpine_o']);
export const PICKUP_TYPES = Object.fromEntries(PICKUPS.map((p) => [p, 'pickup']));

// LOD tiers by distance to chunk centre (with hysteresis)
// full-detail trees (and shrubs) only in the chunks around you; past ~110 m shrubs have popped out anyway
const NEAR_IN = 100, NEAR_OUT = 118, MID_IN = 245, MID_OUT = 265;
const FAR_GROUPS = ['farCon', 'farSpire', 'farPine', 'farBroad', 'farTall', 'farSnag', 'farBare'];

// The sphere round what an instanced mesh's instances really cover, so it is culled (from the eye and from the
// sun's shadow map) by where its plants stand and not by the whole block's span. Only the affine part of each
// matrix counts: the bottom row carries the instance's stamps (materials.js iSpawn, iRand, iMode), and a
// hidden instance (all zero) none. Padded for the sway. Instances are only ever hidden or recoloured in place,
// never moved out, so the sphere made with the mesh holds.
export function fitSphere(geo, m, pad = 1.5, out = new THREE.Sphere()) {
  if (!geo.boundingSphere) geo.computeBoundingSphere();
  const gs = geo.boundingSphere, gx = gs.center.x, gy = gs.center.y, gz = gs.center.z, gr = gs.radius;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, n = 0;
  const C = _fit.length >= m.length / 4 ? _fit : (_fit = new Float32Array(m.length / 4));
  for (let o = 0; o < m.length; o += 16) {
    if (m[o + 15] === 0) continue;
    const cx = m[o] * gx + m[o + 4] * gy + m[o + 8] * gz + m[o + 12], cy = m[o + 1] * gx + m[o + 5] * gy + m[o + 9] * gz + m[o + 13], cz = m[o + 2] * gx + m[o + 6] * gy + m[o + 10] * gz + m[o + 14];
    const sx = m[o] * m[o] + m[o + 1] * m[o + 1] + m[o + 2] * m[o + 2], sy = m[o + 4] * m[o + 4] + m[o + 5] * m[o + 5] + m[o + 6] * m[o + 6], sz = m[o + 8] * m[o + 8] + m[o + 9] * m[o + 9] + m[o + 10] * m[o + 10];
    const r = gr * Math.sqrt(Math.max(sx, sy, sz));
    C[n * 4] = cx; C[n * 4 + 1] = cy; C[n * 4 + 2] = cz; C[n * 4 + 3] = r; n++;
    if (cx - r < x0) x0 = cx - r; if (cx + r > x1) x1 = cx + r;
    if (cy - r < y0) y0 = cy - r; if (cy + r > y1) y1 = cy + r;
    if (cz - r < z0) z0 = cz - r; if (cz + r > z1) z1 = cz + r;
  }
  if (!n) { out.center.set(0, -1e5, 0); out.radius = 0; return out; } // (nothing left to draw)
  const mx = (x0 + x1) / 2, my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
  let R = 0;
  for (let i = 0; i < n; i++) { const d = Math.hypot(C[i * 4] - mx, C[i * 4 + 1] - my, C[i * 4 + 2] - mz) + C[i * 4 + 3]; if (d > R) R = d; }
  out.center.set(mx, my, mz); out.radius = R + pad;
  return out;
}
let _fit = new Float32Array(4096);

export class ChunkManager {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.flora = game.flora;
    this.chunks = new Map();
    this.pending = 0;
    this.radius = 3;
    this.lod = { nearIn: NEAR_IN, nearOut: NEAR_OUT, midIn: MID_IN, midOut: MID_OUT };
    this.detailRadius = 115;
    this.enabled = true;
    this.workers = [];
    this.nextWorker = 0;
    const n = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./chunkWorker.js', import.meta.url), { type: 'module' });
      w.addEventListener('error', (e) => console.error('worker failed:', e.message || e.type, e.filename || '', e.lineno || '')); // (a module worker that fails to load says nothing otherwise)
      w.onmessage = (e) => this.onMessage(e.data);
      this.workers.push(w);
    }
    // the models whose tops are ground (rocks, stumps, fallen trunks): the workers rasterise each instance (rocktops.js)
    const geo = {};
    for (const t of TOPPED) { const g = this.flora.near[t]; if (g) geo[t] = { p: new Float32Array(g.attributes.position.array), i: g.index ? new Uint32Array(g.index.array) : null }; }
    for (const w of this.workers) w.postMessage({ type: 'geo', geo });
    this.mapCallbacks = [];
    const N = SEG + 1;
    const idx = [];
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    this.arrivals = [];
    this.ready = false;
    // trees, shrubs and rocks are drawn per 2×2-chunk block and tier, not per chunk:
    // a third of the draw calls, and blocks are still small enough to frustum-cull
    this.blocks = new Map();
    this.fading = []; // block meshes being inked out after a rebuild
  }

  init(world) {
    for (const w of this.workers) w.postMessage({ type: 'init', world });
    this.ready = true;
  }
  // building footprints, once the buildings are laid out (before any chunk is asked for)
  footprints(list, ages) { for (const w of this.workers) w.postMessage({ type: 'foot', list, ages }); }
  // the landslides that have gone while you were here (game/slides.js): every worker builds with them
  slides(list) { for (const w of this.workers) w.postMessage({ type: 'slides', list }); }
  cracks(list) { for (const w of this.workers) w.postMessage({ type: 'cracks', list }); }
  // chunks asked for before the workers heard of a new slide will come back without it: ask again for those
  // in its way (x0, z0, x1, z1)
  stale(b) { for (const c of this.chunks.values()) if (c.state === 'pending' && !((c.cx + 1) * CHUNK < b.x0 || c.cx * CHUNK > b.x1 || (c.cz + 1) * CHUNK < b.z0 || c.cz * CHUNK > b.z1)) c.stale = true; }
  // Build a loaded chunk again (a slide has gone through it) while the old one stays drawn; swapped in when it
  // comes back, or, held, when swap() is called (a slide going now moves the old ground to the new itself).
  // Everything outside the slide is laid out exactly as before (chunkWorker), so the swap shows nothing there.
  refresh(c, hold = false) {
    if (c.state !== 'ready') return; // (one still coming will come with the slide in it)
    c.refresh = (c.refresh || 0) + 1; c.hold = c.hold || hold; c.next = null;
    this.ask(c.cx, c.cz, true);
  }

  reset() {
    for (const [k, c] of [...this.chunks]) this.unload(k, c);
    for (const b of this.blocks.values()) { for (const m of b.meshes) { this.scene.remove(m); m.dispose(); } }
    for (const f of this.fading) for (const m of f.meshes) { this.scene.remove(m); m.dispose(); }
    this.fading = [];
    this.blocks.clear();
    this.pending = 0; this.arrivals = [];
    this.gen = (this.gen || 0) + 1; // (a build asked for before this comes back to nothing)
  }
  // a chunk's build, from a worker; a chunk built again always goes to the same worker, so the last answer is
  // the newest build (it has every 'slides' message sent before it)
  ask(cx, cz, again = false) {
    const w = again ? this.workers[(((cx * 73856093) ^ (cz * 19349663)) >>> 0) % this.workers.length] : this.workers[this.nextWorker++ % this.workers.length];
    w.postMessage({ type: 'chunk', cx, cz, gen: this.gen || 0 });
    this.pending++;
  }

  // one instance of every plant/rock/pickup geometry with the material it is drawn with,
  // so shaders compile and buffers upload during loading instead of as you walk
  warmGroup(at) {
    const F = this.flora, g = new THREE.Group();
    const one = (geo, mat) => {
      const m = new THREE.InstancedMesh(geo, mat, 1);
      m.instanceMatrix.array.set(new THREE.Matrix4().makeTranslation(at.x, at.y - 30, at.z).elements);
      m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
      m.frustumCulled = false;
      if (DEPTH[mat.userData.depth]) { m.castShadow = true; m.customDepthMaterial = DEPTH[mat.userData.depth]; } // (and drawn into the shadow map as the blocks are: buildBlock)
      g.add(m);
    };
    for (const set of [F.near, F.lod1, F.bare0, F.bare1]) for (const t in set) one(set[t], PICKUP_TYPES[t] ? MATS.pickup : MATS[MAT_OF[t]] || MATS.static);
    for (const t in F.far) one(F.far[t], MATS.tree);
    return g;
  }

  requestMap(res, cb) { this.mapCallbacks.push(cb); this.workers[0].postMessage({ type: 'map', res }); }
  key(cx, cz) { return cx + ',' + cz; }

  update(px, pz) {
    // drop the old meshes of rebuilt blocks once they're inked out
    if (this.fading.length) { const now = G.uTime.value; this.fading = this.fading.filter((f) => { if (now < f.until) return true; for (const m of f.meshes) { this.scene.remove(m); m.dispose(); } return false; }); }
    if (!this.enabled || !this.ready) return;
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    const R = this.radius;
    const want = [];
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) {
      const cx = pcx + i, cz = pcz + j;
      const d = Math.hypot((cx + 0.5) * CHUNK - px, (cz + 0.5) * CHUNK - pz);
      if (d > (R + 0.6) * CHUNK) continue;
      const k = this.key(cx, cz);
      if (!this.chunks.has(k)) want.push({ cx, cz, d, k });
    }
    want.sort((a, b) => a.d - b.d);
    for (const w of want) {
      if (this.pending >= this.workers.length * 2) break;
      this.chunks.set(w.k, { cx: w.cx, cz: w.cz, state: 'pending', tier: null, trees: [], detail: null, colliders: [], interact: [] });
      this.ask(w.cx, w.cz);
    }
    for (let n = 0; n < 2 && this.arrivals.length; n++) this.finalize(this.arrivals.shift());

    let tierBudget = 8;
    for (const [k, c] of this.chunks) {
      const d = Math.hypot((c.cx + 0.5) * CHUNK - px, (c.cz + 0.5) * CHUNK - pz);
      if (d > (R + 1.4) * CHUNK) { this.unload(k, c); continue; }
      if (c.state !== 'ready') continue;
      const wasNear = c.tier === 'near', wasMid = c.tier === 'mid' || wasNear;
      const L = this.lod, tier = d < (wasNear ? L.nearOut : L.nearIn) ? 'near' : d < (wasMid ? L.midOut : L.midIn) ? 'mid' : 'far';
      if (tier !== c.tier && tierBudget > 0) { tierBudget--; this.setTier(c, tier); }
      if (d < this.detailRadius && !c.detail) this.buildDetail(c);
      else if (d > this.detailRadius + 40 && c.detail) this.dropDetail(c);
    }
    let rb = 2;
    for (const b of this.blocks.values()) if (b.dirty && rb-- > 0) this.buildBlock(b);
  }

  blockOf(c) {
    const bx = Math.floor(c.cx / 2), bz = Math.floor(c.cz / 2), k = bx + ',' + bz;
    let b = this.blocks.get(k);
    if (!b) this.blocks.set(k, (b = { k, bx, bz, chunks: new Set(), meshes: [], dirty: false }));
    return b;
  }
  dirty(c) { const b = this.blockOf(c); b.chunks.add(c); b.dirty = true; }

  buildBlock(b) {
    b.dirty = false;
    // the old meshes are inked out while the new ones ink in (materials.js vPop), then dropped
    const now = G.uTime.value;
    if (b.meshes.length) {
      for (const m of b.meshes) {
        const a = m.instanceMatrix.array;
        for (let o = 0; o < a.length; o += 16) if (a[o + 11] < 0.5) { a[o + 11] = 3; a[o + 3] = now; } // (trees and rocks: the ones that swap models)
        m.instanceMatrix.needsUpdate = true;
      }
      this.fading.push({ meshes: b.meshes, until: now + 1.15 });
    }
    b.meshes = [];
    b.fadeIn = now;
    for (const c of b.chunks) if (this.chunks.get(this.key(c.cx, c.cz)) !== c) b.chunks.delete(c);
    const live = [...b.chunks].filter((c) => c.tier);
    if (!live.length) { if (!b.chunks.size) this.blocks.delete(b.k); return; }
    const F = this.flora, winter = this.game.season === 'winter';
    const concat = (list, t) => {
      let n = 0; for (const c of list) { const it = c.data.inst[t]; if (it) n += it.m.length; }
      if (!n) return null;
      const m = new Float32Array(n), col = new Float32Array(n / 16 * 3);
      let o = 0;
      for (const c of list) { const it = c.data.inst[t]; if (!it) continue; m.set(it.m, o); col.set(it.c, o / 16 * 3); o += it.m.length; }
      return { m, c: col };
    };
    const add = (geo, mat, arr, t) => {
      // (trees and rocks ink in over the old ones; a chunk's first showing keeps its own staggered stamps)
      for (let o = 0; o < arr.m.length; o += 16) if (arr.m[o + 11] < 0.5 && arr.m[o + 3] < now - 1.2) arr.m[o + 3] = now;
      const mesh = new THREE.InstancedMesh(geo, mat, arr.m.length / 16);
      mesh.instanceMatrix = new THREE.InstancedBufferAttribute(arr.m, 16);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(arr.c, 3);
      mesh.boundingSphere = fitSphere(geo, arr.m);
      mesh.matrixAutoUpdate = false;
      mesh.userData.type = t;
      // trees, shrubs and rocks cast their shadows (light.js); everything takes them
      mesh.receiveShadow = true;
      if (DEPTH[mat.userData.depth]) { mesh.castShadow = true; mesh.customDepthMaterial = DEPTH[mat.userData.depth]; }
      this.scene.add(mesh);
      b.meshes.push(mesh);
    };
    for (const tier of ['near', 'mid']) {
      const list = live.filter((c) => c.tier === tier);
      if (!list.length) continue;
      for (const t of TREES) {
        const a = concat(list, t); if (!a) continue;
        const geo = winter && F.bare0[t] ? (tier === 'near' ? F.bare0[t] : F.bare1[t]) : (tier === 'near' ? F.near[t] : F.lod1[t]);
        add(geo, MATS[MAT_OF[t]], a, t);
      }
      for (const t of ROCKS) { const a = concat(list, t); if (a) add(F.near[t], MATS[MAT_OF[t]], a, t); }
      if (tier === 'near') for (const t of UNDER) {
        const a = concat(list, t); if (!a) continue;
        add(winter && F.bare0[t] ? F.bare0[t] : F.near[t], MATS[MAT_OF[t]], a, t);
      }
    }
    // far: species collapse into a few cheap proxies, scaled to each species' real size
    const far = live.filter((c) => c.tier === 'far');
    if (far.length) {
      const groups = {};
      for (const c of far) for (const t of TREES) {
        const it = c.data.inst[t]; let fg = FAR_OF[t];
        if (winter && (fg === 'farBroad' || fg === 'farTall')) fg = 'farBare';
        if (!it || !fg) continue;
        (groups[fg] ||= []).push([t, it]);
      }
      for (const fg of FAR_GROUPS) {
        const list = groups[fg]; if (!list) continue;
        let n = 0; for (const [, it] of list) n += it.m.length / 16;
        const m = new Float32Array(n * 16), col = new Float32Array(n * 3);
        let k = 0;
        for (const [t, it] of list) {
          const dm = F.dims[t];
          for (let i = 0; i < it.m.length / 16; i++, k++) {
            const s = i * 16, o = k * 16;
            for (let q = 0; q < 16; q++) m[o + q] = it.m[s + q];
            m[o] *= dm.r; m[o + 1] *= dm.r; m[o + 2] *= dm.r;
            m[o + 4] *= dm.h; m[o + 5] *= dm.h; m[o + 6] *= dm.h;
            m[o + 8] *= dm.r; m[o + 9] *= dm.r; m[o + 10] *= dm.r;
            col[k * 3] = it.c[i * 3]; col[k * 3 + 1] = it.c[i * 3 + 1]; col[k * 3 + 2] = it.c[i * 3 + 2];
          }
        }
        add(F.far[fg], MATS.tree, { m, c: col }, fg);
      }
    }
  }

  onMessage(d) {
    if (d.type === 'map') { const cbs = this.mapCallbacks; this.mapCallbacks = []; cbs.forEach((cb) => cb(d)); return; }
    if ((d.gen ?? 0) !== (this.gen || 0)) return; // (asked for before a reset)
    this.pending--;
    const c = this.chunks.get(this.key(d.cx, d.cz));
    // (built again while one was already being built: only the last, the newest, is kept)
    if (c && c.refresh && c.state === 'ready') { if (--c.refresh > 0) return; c.refresh = 0; c.next = d; if (!c.hold) this.arrivals.push(c); return; }
    if (!c || c.state !== 'pending') return;
    if (c.stale) { c.stale = false; this.ask(d.cx, d.cz); return; }
    c.data = d;
    this.arrivals.push(c);
  }

  // the rebuilt chunk in place of the old: its ground, what stands in the way, its plants (the trees and rocks
  // ink over the old ones, which are the same everywhere but where the slide went)
  swap(c) {
    const d = c.next; c.hold = false;
    if (!d || this.chunks.get(this.key(c.cx, c.cz)) !== c) return false;
    c.next = null;
    const k = this.key(c.cx, c.cz);
    for (const [key, L] of [...(this.game.aftermath?.live || [])]) if (L.ck === k) this.game.aftermath.drop(key);
    if (c.terrain) { this.scene.remove(c.terrain); c.terrain.geometry.dispose(); c.terrain = null; }
    for (const o of c.colliders) this.game.colliders.remove(o);
    c.colliders = [];
    for (const o of c.caps || []) this.game.rockTops.remove(o);
    c.caps = [];
    const detail = !!c.detail; if (detail) this.dropDetail(c);
    c.data = d; c.charred = null; c.greened = null; c.floodsDone = null;
    this.finalize(c, true);
    if (c.tier) {
      for (const t of [...TREES, ...ROCKS]) { const it = d.inst[t]; if (it) this.pack(it.m, c, t, 0, false); }
      for (const t of UNDER) { const it = d.inst[t]; if (it) this.pack(it.m, c, t, 2, false); }
      c.firstShow = false; this.dirty(c);
    }
    if (detail) this.buildDetail(c);
    return true;
  }

  finalize(c, again = false) {
    if (!this.chunks.has(this.key(c.cx, c.cz))) return;
    if (!again && c.next) { this.swap(c); return; }
    if (!again && c.stale) { c.stale = false; c.data = null; this.ask(c.cx, c.cz); return; } // (its build came back before the slide was heard of)
    const d = c.data;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(d.terr.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(d.terr.nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(d.terr.col, 3));
    g.setAttribute('aTrail', new THREE.BufferAttribute(d.terr.trl, 1));
    if (d.terr.hole) {
      const N = SEG + 1, idx = [];
      for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
        if (d.terr.hole[j * SEG + i]) continue;
        const a = j * N + i, b = a + 1, c = a + N, e = c + 1;
        idx.push(a, c, b, b, c, e);
      }
      g.setIndex(idx);
    } else g.setIndex(this.index);
    g.computeBoundingSphere();
    const tm = new THREE.Mesh(g, MATS.terrain);
    tm.matrixAutoUpdate = false; tm.receiveShadow = true;
    this.scene.add(tm);
    c.terrain = tm;
    const center = new THREE.Vector3((c.cx + 0.5) * CHUNK, g.boundingSphere.center.y, (c.cz + 0.5) * CHUNK);
    c.sphere = new THREE.Sphere(center, CHUNK * 0.75 + 30);
    const col = d.colliders;
    for (let i = 0; i < col.length; i += 6) {
      const o = { x: col[i], z: col[i + 1], r: col[i + 2], kind: col[i + 3], nat: true }; // (nat: grown or lying there, not built)
      if (o.kind === 1) { if (Number.isFinite(col[i + 4])) o.slowAmt = col[i + 4]; } // (brush: how hard it drags at you)
      else if (Number.isFinite(col[i + 4])) { o.y0 = col[i + 4]; o.y1 = col[i + 5]; }
      this.game.colliders.insert(o);
      c.colliders.push(o);
    }
    this.rockColliders(c, d);
    c.state = 'ready';
    if (!again) c.firstShow = true;
    this.applyBurns(c);
    this.game.aftermath?.applyChunk(c); // (trees blown down, a flood's drift: aftermath.js)
    if (!again) this.game.slides?.onChunk?.(c); // (a slide going now: the ground as far as it has got)
  }

  // (For the player a rock is its drawn shape: the tops rocktops.js builds. These circles are for everything else
  // that walks: fauna, the boat.) Rocks are solid where they are drawn, and nowhere else: each boulder and outcrop is sliced at
  // body height (ground + 0.45 … 1.8 m) as it actually stands (scaled, turned, sunk on its slope), and
  // the slice is covered with one to four circles laid along its long axis. Its top is its real top,
  // so a low rock is one you step over.
  rockColliders(c, d) {
    const F = this.flora;
    c.caps = c.caps || [];
    // the tops (built in the worker: rocktops.js), filed for surfaceInfo and the player
    for (const cp of d.caps || []) {
      cp.x = cp.x0 + (cp.nx - 1) * CAP_CELL / 2; cp.z = cp.z0 + (cp.nz - 1) * CAP_CELL / 2; cp.br = Math.hypot(cp.nx, cp.nz) * CAP_CELL / 2;
      this.game.rockTops.insert(cp); c.caps.push(cp);
    }
    for (const t of ['rock', 'mrock', 'outcrop']) {
      const it = d.inst[t]; if (!it) continue;
      const geo = F.near[t];
      if (!geo._parts) {
        // the separate lumps a geometry is merged from (an outcrop is four), each with its own edges
        const P = geo.attributes.position.array, I = geo.index ? geo.index.array : null, n = I ? I.length : P.length / 3;
        const sizes = geo.userData.parts || [P.length / 3], partOf = new Uint8Array(P.length / 3);
        geo._parts = [];
        let v0 = 0; for (let q = 0; q < sizes.length; q++) { geo._parts.push({ v0, v1: v0 + sizes[q], edges: [] }); partOf.fill(q, v0, v0 += sizes[q]); }
        for (let k = 0; k < n; k += 3) for (let e = 0; e < 3; e++) {
          const a = I ? I[k + e] : k + e, b = I ? I[k + (e + 1) % 3] : k + (e + 1) % 3;
          geo._parts[partOf[a]].edges.push(a, b);
        }
      }
      const P = geo.attributes.position.array, nv = P.length / 3;
      const W = new Float32Array(nv * 3);
      const m = it.m;
      for (let o = 0; o < m.length; o += 16) {
        const tx = m[o + 12], ty = m[o + 13], tz = m[o + 14];
        for (let v = 0; v < nv; v++) {
          const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
          W[v * 3] = m[o] * x + m[o + 4] * y + m[o + 8] * z + tx;
          W[v * 3 + 1] = m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + ty;
          W[v * 3 + 2] = m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + tz;
        }
        const gy = groundAt(tx, tz), y0 = gy + 0.45, y1 = gy + 1.8; // knee to above the head: the foot of a rock below the knee is stepped onto
        for (const part of geo._parts) {
          let top = -1e9; for (let v = part.v0; v < part.v1; v++) top = Math.max(top, W[v * 3 + 1]);
          if (top < y0) continue; // all but buried: walk over it
          // the slice: vertices inside the slab, and where edges cross its faces
          const sx = [], sz = [];
          for (let v = part.v0; v < part.v1; v++) { const y = W[v * 3 + 1]; if (y >= y0 && y <= y1) { sx.push(W[v * 3]); sz.push(W[v * 3 + 2]); } }
          const EG = part.edges;
          for (let k = 0; k < EG.length; k += 2) {
            const a = EG[k], b = EG[k + 1], ya = W[a * 3 + 1], yb = W[b * 3 + 1];
            for (const yp of [y0, y1]) if ((ya - yp) * (yb - yp) < 0) {
              const f = (yp - ya) / (yb - ya);
              sx.push(W[a * 3] + (W[b * 3] - W[a * 3]) * f); sz.push(W[a * 3 + 2] + (W[b * 3 + 2] - W[a * 3 + 2]) * f);
            }
          }
          if (sx.length < 3) continue;
          // principal axis of the slice
          let mx = 0, mz = 0; for (let k = 0; k < sx.length; k++) { mx += sx[k]; mz += sz[k]; } mx /= sx.length; mz /= sx.length;
          let cxx = 0, czz = 0, cxz = 0; for (let k = 0; k < sx.length; k++) { const dx = sx[k] - mx, dz = sz[k] - mz; cxx += dx * dx; czz += dz * dz; cxz += dx * dz; }
          const ang = 0.5 * Math.atan2(2 * cxz, cxx - czz), ux = Math.cos(ang), uz = Math.sin(ang);
          let amin = 1e9, amax = -1e9, bmin = 1e9, bmax = -1e9;
          for (let k = 0; k < sx.length; k++) { const dx = sx[k] - mx, dz = sz[k] - mz, a = dx * ux + dz * uz, b = -dx * uz + dz * ux; amin = Math.min(amin, a); amax = Math.max(amax, a); bmin = Math.min(bmin, b); bmax = Math.max(bmax, b); }
          const hw = Math.max(0.15, (bmax - bmin) / 2), L = amax - amin, bc = (bmin + bmax) / 2;
          const add = (a, r) => {
            const x = mx + ux * a - uz * bc, z = mz + uz * a + ux * bc;
            const col = { x, z, r, kind: 0, nat: true, rock: true, y0: gy - 1, y1: top, rx: tx, rz: tz }; // (rx, rz: the rock it belongs to)
            this.game.colliders.insert(col); c.colliders.push(col);
          };
          // (rock tapers to its corners: the circles sit a little inside the outline, so brushing a corner
          // is possible and there is never a wall where nothing is drawn)
          if (L <= hw * 2.6) add((amin + amax) / 2, 0.46 * (L / 2 + hw)); // roundish: one circle between the half-extents
          else { const n = Math.min(5, Math.ceil(L / (hw * 1.6))); for (let k = 0; k < n; k++) { const f = n === 1 ? 0.5 : k / (n - 1), a = amin + hw + (L - 2 * hw) * f; add(a, hw * (0.95 - 0.1 * Math.abs(f - 0.5) * 2)); } }
        }
      }
    }
  }

  // pack per-instance data into the spare row of each matrix: spawn time, random, pop mode
  pack(arr, c, type, mode, pop) {
    const now = G.uTime.value;
    const n = arr.length / 16;
    for (let i = 0; i < n; i++) {
      const o = i * 16;
      if (arr[o + 15] === 0) continue; // hidden (picked)
      const r = hash2i(c.cx * 977 + i, c.cz * 131 + type.length, 5);
      arr[o + 3] = pop ? now + r * 0.9 + 0.05 : now - 10;
      arr[o + 7] = r;
      arr[o + 11] = mode;
    }
  }

  inst(geom, mat, arr, colors, c, type) {
    const n = arr.length / 16;
    const mesh = new THREE.InstancedMesh(geom, mat, n);
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(arr, 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(colors, 3);
    mesh.boundingSphere = fitSphere(geom, arr); // (padded for the sway and for parting round your legs)
    mesh.matrixAutoUpdate = false;
    mesh.userData.type = type;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    return mesh;
  }

  setTier(c, tier) {
    c.tier = tier;
    if (c.firstShow) {
      // stamp each instance once with its spawn time (pop-in), a random, and its pop mode
      c.firstShow = false;
      for (const t of [...TREES, ...ROCKS]) { const it = c.data.inst[t]; if (it) this.pack(it.m, c, t, 0, true); }
      for (const t of UNDER) { const it = c.data.inst[t]; if (it) this.pack(it.m, c, t, 2, false); }
    }
    this.dirty(c);
  }

  buildDetail(c) {
    const d = c.data, F = this.flora, game = this.game;
    c.detail = [];
    const season = this.game.season;
    for (const t of GROUND) {
      const it = d.inst[t]; if (!it || (SEASONAL[t] && !SEASONAL[t].includes(season))) continue;
      this.pack(it.m, c, t, 1, false);
      c.detail.push(this.inst(F.near[t], MATS[MAT_OF[t]], it.m, it.c, c, t));
    }
    for (const t of PICKUPS) {
      const it = d.inst[t]; if (!it || (SEASONAL[t] && !SEASONAL[t].includes(season))) continue; // (forage keeps the calendar)
      const arr = it.m.slice();
      const n = arr.length / 16;
      const fg = TALL_PICK[t] !== undefined ? game.forage : null;
      for (let i = 0; i < n; i++) if (game.picked.has(`${c.cx},${c.cz},${t},${i}`) || (fg && fg.hidden(t, `${c.cx},${c.cz},${t},${i}`, arr[i * 16 + 12], arr[i * 16 + 14]))) arr.fill(0, i * 16, i * 16 + 16);
      this.pack(arr, c, t, 1, false);
      const mesh = this.inst(F.near[t], MATS.pickup, arr, it.c, c, t);
      mesh.layers.enable(MASK_LAYER); // (things to pick up: outlined firmly by the ink - post.js)
      c.detail.push(mesh);
      for (let i = 0; i < n; i++) {
        if (arr[i * 16 + 15] === 0) continue;
        const tall = TALL_PICK[t] || 0;
        const o = { x: arr[i * 16 + 12], y: arr[i * 16 + 13] + tall, z: arr[i * 16 + 14], r: tall ? 0.9 : 0.5, kind: 'pickup', item: t, id: `${c.cx},${c.cz},${t},${i}`, mesh, index: i };
        game.interactables.insert(o);
        c.interact.push(o);
      }
    }
    // limbs you can walk into: one collider per tree, resolved against the species' limb capsules
    c.limbCols = [];
    for (const t of TREES) {
      const it = d.inst[t], L = F.limbs[t]; if (!it || !L || !L.length) continue;
      const m = it.m;
      for (let i = 0; i < m.length / 16; i++) {
        const o = i * 16;
        if (m[o + 15] === 0) continue; // (gone: blown down)
        const sc = Math.hypot(m[o], m[o + 2]);
        const col = { x: m[o + 12], z: m[o + 14], r: F.reach[t] * sc + 0.3, kind: 2, limbs: L, mat: m, mo: o, cap: null, t,
          climb: CLIMB.has(t) && sc > 0.75, h: F.dims[t].h * m[o + 5] };
        game.colliders.insert(col);
        c.limbCols.push(col);
      }
    }
    // birch bark for tinder, deadfall for firewood
    for (const [t, kind, dy] of [['birch', 'bark', 1.2], ['birch_o', 'bark', 1.2], ['log', 'deadwood', 0.3], ['windthrow', 'deadwood', 0.6], ['branchfall', 'deadwood', 0.1], ['snag', 'deadwood', 1.0]]) {
      const it = d.inst[t]; if (!it) continue;
      const m = it.m;
      for (let i = 0; i < m.length / 16; i++) {
        if (m[i * 16 + 15] === 0) continue;
        const o = { x: m[i * 16 + 12], y: m[i * 16 + 13] + dy, z: m[i * 16 + 14], r: t === 'log' || t === 'windthrow' ? 1.6 : 0.9, kind, id: `${c.cx},${c.cz},${t},${i}` };
        game.interactables.insert(o);
        c.interact.push(o);
      }
    }
    for (const t of RESIN) {
      const it = d.inst[t]; if (!it) continue;
      const m = it.m;
      for (let i = 0; i < m.length / 16; i++) {
        if (m[i * 16 + 15] === 0) continue;
        const o = { x: m[i * 16 + 12], y: m[i * 16 + 13] + 1.2, z: m[i * 16 + 14], r: 0.9, kind: 'resin', id: `${c.cx},${c.cz},${t},${i}` };
        game.interactables.insert(o);
        c.interact.push(o);
      }
    }
  }

  // ---- wildfire scars
  cellsOf(c) {
    const out = [];
    const i0 = Math.floor((c.cx * CHUNK + HALF) / CELL), j0 = Math.floor((c.cz * CHUNK + HALF) / CELL);
    const n = CHUNK / CELL;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i0 + i, y = j0 + j; if (x >= 0 && y >= 0 && x < GRID && y < GRID) out.push(y * GRID + x); }
    return out;
  }
  applyBurns(c) {
    const st = this.game.fire?.state;
    if (!st) return;
    for (const k of this.cellsOf(c)) if (st[k] === 2) this.charInChunk(c, k, false); else if (st[k] === 3) this.charInChunk(c, k, false, true);
  }
  charCell(k) {
    const x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL;
    const c = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    if (c && c.state === 'ready') this.charInChunk(c, k, true);
  }
  // green: the scar a summer on. The timber stands dead and grey, but the floor has come back brighter than it was
  charInChunk(c, k, live, green = false) {
    const x0 = -HALF + (k % GRID) * CELL, z0 = -HALF + ((k / GRID) | 0) * CELL;
    const inCell = (x, z) => x >= x0 && x < x0 + CELL && z >= z0 && z < z0 + CELL;
    const touched = new Set();
    for (const t in c.data.inst) {
      const it = c.data.inst[t], m = it.m;
      const ground = !(TREES.includes(t) || ROCKS.includes(t));
      for (let i = 0; i < m.length / 16; i++) {
        const o = i * 16;
        if (!inCell(m[o + 12], m[o + 14])) continue;
        if (green) { if (TREES.includes(t)) { const g = (it.c[i * 3] + it.c[i * 3 + 1] + it.c[i * 3 + 2]) * 0.14; it.c[i * 3] = g * 1.05; it.c[i * 3 + 1] = g; it.c[i * 3 + 2] = g * 0.95; } }
        else if (ground && t !== 'log' && t !== 'stump') m.fill(0, o, o + 16);
        else if (!ROCKS.includes(t)) { it.c[i * 3] *= 0.16; it.c[i * 3 + 1] *= 0.14; it.c[i * 3 + 2] *= 0.13; }
        touched.add(t);
      }
    }
    // the scorch: darkest at the cell's heart, fading out past its edges in a ragged line (burnt cells
    // overlap, so a burn reads as one irregular scar, not a quilt of squares)
    const tc = c.terrain.geometry.attributes.color, tp = c.terrain.geometry.attributes.position;
    if (!c.charred) c.charred = new Float32Array(tp.count);
    const cx = x0 + CELL / 2, cz = z0 + CELL / 2;
    for (let v = 0; v < tp.count; v++) {
      const vx = tp.getX(v), vz = tp.getZ(v), dd = Math.hypot(vx - cx, vz - cz);
      if (dd > CELL * 1.25) continue;
      const rag = (Math.sin(vx * 1.7 + vz * 0.9) + Math.sin(vx * 0.53 - vz * 1.31) + Math.sin(vz * 2.3 + 1.1)) * 0.8;
      const f = 1 - Math.max(0, Math.min(1, (dd + rag - CELL * 0.55) / (CELL * 0.6)));
      if (green) {
        if (!c.greened) c.greened = new Float32Array(tp.count);
        if (f <= c.greened[v]) continue;
        const a = (f - c.greened[v]) / (1 - c.greened[v] + 1e-3), l = (tc.getX(v) + tc.getY(v) + tc.getZ(v)) / 3;
        tc.setXYZ(v, tc.getX(v) + (l * 0.72 + 0.02 - tc.getX(v)) * a, tc.getY(v) + (l * 1.16 + 0.04 - tc.getY(v)) * a, tc.getZ(v) + (l * 0.42 - tc.getZ(v)) * a);
        c.greened[v] = f; continue;
      }
      if (f <= c.charred[v]) continue;
      // darken only by the new part, relative to what was already darkened
      const was = 1 - c.charred[v] * 0.72, now = 1 - f * 0.72, k = now / was;
      tc.setXYZ(v, tc.getX(v) * k, tc.getY(v) * k * 0.97, tc.getZ(v) * k * 0.94);
      c.charred[v] = f;
    }
    tc.needsUpdate = true;
    if (!live) return;
    if ([...touched].some((t) => !GROUND.includes(t))) this.dirty(c);
    for (const mesh of c.detail || []) {
      if (!touched.has(mesh.userData.type)) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  // the scars have turned (wildfire.greenUp): the loaded ground that holds any is fetched again and made as it now is
  regrow() { const st = this.game.fire.state; for (const [k, c] of [...this.chunks]) if (c.state === 'ready' && this.cellsOf(c).some((q) => st[q] === 3)) this.unload(k, c); }

  hidePickup(o) {
    o.mesh.instanceMatrix.array.fill(0, o.index * 16, o.index * 16 + 16);
    o.mesh.instanceMatrix.needsUpdate = true;
    this.game.interactables.remove(o);
  }

  dropDetail(c) {
    for (const m of c.detail) { this.scene.remove(m); m.dispose(); }
    c.detail = null;
    for (const o of c.interact) this.game.interactables.remove(o);
    c.interact = [];
    for (const o of c.limbCols || []) this.game.colliders.remove(o);
    c.limbCols = null;
  }

  refreshDetail() { for (const c of this.chunks.values()) if (c.detail) this.dropDetail(c); }

  unload(k, c) {
    if (c.terrain) { this.scene.remove(c.terrain); c.terrain.geometry.dispose(); }
    if (c.detail) this.dropDetail(c);
    for (const o of c.colliders) this.game.colliders.remove(o);
    for (const o of c.caps || []) this.game.rockTops.remove(o);
    this.chunks.delete(k);
    if (c.tier) this.dirty(c);
  }

  setVisible(v) {
    for (const b of this.blocks.values()) for (const m of b.meshes) m.visible = v;
    for (const f of this.fading) for (const m of f.meshes) m.visible = v;
    for (const c of this.chunks.values()) {
      if (c.terrain) c.terrain.visible = v;
      if (c.detail) for (const m of c.detail) m.visible = v;
    }
  }

  loadedFraction() {
    let tot = 0, ok = 0;
    for (const c of this.chunks.values()) { tot++; if (c.state === 'ready' && c.tier) ok++; }
    return tot ? ok / tot : 0;
  }
}
