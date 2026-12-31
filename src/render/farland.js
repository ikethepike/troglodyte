import * as THREE from 'three';
import { G, MATS, sunPatch, SNOW_GLSL } from './materials.js';
import { W, GRID, HALF, fieldAt, sample, slidesAll, iceOf } from '../world/worldgen.js';
import { makeSimplex, smoothstep } from '../util/noise.js';
import { FarWoods } from './farwoods.js';

// The range beyond the ground you stand on. The chunks draw a few hundred metres of forest tree by tree;
// past them this is the rest of the 5 km world (and a skirt of more mountains beyond its edge, so the land
// never ends at a line): the height grid as one mesh, 16 m to a cell, lifted to the canopy's top where
// woods stand on it and shaded as woods are from far off: crown by crown, each its own green, its own
// autumn colour, grey twigs in winter with the snow showing through; meadows and old fields pale between
// them; cliffs the colour of their rock; the rivers bright with the sky; a wildfire's black scar and, at
// night, its line of fire. It takes the same sun as the near ground (the ridges' shadows, the clouds'), so a
// cloud's shadow crosses a far mountain and comes on to you.
//
// Under the chunks it drops away (the near ground is drawn finer than this is), rising to its place over
// the last stretch before the chunks end.

const N = GRID, CELL = 8, STEP = 2, M = N / STEP + 1; // (a vertex every second cell)
const RING = 22;                                      // rows of the skirt beyond the world's edge

export class FarLand {
  constructor(game) { this.game = game; this.fireT = 0; this.woods = new FarWoods(game); }

  // A landslide seen from across the valley: a fresh one is a raw stripe down the hillside (shown as bare
  // ground), a healing one a paler stripe of brush and young growth among the old woods
  // (the canopy over it is gone too, or low: the sun map's canopy, which the far woods are drawn from and
  // what lets the sun through to the ground there)
  paintSlide(S, update = true) {
    const land = this.land, sun = this.game.env.sunField?.data, o = {};
    if (!land) return;
    for (let z = Math.floor((S.z0 + HALF) / CELL); z <= Math.floor((S.z1 + HALF) / CELL); z++) for (let x = Math.floor((S.x0 + HALF) / CELL); x <= Math.floor((S.x1 + HALF) / CELL); x++) {
      if (x < 0 || z < 0 || x >= N || z >= N) continue;
      sample(-HALF + (x + 0.5) * CELL, -HALF + (z + 0.5) * CELL, o);
      if (!(o.slide > 0.2)) continue;
      const k = (z * N + x) * 4, open = o.slide * (1 - smoothstep(25, 60, o.slideAge)) * (o.slideZone === 1 ? 1 : 0.5);
      land[k + 1] = Math.max(land[k + 1], Math.round(255 * Math.min(1, o.slideBare * 0.85)));
      land[k + 2] = Math.max(land[k + 2], Math.round(255 * Math.min(1, open * 0.8)));
      if (sun) sun[k + 1] = Math.round(sun[k + 1] * (1 - Math.max(o.slideBare, open) * 0.9));
    }
    if (update && this.landTex) this.landTex.needsUpdate = true;
    this.woods.dirty = true;
    if (update && sun) this.game.env.sunField.tex.needsUpdate = true;
  }

  // How the ground is made, cell by cell: its slope each way, and how far it stands over (or lies under) the mean of the
  // ground round it, within 28 m and within 100 m: the draws and ribs, and the hollows and spurs they are on
  form(H) {
    const S = new Float64Array((N + 1) * (N + 1)), out = new Uint16Array(N * N * 4), hf = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < N; j++) for (let i = 0, r = 0; i < N; i++) { r += H[j * N + i]; S[(j + 1) * (N + 1) + i + 1] = S[j * (N + 1) + i + 1] + r; }
    const mean = (i, j, r) => { const a = Math.max(0, i - r), b = Math.min(N, i + r + 1), c = Math.max(0, j - r), d = Math.min(N, j + r + 1); return (S[d * (N + 1) + b] - S[c * (N + 1) + b] - S[d * (N + 1) + a] + S[c * (N + 1) + a]) / ((b - a) * (d - c)); };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, i0 = Math.max(0, i - 1), i1 = Math.min(N - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1);
      out[k * 4] = hf((H[j * N + i1] - H[j * N + i0]) / ((i1 - i0) * CELL)); out[k * 4 + 1] = hf((H[j1 * N + i] - H[j0 * N + i]) / ((j1 - j0) * CELL));
      out[k * 4 + 2] = hf(H[k] - mean(i, j, 3)); out[k * 4 + 3] = hf(H[k] - mean(i, j, 12));
    }
    const h = new Uint16Array(N * N); for (let k = 0; k < N * N; k++) h[k] = hf(H[k]);
    G.tHgt.value.dispose(); G.tHgt.value = new THREE.DataTexture(h, N, N, THREE.RedFormat, THREE.HalfFloatType);
    G.tHgt.value.minFilter = G.tHgt.value.magFilter = THREE.LinearFilter; G.tHgt.value.needsUpdate = true;
    this.formTex?.dispose();
    const t = this.formTex = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    return t;
  }

  init() {
    const H = W.H, lo = W.lo, hi = W.hi;
    // --- what the land is, cell by cell: r water, g bare rock, b grass (meadow, bald, old field), a burn
    const land = this.land = new Uint8Array(N * N * 4);
    const sun = this.game.env.sunField.data;
    const nz = makeSimplex(W.seed + 77);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = -HALF + (i + 0.5) * CELL, z = -HALF + (j + 0.5) * CELL;
      const i0 = Math.max(0, i - 1), i1 = Math.min(N - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(N - 1, j + 1);
      const sx = (H[j * N + i1] - H[j * N + i0]) / ((i1 - i0) * CELL), sz = (H[j1 * N + i] - H[j0 * N + i]) / ((j1 - j0) * CELL);
      const slope = Math.hypot(sx, sz), elev = (H[k] - lo) / (hi - lo), can = sun[k * 4 + 1] / 255;
      land[k * 4 + 1] = Math.round(255 * smoothstep(0.85, 1.25, slope));
      const F = fieldAt(x, z);
      land[k * 4 + 2] = Math.round(255 * Math.min(1, (1 - can) * (0.55 + 0.45 * Math.max(F.f, W.open ? W.open[k] / 255 : 0))));
      // evergreens (the sun map's spare channel): hemlock in the moist north coves, pine on the dry ridges
      // and south faces, spruce on the highest summits, each in its groves
      const north = sz / (slope + 0.2), m = W.moist[k], r = smoothstep(-4, 12, W.tpi[k]);
      const grove = 0.55 + 0.9 * smoothstep(-0.4, 0.5, nz(x * 0.004, z * 0.004));
      const ever = (0.12 + Math.max(0, m * 0.9 + north * 0.5 - 0.55) + Math.max(0, r - 0.45) * (1 - m) * 0.9 + smoothstep(0.68, 0.86, elev) * 0.85) * grove;
      sun[k * 4 + 2] = Math.round(255 * Math.min(1, ever));
    }
    // water: the streams wide enough to see from a ridge, and the lakes (over 0.7: water that freezes, by worldgen iceOf)
    const wet = (x, z, v) => { const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL); if (i < 0 || j < 0 || i >= N || j >= N) return; const o = (j * N + i) * 4; land[o] = Math.max(land[o], Math.round(255 * Math.min(1, v))); };
    for (const r of W.rivers) for (let q = 0; q < r.length; q++) {
      const p = r[q]; if (!(p.w > 2.5)) continue;
      const hw = p.w * 0.5, full = iceOf(p.steep, p.resp ?? 0.5) > 0.5 ? 1 : 0.7;
      if (hw <= CELL * 0.5) wet(p.x, p.z, Math.min(full, p.w / CELL * 0.9));
      else for (let dz = -hw; dz <= hw; dz += CELL * 0.5) for (let dx = -hw; dx <= hw; dx += CELL * 0.5) if (dx * dx + dz * dz <= hw * hw) wet(p.x + dx, p.z + dz, full);
    }
    if (W.lakeId) for (let k = 0; k < N * N; k++) if (W.lakeId[k] >= 0) land[k * 4] = 255;
    for (const S of slidesAll()) this.paintSlide(S, false);
    this.landTex = new THREE.DataTexture(land, N, N, THREE.RGBAFormat);
    this.landTex.minFilter = this.landTex.magFilter = THREE.LinearFilter; this.landTex.needsUpdate = true;
    this.game.env.sunField.tex.needsUpdate = true;

    // --- the mesh: the world's grid, and a skirt of rows beyond it, each further out than the last, over
    // ground that carries the edge's height off into ridges of its own
    const T = M + 2 * RING, pos = new Float32Array(T * T * 3), nrm = new Float32Array(T * T * 3);
    const coord = (a) => { // grid index -> world coordinate, and how far outside the world it lies
      const e = a < RING ? RING - a : a >= RING + M ? a - (RING + M - 1) : 0;
      const inner = Math.min(M - 1, Math.max(0, a - RING)) * STEP * CELL - HALF + CELL * 0.5;
      return [inner + Math.sign(a - RING - M / 2) * (e * 40 + e * e * 9), e];
    };
    const ridge = makeSimplex(W.seed + 78);
    const hAt = new Float32Array(T * T);
    for (let b = 0; b < T; b++) for (let a = 0; a < T; a++) {
      const [x, ex] = coord(a), [z, ez] = coord(b), out = Math.hypot(ex, ez);
      const ci = Math.min(N - 1, Math.max(0, Math.round((x + HALF) / CELL - 0.5))), cj = Math.min(N - 1, Math.max(0, Math.round((z + HALF) / CELL - 0.5)));
      let h = H[cj * N + ci];
      if (out > 0) {
        const far = lo + (hi - lo) * (0.2 + 0.75 * Math.pow(1 - Math.abs(ridge(x * 0.00045 + 3, z * 0.00045 - 5)), 1.6)) + ridge(x * 0.002, z * 0.002) * 30;
        h = h + (far - h) * smoothstep(0, 9, out); // (the edge's own ground, running off into more mountains)
      }
      hAt[b * T + a] = h;
      const o = (b * T + a) * 3; pos[o] = x; pos[o + 1] = h; pos[o + 2] = z;
    }
    for (let b = 0; b < T; b++) for (let a = 0; a < T; a++) {
      const a0 = Math.max(0, a - 1), a1 = Math.min(T - 1, a + 1), b0 = Math.max(0, b - 1), b1 = Math.min(T - 1, b + 1);
      const dx = pos[(b * T + a1) * 3] - pos[(b * T + a0) * 3], dz = pos[(b1 * T + a) * 3 + 2] - pos[(b0 * T + a) * 3 + 2];
      let nx = -(hAt[b * T + a1] - hAt[b * T + a0]) / dx, nzz = -(hAt[b1 * T + a] - hAt[b0 * T + a]) / dz, ny = 1;
      const l = Math.hypot(nx, ny, nzz), o = (b * T + a) * 3; nrm[o] = nx / l; nrm[o + 1] = ny / l; nrm[o + 2] = nzz / l;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));

    this.U = { tLand: { value: this.landTex }, uFarR: { value: 200 }, uHalf: { value: HALF }, tForm: { value: this.form(H) }, uPx: { value: 0.0021 } };
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.U, { uLeafTint: G.uLeafTint, uAutumn: G.uAutumn, uSnow: G.uSnow, tSnow: G.tSnow, uSnowOut: G.uSnowOut, uSkyCol: G.uSkyCol, uSunDirF: G.uSunDirW, uWet: G.uWet, uTime: G.uTime, uBare: G.uBare, uIce: G.uIce });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tLand; uniform float uFarR, uHalf; uniform vec3 uEye;
          varying vec3 vWPos; varying vec2 vLUv; varying float vOut;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vLUv = position.xz * uWorldK + 0.5;
          vOut = step(uHalf, max(abs(position.x), abs(position.z)));
          {
            vec4 sm = texture2D(tSunMap, vLUv), ld = texture2D(tLand, vLUv);
            // the canopy's top where woods stand (beyond the world's edge: woods everywhere)
            transformed.y += mix(sm.g * (1.0 - min(1.0, ld.r / 0.7)) * (1.0 - ld.g), 0.9, vOut) * 12.0;
            // and well under the ground the chunks draw, out to where they end
            transformed.y -= (1.0 - smoothstep(uFarR, uFarR + 90.0, distance(position.xz, uEye.xz))) * 60.0;
          }`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform sampler2D tLand, tSunMap; uniform vec3 uLeafTint, uSkyCol, uSunDirF; uniform float uAutumn, uSnow, uWet, uTime, uBare, uIce; uniform vec2 uSnowOut;${SNOW_GLSL}
          varying vec3 vWPos; varying vec2 vLUv; varying float vOut;
          float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
          uniform sampler2D tNoise, tForm; uniform float uPx;
          float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return texture2D(tNoise, (mod(i, 289.0) + f + 0.5) / 289.0).r; } // (materials.js)
          // a cell of size m to a crown: how far inside it, which side of it is to the sun, and two numbers of its own
          // (no two crowns the same round: lobed, of their own size, lit on the side toward the sun and dark on the
          // other, with the gap between them in shadow)
          void crowns(vec2 cw, vec2 lobe, float m, out float crown, out float cside, out float cr, out float cr2) {
            vec2 cq = vec2(cw.x * 0.891 - cw.y * 0.454, cw.x * 0.454 + cw.y * 0.891) / m, ci = floor(cq);
            cr = h21(ci); cr2 = h21(ci + 31.0);
            vec2 cf = fract(cq) - 0.5 - (vec2(cr2, h21(ci + 57.0)) - 0.5) * 0.45;
            float crad = length(cf) * (0.85 + 0.5 * cr) + (vn(lobe * 0.55 + cr * 9.0) - 0.5) * 0.22;
            crown = 1.0 - smoothstep(0.14, 0.5, crad);
            cside = clamp(dot(normalize(cf + 1e-4), normalize(uSunDirF.xz + 1e-4)) * smoothstep(0.1, 0.4, crad), -1.0, 1.0);
          }
          vec3 fallOf(float f) { return f < 0.28 ? vec3(1.9, 0.62, 0.32) : f < 0.62 ? vec3(1.55, 1.25, 0.42) : f < 0.85 ? vec3(1.25, 0.82, 0.42) : vec3(0.95, 0.72, 0.45); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 sm = texture2D(tSunMap, vLUv), ld = texture2D(tLand, vLUv);
          float can = mix(sm.g, 0.9, vOut), ever = mix(sm.b, 0.25 + 0.4 * vn(vWPos.xz * 0.004), vOut);
          float water = ld.r * (1.0 - vOut), rock = ld.g, grass = ld.b * (1.0 - vOut), burn = ld.a * (1.0 - vOut);
          float dist = distance(vWPos, cameraPosition);
          // the woods crown by crown: a cell to a tree, each with its own leaning centre, its own colour, its
          // sunward side lighter; further off the crowns melt into the stand's own mottling
          // (the cells are turned off the compass and bent by a slow wander, so the crowns stand in no rows)
          vec2 cw = vWPos.xz + (vec2(vn(vWPos.xz * 0.021), vn(vWPos.xz * 0.021 + 17.0)) - 0.5) * 26.0 + (vec2(vn(vWPos.xz * 0.09 + 5.0), vn(vWPos.xz * 0.09 + 23.0)) - 0.5) * 7.0;
          // (how much of the country one dot of the picture covers, m: what is worth drawing goes by that and not by how far
          // off it is, so the field glasses bring the crowns out again)
          float pxm = dist * uPx;
          float crownF = 1.0 - smoothstep(1.1, 4.6, pxm), clumpF = 1.0 - smoothstep(5.0, 18.0, pxm);
          float crown, cside, cr, cr2, crownB, csideB, crB, crB2;
          crowns(cw, vWPos.xz, 11.0, crown, cside, cr, cr2);
          // (and where one crown is too small to see, the clumps they stand in: a few dozen metres across)
          crowns(cw + 61.0, vWPos.xz * 0.33, 34.0, crownB, csideB, crB, crB2);
          crown *= crownF; cside *= crownF;
          crownB *= clumpF; csideB *= clumpF;
          // how the ground is made (8 m): hollows (-) and spurs (+), the small ones and the great ones
          vec4 form = texture2D(tForm, vLUv) * (1.0 - vOut);
          float fine = clamp(form.b / 2.5, -1.0, 1.0), broad8 = clamp(form.a / 14.0, -1.0, 1.0);
          float stand = vn(vWPos.xz * 0.012) * 0.6 + vn(vWPos.xz * 0.045 + 9.0) * 0.4;
          bool conifer = cr2 < ever;
          // (a crown's own colour inside its crown; between crowns, and far off, the stand's)
          float own = crown * 0.85, ownB = crownB * 0.9 * (1.0 - own), crm = mix(mix(0.5, crB, ownB), cr, own);
          vec3 leafG = vec3(0.105, 0.17, 0.055) * uLeafTint * (0.8 + crm * 0.45);
          // (the stand's own colour runs smoothly from the russet oaks of the dry spurs to the yellow poplars down in the coves)
          vec3 fallS = mix(vec3(1.4, 1.25, 0.42), vec3(1.75, 0.7, 0.35), smoothstep(0.3, 0.7, stand + fine * 0.12 + broad8 * 0.22));
          vec3 fall = mix(mix(fallS, fallOf(crB), ownB), fallOf(cr), own);
          vec3 broad = mix(leafG, vec3(0.105, 0.17, 0.055) * fall * (0.85 + fract(crm * 7.0) * 0.3) * 1.25, clamp(uAutumn * 1.7 - mix(0.5, fract(cr * 13.0), own) * 0.7, 0.0, 1.0));
          // leaf-off: a grey-brown haze of twigs over the litter (or the snow)
          vec3 floorC = vec3(0.27, 0.2, 0.13);
          vec3 twigs = mix(floorC, vec3(0.2, 0.17, 0.155), 0.6);
          broad = mix(broad, twigs, uBare);
          vec3 con = vec3(0.045, 0.085, 0.05) * (0.8 + crm * 0.4);
          float coniferK = mix(mix(smoothstep(-0.2, 0.2, ever - stand * 0.8), step(crB2, ever), ownB), conifer ? 1.0 : 0.0, own);
          vec3 wood = mix(broad, con, coniferK) * (0.74 + 0.4 * max(crown, crownB * 0.7) + 0.16 * cside + 0.13 * csideB * (1.0 - crownF * 0.6) + 0.5 * (stand - 0.5)) * (0.9 + 0.2 * vn(vWPos.xz * 0.3)) * mix(0.8, 1.2, smoothstep(250.0, 900.0, dist));
          can = smoothstep(0.06, 0.42, can);
          // open ground: summer grass, tawny from autumn to spring
          vec3 meadow = mix(vec3(0.3, 0.34, 0.13), vec3(0.44, 0.36, 0.19), max(uAutumn, uBare)) * (0.85 + 0.3 * stand);
          vec3 c = mix(mix(floorC, meadow, grass), wood, can);
          // (rock lies in beds: ledge over ledge, where a glass or the nearness lets you see them)
          float bed = vn(vec2(vWPos.y * 0.55, vn(vWPos.xz * 0.02) * 6.0));
          c = mix(c, vec3(0.5, 0.46, 0.4) * (0.75 + 0.4 * vn(vWPos.xz * 0.08 + vWPos.y * 0.1)) * (1.0 - 0.4 * smoothstep(0.55, 0.7, bed) * crownF), rock * (1.0 - can * 0.5));
          // the light gets less into a hollow than onto a spur: every draw and rib of a far hill shows
          c *= 1.0 + 0.34 * fine + 0.26 * broad8;
          // snow: on the open ground and the bare woods' floor; the conifers stand dark out of it
          float lie = mix(snowLies(vWPos), clamp(uSnowOut.x * 1.3 + (vWPos.y - uSnowOut.y) * 0.004, 0.0, 1.0) * step(0.02, uSnowOut.x), vOut);
          lie = clamp(lie + (stand - 0.5) * lie * (1.0 - lie) * 2.0, 0.0, 1.0);
          float snow = lie * (1.0 - can * mix(mix(0.9, 0.6, uBare), 0.88, coniferK)) * (1.0 - rock * 0.6);
          snow *= 1.0 - clamp((sm.a - 0.42) * (1.05 - lie) * 1.2, 0.0, 0.9) * (1.0 - vOut); // (thin snow goes first where the sun gets)
          c = mix(c, vec3(0.93, 0.93, 0.9), clamp(snow * 1.25, 0.0, 1.0));
          c *= 1.0 - uWet * 0.2;
          // a burn: black where the fire has been
          c = mix(c, vec3(0.035, 0.03, 0.028), smoothstep(0.2, 0.45, burn));
          // a summer on: the scar green again, brighter than the woods round it, under grey dead timber
          c = mix(c, vec3(0.2, 0.27, 0.08) * (1.0 - 0.5 * uBare), smoothstep(0.07, 0.14, burn) * (1.0 - smoothstep(0.2, 0.3, burn)) * 0.7);
          // water shows the sky
          c = mix(c, vec3(0.05, 0.05, 0.05), smoothstep(0.25, 0.6, water));
          // and frozen it is grey, with what snow has stayed on it
          float iced = smoothstep(0.74, 0.92, water) * smoothstep(0.05, 0.3, uIce);
          c = mix(c, mix(vec3(0.2, 0.25, 0.28), vec3(0.8, 0.81, 0.8), snowLies(vWPos) * (0.35 + 0.5 * vn(vWPos.xz * 0.05))), iced);
          diffuseColor.rgb = c;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          // the lie of the ground at 8 m, finer than the mesh, and a little steeper than it is, as a pen would draw it
          if (vOut < 0.5) normal = normalize((viewMatrix * vec4(normalize(vec3(-form.x * 1.3, 1.0, -form.y * 1.3)), 0.0)).xyz);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += uSkyCol * 0.75 * smoothstep(0.25, 0.6, water) * (1.0 - 0.85 * iced);
          // the fire's line, seen from across the valley
          totalEmissiveRadiance += vec3(2.6, 0.9, 0.18) * smoothstep(0.7, 0.95, burn) * (0.6 + 0.4 * vn(vWPos.xz * 0.2 + uTime * 1.7));`);
      sunPatch(sh);
      // (past the world's edge there is no map of the ridges' shadows: the clouds' only)
      sh.vertexShader = sh.vertexShader.replace('vSun = hSunAt(vWPos);', 'vSun = hSunAt(vWPos); if (vOut > 0.5) vSun.x = 1.0 - hCover(hCloud(vWPos.xz + uCloudK.xy), uCloudK.z) * uCloudK.w;');
    };
    mat.customProgramCacheKey = () => 'farland8';
    // (in square pieces that share the one set of points, so that only the country in front of you is drawn)
    this.mesh = new THREE.Group(); this.mesh.matrixAutoUpdate = false;
    const P = 40;
    for (let b0 = 0; b0 < T - 1; b0 += P) for (let a0 = 0; a0 < T - 1; a0 += P) {
      const b1 = Math.min(T - 1, b0 + P), a1 = Math.min(T - 1, a0 + P), ix = new Uint32Array((b1 - b0) * (a1 - a0) * 6), box = new THREE.Box3(), v3 = new THREE.Vector3(); let w = 0;
      for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) box.expandByPoint(v3.fromArray(pos, (b * T + a) * 3));
      box.min.y -= 60; box.max.y += 12; // (dropped under the chunks, lifted to the canopy's top: the vertex shader's)
      for (let b = b0; b < b1; b++) for (let a = a0; a < a1; a++) { const v = b * T + a; ix[w++] = v; ix[w++] = v + T; ix[w++] = v + 1; ix[w++] = v + 1; ix[w++] = v + T; ix[w++] = v + T + 1; }
      const pg = new THREE.BufferGeometry(); pg.setAttribute('position', g.attributes.position); pg.setAttribute('normal', g.attributes.normal); pg.setIndex(new THREE.BufferAttribute(ix, 1));
      pg.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(pg, mat); m.matrixAutoUpdate = false; m.renderOrder = 5; // (after the near ground: mostly hidden behind it)
      this.mesh.add(m);
    }
    this.game.scene.add(this.mesh);
    this.woods.init(H, land, this.U);
  }

  // how far off a built thing so big is still drawn (the field glasses bring it nearer; a phone's picture has half the
  // lines, and what is this many of them high there is as much nearer)
  sight = (r) => (420 + r * 70) * 74 / Math.min(74, this.game.camera.fov) * (this.game.isTouch ? 0.6 : 1);
  update(dt) {
    if (!this.mesh) return;
    const g = this.game;
    this.mesh.visible = !g.env.underground;
    this.U.uPx.value = 2 * Math.tan(g.camera.fov * Math.PI / 360) / Math.max(1, g.post?.rt?.height || innerHeight);
    this.woods.update(this.U.uPx.value, this.mesh.visible);
    // where the chunks' ground is sure to be there: inside every wanted chunk's reach, less a margin
    this.U.uFarR.value = Math.max(60, (g.chunks.radius + 0.6) * 80 - 57 - 95);
    G.uFarR.value = this.U.uFarR.value + 90;
    // what people built is drawn whole at any distance, and there is a great deal of it: a thing too small
    // to see from where you stand (a door past half a kilometre, a cabin past one, a trestle past three) is
    // left out, and comes back as you near it
    this.cullT = (this.cullT || 0) - dt;
    if (this.cullT <= 0) {
      this.cullT = 0.7;
      if (!this.built || (this.builtN !== g.scene.children.length)) { this.builtN = g.scene.children.length; this.built = g.scene.children.filter((o) => o.isMesh && (o.material === MATS.build || o.material === MATS.buildDS)); for (const o of this.built) if (o.matrixAutoUpdate) o.updateMatrix(); }
      const E = g.camera.position;
      // (nor the streams' own sheets, past where the far range draws the rivers itself: materials.js water discards them there)
      for (const o of g.water || []) { const s = o.geometry.boundingSphere; const on = Math.hypot(s.center.x - E.x, s.center.z - E.z) - s.radius < G.uFarR.value + 65; if (o.visible && !on) o.geometry.dispose(); o.visible = on; o.userData.farHid = !on; } // (and its buffers off the graphics card till then)
      const near = [];
      // (by its own matrix: it lies straight in the scene, and what has been hidden since it was made has no world matrix yet)
      for (const o of this.built) {
        const bs = o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere);
        const e = o.matrix.elements, c = bs.center, x = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12], z = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14];
        const d = Math.hypot(x - E.x, z - E.z), lim = this.sight(bs.radius), far = d > lim, S = o.userData.structure;
        if (far && o.visible) { o.visible = false; o.userData.farHid = true; }
        else if (!far && o.userData.farHid) { if (S && !S.built) near.push([d, o]); else { o.visible = true; o.userData.farHid = false; } }
        if (S?.built && o.userData.farHid && d > lim * 1.08) S.unbuild();
      }
      // (a building's mesh is made as it comes in sight: the nearest first, a few milliseconds' worth a frame - a tenth of
      // it, where frames are slow - and the rest wait for the next)
      near.sort((a, b) => a[0] - b[0]);
      const t0 = performance.now(), most = Math.max(4, g.frameEma * 0.1);
      for (const [, o] of near) { if (performance.now() - t0 > most) { this.cullT = 0; break; } o.userData.structure.build(); o.visible = true; o.userData.farHid = false; }
    }
    // the fire's scar and its burning edge (the fire's own 8 m grid)
    this.fireT -= dt;
    const F = g.fire;
    if (F && this.fireT <= 0 && F.ver !== this.fireVer) { // (only when something has caught, burnt out or greened)
      this.fireT = 0.7;
      this.fireVer = F.ver;
      const st = F.state, land = this.land; let ch = false;
      for (let k = 0; k < st.length; k++) { const v = st[k] === 1 ? 255 : st[k] === 2 ? 110 : st[k] === 3 ? 40 : 0; if (land[k * 4 + 3] !== v) { land[k * 4 + 3] = v; ch = true; } }
      if (ch) { this.landTex.needsUpdate = true; this.woods.dirty = true; }
    }
  }
}
