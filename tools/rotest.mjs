// The fire model against the book: rate of spread and flame length of the standard fuels at 8% dead and 100% live moisture with
// 5 mph (2.2 m/s) at the flames, as Anderson printed them (1982, INT-122). No browser.     node tools/rotest.mjs
import { FUELS, still, windK, slopeK, intensity, flameLen, squeeze, flank, crownRate } from '../src/game/rothermel.js';
let bad = 0; const ok = (w, c, d = '') => { if (!c) bad++; console.log(`${c ? '  ok  ' : ' FAIL '} ${w}  ${d}`); };
const CH = 0.0055880, FT = 0.3048; // (chains an hour, feet)
for (const [k, r, l] of [['grass', 78, 4], ['brush', 75, 19], ['dormant', 32, 6], ['closed', 1.6, 1], ['litter', 7.5, 2.6], ['under', 7.9, 4.8], ['slash', 13, 8]]) {
  const F = FUELS[k], s = still(F, 0.08, 1), R = s.R0 * (1 + windK(F, 2.235)), L = flameLen(intensity(s, R));
  ok(k.padEnd(8), Math.abs(R / (r * CH) - 1) < 0.2 && Math.abs(L / (l * FT) - 1) < 0.25, `${(R * 60).toFixed(2)} m/min (book ${(r * CH * 60).toFixed(2)}), flames ${L.toFixed(2)} m (book ${(l * FT).toFixed(2)})`);
}
const F = FUELS.litter, s = still(F, 0.07, 1), on = (U, t) => s.R0 * (1 + windK(F, U) + slopeK(F, t)) * 60;
ok('a slope of 30 degrees and none', on(0, 0.577) / on(0, 0) > 4, `${on(0, 0).toFixed(2)} → ${on(0, 0.577).toFixed(2)} m/min in still air`);
ok('too damp, it does not go', still(F, 0.26, 1).R0 === 0);
const e = squeeze(3); ok('head, flank and back of an ellipse', flank(e, 1) === 1 && flank(e, 0) < 0.6 && flank(e, -1) < flank(e, 0), [1, 0, -1].map((c) => flank(e, c).toFixed(2)).join(' '));
ok('a crown fire in a gale', (() => { const r = crownRate(0.06, 0.9, 15, 0) * 60; return r > 15 && r < 90; })(), `${(crownRate(0.06, 0.9, 15, 0) * 60).toFixed(0)} m/min`);
process.exit(bad ? 1 : 0);
