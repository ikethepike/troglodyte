// Finding your way the old way: the map only holds what you have seen. Walking reveals the
// ground around you (more in the open, little under the trees); getting up high — a rock
// overlook, a bald, a cliff edge, a fire tower, the top of a tall pine — and looking out casts a
// line-of-sight survey across the real terrain, with the forest canopy in the way.
import { W, GRID, CELL, HALF, cellIndex, forestDensity, height } from '../world/worldgen.js';
import { smoothstep, lerp } from '../util/noise.js';

const DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const dirWord = (dx, dz) => DIRS[((Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) % 8) + 8) % 8];

// how far each kind of place can be picked out by eye from high ground
const SIGHT = { bridge: 700, falls: 900, ford: 700, cave: 150, shelter: 250, town: 4200, lookout: 3200, ghosttown: 2200, quarry: 1800, homestead: 1000, overlook: 900, still: 250, camp: 300, shack: 450, spring: 120, start: 600, mill: 800, beaver: 600 };
const SIGHT_TEXT = {
  town: (d, far) => `Chimney smoke and a water tower down a long valley to the ${d}, ${far} — the railroad.`,
  lookout: (d, far) => `A fire tower on a knob to the ${d}, ${far}.`,
  ghosttown: (d, far) => `Rooftops in a valley bottom to the ${d}, ${far} — an old coal camp.`,
  quarry: (d, far) => `A pale scar of cut rock in a hillside to the ${d}, ${far}.`,
  homestead: (d, far) => `A clearing with a cabin roof to the ${d}, ${far}.`,
  bridge: (d, far) => `A thin line slung across the big river to the ${d}, ${far} — a footbridge.`,
  falls: (d, far) => `White water spilling over a ledge to the ${d}, ${far} — a waterfall.`,
  mill: (d, far) => `A millpond flashing in a hollow to the ${d}, ${far}, and a roof beside the dam.`,
  beaver: (d, far) => `Grey dead trees standing in still water to the ${d}, ${far} — a beaver pond.`,
  ford: (d, far) => `Down on the big river to the ${d}, the water breaks white over a gravel bar — shallow enough to wade.`,
};

export class Navigator {
  constructor(game) {
    this.game = game;
    this.seen = null;
    this.canopy = null;
  }
  init() {
    this.seen = new Uint8Array(GRID * GRID);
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
        if (tTop > maxTan) maxTan = tTop;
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
  climbableTree(P) {
    let best = null, bd = 1.9;
    this.game.colliders.query(P.x, P.z, 2, (c) => {
      if (c.kind !== 2 || !c.climb) return;
      const d = Math.hypot(c.x - P.x, c.z - P.z);
      if (d < bd) { bd = d; best = c; }
    });
    return best;
  }

  seenAt(x, z) { return this.seen[cellIndex(x, z)] === 1; }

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
