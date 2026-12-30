// The ground of the map: paper, contours, shaded relief, woods, still water and burnt country, drawn from the height
// grid itself for whatever stretch of it is in view, so a line is as fine at one zoom as at another. It has a small
// drawing context of its own (the map is a sheet over the picture, not in it) and is drawn only when something on
// it has changed. What goes over the ground, the creeks, roads, places and pencil, is game/map.js.
import { W, GRID, CELL, HALF } from '../world/worldgen.js';

const VERT = `#version 300 es
void main() { gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uH, uD;          // the height of each cell; and its woods, still water, ink (how far it is drawn in), fire
uniform vec2 uC, uRes; uniform float uMpp, uDpr, uAll, uLo, uHi;
out vec4 outC;
const float N = ${GRID}.0, CELL = ${CELL}.0, HALF = ${HALF}.0;

float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) { vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.13 + 7.1) * 0.3 + noise(p * 4.31 + 3.7) * 0.15; }

// the ground and its slope, smooth across the cells (a cubic B-spline, and its derivative)
vec3 ground(vec2 g) {
  vec2 b = floor(g), f = g - b, f2 = f * f, f3 = f2 * f, o = 1.0 - f;
  vec4 wx = vec4(o.x * o.x * o.x, 3.0 * f3.x - 6.0 * f2.x + 4.0, -3.0 * f3.x + 3.0 * f2.x + 3.0 * f.x + 1.0, f3.x) / 6.0;
  vec4 wy = vec4(o.y * o.y * o.y, 3.0 * f3.y - 6.0 * f2.y + 4.0, -3.0 * f3.y + 3.0 * f2.y + 3.0 * f.y + 1.0, f3.y) / 6.0;
  vec4 dx = vec4(-o.x * o.x, 3.0 * f2.x - 4.0 * f.x, -3.0 * f2.x + 2.0 * f.x + 1.0, f2.x) * 0.5;
  vec4 dy = vec4(-o.y * o.y, 3.0 * f2.y - 4.0 * f.y, -3.0 * f2.y + 2.0 * f.y + 1.0, f2.y) * 0.5;
  vec3 s = vec3(0.0); ivec2 ib = ivec2(b), hi = ivec2(int(N) - 1);
  for (int j = 0; j < 4; j++) { vec4 r; for (int i = 0; i < 4; i++) r[i] = texelFetch(uH, clamp(ib + ivec2(i - 1, j - 1), ivec2(0), hi), 0).r; s += vec3(dot(wx, r) * wy[j], dot(dx, r) * wy[j], dot(wx, r) * dy[j]); }
  return vec3(s.x, s.yz / CELL);
}
// the same smoothing for what lies on it, in four taps
vec4 lying(vec2 g) {
  vec2 b = floor(g), f = g - b, f2 = f * f, f3 = f2 * f, o = 1.0 - f, w0 = o * o * o / 6.0, w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0, w3 = f3 / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3, p0 = (b - 0.5 + w1 / s0) / N, p1 = (b + 1.5 + w3 / s1) / N;
  return (texture(uD, p0) * s0.x + texture(uD, vec2(p1.x, p0.y)) * s1.x) * s0.y + (texture(uD, vec2(p0.x, p1.y)) * s0.x + texture(uD, p1) * s1.x) * s1.y;
}
// a contour every so many metres of height, a given width on the sheet whatever the slope or the zoom
float contour(float h, float slope, float every, float width) {
  float f = abs(fract(h / every - 0.5) - 0.5) * every, px = f / (max(slope, 0.035) * uMpp);
  return 1.0 - smoothstep(width - 0.45, width + 0.45, px);
}
// pen strokes across the shaded side, ruled on the ground, a new ruling at each doubling of the zoom
float strokes(vec2 p, float per, float k) { float a = dot(p, vec2(0.79, -0.61)) + (noise(p / per * 0.35) - 0.5) * per * 0.7, d = abs(fract(a / per) - 0.5) * per / uMpp, run = noise(vec2(dot(p, vec2(0.61, 0.79)) / per * 0.16, floor(a / per) * 7.3)); return (1.0 - smoothstep(0.25, 1.15, d)) * smoothstep(0.62 - k * 0.6, 0.78 - k * 0.6, run); }
// little crowns over the woods, seen close to
float crowns(vec2 p, float per, float dens) {
  vec2 c = floor(p / per); float ink = 0.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 q = c + vec2(i, j); float r1 = hash(q + 3.1), r2 = hash(q * 1.7 + 9.2); if (r1 > dens * 0.62) continue;
    vec2 d = p - (q + 0.5 + (vec2(r2, hash(q + 21.7)) - 0.5) * 0.7) * per; float R = per * (0.2 + r2 * 0.13);
    float ring = abs(length(d) - R) / uMpp, shade = smoothstep(-0.55, 0.75, dot(d, vec2(0.7, 0.7)) / R);
    ink = max(ink, (1.0 - smoothstep(0.25, 1.05, ring)) * (0.3 + 0.7 * shade));
  }
  return ink;
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr, p = uC + (px - uRes / uDpr * 0.5) * uMpp, g = (p + HALF) / CELL - 0.5;
  // ---- the paper: it goes with the country, so its folds and stains stay where they are as you look closer
  float grain = fbm(px * 0.55) * 0.5 + noise(px * vec2(0.09, 1.3)) * 0.25 + noise(px * vec2(1.3, 0.08)) * 0.25, stain = fbm(p / 900.0 + 4.0);
  vec3 paper = vec3(0.885, 0.795, 0.615) * (0.93 + grain * 0.09) * mix(vec3(1.0), vec3(0.93, 0.87, 0.75), smoothstep(0.45, 0.75, stain));
  for (int k = 0; k < 2; k++) for (int i = -1; i <= 1; i++) { float w = float(i) * HALF * 0.5, d = ((k == 0 ? p.x : p.y) - w + (noise(p / 60.0) - 0.5) * 6.0) / max(uMpp, 0.6); paper *= 1.0 - 0.09 * exp(-d * d * 0.35) + 0.05 * exp(-(d - 3.0) * (d - 3.0) * 0.12); }
  vec3 col = paper;
  vec2 edge = HALF - abs(p); float inside = step(0.0, min(edge.x, edge.y));
  if (inside > 0.0) {
    vec4 L = lying(g);
    // ---- how far the pen has got: a ragged edge, with the wash pooled dark along it
    float n = fbm(p / max(9.0, uMpp * 9.0)) - 0.5, a = max(uAll, smoothstep(0.38, 0.6, L.b + n * 0.55)), rim = a * (1.0 - smoothstep(0.55, 0.95, L.b + n * 0.55)) * (1.0 - uAll);
    if (a > 0.003) {
      vec3 G = ground(g); float h = G.x + (noise(p / 38.0) - 0.5) * 0.7, slope = length(G.yz);
      float face = dot(G.yz, vec2(0.7071)), shade = clamp(-face * 1.5, 0.0, 1.0), lit = clamp(face * 1.3, 0.0, 1.0);
      float up = clamp((G.x - uLo) / max(1.0, uHi - uLo), 0.0, 1.0), water = smoothstep(0.42, 0.52, L.g), woods = L.r * (1.0 - water);
      vec3 c = paper * mix(vec3(0.965, 0.955, 0.88), vec3(1.04, 1.015, 0.97), up);
      c *= mix(vec3(1.0), vec3(0.80, 0.90, 0.70), woods * 0.85 * (0.8 + 0.4 * fbm(p / 70.0)));
      c *= mix(vec3(1.0), vec3(0.60, 0.50, 0.47), shade * 0.72); c = mix(c, vec3(1.0, 0.955, 0.82), lit * 0.3);
      vec3 brown = vec3(0.42, 0.22, 0.09), ink = vec3(0.17, 0.10, 0.06);
      // the pen on the shaded side, and closer on the crags
      float oct = log2(max(uMpp, 0.05)), o0 = floor(oct), of = oct - o0, per = exp2(o0) * 5.2, k = clamp(shade * 0.75 + smoothstep(0.75, 1.5, slope) * 0.6, 0.0, 1.0);
      float st = mix(strokes(p, per, k), strokes(p, per * 2.0, k), of) * smoothstep(0.16, 0.5, k);
      c = mix(c, brown * 0.8, st * 0.42 * (1.0 - water));
      // crowns, once you are close enough to tell a tree
      float close = 1.0 - smoothstep(1.1, 2.0, uMpp);
      if (close > 0.0 && woods > 0.08) c = mix(c, vec3(0.24, 0.31, 0.15), mix(crowns(p, exp2(o0) * 15.0, woods), crowns(p, exp2(o0) * 30.0, woods), of) * 0.5 * close);
      // contours: 50 m and 25 m with the whole sheet before you, 10 m nearer, 2 m close to
      float mid = 1.0 - smoothstep(2.6, 4.6, uMpp), near = 1.0 - smoothstep(0.75, 1.3, uMpp), dry = 1.0 - water, soft = 1.0 - 0.55 * smoothstep(0.9, 1.8, slope);
      float bold = contour(h, slope, 50.0, 0.85), line = contour(h, slope, 25.0, 0.3) * (1.0 - mid) * 0.55;
      line = max(line, contour(h, slope, 10.0, 0.32) * mid * 0.72); if (near > 0.0) line = max(line, contour(h, slope, 2.0, 0.12) * near * 0.4);
      c = mix(c, brown, max(line * soft, bold * (0.55 + 0.33 * mid)) * dry);
      // still water: a flat wash, ruled across, a firm shore
      float depth = L.g, shore = exp(-pow((L.g - 0.47) * 13.0, 2.0)), rule = (1.0 - smoothstep(0.2, 0.9, abs(fract(px.y / 6.0) - 0.5) * 6.0)) * smoothstep(0.95, 0.55, depth);
      c = mix(c, vec3(0.561, 0.737, 0.796) * (0.95 + grain * 0.1), water); c = mix(c, vec3(0.13, 0.32, 0.44), max(rule * water * 0.45, shore * 0.85));
      // burnt over, or burning
      float f = L.a, scorch = smoothstep(0.12, 0.4, f + n * 0.2), glow = smoothstep(0.62, 0.95, f + n * 0.3);
      c = mix(c, c * vec3(0.42, 0.36, 0.33), scorch * 0.8); c = mix(c, vec3(0.90, 0.30, 0.06), glow * 0.85);
      c = mix(c, brown * 1.1, rim * 0.24);
      col = mix(paper, c, a);
    }
  } else col *= 0.985;
  outC = vec4(col, 1.0);
}`;

export class MapGround {
  constructor(canvas) {
    this.canvas = canvas; this.lay = new Uint8Array(GRID * GRID * 4);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.gl = null; });
    canvas.addEventListener('webglcontextrestored', () => { this.start(); this.onRestore?.(); });
    this.start();
  }
  start() {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) { console.warn('the map: no second drawing context, so its ground stays blank'); return; }
    const make = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const pr = gl.createProgram(), v = make(gl.VERTEX_SHADER, VERT), f = make(gl.FRAGMENT_SHADER, FRAG);
    gl.attachShader(pr, v); gl.attachShader(pr, f); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { if (!gl.isContextLost()) console.error('the map\'s ground', gl.getShaderInfoLog(f) || gl.getProgramInfoLog(pr)); return; }
    gl.useProgram(pr); gl.bindVertexArray(gl.createVertexArray());
    const tex = (unit, filter) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, q] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, q); };
    tex(0, gl.NEAREST); tex(1, gl.LINEAR);
    this.at = {}; for (const u of ['uH', 'uD', 'uC', 'uRes', 'uMpp', 'uDpr', 'uAll', 'uLo', 'uHi']) this.at[u] = gl.getUniformLocation(pr, u);
    gl.uniform1i(this.at.uH, 0); gl.uniform1i(this.at.uD, 1);
    this.gl = gl;
  }
  // the lie of the land (it can change: a hillside comes down)
  land() {
    const gl = this.gl; if (!gl) return;
    gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, GRID, GRID, 0, gl.RED, gl.FLOAT, W.H instanceof Float32Array ? W.H : Float32Array.from(W.H));
    gl.uniform1f(this.at.uLo, W.lo); gl.uniform1f(this.at.uHi, W.hi);
  }
  // what lies on it (this.lay: woods, still water, ink, fire, a byte each to a cell)
  cover() { const gl = this.gl; if (!gl) return; gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, GRID, GRID, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.lay); }
  draw(cx, cz, mpp, dpr, all) {
    const gl = this.gl, c = this.canvas; if (!gl) return;
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(this.at.uC, cx, cz); gl.uniform2f(this.at.uRes, c.width, c.height); gl.uniform1f(this.at.uMpp, mpp); gl.uniform1f(this.at.uDpr, dpr); gl.uniform1f(this.at.uAll, all ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
