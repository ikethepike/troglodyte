// The woods from year to year while you are here (world/forest.js): each spring a year is told to them, with what burned and what blew
// down in it; the ground is planted again as it now stands. A scar closes over in ten or fifteen years, to poplar and birch
// and pine first, with the oaks coming again from the stump.
import { W, GRID, CELL, HALF } from '../world/worldgen.js';
import { Forest, FN, FC, standAt } from '../world/forest.js';
const SEASON = 6;
export class Succession {
  constructor(game) { this.game = game; this.F = null; this.fire = []; this.fell = new Set(); }
  init(seed) { this.F = new Forest(seed); this.tell(); }
  get yr() { return this.game.env.yearN || 0; }
  tell() { this.game.chunks.forest(this.F.pack()); }
  // (wildfire.js: a cell has burnt out)
  burnt(k) { this.fire.push(k); }
  update() { const y = this.yr; if (this.last === undefined) this.last = y; else if (y > this.last) { const n = y - this.last; this.last = y; this.run(n); } }
  // what blew down a good while back is out of the canopy for good (till then it lies as blowdown.js has it)
  fallen() {
    const B = this.game.blowdown, m = new Map(); if (!B) return []; for (const P of B.patches) { const id = `${P.x | 0},${P.z | 0},${P.day | 0}`; if (this.fell.has(id) || B.now - P.day < SEASON * 4) continue; this.fell.add(id); const R = P.a * 1.3; for (let z = P.z - R; z <= P.z + R; z += CELL) for (let x = P.x - R; x <= P.x + R; x += CELL) { const v = B.at(P, x, z); if (v > 0.1 && Math.abs(x) < HALF && Math.abs(z) < HALF) { const c = standAt(x, z); m.set(c, Math.min(0.95, (m.get(c) || 0) + v / 16)); } } } return [...m];
  }
  run(n) {
    const g = this.game, F = this.F; if (!F) return; const f = g.fire; F.year({ fire: this.fire, blow: this.fallen() }); this.fire = []; for (let k = 1; k < n; k++) F.year();
    let back = 0; for (let k = 0; k < f.state.length; k++) if (f.state[k] === 3 && F.closed(F.standOf(k))) { f.state[k] = 0; back++; } else if (n > 1 && f.state[k] === 2) f.state[k] = 3; if (back) { f.ver++; }
    this.tell(); g.chunks.replant(); this.back = back; return back;
  }
  // (powers.js)
  decade() { const g = this.game; g.env.yearN = this.last = this.yr + 10; g.env.day += SEASON * 40; this.run(10); g.toast?.('Ten years go over the woods.'); }
  toJSON() { return { ...this.F?.toJSON(), fire: this.fire, fell: [...this.fell], last: this.last }; }
  fromJSON(d) { this.fire = d?.fire || []; this.fell = new Set(d?.fell || []); this.last = d?.last ?? this.yr; if (d?.y) { this.F = Forest.fromJSON(this.game.seed, d); this.tell(); this.game.chunks.replant(); } } // (replant: what is loaded behind the title was planted as the world began)
}
