// The living country: what is born, what starves, what eats what. A pure model with no scene and no world
// queries, run over the coarse habitat map that ecology.js reads off the land (64 m cells: where the oaks are,
// the hemlock coves, the openings, the water, the burns).
//
//   browse   the twigs and green that deer live on: eaten down where a herd feeds, grown back in spring and
//            summer, not at all in winter, buried by deep snow (only the hemlock stands above it)
//   acorns   dropped in autumn, heavily one year in four and hardly at all one in three, the same over the
//            whole country: deer, turkeys, bears and squirrels all eat from the same ground, and it runs out
//   rabbits  a density on the map: brushy edges, openings, old fields and burns, wherever the deer have left
//            the browse. They breed all spring and summer and die all winter
//   squirrels  a density: the oak woods, and how many there are depends on last autumn's acorns
//   groups   herds, flocks, bears and coyote packs, each with a body condition (fat, 0..1) that what it eats
//            puts on and the season takes off. Thin animals starve and are caught, fat ones breed well
//
// Who eats whom: deer and rabbits eat the browse; coyotes live on rabbits and turn to deer when the rabbits
// fail, or the snow is deep, or there are fawns about or a thin deer to run down; bears eat green, berries,
// acorns, whatever lies dead, and fawns in early summer; turkeys lose most of their poults. Everything that
// dies lies where it fell and feeds the crows, the vultures, the pack and the bears.
//
// Each spring the yearlings go looking for room: a herd too big splits, the pack's young of last year leave
// for empty country, a sow's two-year-olds go off on their own. Empty ground is filled by them, not made.
// ecology.js adds the game to this (carcasses to butcher, your scent, your camp); tools/popsim.mjs runs it
// for decades.
import { clamp, mulberry32, hash2i } from '../util/noise.js';
import { GRID } from '../world/worldconst.js';

export const EN = GRID / 8;
export const SEASON_NAMES = ['spring', 'summer', 'autumn', 'winter'];
const SEED_N = { deer: 62, turkey: 19, bear: 6, coyote: 3 };     // groups at the start (2.4 deer groups to the km²)
const CAP_N = { deer: 125, turkey: 34, bear: 11, coyote: 5 };    // the most groups of each the country holds
const SPEED = { deer: 0.9, turkey: 0.5, bear: 0.8, coyote: 2.6 };// m/s, unseen, when it has somewhere to be
const RANGE = { deer: 520, turkey: 420, bear: 1400, coyote: 1100 }; // how far from home it will stray
const MEAT = { deer: 6, turkey: 2, rabbit: 1, squirrel: 1 };
const CB = 0.9, CA = 1.6;   // deer-days of browse in a cell at full growth per unit of its capacity; of acorns per unit of oak
const PACK_GAP = 1300;    // packs keep this far apart: one pack's country is not another's
const BEAT = 700, TERR = 10;   // a pack's country: what it hunts lies within BEAT m (TERR cells) of its den
// (a game day is about a fortnight of the animals' year: six to a season. Appetites are per game day: a coyote
// gets through some ten rabbits' worth in one, a deer carcass is thirty, a fawn eight)
const COY_NEED = 10, MEAT_FOOD = 5;
const hyp = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
const seasonOf = (y) => SEASON_NAMES[Math.floor(((y % 4) + 4) % 4)];

export class Web {
  constructor(half, daySeconds = 1200) {
    this.HALF = half; this.ECELL = (half * 2) / EN; this.DAY = daySeconds;
    const n = EN * EN, F = () => new Float32Array(n);
    this.oak = F(); this.hem = F(); this.open = F(); this.dens = F(); this.wat = F(); this.burn = F(); this.gap = F(); this.hot = new Uint8Array(n);
    this.brw = F(); this.acn = F(); this.rab = F(); this.sqr = F();
    this.groups = []; this.carcasses = []; this.nextId = 1;
    this.S = { y: 2.5, season: 'autumn', yearN: 0, hr: 8, feed: 1, night: 0, snow: 0, drought: 0, flood: 0, mast: 0.5, mastLast: 0.5 };
    this.seed = 1; this.R = Math.random; this._t = 0; this.lastY = null; this.dAcc = 0;
    this.tally = null; // (tools: deaths and births by cause, when an object is put here)
    this._blk = new Int32Array(1024);
    this.occ = { deer: new Uint8Array(n), turkey: new Uint8Array(n), bear: new Uint8Array(n), coyote: new Uint8Array(n) }; this.packs = [];
  }
  // who stands in which cell (for crowding), and where the packs are: once a tick
  occupy() {
    for (const k in this.occ) this.occ[k].fill(0);
    this.packs.length = 0;
    for (const G of this.groups) if (G.n > 0) { const o = this.occ[G.k], c = this.ci(G.x, G.z); if (o[c] < 255) o[c]++; if (G.k === 'coyote') this.packs.push(G); }
  }
  // ---- the map
  ci(x, z) { const E = this.ECELL, H = this.HALF; return clamp(Math.floor((z + H) / E), 0, EN - 1) * EN + clamp(Math.floor((x + H) / E), 0, EN - 1); }
  cx(c) { return -this.HALF + ((c % EN) + 0.5) * this.ECELL; }
  cz(c) { return -this.HALF + (((c / EN) | 0) + 0.5) * this.ECELL; }
  // the cells within r of cell c (a square), into this._blk → how many
  block(c, r) {
    const i0 = c % EN, j0 = (c / EN) | 0, B = this._blk; let k = 0;
    for (let j = Math.max(0, j0 - r); j <= Math.min(EN - 1, j0 + r); j++) for (let i = Math.max(0, i0 - r); i <= Math.min(EN - 1, i0 + r); i++) B[k++] = j * EN + i;
    return k;
  }
  now() { return this._t; }
  dry() { return true; }          // (ecology.js: not standing water)
  edge(c) { const d = this.dens[c]; return d > 0.25 && d < 0.7 ? 1 : 0; }
  // a hard-mast year: the oaks bear heavily about one autumn in four and fail about one in three, the same
  // year over the whole country, and everything that eats acorns lives by it
  mast(year = this.S.yearN) {
    const r = mulberry32(((this.seed | 0) * 31 + year * 7919 + 11) | 0)();
    return r < 0.3 ? 0.1 : r < 0.74 ? 0.5 : 1;
  }
  // what a cell can grow, at most: browse (deer-days per CB), rabbits and squirrels per cell
  capB(c) { return 0.12 + this.open[c] * 0.9 + this.edge(c) * 0.45 + Math.min(this.burn[c], 1.6) * 0.5 + this.gap[c] * 0.55 + this.dens[c] * 0.2 + this.hem[c] * 0.1; }
  capR(c) { const o = this.open[c], d = this.dens[c]; return (0.15 + o * 1.4 + this.edge(c) * 1.5 + Math.min(this.burn[c], 1) * 0.9 + this.gap[c] * 1.3 + (d < 0.8 ? this.wat[c] * 0.5 : 0)) * (0.3 + 0.7 * this.brw[c]); }
  capS(c) { return 0.1 + this.oak[c] * 2.6 * (0.25 + 0.75 * this.S.mastLast) + this.hem[c] * 0.4 + this.dens[c] * 0.3; }
  // the snow on a cell (a map in the game, ecology.js; one figure for the whole country in popsim)
  sn(c) { return this.snw ? this.snw[c] : this.S.snow; }
  acorns(c) { return this.oak[c] * this.S.mastLast * this.acn[c]; }
  // set the season's figures from where in the year it is (y: 0..4 from the first day of spring)
  calendar(y, yearN) {
    const S = this.S; S.y = ((y % 4) + 4) % 4; S.yearN = yearN; S.season = seasonOf(S.y);
    S.mast = this.mast(yearN); S.mastLast = S.y >= 2 ? S.mast : this.mast(yearN - 1);   // (spring and summer live on last autumn's)
  }

  // ---- what a cell is worth to an animal, now
  score(k, c) {
    if (this.hot[c]) return -6;
    const S = this.S, o = this.open[c], d = this.dens[c], hem = this.hem[c], w = this.wat[c], b = this.burn[c], e = this.edge(c), ac = this.acorns(c);
    let s;
    if (k === 'deer') {
      const sn = this.sn(c);
      if (sn > 0.55) s = hem * 2.2 + d * 0.4 + ac * 0.6 + this.brw[c] * 0.3 - (sn - 0.55) * 0.9;                    // yarded up: thermal cover, and what the hemlocks drop
      else if (S.feed) s = this.brw[c] * this.capB(c) * 1.4 + e * 0.3 + ac * 1.6 + w * (0.25 + S.drought * 1.2); // browse where it stands, mast, water in a dry spell
      else s = d * 0.9 + hem * 0.6 + (1 - o) * 0.2 + this.gap[c] * 0.5;                                                 // lying up in the thick stuff through the day
    } else if (k === 'turkey') s = ac * 1.8 + this.oak[c] * 0.25 + e * 0.5 + o * (S.season === 'summer' ? 0.7 : 0.2) + (this.sn(c) > 0.5 ? hem * 0.8 - 0.3 : 0);
    else if (k === 'bear') {
      if (S.season === 'spring') s = o + w * 0.5 + hem * 0.4;                // first green, the wet coves
      else if (S.season === 'summer') s = o * 0.8 + b + e * 0.6 + w * 0.2;   // berries: openings, edges, last year's burn
      else s = ac * 2.4 + (1 - S.mastLast) * (o * 0.9 + e * 0.4) + this.runAt(c) * (1.0 + 1.6 * (1 - S.mastLast));   // under the oaks; when they fail, wandering, and bold; and at the trout on their beds, the more if there are no acorns
    } else s = Math.min(this.rab[c], 3) * 0.45 + o * 0.25 + e * 0.25 + b * 0.2;   // coyote: where the rabbits are, and ground to run them on
    if (S.flood > 0.3) s -= w * S.flood * 1.5;
    return s;
  }

  // ---- seeding: groups put down on good ground, the maps at what they would hold
  seedGroups(rnd) {
    for (const k of Object.keys(SEED_N)) for (let i = 0; i < SEED_N[k]; i++) {
      let bx = 0, bz = 0, bs = -1e9;
      for (let t = 0; t < 14; t++) {
        const x = (rnd() - 0.5) * (this.HALF * 2 - 200), z = (rnd() - 0.5) * (this.HALF * 2 - 200);
        if (!this.dry(x, z)) continue;
        let s = this.score(k, this.ci(x, z)) + rnd() * 0.6;
        for (const G of this.groups) if (G.k === k && hyp(G.x, G.z, x, z) < (k === 'coyote' ? PACK_GAP * 1.3 : 160)) s -= k === 'coyote' ? 5 : 1;
        if (s > bs) { bs = s; bx = x; bz = z; }
      }
      const n = k === 'deer' ? 2 + Math.floor(rnd() * 4) : k === 'turkey' ? 3 + Math.floor(rnd() * 5) : k === 'coyote' ? 2 + Math.floor(rnd() * 3) : 1;
      this.groups.push(this.group(k, bx, bz, n, 0.6 + rnd() * 0.3, rnd));
    }
  }
  group(k, x, z, n, fat, rnd = this.R) {
    return { k, x, z, hx: x, hz: z, n, cool: 0, fed: 0, back: 0, live: false, fat, young: 0, pups: 0, cubs: 0, cubAge: 0, sow: k === 'bear' && rnd() < 0.55, denFat: fat, ate: 0 };
  }
  seedFields() {
    const S = this.S;
    for (let c = 0; c < EN * EN; c++) {
      this.brw[c] = S.season === 'winter' ? 0.55 : S.season === 'spring' ? 0.6 : 0.85;
      this.acn[c] = S.season === 'autumn' ? 0.9 : S.season === 'winter' ? 0.5 : S.season === 'spring' ? 0.15 : 0;
      this.rab[c] = this.capR(c) * 0.5; this.sqr[c] = this.capS(c) * 0.5;
    }
  }
  // a new group of k founded by animals leaving `from` (a herd's yearlings, a pack's dispersers, a sow's
  // grown cubs): an empty slot of its kind if there is one, on the best open ground r0..r1 away. → the group
  found(k, from, n, fat, r0 = 300, r1 = 1100) {
    let G = this.groups.find((o) => o.k === k && o.n <= 0 && !o.live);
    if (!G && this.groups.filter((o) => o.k === k).length >= CAP_N[k]) return null;
    let bx = 0, bz = 0, bs = -1e9;
    for (let t = 0; t < 16; t++) {
      const a = this.R() * 6.283, d = r0 + this.R() * (r1 - r0), x = from.x + Math.sin(a) * d, z = from.z + Math.cos(a) * d;
      if (Math.abs(x) > this.HALF - 80 || Math.abs(z) > this.HALF - 80 || !this.dry(x, z)) continue;
      let s = this.score(k, this.ci(x, z)) + this.R() * 0.3;
      for (const O of this.groups) if (O.k === k && O.n > 0 && O !== from) { const dd = hyp(O.x, O.z, x, z); if (k === 'coyote' ? hyp(O.hx, O.hz, x, z) < PACK_GAP : dd < 200) s -= k === 'coyote' ? 6 : 1; }
      if (s > bs) { bs = s; bx = x; bz = z; }
    }
    if (bs < (k === 'coyote' ? -2 : -5)) return null;   // (no room anywhere it looked: it leaves the country)
    if (!G) { G = this.group(k, bx, bz, n, fat); this.groups.push(G); }
    else Object.assign(G, this.group(k, bx, bz, n, fat), { at: G.at });
    this.count('born', k + ' group');
    return G;
  }
  count(what, k, n = 1) { if (this.tally) { const t = this.tally[what] || (this.tally[what] = {}); t[k] = (t[k] || 0) + n; } }

  // ---- the year's turnings, as the calendar passes them
  turn(y0, y1) {
    let d = y1 - y0; if (d < 0) d += 4;
    if (d <= 0 || d > 0.5) return;   // (a jump: a tool setting the season, a save from another year)
    const at = (t) => { let a = t - y0; if (a < 0) a += 4; return a > 0 && a <= d; };
    if (at(0)) this.onSpring();
    if (at(0.35)) this.onWhelp();
    if (at(0.55)) this.onDisperse();
    if (at(1)) this.onBirth();
    if (at(2)) this.onAutumn();
    if (at(3)) this.onWinter();
    if (at(3.5) || at(1.5)) this.onDrift(at(1.5));
  }
  // out of the dens: a sow comes out with this winter's cubs, or with last year's, grown
  onSpring() {
    for (const G of this.groups) {
      if (G.k !== 'bear' || G.n <= 0) continue;
      if (G.cubs > 0) { let s = 0; for (let i = 0; i < G.cubs; i++) if (this.R() < 0.55 + 0.45 * G.denFat) s++; this.count('died', 'cub (den)', G.cubs - s); G.cubs = s; G.cubAge = 1; }
      else if (G.sow && G.denFat > 0.55) { G.cubs = 1 + (G.denFat > 0.72 ? 1 : 0) + (G.denFat > 0.9 && this.R() < 0.3 ? 1 : 0); G.cubAge = 0; this.count('born', 'bear cub', G.cubs); }
    }
  }
  // coyote pups, in a den on a south slope: more of them in a year of plenty
  onWhelp() {
    for (const G of this.groups) if (G.k === 'coyote' && G.n >= 2 && G.fat > 0.2) { G.pups = Math.max(1, Math.round(1 + G.fat * 6 + (this.R() - 0.5) * 2)); this.count('born', 'coyote pup', G.pups); }
  }
  // the yearlings go looking for room: a herd or a flock grown too big for its ground splits
  onDisperse() {
    for (const G of [...this.groups]) {
      if (G.n <= 0 || G.live) continue;
      if ((G.k === 'deer' && G.n >= 7) || (G.k === 'turkey' && G.n >= 14)) {
        const m = Math.floor(G.n * (G.k === 'deer' ? 0.35 : 0.4)), N = this.found(G.k, G, m, G.fat, 250, 1000);
        G.n -= m; if (!N) this.count('died', G.k + ' (left the country)', m);
      }
    }
  }
  // fawns in the tall grass; poults under the hen; a sow's two-year-olds turned off on their own
  onBirth() {
    for (const G of [...this.groups]) {
      if (G.n <= 0) continue;
      if (G.k === 'deer' && G.n >= 2) {
        const does = Math.max(1, Math.round(G.n * 0.55)), per = G.fat < 0.3 ? 0.3 : 0.5 + G.fat * 1.1;
        let f = 0; for (let i = 0; i < does; i++) f += Math.floor(per + this.R());
        G.young = f; G.n += f; this.count('born', 'fawn', f);
      } else if (G.k === 'turkey' && G.n >= 2) {
        const hens = Math.max(1, Math.round(G.n * 0.5)), wet = hash2i(this.S.yearN, this.seed | 0, 43), p = Math.round(hens * Math.max(0, G.fat - 0.25) * 8 * (1.2 - wet * 0.7) * (0.7 + this.R() * 0.6));   // (a cold wet spring drowns the broods)
        G.young = p; G.n += p; this.count('born', 'poult', p);
      } else if (G.k === 'bear' && G.cubs > 0 && G.cubAge >= 1) {
        for (let i = 0; i < G.cubs; i++) { const N = this.found('bear', G, 1, 0.4, 600, 2000); if (!N) this.count('died', 'bear (left the country)'); }
        G.cubs = 0; G.cubAge = 0;
      }
    }
  }
  // the year's young are grown enough to count as the herd's, the pack's; the acorns come down
  onAutumn() {
    for (const G of this.groups) {
      if (G.k === 'deer' || G.k === 'turkey') G.young = 0;
      if (G.k === 'coyote' && G.pups > 0) {
        G.n += G.pups; G.pups = 0;
        if (G.n > 7) { const m = G.n - 6; G.n = 6; this.leave(G, m); }
      }
    }
    this.acn.fill(1);
  }
  // into the dens; and the pack's young of the year go off to find a country of their own
  onWinter() {
    for (const G of this.groups) {
      if (G.k === 'bear') G.denFat = G.fat;
      if (G.k === 'coyote' && G.n > 4) { const m = G.n - 3; G.n = 3; this.leave(G, m); }
    }
  }
  leave(G, m) {
    const N = m >= 2 && G.fat > 0.15 ? this.found('coyote', G, 2, G.fat * 0.8, PACK_GAP, 2600) : null;
    this.count('died', 'coyote (left the country)', m - (N ? 2 : 0));
  }
  // in over the ridges from the country round about, if this one has emptied
  onDrift(summer = false) {
    const live = (k) => this.groups.filter((G) => G.k === k && G.n > 0).length;
    const edge = () => { const a = this.R() * 6.283, r = this.HALF - 150; return { x: clamp(Math.sin(a) * r * 1.4, -r, r), z: clamp(Math.cos(a) * r * 1.4, -r, r) }; };
    if (live('coyote') === 0 || (live('coyote') < 2 && this.R() < 0.3)) this.found('coyote', edge(), 2, 0.5, 0, 600);
    if (summer) return;
    // a lone coyote howls up a mate over the winter, one of its own country's or a wanderer's
    for (const G of this.groups) if (G.k === 'coyote' && G.n === 1 && this.R() < 0.7) { G.n = 2; this.count('born', 'coyote (a mate came in)'); }
    if (live('deer') < 18) this.found('deer', edge(), 3, 0.5, 0, 500);
    if (live('turkey') < 5) this.found('turkey', edge(), 5, 0.5, 0, 500);
    if (live('bear') < 3 && this.R() < 0.5) this.found('bear', edge(), 1, 0.5, 0, 800);
  }

  // ---- the days: the maps grow and are eaten, each group eats, fattens or thins, and some die
  tick(days) {
    if (days <= 0) return;
    this._t += this.spinning ? days : 0;
    if (this.lastY !== null) this.turn(this.lastY, this.S.y);
    this.lastY = this.S.y;
    this.fields(days);
    for (const G of this.groups) if (G.n > 0) this.life(G, days);
    this.occupy();
  }
  fields(days) {
    const S = this.S, se = S.season, dr = S.drought;
    const gB = { spring: 0.32, summer: 0.2 * (1 - dr * 0.6), autumn: 0.04, winter: 0 }[se];
    const rR = { spring: 0.2, summer: 0.14 * (1 - dr * 0.5), autumn: 0, winter: -0.035 - S.snow * 0.05 }[se];
    const rS = { spring: 0.11, summer: 0.1, autumn: 0.02, winter: -0.02 - (1 - S.mastLast) * 0.06 - S.snow * 0.02 }[se];
    const aD = { spring: 0.15, summer: 0.6, autumn: 0.02, winter: 0.05 }[se];
    const flood = S.flood > 0.5 ? S.flood * 0.5 : 0;
    for (let c = 0; c < EN * EN; c++) {
      this.brw[c] += gB * (1 - this.brw[c]) * days;
      this.acn[c] -= aD * this.acn[c] * days;
      const kr = this.capR(c), ks = this.capS(c);
      let r = this.rab[c], s = this.sqr[c];
      // (hawks, owls, foxes, weasels take a steady share - in the game the cats, foxes and big owls are out there one by one: hunters.js -; a few always come in from the next hollow)
      r += ((rR > 0 ? rR * (1 - r / kr) : rR) * r - (this.hunters ? 0.005 : 0.012) * r + 0.004 * kr) * days;
      s += ((rS > 0 ? rS * (1 - s / ks) : rS) * s - 0.008 * s + 0.003 * ks) * days;
      if (this.hot[c]) { r *= 1 - Math.min(1, 4 * days); s *= 1 - Math.min(1, 4 * days); this.brw[c] *= 1 - Math.min(1, 4 * days); }
      if (flood && this.wat[c]) r *= 1 - Math.min(1, flood * days * 4);
      this.rab[c] = r > 0 ? r : 0; this.sqr[c] = s > 0 ? s : 0;
    }
  }
  life(G, days) {
    if (G.k === 'deer') this.lifeDeer(G, days);
    else if (G.k === 'turkey') this.lifeTurkey(G, days);
    else if (G.k === 'bear') this.lifeBear(G, days);
    else this.lifeCoyote(G, days);
  }
  // so many of a group die at a rate per day (young first when they are the ones dying) → how many
  deaths(G, h, days, by, young = false) {
    let d = 0; const p = h * days, m = young ? G.young : G.n;
    for (let i = 0; i < m; i++) if (this.R() < p) d++;
    if (!d) return 0;
    if (G.live) return 0;            // (not under your eyes: what you are watching dies of what you see)
    for (let i = 0; i < d && G.n > 0; i++) {
      if (young) { G.young = Math.max(0, G.young - 1); G.n--; this.count('died', `${G.k === 'deer' ? 'fawn' : 'poult'} (${by})`); }
      else this.die(G, by);
    }
    return d;
  }
  // what a herd eats off the ground round it: acorns first, then browse → the share of its need it got
  graze(G, need, acornShare, snowCut, browse = true) {
    const n = this.block(this.ci(G.x, G.z), 1), B = this._blk, S = this.S;
    let br = 0, ac = 0;
    for (let i = 0; i < n; i++) { const c = B[i]; br += this.brw[c] * this.capB(c) * CB * (snowCut ? Math.max(1 - this.sn(c) * 0.8, this.hem[c] * 0.6) : 1); ac += this.acorns(c) * CA; }
    const eA = Math.min(ac * 0.5, need * acornShare), eB = browse ? Math.min(br * 0.5, need - eA) : 0;
    if (ac > 0 && eA > 0) { const f = 1 - eA / ac; for (let i = 0; i < n; i++) this.acn[B[i]] *= f; }
    if (br > 0 && eB > 0) { const f = 1 - eB / br; for (let i = 0; i < n; i++) this.brw[B[i]] *= f; }
    this._ateA = eA;
    return need > 0 ? (eA + eB) / need : 1;
  }
  lifeDeer(G, days) {
    const S = this.S, se = S.season, I = this.graze(G, G.n * days, 0.5, true);
    G.I = G.I === undefined ? I : G.I + (I - G.I) * Math.min(1, days * 4);   // (how well it has been eating, lately)
    const cost = { spring: 0.03, summer: 0.032 + (G.young ? 0.01 : 0), autumn: 0.026, winter: 0.04 + this.sn(this.ci(G.x, G.z)) * 0.04 }[se];
    const gain = 0.085 * I * (se === 'winter' ? 0.6 : se === 'autumn' ? 1.1 : 1);
    G.fat = clamp(G.fat + (gain - cost) * days, 0, 1);
    if (G.young) this.deaths(G, 0.05 * this.pressure(G), days, 'bobcat, fox, dogs and sickness', true);
    this.deaths(G, 0.005 + (G.fat < 0.35 ? (0.35 - G.fat) * 0.5 : 0), days, G.fat >= 0.35 ? 'age, accident and the hunters' : se === 'winter' || this.sn(this.ci(G.x, G.z)) > 0.4 ? 'winter' : 'starved');
  }
  lifeTurkey(G, days) {
    const S = this.S, se = S.season, c = this.ci(G.x, G.z);
    this.graze(G, G.n * 0.25 * days, 1, true, false);
    const bugs = se === 'summer' || se === 'spring' ? 0.45 + 0.4 * (this.open[c] + this.edge(c)) : 0.3 * (1 - this.sn(c) * 0.6);   // (grasshoppers and seed; in winter, fern and the green at the springs)
    const I = clamp(bugs + (this._ateA / (G.n * 0.25 * days || 1)) * 0.8 + (this.sn(c) > 0.5 ? this.hem[c] * 0.15 : 0), 0, 1) * 20 / (20 + G.n);   // (a big flock scratches the same leaves)
    G.I = G.I === undefined ? I : G.I + (I - G.I) * Math.min(1, days * 4);
    const cost = { spring: 0.035, summer: 0.03, autumn: 0.025, winter: 0.035 + this.sn(c) * 0.06 }[se];
    G.fat = clamp(G.fat + (0.08 * I - cost) * days, 0, 1);
    if (G.young) this.deaths(G, 0.13 * this.pressure(G), days, 'weather, foxes and owls', true);
    this.deaths(G, 0.012 + (G.fat < 0.3 ? (0.3 - G.fat) * 0.6 : 0), days, se === 'winter' ? 'winter' : 'starved');
  }
  lifeBear(G, days) {
    const S = this.S, se = S.season;
    if (se === 'winter') {
      // denned: living off what it put on in the autumn, and a sow nursing
      G.fat = clamp(G.fat - (0.045 + G.cubs * 0.006) * days, 0, 1);
      if (G.fat < 0.08) this.deaths(G, (0.08 - G.fat) * 2, days, 'starved in the den');
      return;
    }
    const c = this.ci(G.x, G.z), o = this.open[c], e = this.edge(c);
    let I;
    if (se === 'spring') I = clamp((o + this.wat[c] * 0.5 + this.hem[c] * 0.4) * 0.6, 0, 0.7);
    else if (se === 'summer') I = clamp(o * 0.6 + Math.min(this.burn[c], 1.6) * 0.7 + e * 0.3, 0, 0.8);
    else { const need = 2.5 * days; this.graze(G, need, 1, false, false); I = clamp(this._ateA / need + (1 - S.mastLast) * (o * 0.3 + e * 0.15) + this.runAt(c) * 0.5, 0, 1); this.fishFor(G, days); }   // (when the oaks fail, there is nothing much else but the trout)
    const gain = { spring: 0.05, summer: 0.07, autumn: 0.17 }[se];
    G.fat = clamp(G.fat + (gain * I - 0.03) * days, 0, 1);
    // fawns, lying hidden in the grass in their first weeks: a bear quarters the openings for them
    if (S.y > 0.75 && S.y < 1.6) {
      for (const D of this.groups) {
        if (D.k !== 'deer' || D.young <= 0 || D.live || hyp(D.x, D.z, G.x, G.z) > 450) continue;
        const k = Math.min(D.young, this.draw(D.young, 0.1 * (1.2 - G.fat), days));
        if (k) { D.young -= k; D.n -= k; G.fat = Math.min(1, G.fat + 0.02 * k); this.count('died', 'fawn (bear)', k); }
      }
    }
    if (G.cubs) { const d = this.draw(G.cubs, (G.cubAge ? 0.01 : 0.03) + (G.fat < 0.3 ? 0.03 : 0), days); if (d) { G.cubs -= d; this.count('died', 'bear cub', d); } }
    this.deaths(G, 0.006 + (G.fat < 0.12 ? (0.12 - G.fat) * 0.6 : 0), days, G.fat < 0.12 ? 'starved' : 'old age and accident');
  }
  lifeCoyote(G, days) {
    const S = this.S, need = (G.n + G.pups * 0.6) * COY_NEED * days, hunger = 1 - G.fat, effort = 0.5 + 0.7 * hunger, pk = G.n / 4;
    // rabbits over the pack's country, caught as fast as they can be found: more of them, more caught, up to
    // what a coyote can run down and eat (Holling's disc: searching, then handling each one). So a pack holds
    // down the rabbits of its own country, and the ground between packs is where they stay thick
    const n = this.block(this.ci(G.hx, G.hz), TERR), B = this._blk;
    let sr = 0, ss = 0, oe = 0; for (let i = 0; i < n; i++) { sr += this.rab[B[i]]; ss += this.sqr[B[i]]; oe += this.open[B[i]] + this.edge(B[i]) * 0.6; }
    const R = sr / n, Sq = ss / n, snow = S.snow > 0.5 ? 0.7 : 1; // (rabbits keep under the brush in deep snow)
    // mice and voles in the grass: the bread and butter, never many at a time, hard to get at under deep snow
    const mice = G.n * 6 * clamp(0.4 + oe / n * 1.2, 0, 1) * (S.snow > 0.5 ? 0.35 : S.season === 'winter' ? 0.7 : 1) * effort * days;
    const cr = Math.min(sr * 0.5, G.n * (24 * R / (1 + 24 * R / 15)) * effort * snow * days);
    const cs = Math.min(ss * 0.3, G.n * (6 * Sq / (1 + 6 * Sq / 4)) * effort * 0.3 * days);
    if (cr > 0) { const f = 1 - cr / sr; for (let i = 0; i < n; i++) this.rab[B[i]] *= f; }
    if (cs > 0) { const f = 1 - cs / ss; for (let i = 0; i < n; i++) this.sqr[B[i]] *= f; }
    this.count('died', 'rabbit (coyote)', cr); this.count('died', 'squirrel (coyote)', cs);
    G.ate += cr + cs * 0.7 + mice;
    // and whatever on its beat is easy: fawns lying out in their first summer, a thin deer, a deer floundering
    // in deep snow, poults, a hen off the roost. Fed, it takes the easy ones; hungry, it runs the hard ones too
    if (!G.live) for (const O of this.groups) {
      if (O.n <= 0 || O.live || (O.k !== 'deer' && O.k !== 'turkey')) continue;
      const d = hyp(O.x, O.z, G.hx, G.hz); if (d > (O.k === 'deer' ? BEAT : BEAT * 0.8)) continue;
      if (O.k === 'deer') {
        if (O.young > 0 && S.y > 0.9 && S.y < 2) { const k = Math.min(O.young, this.draw(O.young, 0.2 * pk * (0.5 + hunger), days)); if (k) { O.young -= k; O.n -= k; G.ate += 8 * k; this.count('died', 'fawn (coyote)', k); } }
        const k = this.draw(O.n - O.young, 0.02 * pk * (0.2 + 2 * hunger * hunger) * this.vuln(O), days);
        for (let i = 0; i < k && O.n > 0; i++) { const c = this.die(O, 'coyote'); G.ate += 12; if (c) c.meat = 4; G.fed = this.now() + 0.6; this.onKill?.(G, O); }
      } else {
        if (O.young > 0) { const k = Math.min(O.young, this.draw(O.young, 0.12 * pk * (0.5 + hunger), days)); if (k) { O.young -= k; O.n -= k; G.ate += 1.5 * k; this.count('died', 'poult (coyote)', k); } }
        const k = this.draw(O.n - O.young, 0.008 * pk * (0.3 + hunger), days);
        for (let i = 0; i < k && O.n > 0; i++) { this.die(O, 'coyote'); G.ate += 3; }
      }
    }
    const r = Math.min(G.ate / (need || 1), 1.5); G.ate = 0;
    G.fat = clamp(G.fat + (r - 1) * 0.11 * days, 0, 1);
    // (lean times show first in the pups: fewer born, fewer raised; a grown coyote mostly gets by)
    if (G.pups) { const d = this.draw(G.pups, 0.012 + (G.fat < 0.5 ? (0.5 - G.fat) * 0.6 : 0), days); if (d) { G.pups -= d; this.count('died', 'coyote pup', d); } }
    this.deaths(G, 0.0035 + (G.fat < 0.15 ? (0.15 - G.fat) * 0.5 : 0), days, G.fat < 0.15 ? 'starved' : 'mange, cars of old, accident');
  }

  // ---- moving on the map: toward the best ground in reach (fire, meat, a pack's hunt come first)
  moveGroup(G, dt) {
    const S = this.S, days = dt / this.DAY;
    if (G.live || G.n <= 0) return;
    if (G.k === 'bear' && S.season === 'winter') return;     // denned
    const c = this.ci(G.x, G.z), i0 = c % EN, j0 = (c / EN) | 0, E = this.ECELL, H = this.HALF;
    if (G.k === 'deer') {
      let p = 0, by = '';
      if (this.hot[c]) { p = 8; by = 'fire'; }                                    // overrun by the front
      else if (S.flood > 0.5 && this.wat[c]) { p = 1.2 * S.flood; by = 'flood'; }  // taken crossing a river in spate
      if (p && this.R() < p * days) this.die(G, by);
      if (G.n <= 0) return;
    }
    let tx = G.x, tz = G.z, sp = SPEED[G.k], go = false;
    // fire in this cell or the next: straight away from it, fast
    let fx = 0, fz = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const i = i0 + di, j = j0 + dj; if (i >= 0 && j >= 0 && i < EN && j < EN && this.hot[j * EN + i]) { fx -= di || (this.R() - 0.5); fz -= dj || (this.R() - 0.5); } }
    if (fx || fz) { const l = Math.hypot(fx, fz) || 1; tx = G.x + fx / l * 200; tz = G.z + fz / l * 200; sp *= 4; go = true; }
    else if (G.k === 'coyote' && this.packPlan(G, days)) { tx = G.tx; tz = G.tz; go = true; }
    else {
      // meat on the wind (or yours: ecology.js) will pull a bear off its feed
      const C = G.k === 'bear' ? this.carrion(G.x, G.z, 600) : null, R = G.k === 'bear' && !C ? this.reach(G.x, G.z) : null;
      if (C) { tx = C.x; tz = C.z; go = hyp(tx, tz, G.x, G.z) > 8; }
      else if (R && hyp(R.x, R.z, G.x, G.z) > 70) { tx = R.x; tz = R.z; go = true; }
      else if (this.lured(G)) { tx = G.lure.x; tz = G.lure.z; go = true; }
      else {
        // (deer keep off the ground a pack is working; packs keep out of each other's country)
        const packs = G.k === 'deer' || G.k === 'coyote' ? this.packs : null, occ = this.occ[G.k];
        let bs = -1e9, bi = c;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const i = i0 + di, j = j0 + dj;
          if (i < 1 || j < 1 || i >= EN - 1 || j >= EN - 1) continue;
          const cc = j * EN + i, cx = -H + (i + 0.5) * E, cz = -H + (j + 0.5) * E;
          let s = this.score(G.k, cc) - (di || dj ? 0.15 : 0) - (hyp(cx, cz, G.hx, G.hz) / RANGE[G.k]) ** 2;
          if (G.k !== 'coyote') s -= Math.max(0, occ[cc] - (cc === c ? 1 : 0)) * 0.35;   // room for only so many
          if (packs) for (const K of packs) if (K !== G && (G.k === 'deer' ? hyp(K.x, K.z, cx, cz) < 260 : hyp(K.hx, K.hz, cx, cz) < PACK_GAP * 0.6)) s -= G.k === 'deer' ? 0.4 : 1.5;
          if (s > bs) { bs = s; bi = cc; }
        }
        // eaten out where it stands: it goes looking further, for ground nobody has been on, and in the end
        // shifts its whole range there (a herd's home is where the food was)
        if ((G.k === 'deer' || G.k === 'turkey') && (G.I ?? 1) < 0.55) {
          for (let t = 0; t < 10; t++) {
            const a = this.R() * 6.283, r = (2 + this.R() * 4) * E, x = G.x + Math.sin(a) * r, z = G.z + Math.cos(a) * r;
            if (Math.abs(x) > H - 80 || Math.abs(z) > H - 80) continue;
            const cc = this.ci(x, z), s = this.score(G.k, cc) - occ[cc] * 0.35 - (hyp(x, z, G.hx, G.hz) / (RANGE[G.k] * 2)) ** 2 - 0.1;
            if (s > bs) { bs = s; bi = cc; }
          }
          G.hx += (G.x - G.hx) * Math.min(1, days * 0.5); G.hz += (G.z - G.hz) * Math.min(1, days * 0.5);
        }
        if (bi !== c) {
          // (each group keeps to its own corner of a cell, so they don't stack)
          const ox = ((Math.abs(G.hx) * 7.3) % 1) * E * 0.3, oz = ((Math.abs(G.hz) * 5.1) % 1) * E * 0.3;
          tx = -H + ((bi % EN) + 0.5) * E + ox; tz = -H + (((bi / EN) | 0) + 0.5) * E + oz; go = true;
        }
      }
    }
    if (!go) return;
    const d = hyp(tx, tz, G.x, G.z), step = Math.min(d, sp * dt);
    if (d > 1) { G.x = clamp(G.x + (tx - G.x) / d * step, -H + 60, H - 60); G.z = clamp(G.z + (tz - G.z) / d * step, -H + 60, H - 60); }
  }
  runAt() { return 0; }      // (ecology.js: trout spawning, 0..1: creek.js)
  fishFor() {}               // (ecology.js: what a bear takes off a bed)
  pressure() { return 1; }   // (ecology.js: the cats, foxes and owls really about, on a herd's fawns or a flock's poults)
  reach() { return null; }   // (ecology.js: your scent, your hung bag)
  lured() { return false; }  // (ecology.js: the director's nudge)
  // where the pack is bound tonight (G.tx, G.tz); unseen, it may make its kill. A fed pack keeps to its
  // rabbits; a hungry one runs deer, and takes the fawns, the thin and the snowbound first.
  packPlan(G, days) {
    const S = this.S, now = this.now(), hunger = 1 - G.fat;
    const C = this.carrion(G.x, G.z, 900);
    if (C) { G.tx = C.x; G.tz = C.z; return hyp(C.x, C.z, G.x, G.z) > 10; }
    if (!S.night && G.fat > 0.25) { G.tx = G.hx; G.tz = G.hz; return hyp(G.hx, G.hz, G.x, G.z) > 30; }   // laid up by day (unless starving)
    // hungry, it goes where the deer are weakest; fed, it works its rabbit ground (lifeCoyote does the killing)
    if (now > G.fed && hunger > 0.35) {
      let D = null, bv = 0;
      for (const O of this.groups) {
        if (O.k !== 'deer' || O.n <= 0) continue;
        const d = hyp(O.x, O.z, G.x, G.z); if (d > 900) continue;
        const v = this.vuln(O) / (1 + d / 250);
        if (v > bv) { bv = v; D = O; }
      }
      if (D) { G.tx = D.x; G.tz = D.z; return hyp(D.x, D.z, G.x, G.z) > 40; }
    }
    if (days > 0 && (G.huntT = (G.huntT || 0) - days) <= 0) {
      G.huntT = 0.25;
      let bs = -1e9; const c0 = this.ci(G.hx, G.hz), n = this.block(c0, TERR), B = this._blk;
      for (let k = 0; k < 10; k++) { const c = B[Math.floor(this.R() * n)], s = this.rab[c] + this.R() * 0.2; if (s > bs) { bs = s; G.tx = this.cx(c); G.tz = this.cz(c); } }
    }
    return G.tx !== undefined && hyp(G.tx, G.tz, G.x, G.z) > 30;
  }
  // how easily a herd gives up one of its own: fawns in their first summer, a thin deer, deep snow
  vuln(D) {
    const S = this.S;
    if (D.young > 0 && S.y > 0.9 && S.y < 2) return 2.2;
    return (D.fat < 0.4 ? 1 + (0.4 - D.fat) * 8 : 0.35) * (this.sn(this.ci(D.x, D.z)) > 0.5 ? 3 : 1);
  }
  // how many of m die at a rate h per day over `days` (each its own chance)
  draw(m, h, days) { let d = 0; const p = h * days; for (let i = 0; i < m; i++) if (this.R() < p) d++; return d; }
  // one of a group dies: the group is one fewer, and there is a carcass (of the things that leave one you can find)
  die(G, by, x = G.x, z = G.z) {
    G.n = Math.max(0, G.n - 1);
    if (G.young > G.n) G.young = G.n;
    if (G.n <= 0) G.back = this.now() + 2 + this.R() * 3;
    this.count('died', `${G.k} (${by})`);
    if (G.k !== 'deer' && G.k !== 'turkey') return null;
    for (let t = 0; t < 6 && !this.dry(x, z) && by !== 'flood'; t++) { x = G.x + (this.R() - 0.5) * 50; z = G.z + (this.R() - 0.5) * 50; }
    return this.addCarcass(G.k, x, z, by);
  }
  nearestN(k, x, z, r, ok = null) {
    let best = null, bd = r;
    for (const G of this.groups) { if (G.k !== k || G.n <= 0 || (ok && !ok(G))) continue; const d = hyp(G.x, G.z, x, z); if (d < bd) { bd = d; best = G; } }
    return best;
  }

  // ---- carcasses: meat goes off with warmth and time, and is eaten, by crows and vultures in daylight, far
  // faster by the pack or a bear once they have found it. What they eat off it is what feeds them.
  addCarcass(k, x, z, by = '', y = 0) {
    const c = { id: this.nextId++, k, x, z, y, rot: 0, meat: MEAT[k] || 1, hide: k === 'deer' ? 1 : 0, by, cut: 0, st: -1, gone: false, vis: null };
    this.carcasses.push(c);
    if (this.carcasses.length > 32) this.drop(this.spare());
    return c;
  }
  // which to forget when there are too many: the stalest (ecology.js: the one furthest from you, not in view)
  spare() { let b = this.carcasses[0], bs = -1; for (const c of this.carcasses) { const s = c.rot + (c.meat < 0.3 ? 10 : 0); if (s > bs) { bs = s; b = c; } } return b; }
  drop(c) { c.gone = true; const i = this.carcasses.indexOf(c); if (i >= 0) this.carcasses.splice(i, 1); }
  rotAndEat(days, temp, day) {
    for (let i = this.carcasses.length - 1; i >= 0; i--) {
      const c = this.carcasses[i], small = c.k !== 'deer';
      c.rot += clamp((temp(c) + 1) / 16, 0.04, 1.8) * days;          // a day at 15°, a week at freezing, all winter under snow
      if (c.meat > 0) {
        let eat = day && c.rot > 0.05 ? (small ? 1.5 : 0.9) : 0, eaters = null;
        for (const G of this.groups) if ((G.k === 'coyote' || G.k === 'bear') && G.n > 0 && !(G.k === 'bear' && this.S.season === 'winter') && hyp(G.x, G.z, c.x, c.z) < 45) { const r = G.k === 'bear' ? 10 : 2.5 * G.n; eat += r; (eaters || (eaters = [])).push(G, r); }
        const m0 = c.meat; c.meat = Math.max(0, c.meat - eat * days);
        if (eaters && eat > 0) for (let q = 0; q < eaters.length; q += 2) { const G = eaters[q], got = (m0 - c.meat) * eaters[q + 1] / eat; if (G.k === 'coyote') G.ate += got * MEAT_FOOD; else G.fat = Math.min(1, G.fat + got * 0.012); }
      }
      if (small ? c.meat <= 0 || c.rot > 4 : c.rot > 14) { this.drop(c); continue; }
      this.relabel?.(c);
    }
  }
  // the nearest carcass worth going to within r (birds: what vultures and crows would be on by day)
  carrion(x, z, r, birds = false) {
    let best = null, bd = r;
    for (const c of this.carcasses) {
      if (c.meat < 0.3 || (birds ? c.cached || c.rot < 0.03 || c.rot > 6 : c.rot > 5)) continue;   // (what a cat has raked over, no bird sees)
      const d = hyp(c.x, c.z, x, z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }

  // ---- years gone by, run fast: the country as the walker finds it is the end of a story, not the start of
  // one (a rabbit year with the pack fat and lazy, or the year after, with it lean and bold). Ends at y1 in
  // year yearN1, at the clock time t1 (days). Seeded: the same world has had the same years.
  spinUp(years, y1, yearN1, t1, opt = {}) {
    const rnd = mulberry32(((this.seed | 0) * 131 + 977) | 0), R0 = this.R, S = this.S;
    this.R = rnd; this.spinning = true;
    const step = opt.step || 0.25, n = Math.round(years * 24 / step);
    let y = y1 - years * 4, yN = yearN1 - years;
    while (y < 0) y += 4;
    this._t = t1 - years * 24; this.lastY = null;
    const hr0 = opt.hr ?? 0;
    for (let s = 0; s < n; s++) {
      const was = y; y = (y + step / 6) % 4; if (y < was) yN++;
      this.calendar(y, yN);
      this.weather(y, yN);
      S.hr = (hr0 + s * step * 24) % 24; S.feed = S.hr < 9.5 || S.hr > 16.5 ? 1 : 0; S.night = S.hr < 6 || S.hr > 19 ? 1 : 0;
      this.tick(step);
      for (const G of this.groups) this.moveGroup(G, step * this.DAY);
      this.rotAndEat(step, (c) => ({ spring: 10, summer: 22, autumn: 9, winter: -4 }[S.season]), !S.night);
      opt.each?.(s, y, yN);
    }
    this.R = R0; this.spinning = false; this._t = t1;
  }
  // (the spin-up's weather: a winter's snow and a summer's drought, by the year, the same for a seed)
  weather(y, yN) {
    const S = this.S, sev = hash2i(yN, this.seed | 0, 41), dry = hash2i(yN, this.seed | 0, 42);
    S.snow = y >= 2.85 ? clamp(sev * 1.35 - 0.15, 0, 1) * clamp(Math.sin(Math.PI * (y - 2.85) / 1.25) * 1.6, 0, 1) : 0;
    S.drought = (y >= 1 && y < 3) && dry > 0.72 ? (dry - 0.72) * 3.5 : 0;
    S.flood = 0;
  }
  // a census: heads of each kind, groups, mean condition, rabbits and squirrels on the map
  census() {
    const o = { deer: 0, fawn: 0, turkey: 0, bear: 0, cub: 0, coyote: 0, pup: 0, packs: 0, herds: 0, fatDeer: 0, fatCoy: 0, fatBear: 0, rabbit: 0, squirrel: 0, browse: 0 };
    let nd = 0, nc = 0, nb = 0;
    for (const G of this.groups) {
      if (G.n <= 0) continue;
      o[G.k] += G.n;
      if (G.k === 'deer') { o.fawn += G.young; o.herds++; o.fatDeer += G.fat; nd++; }
      if (G.k === 'coyote') { o.pup += G.pups; o.packs++; o.fatCoy += G.fat; nc++; }
      if (G.k === 'bear') { o.cub += G.cubs; o.fatBear += G.fat; nb++; }
    }
    o.fatDeer /= nd || 1; o.fatCoy /= nc || 1; o.fatBear /= nb || 1;
    for (let c = 0; c < EN * EN; c++) { o.rabbit += this.rab[c]; o.squirrel += this.sqr[c]; o.browse += this.brw[c]; }
    o.browse /= EN * EN;
    return o;
  }
  // the maps, packed small for a save (each cell a byte)
  packFields() {
    const q = (a, s) => { let t = ''; for (let i = 0; i < a.length; i++) t += String.fromCharCode(clamp(Math.round(a[i] * s), 0, 255)); return typeof btoa === 'function' ? btoa(t) : Buffer.from(t, 'latin1').toString('base64'); };
    return { brw: q(this.brw, 255), acn: q(this.acn, 255), rab: q(this.rab, 50), sqr: q(this.sqr, 50) };
  }
  unpackFields(f) {
    if (!f) return false;
    const u = (s, a, k) => { const t = typeof atob === 'function' ? atob(s) : Buffer.from(s, 'base64').toString('latin1'); for (let i = 0; i < a.length && i < t.length; i++) a[i] = t.charCodeAt(i) / k; };
    u(f.brw, this.brw, 255); u(f.acn, this.acn, 255); u(f.rab, this.rab, 50); u(f.sqr, this.sqr, 50);
    return true;
  }
}
