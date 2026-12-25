// What a face of rock looks like close to: the beds of world/geology.js drawn at each pixel's own height, so the
// line between two of them is a line, however coarse the ground's lattice. Used by the terrain's cliffs and by
// everything under the ground (world/underground.js). Wants vn() and h21() (materials.js).
import { BEDS } from '../world/geology.js';
const f = (v) => v.toFixed(3);
export const ROCK_GLSL = /* glsl */`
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
// g: how far the beds are lifted by folding, sedimentary or not, the muds' colour, the core's (geology.js)
vec3 rockFace(vec3 p, vec4 g, vec3 n, float dist, out float dk){
  vec2 hz = normalize(vec2(-n.z, n.x) + 1e-4); float u = dot(p.xz, hz), fine = 1.0 - smoothstep(22.0, 60.0, dist);
  vec3 c;
  if (g.y < 0.5) {
    // the old core: no beds. Granite, speckled, cracked in long curves where sheets of it are letting go; gneiss,
    // light and dark drawn out in bands that fold back on themselves; greenstone, an old lava, dull and close
    vec2 q = vec2(u, p.y); float w = vn(q * 0.23) * 5.0;
    float band = smoothstep(0.4, 0.62, vn(vec2(u * 0.22 + w * 0.3, p.y * 2.1 + u * 0.5 + w)));
    vec3 gneiss = mix(vec3(0.66, 0.63, 0.58), vec3(0.34, 0.33, 0.32), band);
    vec3 granite = vec3(0.7, 0.6, 0.54) * (0.94 + 0.12 * vn(q * 0.5)) * (1.0 - fine * 0.4 * step(0.72, vn(q * 14.0)));
    vec3 green = vec3(0.37, 0.43, 0.35) * (0.85 + 0.3 * vn(q * 0.7));
    c = g.w < -0.18 ? granite : g.w < 0.3 ? gneiss : green;
    // (veins of milk quartz, across everything)
    float vein = 1.0 - smoothstep(0.006, 0.02, abs(vn(vec2(u * 0.2 + p.y * 0.28, p.y * 0.1 - u * 0.13) + 3.0) - 0.5));
    c = mix(c, vec3(0.9, 0.88, 0.84), vein * smoothstep(0.45, 0.6, vn(q * 0.11 + 7.0)));
    float sheet = rLine((p.y + u * 0.18 + w * 0.35) / 2.7, 0.03), cross1 = rLine((u + p.y * 0.35) / 4.3 + vn(q * 0.3) * 0.5, 0.025);
    dk = max(sheet, cross1) * 0.42;
    return c;
  }
  float s = p.y + g.x + (vn(p.xz * 0.35) - 0.5) * 0.35, t = mod(s, ${f(BEDS.period)});
  if (t < ${f(BEDS.lime)} || (t >= ${f(BEDS.upper)} && t < ${f(BEDS.coal)})) {
    // shale: a stack of thin leaves, a harder rib of siltstone every metre or two; the lower muds red in some country
    float red = t < ${f(BEDS.lime)} ? smoothstep(0.0, 0.1, g.z) : 0.0, rib = smoothstep(0.7, 0.78, vn(vec2(s * 0.75, 2.0 + floor(s / 9.0))));
    c = mix(vec3(0.36, 0.34, 0.31), vec3(0.5, 0.29, 0.21), red) * (0.85 + 0.3 * vn(vec2(u * 0.7, s * 3.0)));
    c = mix(c, c * 1.45 + 0.04, rib);
    dk = (rLine(s * 4.3 + vn(vec2(u * 0.4, s)) * 0.8, 0.22) * fine * step(0.35, vn(vec2(u * 0.9, s * 2.0))) + rLine(s * 0.9, 0.05)) * 0.3 * (1.0 - rib);
    return c;
  }
  if (t < ${f(BEDS.upper)}) {
    float dolo = smoothstep(${f(BEDS.chert)}, ${f(BEDS.dolomite)}, t); c = limeFace(p, u, s, dolo, fine, dk);
    // (chert: dark knots strung along the beds between the two)
    if (t > ${f(BEDS.chert - 1.2)} && t < ${f(BEDS.dolomite)}) { vec2 k = vec2(u * 1.7, s * 2.6), i = floor(k); vec2 d = fract(k) - 0.5 - (vec2(h21(i), h21(i + 9.0)) - 0.5) * 0.3; c = mix(c, vec3(0.24, 0.22, 0.23), step(length(d * vec2(1.0, 1.5)), 0.17 + 0.2 * h21(i + 4.0)) * step(0.3, h21(i + 2.0))); }
    return c;
  }
  if (t < ${f(BEDS.cong)}) { // coal: black, in little cubes (cleat)
    c = vec3(0.075, 0.07, 0.068) * (0.8 + 0.6 * h21(floor(vec2(u * 5.0, s * 6.0)))); dk = max(rLine(u * 5.0, 0.1), rLine(s * 6.0, 0.1)) * 0.3 * fine; return c;
  }
  // the caprock: massive sandstone in beds of uneven thickness, partings that fade in and out, joints irregularly
  // spaced; laid down by currents, so within a bed the grain slants, one way and then the other; pebbles in its foot
  float bs = s / 2.3 + vn(vec2(s * 0.21, 1.7)) * 1.4, bed = fract(bs), row = floor(bs);
  float plane = (1.0 - smoothstep(0.025, 0.08, min(bed, 1.0 - bed))) * smoothstep(0.25, 0.55, vn(p.xz * 0.12 + row));
  float ju = u / (3.0 + h21(vec2(row, 9.0)) * 3.5) + h21(vec2(row, 3.0)) * 7.0 + (vn(vec2(u * 0.5, p.y * 0.7)) - 0.5) * 0.3;
  float joint = 1.0 - smoothstep(0.03, 0.09, min(fract(ju), 1.0 - fract(ju)));
  float lean = h21(vec2(row, 6.0)) < 0.5 ? 1.0 : -1.0, grain = rLine(s * 2.4 + u * 0.75 * lean + bed * bed * 1.5, 0.13) * step(0.4, h21(vec2(row, 1.0))) * fine;
  c = vec3(0.78, 0.68, 0.5) * (0.94 + 0.22 * (h21(vec2(floor(ju), row)) - 0.5));
  c = mix(c, vec3(0.72, 0.45, 0.26), smoothstep(0.55, 0.78, vn(vec2(u * 0.25, s * 0.7) + 5.0)) * 0.6); // (iron)
  dk = plane * 0.42 + joint * 0.38 + grain * 0.16;
  if (t < ${f(BEDS.sand)}) { vec2 k = vec2(u, s) * 5.5, i = floor(k); float r = h21(i); c *= 0.9; c = mix(c, r < 0.6 ? vec3(0.88, 0.85, 0.78) : vec3(0.5, 0.36, 0.3), step(length(fract(k) - 0.5 - (vec2(h21(i + 3.0), h21(i + 7.0)) - 0.5) * 0.4), 0.12 + 0.2 * r) * step(0.4, h21(i + 11.0)) * fine); }
  return c;
}
`;
