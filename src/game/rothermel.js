// How fast a fire on the ground runs, how hard it burns and how high its flames stand: Rothermel's surface fire model (1972, with
// Albini's 1976 changes), as every fire service in the country works it out, for the fuels of these hills. Every rate is metres a
// second and is the real one: a leaf fire on a still day backs into the wind at some twenty metres an hour, and the same leaves with a
// gale behind them and a hill in front go faster than you can climb.
//   Metres, seconds, kW and fractions in and out; the equations inside are in the feet, pounds and Btu they were fitted in.
//   Pure: tools/rotest.mjs runs it in node against the published table (Anderson 1982).
//
// A fuel: load of dead stuff under 6 mm, to 25 mm, to 75 mm, and live (t/acre, as published), depth (ft), surface to volume of the
// finest and of the live (1/ft), and the moisture past which it won't carry fire
export const FUELS = {
  grass: { w: [0.74, 0, 0, 0], d: 1.0, s: 3500, Mx: 0.12 },        // 1  cured grass
  brush: { w: [5.01, 4.01, 2.0, 5.01], d: 6.0, s: 2000, sl: 1500, Mx: 0.2 }, // 4  tall evergreen brush: laurel, rhododendron
  dormant: { w: [1.5, 2.5, 2.0, 0], d: 2.5, s: 1750, Mx: 0.25 },   // 6  hardwood brush with its leaves down
  closed: { w: [1.5, 1.0, 2.5, 0], d: 0.2, s: 2000, Mx: 0.3 },     // 8  packed litter under a closed wood
  litter: { w: [2.92, 0.41, 0.15, 0], d: 0.2, s: 2500, Mx: 0.25 }, // 9  loose hardwood leaves
  under: { w: [3.01, 2.0, 5.01, 2.0], d: 1.0, s: 2000, sl: 1500, Mx: 0.25 }, // 10 litter with heath and dead limbs in it
  slash: { w: [4.01, 14.03, 16.53, 0], d: 2.3, s: 1500, Mx: 0.2 }, // 12 tops and limbs, heaped
};
const TA = 0.0459137, RHO = 32, H = 8000, ST = 0.0555, SE = 0.01, FPM = 0.00508; // (t/acre to lb/ft², particle density, heat, minerals, ft/min to m/s)

// what does not change with the weather, worked out once a fuel
function prep(F) {
  if (F.p) return F.p;
  const w = F.w.map((v) => v * TA), s = [F.s, 109, 30, F.sl || 1500], A = w.map((v, i) => v * s[i] / RHO), Ad = A[0] + A[1] + A[2], Al = A[3], At = Ad + Al;
  const f = [A[0] / Ad, A[1] / Ad, A[2] / Ad], fd = Ad / At, fl = Al / At, sd = f[0] * s[0] + f[1] * s[1] + f[2] * s[2], sg = fd * sd + fl * s[3];
  // (the loads that burn in the front, by size: 1200, 192, 96, 48, 16)
  const cls = (v) => (v >= 1200 ? 0 : v >= 192 ? 1 : v >= 96 ? 2 : v >= 48 ? 3 : v >= 16 ? 4 : 5), g = [0, 1, 2].map((i) => [0, 1, 2].reduce((n, j) => n + (cls(s[j]) === cls(s[i]) ? f[j] : 0), 0));
  const wnd = [0, 1, 2].reduce((n, i) => n + g[i] * w[i] * (1 - ST), 0), wnl = w[3] * (1 - ST);
  const rb = (w[0] + w[1] + w[2] + w[3]) / F.d, b = rb / RHO, bo = 3.348 * Math.pow(sg, -0.8189), a = 133 * Math.pow(sg, -0.7913), gm = Math.pow(sg, 1.5) / (495 + 0.0594 * Math.pow(sg, 1.5)), r = b / bo;
  const G = gm * Math.pow(r, a) * Math.exp(a * (1 - r)), xi = Math.exp((0.792 + 0.681 * Math.sqrt(sg)) * (b + 0.1)) / (192 + 0.2595 * sg);
  // (how much of the dead stuff is fine, against the live: whether the live will burn too)
  const eD = [0, 1, 2].map((i) => w[i] * Math.exp(-138 / s[i])), eL = w[3] * Math.exp(-500 / s[3]);
  return (F.p = { w, s, f, fd, fl, sg, wnd, wnl, rb, G, xi, eD, W: eL > 0 ? (eD[0] + eD[1] + eD[2]) / eL : 0, C: 7.47 * Math.exp(-0.133 * Math.pow(sg, 0.55)) * Math.pow(r, -0.715 * Math.exp(-3.59e-4 * sg)), B: 0.02526 * Math.pow(sg, 0.54), ps: 5.275 * Math.pow(b, -0.3), tr: 384 / sg });
}
const damp = (m, x) => { const r = Math.min(1, m / x); return Math.max(0, 1 - 2.59 * r + 5.11 * r * r - 3.52 * r * r * r); };

// On the level in still air, at a dead fuel moisture M (fraction) and a live one: { R0 m/s, Ir kW/m² (how hard the bed burns),
// tr s (how long the flames stand on one spot) }. Mx: another moisture of extinction than the published (ours are a wet country's)
export function still(F, M, live = 1, Mx = F.Mx, o = {}) {
  const p = prep(F), m = [M, M + 0.01, M + 0.02], md = p.f[0] * m[0] + p.f[1] * m[1] + p.f[2] * m[2];
  let ml = 0, q = 0;
  if (p.wnl > 0) { const mf = (p.eD[0] * m[0] + p.eD[1] * m[1] + p.eD[2] * m[2]) / (p.eD[0] + p.eD[1] + p.eD[2]); ml = damp(live, Math.max(Mx, 2.9 * p.W * (1 - mf / Mx) - 0.226)); q = p.fl * Math.exp(-138 / p.s[3]) * (250 + 1116 * live); }
  const IR = p.G * H * 0.174 * Math.pow(SE, -0.19) * (p.wnd * damp(md, Mx) + p.wnl * ml);
  for (let i = 0; i < 3; i++) q += p.fd * p.f[i] * Math.exp(-138 / p.s[i]) * (250 + 1116 * m[i]);
  o.R0 = M >= Mx ? 0 : IR * p.xi / (p.rb * q) * FPM; o.Ir = IR * 0.18927; o.tr = p.tr * 60; o.F = F; return o;
}
// what a wind at the height of the flames (m/s) and a slope (rise over run) add, each as a share of the still rate
export const windK = (F, U) => { const p = prep(F); return p.C * Math.pow(Math.min(U, 13) * 196.85, p.B); };
export const slopeK = (F, t) => prep(F).ps * t * t;
// and the wind that would do as much as both together (m/s)
export const windOf = (F, k) => { const p = prep(F); return k > 0 ? Math.pow(k / p.C, 1 / p.B) / 196.85 : 0; };

// The shape of it: an ellipse with the start at one focus, the longer the harder it is driven (Anderson 1983). How fast it goes at an
// angle to its head, as a share of the head's own rate: c, the cosine of that angle; e from squeeze()
export function squeeze(U) { const m = Math.min(U, 13) * 2.237, L = Math.min(8, Math.max(1, 0.936 * Math.exp(0.1147 * m) + 0.461 * Math.exp(-0.0692 * m) - 0.397)); return Math.sqrt(L * L - 1) / L; }
export const flank = (e, c) => (1 - e) / (1 - e * c);

// Byram: heat off each metre of the front (kW/m), and the length of the flames on it (m); in the crowns, Thomas's
export const intensity = (s, R) => s.Ir * s.tr * R;
export const flameLen = (I) => 0.0775 * Math.pow(I, 0.46);
export const crownLen = (I) => 0.0266 * Math.pow(I, 2 / 3);
// Van Wagner: the fire on the ground that will light a crown whose lowest leaves are h up, m the water in them (fraction)
export const lightsCrown = (h, m = 1) => Math.pow(0.01 * h * (460 + 2590 * m), 1.5);
// a fire running in the crowns themselves goes at 3.3 times what heavy litter would in the open wind (Rothermel 1991)
const _c = {};
export function crownRate(M, live, Uopen, tan) { const s = still(FUELS.under, M, live, 0.25, _c); return 3.34 * s.R0 * (1 + windK(FUELS.under, Uopen * 0.4) + (tan > 0 ? slopeK(FUELS.under, tan) : 0)); }
