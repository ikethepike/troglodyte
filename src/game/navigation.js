// Finding your way the old way: the map only holds what you have seen. Walking reveals the
// ground around you (more in the open, little under the trees); getting up high — a rock
// overlook, a bald, a cliff edge, a fire tower, the top of a tall pine — and looking out casts a
// line-of-sight survey across the real terrain, with the forest canopy in the way.
import { W, GRID, CELL, HALF, cellIndex, forestDensity, height } from '../world/worldgen.js';
import { smoothstep, lerp } from '../util/noise.js';
import * as THREE from 'three';
import { G } from '../render/materials.js';

const WB = 4, WN = GRID / WB; // the wash's blocks: so many cells a side, and how many blocks across the country

const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const dirWord = (dx, dz) => DIRS[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];

// how far each kind of place can be picked out by eye from high ground
const SIGHT = { bridge: 700, falls: 900, ford: 700, cave: 150, shelter: 250, town: 4200, lookout: 3200, ghosttown: 2200, quarry: 1800, homestead: 1000, overlook: 900, still: 250, camp: 300, shack: 450, spring: 120, start: 600, mill: 800, beaver: 600, factory: 2000, schoolhouse: 900 };
const SIGHT_TEXT = {
  town: (d, far) => `Chimney smoke and a water tower in a valley to the ${d}, ${far} — the railroad.`,
  lookout: (d, far) => `A fire tower on a knob to the ${d}, ${far}.`,
  ghosttown: (d, far) => `Rooftops in a valley bottom to the ${d}, ${far} — an old coal camp.`,
  quarry: (d, far) => `A pale scar of cut rock in a hillside to the ${d}, ${far}.`,
  homestead: (d, far) => `A clearing with a cabin roof to the ${d}, ${far}.`,
  bridge: (d, far) => `A thin line slung across the big river to the ${d}, ${far} — a footbridge.`,
  falls: (d, far) => `White water spilling over a ledge to the ${d}, ${far} — a waterfall.`,
  factory: (d, far) => `A brick chimney standing up out of the trees to the ${d}, ${far}, and nothing coming out of it.`,
  mill: (d, far) => `A millpond flashing in a hollow to the ${d}, ${far}, and a roof beside the dam.`,
  beaver: (d, far) => `Grey dead trees standing in still water to the ${d}, ${far} — a beaver pond.`,
  ford: (d, far) => `Down on the big river to the ${d}, the water breaks white over a gravel bar — shallow enough to wade.`,
};

// what a climbable tree is called, for the prompt
export const CLIMB_NAME = { whitepine: 'white pine', whitepine_o: 'white pine', hemlock: 'hemlock', hemlock_o: 'hemlock', spruce: 'red spruce', spruce_o: 'red spruce', pitchpine_o: 'pitch pine' };

export class Navigator {
  constructor(game) {
    this.game = game;
    this.seen = null;
    this.canopy = null;
    this.wash = null;    // the country as it is fixed in your head, in blocks: when each came to you, and how much of it was new
    this.gazeCur = 0;    // where in its cone the gaze has got to (the rays go round it a few at a time)
  }
  init() {
    this.seen = new Uint8Array(GRID * GRID);
    // the wash: country first seen from a look-out is drawn in, in a front that rolls away from you over ground and
    // crowns alike (render/post.js). It is kept in blocks, coarser than the map's own cells: the gaze takes the cells
    // in as scattered rays, and lit one by one they glitter.
    this.wash = { born: new Float32Array(WN * WN).fill(-1), amp: new Float32Array(WN * WN), live: [], clock: 0, data: new Uint8Array(WN * WN * 2) };
    this.washTex = new THREE.DataTexture(this.wash.data, WN, WN, THREE.RGFormat);
    this.washTex.minFilter = this.washTex.magFilter = THREE.LinearFilter; this.washTex.needsUpdate = true;
    G.uWash.value = this.washTex; G.uWashK.value.set(1 / (GRID * CELL), WN, 0);
    // canopy height: tall cove forest, short wind-stunted ridgetop oak and pine, nothing on balds
    this.canopy = new Float32Array(GRID * GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const k = j * GRID + i, x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
      const d = forestDensity(x, z);
      this.canopy[k] = d < 0.3 ? 0 : smoothstep(0.3, 0.7, d) * lerp(25, 11, smoothstep(-4, 12, W.tpi[k]));
    }
  }

  reveal(x, z, r) {
    const i0 = Math.floor((x - r + HALF) / CELL), i1 = Math.floor((x + r + HALF) / CELL);
    const j0 = Math.floor((z - r + HALF) / CELL), j1 = Math.floor((z + r + HALF) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(GRID - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(GRID - 1, i1); i++) {
      const cx = -HALF + (i + 0.5) * CELL - x, cz = -HALF + (j + 0.5) * CELL - z;
      if (cx * cx + cz * cz < r * r) this.seen[j * GRID + i] = 1;
    }
  }

  // walking: you know the ground you cross, and what you can see of it through the trees
  tick(P) {
    const d = forestDensity(P.x, P.z);
    this.reveal(P.x, P.z, lerp(140, 35, smoothstep(0.2, 0.8, d)));
  }

  // line of sight from an eye position over the height grid; canopy tops occlude
  viewshed(ox, oz, eyeY, maxD = 2400) {
    const vis = new Uint8Array(GRID * GRID);
    const H = W.H, C = this.canopy;
    eyeY = Math.max(eyeY, H[cellIndex(ox, oz)] + 1.5);
    const rays = 1080, steps = Math.floor(maxD / CELL);
    for (let r = 0; r < rays; r++) {
      const a = (r / rays) * Math.PI * 2, dx = Math.sin(a), dz = -Math.cos(a);
      let maxTan = -1e9;
      for (let s = 1; s <= steps; s++) {
        const dist = s * CELL, x = ox + dx * dist, z = oz + dz * dist;
        if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) break;
        const k = cellIndex(x, z);
        const g = H[k], top = g + (dist > 16 ? C[k] : 0);
        const tTop = (top - eyeY) / dist;
        if (tTop >= maxTan) vis[k] = 1; // you see the ground, or the crowns over it
        if (tTop > maxTan && dist > 14) maxTan = tTop;
      }
    }
    return vis;
  }

  // look out from here: returns what was learned
  survey(eyeY, label, boost = 1) {
    const g = this.game, P = g.player.pos;
    const vis = this.viewshed(P.x, P.z, eyeY, Math.min(4000, 2400 * boost));
    let n = 0;
    for (let k = 0; k < vis.length; k++) if (vis[k] && !this.seen[k]) { this.seen[k] = 1; n++; }
    const area = n * CELL * CELL / 1e6;
    const lines = [], found = [];
    for (const s of W.sites) {
      const d = Math.hypot(s.x - P.x, s.z - P.z);
      if (d > (SIGHT[s.kind] || 300) * boost) continue;
      const k = cellIndex(s.x, s.z);
      let seenIt = vis[k];
      for (const o of [1, -1, GRID, -GRID]) seenIt ||= vis[k + o];
      if (!seenIt) continue;
      if (!g.discovered.has(s.id)) {
        g.discovered.add(s.id); found.push(s);
        const t = SIGHT_TEXT[s.kind];
        if (t) lines.push([s.kind === 'town' ? 0 : 1, t(dirWord(s.x - P.x, s.z - P.z), d > 2500 ? 'far off' : d > 1200 ? 'a long walk' : 'not far')]);
      }
    }
    // the biggest river in view: water runs down to the railroad
    let best = null;
    for (const sg of W.segs) {
      if (sg.wa < 2.4) continue;
      const mx = (sg.ax + sg.bx) / 2, mz = (sg.az + sg.bz) / 2;
      if (!vis[cellIndex(mx, mz)]) continue;
      if (!best || sg.wa > best.wa) best = sg;
    }
    if (best) {
      const mx = (best.ax + best.bx) / 2, mz = (best.az + best.bz) / 2;
      lines.push([2, `A big creek shines in the valley to the ${dirWord(mx - P.x, mz - P.z)}, running ${dirWord(best.bx - best.ax, best.bz - best.az)}.`]);
    }
    // smoke: a fire burning anywhere in view shows as a column above it
    const F = g.fire;
    if (F && F.active) {
      let near = null, nd = 1e9;
      for (const b of F.burning.values()) {
        const d = Math.hypot(b.x - P.x, b.z - P.z);
        if (d < nd && d < 4000) { const k = cellIndex(b.x, b.z); if (vis[k] || d < 600) { nd = d; near = b; } }
      }
      if (near) lines.push([0.5, `Smoke to the ${dirWord(near.x - P.x, near.z - P.z)}, ${nd > 1500 ? 'far off' : nd > 600 ? 'a long walk' : 'close'} — a column of it, leaning ${dirWord(g.windVec.x, g.windVec.z)} with the wind. Fire.`]);
    }
    lines.sort((a, b) => a[0] - b[0]);
    return { area, found, lines: lines.map((l) => l[1]), label };
  }

  // a tall conifer to climb, right next to you?
  // (only one whose crown tops the woods round it: a pine climbed into the canopy shows you leaves)
  topsWoods(c) { return c.h - 2.5 > (this.canopy?.[cellIndex(c.x, c.z)] || 0) + 1.5; }
  climbableTree(P) {
    let best = null, bd = 1.9;
    this.game.colliders.query(P.x, P.z, 2, (c) => {
      if (c.kind !== 2 || !c.climb || !this.topsWoods(c)) return;
      const d = Math.hypot(c.x - P.x, c.z - P.z);
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }

  seenAt(x, z) { return this.seen[cellIndex(x, z)] === 1; }

  // One ray over the height grid from an eye, the canopy in the way: calls hit(k, dist) for each cell seen.
  // (the grid is 8 m: on a knob or a ledge its cell can stand a metre or two over the drawn ground you stand on,
  // which would put your eye inside the hill. The eye is never under its own cell's top, and the cells within
  // arm's reach of the edge you stand at do not stand in the way: you look over them.)
  ray(ox, oz, eyeY, a, maxD, hit) {
    const H = W.H, C = this.canopy, dx = Math.sin(a), dz = -Math.cos(a), steps = Math.floor(maxD / CELL);
    eyeY = Math.max(eyeY, H[cellIndex(ox, oz)] + 1.5);
    let maxTan = -1e9;
    for (let s = 1; s <= steps; s++) {
      const dist = s * CELL, x = ox + dx * dist, z = oz + dz * dist;
      if (Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) break;
      const k = cellIndex(x, z), top = H[k] + (dist > 16 ? C[k] : 0), t = (top - eyeY) / dist;
      if (t >= maxTan) hit(k, dist, x, z);
      if (t > maxTan && dist > 14) maxTan = t;
    }
  }
  // Is a point in plain sight from an eye (over the ground and the crowns between)?
  sightTo(ox, oz, eyeY, tx, tz, ty) {
    const d = Math.hypot(tx - ox, tz - oz), n = Math.floor(d / CELL), H = W.H, C = this.canopy;
    eyeY = Math.max(eyeY, H[cellIndex(ox, oz)] + 1.5);
    const want = (ty - eyeY) / d;
    for (let s = 2; s < n - 1; s++) {
      const f = s / n, x = ox + (tx - ox) * f, z = oz + (tz - oz) * f, k = cellIndex(x, z), dist = f * d;
      if ((H[k] + (dist > 16 ? C[k] : 0) - eyeY) / dist > want + 0.002) return false;
    }
    return true;
  }
  // a cell, and those within r cells of it, fixed in your head and on the map; how many were new. dist: how far off, for the
  // wash to roll out by (0: at once; the glasses' survey rolls out by itself)
  fix(k, r = 0, dist = 0) {
    const i0 = k % GRID, j0 = (k / GRID) | 0; let n = 0;
    for (let j = Math.max(0, j0 - r); j <= Math.min(GRID - 1, j0 + r); j++) for (let i = Math.max(0, i0 - r); i <= Math.min(GRID - 1, i0 + r); i++) {
      const c = j * GRID + i; if (this.seen[c] || (i - i0) ** 2 + (j - j0) ** 2 > r * r) continue;
      this.washFrom(c, dist); this.seen[c] = 1; n++;
    }
    return n;
  }
  // The gaze: what you are looking at goes on your map, and only that. A cone about the way you face (half its
  // width each side), out to maxD, a few dozen rays a frame swept back and forth across it. Returns how many
  // cells came new.
  // spread: what a far glimpse fixes round it, in metres per kilometre off (a ridge's face seen across the country
  // tells you the lie of that ridge). The field glasses do it their own way: glass.js survey
  gaze(ox, oz, eyeY, yaw, half, maxD, rays = 40, spread = 0) {
    let n = 0;
    const mark = (k, dist) => { n += this.fix(k, spread && dist >= 700 ? Math.min(7, Math.floor(dist / 1000 * spread / CELL)) : 0, dist); };
    for (let r = 0; r < rays; r++) {
      this.gazeCur = (this.gazeCur + 0.6180339) % 1; // (golden-ratio steps: the cone fills evenly whatever the count)
      const a = -yaw + (this.gazeCur * 2 - 1) * half; // (the view's yaw turns the other way to the compass's)
      this.ray(ox, oz, eyeY, a, maxD, mark);
    }
    return n;
  }
  // a cell new to you, so far off: its block starts to come in, if it has not already (later than the nearer ones: evenly
  // up the picture, not over the ground), as strongly as there is country in it you did not know
  washFrom(k, dist) {
    const w = this.wash, i = ((k % GRID) / WB) | 0, j = (((k / GRID) | 0) / WB) | 0, b = j * WN + i;
    if (w.born[b] >= 0) return;
    let fresh = 0;
    for (let q = 0; q < WB; q++) for (let p = 0; p < WB; p++) fresh += 1 - this.seen[(j * WB + q) * GRID + i * WB + p];
    w.born[b] = w.clock + 0.42 * Math.log(1 + dist / 60); w.amp[b] = fresh / (WB * WB); w.live.push(b);
  }
  // the wash comes in and settles (the texture goes up only while something is moving in it)
  updateWash(dt) {
    const w = this.wash; w.clock += dt;
    G.uWashK.value.z = w.live.length ? 1 : 0;
    if (!w.live.length) return;
    w.live = w.live.filter((b) => {
      const age = w.clock - w.born[b], a = w.amp[b] * 255;
      w.data[b * 2] = a * smoothstep(0, 0.5, age) * (1 - smoothstep(0.35, 1.3, age));  // the front, passing
      w.data[b * 2 + 1] = a * smoothstep(0.1, 0.8, age) * (1 - smoothstep(1.4, 3.6, age)); // what it leaves drawn, fading
      return age < 3.6;
    });
    this.washTex.needsUpdate = true;
  }
  // what in the cone could be named: places, the big creek, a fire's smoke (each once a look-out)
  sightings(ox, oz, eyeY, yaw, half, boost, named) {
    const g = this.game, out = [];
    const inCone = (x, z) => { const a = Math.atan2(x - ox, -(z - oz)); let d = a - -yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); return Math.abs(d) < half; };
    for (const s of W.sites) {
      if (g.discovered.has(s.id) || named.has(s.id)) continue;
      const d = Math.hypot(s.x - ox, s.z - oz);
      if (d > (SIGHT[s.kind] || 300) * boost || d < 20 || !inCone(s.x, s.z)) continue;
      if (s.kind === 'town' && g.townShows && !g.townShows(d)) continue; // (the depot is seen by its smoke or its lamp: navigation step 7)
      if (!this.sightTo(ox, oz, eyeY, s.x, s.z, (s.h ?? W.H[cellIndex(s.x, s.z)]) + 6)) continue;
      named.add(s.id); g.discovered.add(s.id);
      const t = SIGHT_TEXT[s.kind];
      if (t) out.push({ s, line: t(dirWord(s.x - ox, s.z - oz), d > 2500 ? 'far off' : d > 1200 ? 'a long walk' : 'not far') });
      else out.push({ s, line: null });
    }
    if (!named.has('creek')) {
      let best = null;
      for (const sg of W.segs) {
        if (sg.wa < 2.4) continue;
        const mx = (sg.ax + sg.bx) / 2, mz = (sg.az + sg.bz) / 2, d = Math.hypot(mx - ox, mz - oz);
        if (d > 2400 * boost || !inCone(mx, mz) || !this.seen[cellIndex(mx, mz)]) continue;
        if (!best || sg.wa > best.wa) best = sg;
      }
      if (best && this.sightTo(ox, oz, eyeY, (best.ax + best.bx) / 2, (best.az + best.bz) / 2, W.H[cellIndex((best.ax + best.bx) / 2, (best.az + best.bz) / 2)] + 1)) {
        named.add('creek');
        out.push({ line: `A big creek shines in the valley to the ${dirWord((best.ax + best.bx) / 2 - ox, (best.az + best.bz) / 2 - oz)}, running ${dirWord(best.bx - best.ax, best.bz - best.az)}.` });
      }
    }
    const F = g.fire;
    if (F && F.active && !named.has('smoke')) {
      for (const b of F.burning.values()) {
        const d = Math.hypot(b.x - ox, b.z - oz);
        if (d > 4000 || !inCone(b.x, b.z)) continue;
        named.add('smoke');
        out.push({ line: `Smoke to the ${dirWord(b.x - ox, b.z - oz)}, ${d > 1500 ? 'far off' : d > 600 ? 'a long walk' : 'close'} — a column of it, leaning ${dirWord(g.windVec.x, g.windVec.z)} with the wind. Fire.` });
        break;
      }
    }
    return out;
  }
  // the nearest tree you could climb, within r (for a word when you look out from where nothing shows)
  nearestClimb(P, r = 40) {
    let best = null, bd = r;
    this.game.colliders.query(P.x, P.z, r, (c) => { if (c.kind !== 2 || !c.climb || !this.topsWoods(c)) return; const d = Math.hypot(c.x - P.x, c.z - P.z); if (d < bd) { bd = d; best = c; } });
    return best ? { c: best, d: bd } : null;
  }

  // compact save: run-length encoded
  toJSON() {
    const out = [];
    let v = this.seen[0], n = 0;
    for (let k = 0; k < this.seen.length; k++) { if (this.seen[k] === v) n++; else { out.push(n); v = this.seen[k]; n = 1; } }
    out.push(n);
    return { first: this.seen[0], runs: out };
  }
  fromJSON(d) {
    if (!d || !d.runs) return;
    let v = d.first, k = 0;
    for (const n of d.runs) { this.seen.fill(v, k, k + n); k += n; v = 1 - v; }
  }
}

export { height };
