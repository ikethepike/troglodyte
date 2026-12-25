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
// one depositional cycle, bottom to top: [rock, thickness in the landscape (m), share of the
// original slope it takes up — hard rock squeezes into a steep face, soft rock spreads out]
const CYCLE = [[ROCK.SHALE, 12, 16], [ROCK.LIMESTONE, 20, 22.5], [ROCK.SHALE, 14, 19], [ROCK.SANDSTONE, 15, 2.5]]; // (the caprock: a massive bed that stands as rimrock)
const PERIOD = CYCLE.reduce((a, c) => a + c[1], 0); // 56 m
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
  return { fold, sed, layerAt, layerIn, terrace, strike, PERIOD, coal };
}
