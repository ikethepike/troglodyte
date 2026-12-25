// What a face of rock looks like close to: the beds of world/geology.js drawn at each pixel's own height, so the
// line between two of them is where it is, however coarse the ground's lattice. Used by the terrain's cliffs, the ledges
// that stand out of them, and everything under the ground (world/underground.js): one rock, so a bed runs on from a cliff
// into the block jutting from it and into the cave behind. Wants vn() and h21() (materials.js).
//
// How one rock passes into another is not one thing:
//   shale to limestone and back    thin beds of each, turn about, till one has it all
//   limestone to dolomite          a ragged front, chert strung along it
//   shale to coal                  a pale seat-earth the swamp stood on, then the seam, a leaf of clay through it
//   coal to conglomerate           cut into: old river channels scoured down into the seam and filled
//   conglomerate to sandstone      the pebbles fewer and smaller upward
//   sandstone to the next shale    stringers of sand in the first of the mud
//   grey mud to red                tongues of the one in the other, bed by bed
//   the beds to the old core       a thrust (geology.js contact): the beds under it bent up, then broken to rubble and
//                                  clay, then the core over it ground out into streaks, all lying along the break
//   granite to gneiss              dikes of the one out into the other, lumps of the other caught up in the one
//   gneiss to greenstone           sheared together, in long leaves
import { BEDS, DRAG, CORE } from '../world/geology.js';
const f = (v) => v.toFixed(3);
export const ROCK_GLSL = /* glsl */`
uniform vec2 uStrike; // (which way the folds run: the joints stand along them and square across)
// how far along a face: measured by the joints, whichever of the two sets it lies nearer to. (By the face's own bearing would
// be truer to its width, but world coordinates are large: the least wobble in it would throw the pattern metres sideways)
float rAlong(vec3 p, vec3 n){ vec2 a = uStrike, b = vec2(-a.y, a.x); return abs(dot(n.xz, b)) > abs(dot(n.xz, a)) ? dot(p.xz, a) : dot(p.xz, b) + 313.0; }
float rCoal = 0.0; // (how far what rockFace last drew was clean coal: it shines)
float rLine(float x, float w){ return 1.0 - smoothstep(w * 0.4, w, min(fract(x), 1.0 - fract(x))); }
// limestone and dolomite: beds a metre or so thick, etched by the rain into runnels down the face, the dolomite
// cut across and across by fine cracks
vec3 limeFace(vec3 p, float u, float s, float dolo, float fine, out float dk){
  float bs = s / 0.95 + vn(vec2(s * 0.4, 5.0)) * 1.1, row = floor(bs);
  float plane = rLine(bs, 0.1) * smoothstep(0.2, 0.5, vn(vec2(u * 0.16, row * 3.1)));
  float ju = u / (1.7 + h21(vec2(row, 4.0)) * 2.4) + h21(vec2(row, 8.0)) * 7.0, joint = rLine(ju, 0.05) * step(0.35, h21(vec2(floor(ju), row + 2.0)));
  float flute = smoothstep(0.5, 0.8, vn(vec2(u * 3.4 + vn(p.xz * 0.7) * 1.5, p.y * 0.35))) * (1.0 - dolo) * fine;
  float hatch = max(rLine((u + p.y) * 1.9, 0.07), rLine((u - p.y * 1.2) * 1.6, 0.07)) * dolo * fine * step(0.45, vn(vec2(u, p.y) * 0.8));
  vec3 c = mix(vec3(0.7, 0.69, 0.64), vec3(0.71, 0.63, 0.49), dolo) * (0.88 + 0.2 * h21(vec2(row, floor(ju))));
  c = mix(c, vec3(0.42, 0.41, 0.38), smoothstep(0.55, 0.8, vn(vec2(u * 0.6, p.y * 0.18) + 9.0)) * 0.45); // (black streaks where water comes down it)
  dk = plane * 0.45 + joint * 0.34 + flute * 0.2 + hatch * 0.24;
  return c;
}
// shale: a stack of thin leaves, a harder rib of siltstone every metre or two
vec3 mudFace(float u, float s, float red, float fine, out float dk){
  float rib = smoothstep(0.7, 0.78, vn(vec2(s * 0.75, 2.0 + floor(s / 9.0))));
  vec3 c = mix(vec3(0.36, 0.34, 0.31), vec3(0.5, 0.29, 0.21), red) * (0.85 + 0.3 * vn(vec2(u * 0.7, s * 3.0)));
  dk = (rLine(s * 4.3 + vn(vec2(u * 0.4, s)) * 0.8, 0.22) * fine * step(0.35, vn(vec2(u * 0.9, s * 2.0))) + rLine(s * 0.9, 0.05)) * 0.3 * (1.0 - rib);
  return mix(c, c * 1.45 + 0.04, rib);
}
// sandstone: massive, in beds of uneven thickness, partings that fade in and out, joints irregularly spaced; laid down
// by currents, so within a bed the grain slants, one way and then the other. peb: how thick with pebbles
vec3 sandFace(vec3 p, float u, float s, float peb, float fine, out float dk){
  float bs = s / 2.3 + vn(vec2(s * 0.21, 1.7)) * 1.4, bed = fract(bs), row = floor(bs);
  float plane = (1.0 - smoothstep(0.025, 0.08, min(bed, 1.0 - bed))) * smoothstep(0.25, 0.55, vn(p.xz * 0.12 + row));
  float ju = u / (3.0 + h21(vec2(row, 9.0)) * 3.5) + h21(vec2(row, 3.0)) * 7.0 + (vn(vec2(u * 0.5, p.y * 0.7)) - 0.5) * 0.3;
  float joint = 1.0 - smoothstep(0.03, 0.09, min(fract(ju), 1.0 - fract(ju)));
  float lean = h21(vec2(row, 6.0)) < 0.5 ? 1.0 : -1.0, grain = rLine(s * 2.4 + u * 0.75 * lean + bed * bed * 1.5, 0.13) * step(0.4, h21(vec2(row, 1.0))) * fine;
  vec3 c = vec3(0.78, 0.68, 0.5) * (0.94 + 0.22 * (h21(vec2(floor(ju), row)) - 0.5));
  c = mix(c, vec3(0.72, 0.45, 0.26), smoothstep(0.55, 0.78, vn(vec2(u * 0.25, s * 0.7) + 5.0)) * 0.6); // (iron)
  dk = plane * 0.42 + joint * 0.38 + grain * 0.16;
  if (peb > 0.01) { vec2 k = vec2(u, s) * 5.5, i = floor(k); float r = h21(i); c *= 1.0 - 0.1 * peb; c = mix(c, r < 0.6 ? vec3(0.88, 0.85, 0.78) : vec3(0.5, 0.36, 0.3), step(length(fract(k) - 0.5 - (vec2(h21(i + 3.0), h21(i + 7.0)) - 0.5) * 0.4), (0.12 + 0.2 * r) * (0.55 + 0.45 * peb)) * step(1.0 - 0.62 * peb, h21(i + 11.0)) * fine); }
  return c;
}
vec3 bedFace(vec3 p, float u, float s, float mudc, float fine, out float dk){
  float t = mod(s, ${f(BEDS.period)}); vec3 c;
  // (thin beds, turn about: each its own, and which of the two it is by how far through the change it lies (the golden section shares them out evenly, so they do take turns); from far off, half and half)
  float hb = mix(0.5, fract(floor(s / 0.4 + vn(vec2(u * 0.09, s * 0.2)) * 0.9) * 0.618034), max(fine, 0.15));
  float lime = clamp((t - ${f(BEDS.lime - 2.4)}) / 4.8, 0.0, 1.0) * clamp((${f(BEDS.upper + 2.2)} - t) / 4.4, 0.0, 1.0);
  if (lime > hb) {
    float ts = t + (vn(vec2(u * 0.17, s * 0.35) + 4.0) - 0.5) * 2.4, dolo = smoothstep(${f(BEDS.chert)}, ${f(BEDS.dolomite)}, ts); c = limeFace(p, u, s, dolo, fine, dk);
    // (chert: dark knots strung along the beds between the two)
    float ch = smoothstep(${f(BEDS.chert - 1.6)}, ${f(BEDS.chert)}, ts) * (1.0 - smoothstep(${f(BEDS.dolomite - 0.4)}, ${f(BEDS.dolomite + 1.2)}, ts));
    if (ch > 0.0) { vec2 k = vec2(u * 1.7, s * 2.6), i = floor(k); vec2 d = fract(k) - 0.5 - (vec2(h21(i), h21(i + 9.0)) - 0.5) * 0.3; c = mix(c, vec3(0.24, 0.22, 0.23), step(length(d * vec2(0.75, 2.1)) + (vn(vec2(u * 6.0, s * 9.0)) - 0.5) * 0.3, 0.1 + 0.24 * h21(i + 4.0)) * step(1.0 - 0.7 * ch, h21(i + 2.0))); }
    return c;
  }
  // (channels: the river that brought the pebbles cut down into the coal here and there)
  float top = ${f(BEDS.cong)} - smoothstep(0.6, 0.85, vn(p.xz * 0.075 + 3.0)) * 0.95;
  if (t >= top) {
    float peb = 1.0 - smoothstep(${f(BEDS.cong + 1.5)}, ${f(BEDS.sand + 1.4)}, t + (vn(vec2(u * 0.3, s * 0.6)) - 0.5) * 1.6);
    c = sandFace(p, u, s, peb, fine, dk);
    dk = max(dk, rLine(s * 1.9, 0.09) * 0.4 * smoothstep(${f(BEDS.period - 2.2)}, ${f(BEDS.period - 0.3)}, t)); // (the last of it in flags, mud between them)
    return c;
  }
  if (t >= ${f(BEDS.coal)}) { // coal: black, bright and dull in turn, in little cubes (cleat), a leaf of grey clay through it
    float h = t - ${f(BEDS.coal)}, part = 1.0 - smoothstep(0.04, 0.07, abs(h - 0.62 + (vn(p.xz * 0.3) - 0.5) * 0.16)); rCoal = 1.0 - part;
    c = mix(vec3(0.085, 0.08, 0.078) * (0.65 + 0.9 * h21(floor(vec2(u * 4.0, s * 4.6)))), vec3(0.4, 0.375, 0.34), part);
    dk = max(rLine(u * 4.0 + vn(vec2(u, s)) * 0.6, 0.09), rLine(s * 4.6 + vn(p.xz) * 0.8, 0.08)) * 0.4 * fine * (1.0 - part); return c;
  }
  // (the sand that was still coming in when the mud began: stringers of it)
  if (t < 1.8 && 1.0 - smoothstep(0.0, 1.8, t) > hb) { c = sandFace(p, u, s, 0.0, fine, dk) * 0.88; return c; }
  float red = t < ${f(BEDS.lime + 2)} ? smoothstep(-0.02, 0.02, mudc - 0.05 + (hb - 0.5) * 0.22) : 0.0;
  c = mudFace(u, s, red, fine, dk);
  float seat = smoothstep(${f(BEDS.coal - 1.0)}, ${f(BEDS.coal - 0.6)}, t) * step(t, ${f(BEDS.coal)}); // (seat-earth: pale, no leaves to it, rootlets down through it)
  if (seat > 0.0) { c = mix(c, vec3(0.52, 0.5, 0.45) * (0.9 + 0.2 * vn(vec2(u, s) * 1.7)), seat); dk = mix(dk, step(0.7, vn(vec2(u * 11.0, s * 1.6))) * 0.3 * fine, seat); }
  float sooty = smoothstep(${f(BEDS.coal - 2.6)}, ${f(BEDS.coal - 1.0)}, t) * (1.0 - seat); c *= 1.0 - 0.3 * sooty; // (darker toward the swamp)
  return c;
}
// the old core: no beds. Granite, speckled, cracked in long curves where sheets of it are letting go; gneiss, light and
// dark drawn out in bands that fold back on themselves; greenstone, an old lava, dull and close
vec3 coreFace(vec3 p, float u, float k, float fine, out float dk){
  vec2 q = vec2(u, p.y); float w = vn(p.xz * 0.16 + p.y * vec2(0.13, -0.11)) * 5.0, lie = dot(p.xz, vec2(-uStrike.y, uStrike.x)); // (the grain is a thing of the body of the rock: it goes round a corner)
  k += (vn(p.xz * 0.045 + p.y * 0.05) - 0.5) * 0.05 + (vn(q * vec2(0.3, 0.36)) - 0.5) * 0.016;
  float fol = p.y * 1.9 + lie * 0.9 + w, band = smoothstep(0.4, 0.62, vn(vec2(u * 0.22 + w * 0.3, fol)));
  vec3 gneiss = mix(vec3(0.66, 0.63, 0.58), vec3(0.34, 0.33, 0.32), band);
  vec3 granite = vec3(0.7, 0.6, 0.54) * (0.94 + 0.12 * vn(q * 0.5)) * (1.0 - fine * 0.4 * step(0.72, vn(q * 14.0)));
  vec3 green = vec3(0.37, 0.43, 0.35) * (0.85 + 0.3 * vn(q * 0.7)); green *= 1.0 - 0.18 * rLine(fol * 0.8, 0.2) * fine;
  float gr = step(k, ${f(CORE.granite)}), near = 1.0 - smoothstep(0.0, 0.11, abs(k - (${f(CORE.granite)}))), edge = 0.0;
  // (dikes: along cracks, wider toward the granite they come from; lumps of the old rock, its bands turned any way)
  float cut = abs(vn(vec2(u * 0.13 + p.y * 0.2, p.y * 0.07 - u * 0.05) + 11.0) - 0.5), wide = 0.05 * near, dike = step(cut, wide) * step(0.02, near) * (1.0 - gr);
  float lump = step(0.8 - 0.12 * near, vn(q * 0.75 + 5.0)) * step(0.15, near) * gr; edge = max((1.0 - smoothstep(0.0, 0.006, abs(cut - wide))) * step(0.05, near) * (1.0 - gr), 0.0);
  float ls = (vn(vec2(u * 0.05, fol * 0.45) + 2.0) - 0.5) * 0.09, gs = step(${f(CORE.green)}, k + ls);
  vec3 c = mix(mix(gneiss, granite, max(gr * (1.0 - lump), dike)), green, gs * (1.0 - gr));
  // (veins of milk quartz, across everything)
  float vein = 1.0 - smoothstep(0.006, 0.02, abs(vn(vec2(u * 0.2 + p.y * 0.28, p.y * 0.1 - u * 0.13) + 3.0) - 0.5));
  c = mix(c, vec3(0.9, 0.88, 0.84), vein * smoothstep(0.45, 0.6, vn(q * 0.11 + 7.0)));
  dk = max(max(rLine((p.y + u * 0.18 + w * 0.35) / 2.7, 0.03), rLine((u + p.y * 0.35) / 4.3 + vn(q * 0.3) * 0.5, 0.025)) * 0.42, edge * 0.3 * fine);
  return c;
}
// g: how far the beds are lifted by folding; metres below (above, < 0) the thrust; the muds' colour; the core's (geology.js)
vec3 rockFace(vec3 p, vec4 g, vec3 n, float dist, out float dk){
  float u = rAlong(p, n), fine = 1.0 - smoothstep(22.0, 60.0, dist);
  float d = g.y; if (abs(d) < 12.0) d += (vn(p.xz * 0.07) - 0.5) * 2.6 + (vn(vec2(u * 0.4, p.y * 0.5)) - 0.5) * 0.7; // (never a clean plane)
  rCoal = 0.0; vec3 c;
  if (d < 0.0) {
    c = coreFace(p, u, g.w, fine, dk);
    float my = 1.0 - smoothstep(1.0, 4.0, -d); // (mylonite: the core ground out along the break into streaks, thinner the nearer)
    if (my > 0.0) { c = mix(c, mix(vec3(0.27, 0.29, 0.26), vec3(0.56, 0.52, 0.45), smoothstep(0.35, 0.7, vn(vec2(u * 0.35, d * 5.5)))) , my * 0.9); dk = mix(dk, rLine(d * 2.6 + vn(vec2(u * 0.3, d)) * 0.6, 0.14) * 0.34, my); }
    return c;
  }
  float s = p.y + g.x - ${f(DRAG)} * exp(-d / 7.0) + (vn(p.xz * 0.35) - 0.5) * 0.35;
  c = bedFace(p, u, s, g.z, fine, dk);
  if (d < 6.0) {
    // rubble, sharp-cornered bits of whatever lay there, in a rusty paste; at the break itself a hand or two of grey clay
    float br = 1.0 - smoothstep(0.9, 2.4, d + (vn(vec2(u, p.y) * 0.6) - 0.5) * 1.2);
    if (br > 0.0) { // (each point to the nearest of a scatter of centres, and how near it is to being another's)
    vec2 q = vec2(u, p.y) * (2.2 + 1.2 * step(0.5, vn(vec2(u, p.y) * 0.5))), b = floor(q), i = b; float d1 = 9.0, d2 = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 k = b + vec2(float(x), float(y)), o = k + vec2(h21(k), h21(k + 31.0)) - q; float e = abs(o.x) * 0.8 + abs(o.y) + 0.35 * abs(o.x - o.y); if (e < d1) { d2 = d1; d1 = e; i = k; } else if (e < d2) d2 = e; }
    float gap = 1.0 - smoothstep(0.06, 0.16 + 0.3 * h21(i + 5.0), d2 - d1);
    vec3 paste = vec3(0.55, 0.37, 0.24); c = mix(c, mix(c * (0.8 + 0.4 * h21(i + 3.0)), paste * (0.8 + 0.3 * vn(q * 2.0)), gap), br); dk = mix(dk, gap * 0.12 * fine, br); rCoal *= 1.0 - br; }
    c = mix(c, vec3(0.62, 0.4, 0.24), (1.0 - smoothstep(1.0, 6.0, d)) * 0.35 * vn(vec2(u * 0.4, p.y * 0.9)));
    float clay = 1.0 - smoothstep(0.18, 0.4, d); c = mix(c, vec3(0.5, 0.5, 0.46), clay); dk *= 1.0 - clay * 0.8;
  }
  return c;
}
`;
