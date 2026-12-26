// The rock under the mountains. Shared by world generation, terrain sampling and the chunk workers.
//
// Southern Appalachian sedimentary country (Valley & Ridge / Plateau): repeating cycles of
//   sandstone  — hard; holds up cliffs, ledges and waterfall lips; overhangs into rock shelters
//   shale      — soft; weathers back into benches and gentle slopes
//   limestone  — dissolves; caves open in it where it outcrops on valley walls
// The beds are folded into anticlines and synclines that run parallel to the ridges, so a
// ledge is not level: it climbs and falls across the country. Where the old crystalline core
// (granite, gneiss — the Blue Ridge massifs) comes up there is no layering, no ledges, few caves.
import { makeSimplex, mulberry32, clamp, smoothstep, lerp } from '../util/noise.js';

export const ROCK = { SANDSTONE: 0, SHALE: 1, LIMESTONE: 2, CRYSTALLINE: 3 };
// What each of those four classes is, looked at closely. The classes shape the land (cliffs, benches, caves,
// shoals); the kinds only say what the rock is and what it looks like, so they can be told apart without moving
// a stone of any world already made. [name, the colour of a clean face]
export const KINDS = [
  ['sandstone', [0.78, 0.68, 0.5]], ['conglomerate', [0.7, 0.6, 0.46]], ['grey shale', [0.36, 0.34, 0.31]], ['red mudstone', [0.5, 0.29, 0.21]],
  ['limestone', [0.7, 0.69, 0.64]], ['dolomite', [0.71, 0.63, 0.49]], ['chert', [0.33, 0.31, 0.31]], ['coal', [0.07, 0.065, 0.06]],
  ['granite', [0.7, 0.6, 0.54]], ['gneiss', [0.55, 0.53, 0.5]], ['greenstone', [0.37, 0.43, 0.35]],
];
export const KIND = { SANDSTONE: 0, CONGLOMERATE: 1, SHALE: 2, MUDSTONE: 3, LIMESTONE: 4, DOLOMITE: 5, CHERT: 6, COAL: 7, GRANITE: 8, GNEISS: 9, GREENSTONE: 10 };
// one depositional cycle, bottom to top: [rock, thickness in the landscape (m), share of the
// original slope it takes up — hard rock squeezes into a steep face, soft rock spreads out]
const CYCLE = [[ROCK.SHALE, 12, 16], [ROCK.LIMESTONE, 20, 22.5], [ROCK.SHALE, 14, 19], [ROCK.SANDSTONE, 15, 2.5]]; // (the caprock: a massive bed that stands as rimrock)
const PERIOD = CYCLE.reduce((a, c) => a + c[1], 0); // 61 m
// where the kinds lie in a cycle, in metres up from its foot (the terrain's shader has the same beds: rockface.js)
export const BEDS = { period: PERIOD, lime: 12, chert: 21.5, dolomite: 23, upper: 32, coal: 44.6, cong: 46, sand: 49.5 };
export const THRUST = 34 * Math.PI / 180, DRAG = 5, CORE = { granite: -0.18, green: 0.3 };
const IN_PERIOD = CYCLE.reduce((a, c) => a + c[2], 0);

export function makeGeology(seed) {
  const rnd = mulberry32(seed * 13 + 5);
  const nF = makeSimplex(seed + 501), nS = makeSimplex(seed + 503), nO = makeSimplex(seed + 507);
  const strike = 0.4 + rnd() * 0.5 + Math.PI / 2, cs = Math.cos(strike), sn = Math.sin(strike);
  const amp = 25 + rnd() * 30, wav = 700 + rnd() * 500, dip = (rnd() - 0.5) * 0.02, ph = rnd() * 6.28;
  // structural offset: how far the beds have been pushed up or down here by folding
  const fold = (x, z) => {
    const v = -x * sn + z * cs, u = x * cs + z * sn;
    return amp * Math.sin(v / wav * 6.283 + ph + nF(u / 2500, v / 2500) * 1.2) + dip * u + 4.5 * nF(u / 330 + 40, v / 210);
  };
  // how much of the country is layered sedimentary rock (vs the crystalline core)
  const sed = (x, z) => smoothstep(-0.25, 0.25, nS(x / 1800, z / 1800) + 0.15);
  // the bed at a height in the undisturbed stack (h + fold)
  const layerIn = (s) => {
    let t = (s % PERIOD + PERIOD) % PERIOD;
    for (const [r, th] of CYCLE) { if (t < th) return r; t -= th; }
    return ROCK.SHALE;
  };
  // the layer at a point on the surface
  const layerAt = (x, z, h) => {
    if (sed(x, z) < 0.5) return ROCK.CRYSTALLINE;
    return layerIn(h + fold(x, z));
  };
  // differential erosion: map an original elevation to the weathered one, squeezing hard beds
  // into steep faces and spreading soft ones into benches (only on slopes, only in layered rock)
  // A ledge does not run round a mountain unbroken: a bed is massive in one place and thin or shaly in the next, and
  // most of its length lies under its own rubble. So each bed stands out over some reaches and is buried over others
  // (where one cycle meets the next the ground is where it was either way, so the change of bed never shows as a step)
  const terrace = (h, x, z, slope) => {
    let w = sed(x, z) * smoothstep(0.22, 0.55, slope);
    if (w <= 0) return h;
    const f = fold(x, z), s = h + f;
    const cyc = Math.floor(s / PERIOD);
    w *= smoothstep(-0.05, 0.6, nO(x / 260 + cyc * 17.3, z / 260 - cyc * 9.1) + 0.35 * nO(x / 70 - cyc * 5, z / 70)) * 0.95 + 0.05;
    const t = (s - cyc * PERIOD) / PERIOD * IN_PERIOD;
    let acc = 0, out = 0;
    for (const [, th, tin] of CYCLE) {
      if (t <= acc + tin) { out += (t - acc) / tin * th; break; }
      acc += tin; out += th;
    }
    return lerp(h, cyc * PERIOD + out - f, w * 0.9);
  };
  // the coal: a seam a metre or so thick at the top of the upper shale, right under the sandstone that
  // roofs it (how the Plateau coals lie). Distance (m, in the beds) from its middle; 99 off the sediments
  const SEAM = CYCLE[0][1] + CYCLE[1][1] + CYCLE[2][1] - 0.7;
  const coal = (x, z, h) => { if (sed(x, z) < 0.5) return 99; const t = ((h + fold(x, z)) % PERIOD + PERIOD) % PERIOD; return Math.abs(t - SEAM); };
  // the two things that change from one part of the country to another: the colour the muds were laid down in
  // (grey under water, red on dry flats), and what the old core is made of
  const nK = makeSimplex(seed + 521);
  const mudAt = (x, z) => nK(x / 800, z / 800);
  // Nothing in the ground meets along an upright wall. The old core has been pushed up over the beds on a thrust, a
  // surface tilted at THRUST: go down a hillside of gneiss and you come out of it into the shale it lies on. What is inside the core
  // is tilted too: granite, come up from below, under gneiss, under greenstone that was poured out on top.
  // Heights are taken against the lie of the country round about (G.ref: worldgen.js, the height grid smoothed out), and not
  // without limit, so the line on the map stays within some 65 m of where the land was shaped by it (sed).
  const G = { ref: null, keep: [] }, rel = (x, z, h) => (G.ref ? 45 * Math.tanh((h - G.ref(x, z)) / 45) : 0), SD = Math.sin(THRUST), CD = Math.cos(THRUST);
  // how far (m, square to it) a point is from the thrust: > 0 in the beds under it, < 0 in the core over it
  const raw = (x, z) => nS(x / 1800, z / 1800) + 0.15;
  const contact = (x, z, h) => {
    const v = raw(x, z), e = 9, g = Math.max(4e-4, Math.hypot(raw(x + e, z) - raw(x - e, z), raw(x, z + e) - raw(x, z - e)) / (2 * e));
    let c = clamp(v / g, -400, 400) * SD - rel(x, z, h) * CD;
    // (a cave's mouth or a mine's is in the beds, and so is the hill it is seen in: the thrust passes over behind it)
    if (c < 18) for (const p of G.keep) { const d = Math.hypot(x - p.x, z - p.z); if (d < 90) c += Math.max(0, 18 - c) * smoothstep(90, 35, d); }
    return c;
  };
  const coreAt = (x, z, h) => nK(x / 950 + 60, z / 950 - 40) + (h === undefined ? 0 : rel(x, z, h) * 0.0025);
  // the beds just under the thrust are dragged up with it
  const bedAt = (x, z, h, c = contact(x, z, h)) => { const s = h + fold(x, z) - DRAG * Math.exp(-Math.max(0, c) / 7); return (s % PERIOD + PERIOD) % PERIOD; };
  const kindAt = (x, z, h) => {
    const k = contact(x, z, h);
    if (k < 0) { const c = coreAt(x, z, h); return c < CORE.granite ? KIND.GRANITE : c < CORE.green ? KIND.GNEISS : KIND.GREENSTONE; }
    const t = bedAt(x, z, h, k), B = BEDS;
    if (t < B.lime) return mudAt(x, z) > 0.05 ? KIND.MUDSTONE : KIND.SHALE;
    return t < B.chert ? KIND.LIMESTONE : t < B.dolomite ? KIND.CHERT : t < B.upper ? KIND.DOLOMITE : t < B.coal ? KIND.SHALE : t < B.cong ? KIND.COAL : t < B.sand ? KIND.CONGLOMERATE : KIND.SANDSTONE;
  };
  // which of the four that shape the land a rock belongs to, as it is seen and named (layerAt: as the land was shaped by it)
  const classAt = (x, z, h) => { const k = kindAt(x, z, h), K = KIND; return k === K.GRANITE || k === K.GNEISS || k === K.GREENSTONE ? ROCK.CRYSTALLINE : k === K.LIMESTONE || k === K.CHERT || k === K.DOLOMITE ? ROCK.LIMESTONE : k === K.SANDSTONE || k === K.CONGLOMERATE ? ROCK.SANDSTONE : ROCK.SHALE; };
  // the seam's floor (m above the sea) at a place, the one nearest a height there: what a mine is driven along
  const seamAt = (x, z, h) => { const f = fold(x, z), k = Math.round((h + f - BEDS.coal) / PERIOD); return k * PERIOD + BEDS.coal - f; };
  return Object.assign(G, { fold, sed, mudAt, coreAt, contact, bedAt, seamAt, kindAt, classAt, layerAt, layerIn, terrace, strike, PERIOD, coal });
}
