import * as THREE from 'three';
import { CHUNK, SEG, GRID, CELL, HALF, groundAt, cellIndex } from './worldgen.js';
import { burnt, TIMBER, NEVER as NOBURN } from '../game/firetouch.js';
import { CAP_CELL } from '../util/spatial.js';
import { waterSections } from './waterlay.js';
import { TOPPED, solidOf, fileTop } from './rocktops.js';
import { MATS, G, DEPTH } from '../render/materials.js';
import { hash2i } from '../util/noise.js';
import { FloraPool } from './florapool.js';
import { Impostors } from '../render/impostors.js';
import { MASKED } from '../render/post.js';
import { TREES, UNDER, GROUND, ROCKS, PICKUPS, RESIN, MAT_OF, SEASONAL, BIRCH } from './floraDefs.js';
import { FORAGE } from './floraDefs.js';
// forage you reach up for rather than stoop to (how far above its root the hand goes); 0 for the rest
const TALL_PICK = Object.fromEntries(FORAGE.map((t) => [t, t === 'blackberry' || t === 'poke' ? 0.8 : t === 'cattail' ? 0.5 : 0]));

// big conifers have the ladder of branches you can climb to look out
const CLIMB = new Set(['whitepine', 'whitepine_o', 'hemlock', 'hemlock_o', 'spruce', 'spruce_o', 'pitchpine_o']);
export const PICKUP_TYPES = Object.fromEntries(PICKUPS.map((p) => [p, 'pickup']));

const SCORCH = CELL * 1.25; // how far from its middle a burnt cell blackens the ground

export class ChunkManager {
  constructor(game) {
    this.game = game;
    this.scene = game.scene;
    this.flora = game.flora;
    this.chunks = new Map();
    this.pending = 0;
    this.radius = 3;
    this.detailRadius = 115;
    this.enabled = true;
    this.workers = [];
    this.nextWorker = 0;
    const n = Math.min(Math.max(1, (navigator.hardwareConcurrency || 4) - 2), game.isTouch ? 2 : 4); // (each keeps the whole world, some 45 MB: a phone has two)
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./chunkWorker.js', import.meta.url), { type: 'module' });
      w.addEventListener('error', (e) => console.error('worker failed:', e.message || e.type, e.filename || '', e.lineno || '')); // (a module worker that fails to load says nothing otherwise)
      w.onmessage = (e) => this.onMessage(e.data);
      this.workers.push(w);
    }
    // the models whose tops are ground (rocks, stumps, fallen trunks): the workers rasterise each instance (rocktops.js)
    const geo = {};
    for (const t of TOPPED) { const g = this.flora.near[t]; if (g) geo[t] = solidOf(g); }
    for (const w of this.workers) w.postMessage({ type: 'geo', geo });
    this.mapCallbacks = [];
    const N = SEG + 1;
    const idx = [];
    for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) {
      const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    this.index = new THREE.BufferAttribute(new Uint16Array(idx), 1);
    // further off, every other row and column (a quarter of the triangles); along a chunk's edges it still goes through
    // every point, so it meets its neighbour whichever of the two each is drawn with
    const far = [], at = (i, j) => j * N + i;
    for (let j = 0; j < SEG; j += 2) for (let i = 0; i < SEG; i += 2) {
      const rim = [at(i, j)]; if (i === 0) rim.push(at(0, j + 1)); rim.push(at(i, j + 2)); if (j === SEG - 2) rim.push(at(i + 1, SEG)); rim.push(at(i + 2, j + 2));
      if (i === SEG - 2) rim.push(at(SEG, j + 1)); rim.push(at(i + 2, j)); if (j === 0) rim.push(at(i + 1, 0));
      if (rim.length === 4) far.push(rim[0], rim[1], rim[3], rim[3], rim[1], rim[2]);
      else for (let k = 0; k < rim.length; k++) far.push(at(i + 1, j + 1), rim[k], rim[(k + 1) % rim.length]);
    }
    this.indexFar = new THREE.BufferAttribute(new Uint16Array(far), 1);
    this.arrivals = [];
    this.ready = false;
    // what grows and lies on the chunks is drawn from one pool (florapool.js), from lists made for where you stand
    this.pool = new FloraPool(this.scene, this.flora, new Impostors(game.renderer, this.flora, MATS.tree.map), game.renderer.shadowMap);
  }

  init(world) {
    for (const w of this.workers) w.postMessage({ type: 'init', world });
    this.ready = true;
  }
  // the rivers' and lakes' water, laid out by the workers between them while the buildings go up (waterlay.js): done(parts) with it all.
  // In short parts dealt round, so that no worker is left with all of the big river
  water(done) {
    const n = waterSections(), P = this.workers.length * 6, parts = new Array(P); let left = P;
    this.gotWater = (d) => { parts[d.part] = d.tiles; if (--left === 0) { this.gotWater = null; done(parts); } };
    for (let k = 0; k < P; k++) this.workers[k % this.workers.length].postMessage({ type: 'water', part: k, from: Math.round((k / P) * n), to: Math.round(((k + 1) / P) * n), lakes: k === P - 1 });
  }
  // building footprints, once the buildings are laid out (before any chunk is asked for)
  footprints(list, ages) { for (const w of this.workers) w.postMessage({ type: 'foot', list, ages }); }
  // the landslides that have gone while you were here (game/slides.js): every worker builds with them
  slides(list) { for (const w of this.workers) w.postMessage({ type: 'slides', list }); }
  lake(L) { for (const w of this.workers) w.postMessage({ type: 'lake', ...L }); }
  // (what loose water has dug and laid down: game/loose.js)
  scour(list) { for (const w of this.workers) w.postMessage({ type: 'scour', list }); }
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
    this.pool.clear();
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
    const cast = new Set();
    const one = (geo, mat, plain = false) => {
      const m = new THREE.InstancedMesh(geo, mat, 1);
      m.instanceMatrix.array.set(new THREE.Matrix4().makeTranslation(at.x, at.y - 30, at.z).elements);
      if (!plain) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
      m.frustumCulled = false;
      // (what throws a shadow is drawn into the map too, as the pool's casters are)
      if (DEPTH[mat.userData.depth]) { m.castShadow = true; m.customDepthMaterial = DEPTH[mat.userData.depth]; }
      g.add(m); if (mat.userData.mask) MASKED.set(m, { mat: mat.userData.mask });
      // (and once with no colour of its own, which is how the pool's casters go into the map, and another program: else
      // the first cane or cattail to throw a shadow stops you, if none stood where you began)
      if (m.castShadow && !plain && !cast.has(mat)) { cast.add(mat); one(geo, mat, true); }
    };
    for (const set of [F.near, F.lod1, F.bare0, F.bare1]) for (const t in set) one(set[t], PICKUP_TYPES[t] ? MATS.pickup : MATS[MAT_OF[t]] || MATS.static);
    one(this.pool.imp.geo, this.pool.imp.mat);
    for (const { g: geo, m } of this.game.overgrowth?.warm() || []) one(geo, m);
    return g;
  }

  requestMap(res, cb) { this.mapCallbacks.push(cb); this.workers[0].postMessage({ type: 'map', res }); }
  key(cx, cz) { return cx + ',' + cz; }

  update(px, pz) {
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

    for (const [k, c] of this.chunks) {
      const d = Math.hypot((c.cx + 0.5) * CHUNK - px, (c.cz + 0.5) * CHUNK - pz);
      if (d > (R + 1.4) * CHUNK) { this.unload(k, c); continue; }
      if (c.state !== 'ready') continue;
      if (!c.tier) this.show(c);
      const T = c.terrain?.geometry; // (a chunk with a hole in it - a cave's mouth - keeps its own)
      if (T && (T.index === this.index ? d > 190 : T.index === this.indexFar && d < 170)) T.setIndex(d > 180 ? this.indexFar : this.index);
      if (d < this.detailRadius && !c.detail) this.buildDetail(c);
      else if (d > this.detailRadius + 40 && c.detail) this.dropDetail(c);
    }
  }
  // the lists for this frame's view: called when the camera is where the frame will be drawn from (post.js render)
  sync(camera) { this.pool.update(camera, this.chunks, this.game.season); }
  // something on this chunk stands, or no longer stands, that didn't
  dirty(c) { this.pool.touch(); }

  onMessage(d) {
    if (d.type === 'water') { this.gotWater?.(d); return; }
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
    c.data = d; c._raw = null; c.charred = null; c.greened = null; c.floodsDone = null;
    this.finalize(c, true);
    if (c.tier) {
      for (const t of [...TREES, ...ROCKS]) { const it = d.inst[t]; if (it) this.pack(it.m, c, t, 0, false); }
      for (const t of UNDER) { const it = d.inst[t]; if (it) this.pack(it.m, c, t, 2, false); }
      this.dirty(c);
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
    g.setAttribute('aWay', new THREE.BufferAttribute(d.terr.way, 4, true));
    g.setAttribute('aGeo', new THREE.BufferAttribute(d.terr.geo, 4));
    g.setAttribute('aSnow', new THREE.BufferAttribute(d.terr.snw, 1, true));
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
      if (o.r < 0) { o.r = -o.r; o.topped = true; } // (it has a top as drawn, rocktops.js, and that is what the player meets: this is for everything else that walks)
      if (o.kind === 1) { if (Number.isFinite(col[i + 4])) o.slowAmt = col[i + 4]; } // (brush: how hard it drags at you)
      else if (Number.isFinite(col[i + 4])) { o.y0 = col[i + 4]; o.y1 = col[i + 5]; }
      this.game.colliders.insert(o);
      c.colliders.push(o);
    }
    this.rockColliders(c, d);
    c.state = 'ready';
    this.applyBurns(c);
    this.game.limbCuts?.applyChunk(c); // (limbs lopped off standing trees: limbcut.js)
    this.game.aftermath?.applyChunk(c); // (trees blown down, a flood's drift: aftermath.js)
    this.game.blowdown?.applyChunk(c); // (the stands a storm laid over: blowdown.js)
    this.game.icestorm?.applyChunk(c); // (limbs the ice brought down: game/icestorm.js)
    this.game.beavers?.applyChunk(c); // (the trees the beavers have had: beavers.js)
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
    for (const cp of d.caps || []) fileTop(this.game, cp, c.caps);
    for (const t of ['rock', 'mrock', 'slabrock', 'roundrock', 'outcrop']) {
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
            const col = { x, z, r, kind: 0, nat: true, rock: true, topped: true, y0: gy - 1, y1: top, rx: tx, rz: tz }; // (rx, rz: the rock it belongs to)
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
      arr[o + 7] = PICKUP_TYPES[type] ? r * 0.999 + Math.round(this.game.snowground.mask(arr[o + 12], arr[o + 14]) * 15) : r; // (what you would gather lies on the snow: how much can stand there, packed with it: materials.js LIFT)
      arr[o + 11] = mode;
    }
  }

  // a chunk come into the drawn country: each thing on it stamped once with its spawn time (it is inked in), a random
  // of its own, and how it comes and goes with distance
  show(c) {
    c.tier = 'shown';
    for (const t of [...TREES, ...ROCKS]) { const it = c.data.inst[t]; if (it) this.pack(it.m, c, t, 0, true); }
    for (const t of UNDER) { const it = c.data.inst[t]; if (it) this.pack(it.m, c, t, 2, false); }
    this.dirty(c);
  }

  buildDetail(c) {
    const d = c.data, F = this.flora, game = this.game;
    c.detail = true; c.picks = {}; this.dirty(c);
    const season = this.game.season;
    for (const t of GROUND) {
      const it = d.inst[t]; if (!it || (SEASONAL[t] && !SEASONAL[t].includes(season))) continue;
      this.pack(it.m, c, t, 1, false);
    }
    for (const t of PICKUPS) {
      const it = d.inst[t]; if (!it || (SEASONAL[t] && !SEASONAL[t].includes(season))) continue; // (forage keeps the calendar)
      const arr = it.m.slice();
      const n = arr.length / 16;
      const fg = TALL_PICK[t] !== undefined ? game.forage : null;
      for (let i = 0; i < n; i++) if (game.picked.has(`${c.cx},${c.cz},${t},${i}`) || (fg && fg.hidden(t, `${c.cx},${c.cz},${t},${i}`, arr[i * 16 + 12], arr[i * 16 + 14]))) arr.fill(0, i * 16, i * 16 + 16);
      this.pack(arr, c, t, 1, false);
      c.picks[t] = { m: arr, c: it.c }; // (its own copy: what has been picked is hidden in it)
      for (let i = 0; i < n; i++) {
        if (arr[i * 16 + 15] === 0) continue;
        const tall = TALL_PICK[t] || 0;
        const o = { x: arr[i * 16 + 12], y: arr[i * 16 + 13] + tall, z: arr[i * 16 + 14], r: tall ? 0.9 : 0.5, kind: 'pickup', item: t, id: `${c.cx},${c.cz},${t},${i}`, src: arr, index: i };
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
        const col = { x: m[o + 12], z: m[o + 14], r: F.reach[t] * sc + 0.3, kind: 2, limbs: this.game.limbCuts?.caps(c, t, i, L) || L, mat: m, mo: o, cap: null, t, tint: it.c,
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
  // (ring: and those round it, whose scorch runs over its edge)
  cellsOf(c, ring = 0) {
    const out = [];
    const i0 = Math.floor((c.cx * CHUNK + HALF) / CELL), j0 = Math.floor((c.cz * CHUNK + HALF) / CELL);
    const n = CHUNK / CELL;
    for (let j = -ring; j < n + ring; j++) for (let i = -ring; i < n + ring; i++) { const x = i0 + i, y = j0 + j; if (x >= 0 && y >= 0 && x < GRID && y < GRID) out.push(y * GRID + x); }
    return out;
  }
  applyBurns(c) {
    const st = this.game.fire?.state;
    if (!st) return;
    const own = new Set(this.cellsOf(c));
    for (const k of this.cellsOf(c, 1)) if (st[k] >= 2) { if (own.has(k)) this.charInChunk(c, k, false, st[k] === 3); this.scorch(c, k, st[k] === 3); }
    const bare = this.game.fire.bare; for (const k of own) if (bare[k]) this.rakeInChunk(c, k, false);
  }
  // a firebreak: the leaves and brush raked off a cell, down to the earth
  rakeCell(k) {
    const x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL, c = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    if (c && c.state === 'ready') this.rakeInChunk(c, k, true);
  }
  rakeInChunk(c, k, live) {
    const x0 = -HALF + (k % GRID) * CELL, z0 = -HALF + ((k / GRID) | 0) * CELL, inCell = (x, z) => x >= x0 && x <= x0 + CELL && z >= z0 && z <= z0 + CELL;
    for (const t in c.data.inst) {
      if (TREES.includes(t) || ROCKS.includes(t) || PICKUPS.includes(t) || t === 'log' || t === 'stump') continue;
      const m = c.data.inst[t].m; for (let o = 0; o < m.length; o += 16) if (inCell(m[o + 12], m[o + 14])) m.fill(0, o, o + 16);
    }
    const tc = c.terrain.geometry.attributes.color, tp = c.terrain.geometry.attributes.position;
    for (let v = 0; v < tp.count; v++) if (inCell(tp.getX(v), tp.getZ(v))) { const l = 0.8 + 0.2 * Math.sin(tp.getX(v) * 2.1 + tp.getZ(v) * 1.3); tc.setXYZ(v, 0.3 * l, 0.17 * l, 0.09 * l); }
    tc.needsUpdate = true;
    if (live) this.dirty(c);
  }
  charCell(k) {
    const x = -HALF + ((k % GRID) + 0.5) * CELL, z = -HALF + (((k / GRID) | 0) + 0.5) * CELL;
    const c = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    if (c && c.state === 'ready') this.charInChunk(c, k, true);
    // (and the ground of every chunk it reaches into: a scar doesn't stop at a chunk's edge)
    const done = new Set();
    for (const ox of [-SCORCH, SCORCH]) for (const oz of [-SCORCH, SCORCH]) {
      const q = this.chunks.get(this.key(Math.floor((x + ox) / CHUNK), Math.floor((z + oz) / CHUNK)));
      if (q && q.state === 'ready' && !done.has(q)) { done.add(q); this.scorch(q, k); }
    }
  }
  // What the fire left of all that stood on a cell: how burnt each is goes by how hard the cell burned (game/firetouch.js), so it is the same
  // whether you watched it go or came back to it. green: the scar a summer on. The timber it killed stands dead and grey, but the
  // floor has come back brighter than it was
  charInChunk(c, k, live, green = false) {
    const x0 = -HALF + (k % GRID) * CELL, z0 = -HALF + ((k / GRID) | 0) * CELL, sev = this.game.fire.sev[k] || 96, busy = live && this.game.burns?.items.length;
    const inCell = (x, z) => x >= x0 && x < x0 + CELL && z >= z0 && z < z0 + CELL;
    for (const t in c.data.inst) {
      if (ROCKS.includes(t) && !TIMBER.has(t)) continue;
      const it = c.data.inst[t], m = it.m, tree = TREES.includes(t), under = UNDER.includes(t), wood = TIMBER.has(t);
      for (let i = 0; i < m.length / 16; i++) {
        const o = i * 16;
        if (m[o + 15] === 0 || !inCell(m[o + 12], m[o + 14])) continue;
        const v = burnt(t, sev, m[o + 7]);
        if (green) { if (tree && v > 0.5) { m[o + 15] = 2; const g = (it.c[i * 3] + it.c[i * 3 + 1] + it.c[i * 3 + 2]) * 0.4; it.c[i * 3] = g * 1.05; it.c[i * 3 + 1] = g; it.c[i * 3 + 2] = g * 0.95; } else if (tree) m[o + 15] = 1 + v * 0.6; continue; }
        if (tree || under) { if (m[o + 15] === 1 || !busy) m[o + 15] = 1 + v; } // (one still flaming goes on to its end)
        else if (wood) { if (m[o + 15] === 1) { m[o + 15] = 2; it.c[i * 3] *= 0.16; it.c[i * 3 + 1] *= 0.14; it.c[i * 3 + 2] *= 0.13; } }
        else if (!NOBURN.has(t)) m.fill(0, o, o + 16);
      }
    }
    if (live) this.dirty(c);
  }
  // the ground black up to where the front has got, and no further (wildfire.js burntAt): called while it is burning, the chunk in question
  blacken(c, F) {
    const tc = c.terrain?.geometry.attributes.color, tp = c.terrain?.geometry.attributes.position; if (!tc) return;
    if (!c.charred) c.charred = new Float32Array(tp.count); let n = 0;
    for (let v = 0; v < tp.count; v++) {
      if (c.charred[v] > 0.7) continue; const x = tp.getX(v), z = tp.getZ(v), s = F.state[cellIndex(x, z)]; if (s === 2) continue;
      if (!F.burntAt(x, z)) continue;
      const f = 0.86 + 0.12 * Math.sin(x * 1.7 + z * 0.9), k = (1 - f * 0.78) / (1 - c.charred[v] * 0.78);
      tc.setXYZ(v, tc.getX(v) * k, tc.getY(v) * k * 0.97, tc.getZ(v) * k * 0.94); c.charred[v] = f; n++;
    }
    if (n) tc.needsUpdate = true;
  }
  // the scorch: darkest at the cell's heart, fading out past its edges in a ragged line (burnt cells
  // overlap, so a burn reads as one irregular scar, not a quilt of squares)
  scorch(c, k, green = false) {
    const x0 = -HALF + (k % GRID) * CELL, z0 = -HALF + ((k / GRID) | 0) * CELL;
    const tc = c.terrain.geometry.attributes.color, tp = c.terrain.geometry.attributes.position;
    if (!c.charred) c.charred = new Float32Array(tp.count);
    const cx = x0 + CELL / 2, cz = z0 + CELL / 2;
    for (let v = 0; v < tp.count; v++) {
      const vx = tp.getX(v), vz = tp.getZ(v), dd = Math.hypot(vx - cx, vz - cz);
      if (dd > SCORCH) continue;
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
      const was = 1 - c.charred[v] * 0.78, now = 1 - f * 0.78, k = now / was;
      tc.setXYZ(v, tc.getX(v) * k, tc.getY(v) * k * 0.97, tc.getZ(v) * k * 0.94);
      c.charred[v] = f;
    }
    tc.needsUpdate = true;
  }

  // the scars have turned (wildfire.greenUp): the loaded ground that holds any is fetched again and made as it now is
  regrow() { const st = this.game.fire.state; for (const [k, c] of [...this.chunks]) if (c.state === 'ready' && this.cellsOf(c, 1).some((q) => st[q] === 3)) this.unload(k, c); }

  // (and the breaks, once the leaves are down over them: ks, the cells that were bare)
  relitter(ks) { for (const [k, c] of [...this.chunks]) if (c.state === 'ready' && this.cellsOf(c).some((q) => ks.has(q))) this.unload(k, c); }

  hidePickup(o) {
    o.src.fill(0, o.index * 16, o.index * 16 + 16); this.pool.touch();
    this.game.interactables.remove(o);
  }

  dropDetail(c) {
    c.detail = null; c.picks = null; this.dirty(c);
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
    this.pool.setVisible(v);
    for (const c of this.chunks.values()) {
      if (c.terrain) c.terrain.visible = v;
    }
  }

  loadedFraction() {
    let tot = 0, ok = 0;
    for (const c of this.chunks.values()) { tot++; if (c.state === 'ready' && c.tier) ok++; }
    return tot ? ok / tot : 0;
  }
}
