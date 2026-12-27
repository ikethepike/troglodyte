// The far woods, standing up. Past the chunks the range is one mesh with its crowns painted on (farland.js), and paint lies
// flat: on a slope seen from across a valley it smears. So wherever a crown is big enough on the screen to be seen as one,
// a tree stands there: a card turned to you, rounded or pointed, lit as a dome, its foot in the painted canopy.
//
// How many are drawn goes by what can be seen, not by how far off it is: only what lies in the view (and a margin, so a
// turn of the head finds them there), only out to where a crown comes to a few dots of the picture. The bare eye has a wide
// view of the near hills; through the field glasses the same trees are spent on a narrow one far out.
import * as THREE from 'three';
import { G, sunPatch, SNOW_GLSL } from './materials.js';
import { HALF } from '../world/worldgen.js';

const N = 512, CELL = 8, TREE = 11, MOST = 20000, DOTS = 3; // (a tree to so many metres, the most drawn, the fewest dots high)
const hash = (i, j, s) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(s, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

export class FarWoods {
  constructor(game) { this.game = game; this.key = null; this.n = 0; this.dirty = true; }

  init(H, land, U) {
    this.H = H; this.land = land; this.sun = this.game.env.sunField.data; this.dirty = true;
    if (this.mesh) { this.game.scene.add(this.mesh); return; }
    const g = this.geo = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.P = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); // where its foot is, and its size
    this.C = new THREE.InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(THREE.DynamicDrawUsage); // its own number, conifer or not, how the ground lies (spur or hollow), its stand
    g.setAttribute('aP', this.P); g.setAttribute('aC', this.C); g.instanceCount = 0;
    this.U = { uFarR: U.uFarR, uReach: { value: 1000 } };
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.U, { uLeafTint: G.uLeafTint, uAutumn: G.uAutumn, uSnow: G.uSnow, tSnow: G.tSnow, uWet: G.uWet, uBare: G.uBare, uWash: G.uWash });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 aP, aC; uniform float uFarR, uReach; uniform vec3 uEye;
          varying vec3 vWPos; varying vec2 vQ; varying vec4 vC;`)
        .replace('#include <begin_vertex>', `
          float dT = distance(aP.xz, uEye.xz);
          // (they come up as the chunks' own trees leave off, and sink into the painted woods at the end of their reach)
          float sz = aP.w * smoothstep(uFarR + 20.0, uFarR + 95.0, dT) * (1.0 - smoothstep(uReach * 0.6, uReach, dT));
          vec3 rt = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
          vec3 transformed = aP.xyz + rt * position.x * sz * mix(1.12, 0.72, aC.y) + vec3(0.0, position.y * sz * mix(0.95, 1.4, aC.y), 0.0);
          vQ = vec2(position.x * 2.0, position.y); vC = aC;`)
        .replace('#include <project_vertex>', `#include <project_vertex>
          vWPos = transformed;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uLeafTint; uniform float uAutumn, uSnow, uWet, uBare; uniform sampler2D uWash;${SNOW_GLSL}
          varying vec3 vWPos; varying vec2 vQ; varying vec4 vC;
          uniform sampler2D tNoise;
          float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return texture2D(tNoise, (mod(i, 289.0) + f + 0.5) / 289.0).r; } // (materials.js)
          vec3 fallOf(float f) { return f < 0.28 ? vec3(1.9, 0.62, 0.32) : f < 0.62 ? vec3(1.55, 1.25, 0.42) : f < 0.85 ? vec3(1.25, 0.82, 0.42) : vec3(0.95, 0.72, 0.45); }`)
        .replace('#include <color_fragment>', `
          // the outline: a lobed round head, or a ragged spire
          float lob = vn(vQ * vec2(2.6, 4.2) + vC.x * 91.0) - 0.5, con = vC.y;
          float wide = con > 0.5 ? (1.0 - vQ.y) * 0.95 + lob * 0.35 : sqrt(max(0.0, 1.0 - pow(abs(vQ.y * 2.0 - 0.9) / 1.1, 2.2))) + lob * 0.45;
          if (abs(vQ.x) > wide || vQ.y > 0.99 + lob * 0.1) discard;
          vec3 leafG = vec3(0.105, 0.17, 0.055) * uLeafTint * (0.8 + vC.x * 0.45);
          vec3 broad = mix(leafG, vec3(0.105, 0.17, 0.055) * fallOf(fract(vC.x * 0.55 + vC.w * 0.6 - vC.z * 0.12)) * (0.85 + fract(vC.x * 7.0) * 0.3) * 1.25, clamp(uAutumn * 1.7 - fract(vC.x * 13.0) * 0.7, 0.0, 1.0));
          // (leaf-off: a grey haze of twigs you see through)
          if (con < 0.5 && uBare > 0.5 && vn(vQ * vec2(9.0, 5.0) + vC.x * 37.0) > 0.62 - vQ.y * 0.2) discard;
          broad = mix(broad, vec3(0.215, 0.18, 0.15), uBare);
          vec3 c = mix(broad, vec3(0.045, 0.085, 0.05) * (0.8 + vC.x * 0.4), con);
          // light at the top of it, dark down between it and the next, and masses of leaf in between
          c *= (0.58 + 0.92 * smoothstep(0.1, 0.95, vQ.y)) * (0.86 + 0.5 * lob) * (1.0 + 0.3 * vC.z);
          c = mix(c, vec3(0.93, 0.93, 0.9), snowLies(vWPos) * mix(0.18 * uBare, 0.4, con) * smoothstep(0.3, 0.9, vQ.y));
          c *= 1.0 - uWet * 0.2;
          diffuseColor.rgb = c;`)
        // (lit as a dome: the card's own left and right, up, and toward you)
        .replace('#include <normal_fragment_maps>', `normal = normalize(vec3(vQ.x * 0.85, 0.0, 0.55) + (viewMatrix * vec4(0.0, 0.35 + vQ.y * 0.7, 0.0, 0.0)).xyz);`)
        .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vec3(0.95, 0.84, 0.62) * texture2D(uWash, vWPos.xz / ${(2 * HALF).toFixed(1)} + 0.5).r * 0.7; // (country just fixed in your head)`);
      sunPatch(sh);
    };
    mat.customProgramCacheKey = () => 'farwoods1';
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = 4;
    this.game.scene.add(this.mesh);
  }

  // px: metres to a dot of the picture, for each metre off
  update(px, on) {
    if (!this.mesh) return;
    const g = this.game, cam = g.camera; this.mesh.visible = on && g.settings.quality !== 'low'; if (!this.mesh.visible) return;
    const e = cam.matrixWorld.elements, yaw = Math.atan2(-e[8], -e[10]), x0 = e[12], z0 = e[14], hh = Math.atan(Math.tan(cam.fov * Math.PI / 360) * cam.aspect), near = this.U.uFarR.value;
    // (looked for afresh when the view has turned most of the way through its margin, or you have moved on)
    const K = this.key, m = hh * 0.35 + 0.02; let half = Math.min(Math.PI, hh + m);
    const turned = K ? Math.abs(Math.atan2(Math.sin(yaw - K.yaw), Math.cos(yaw - K.yaw))) : 9;
    if (!this.dirty && K && turned < m * 0.8 && Math.hypot(x0 - K.x, z0 - K.z) < 14 && Math.abs(px / K.px - 1) < 0.12 && Math.abs(near - K.near) < 20) return;
    this.dirty = false; this.key = { yaw, x: x0, z: z0, px, near };
    if (Math.abs(e[9]) > 0.75) half = Math.PI; // (looking steeply up or down: every way round)
    // out to where a crown comes to a few dots; nearer, if that would be more trees than there are to spend
    const reach = Math.min(TREE / (DOTS * px), 3800, Math.sqrt(near * near + MOST * 0.92 * TREE * TREE / half)); this.U.uReach.value = reach;
    let n = 0; const P = this.P.array, C = this.C.array, H = this.H, land = this.land, sun = this.sun, fx = Math.sin(yaw), fz = Math.cos(yaw), ch = Math.cos(half), r0 = near + 20;
    if (reach > r0) {
      // the box round the slice of country in view
      let ax = x0, bx = x0, az = z0, bz = z0; const put = (a) => { const x = x0 + Math.sin(a) * reach, z = z0 + Math.cos(a) * reach; ax = Math.min(ax, x); bx = Math.max(bx, x); az = Math.min(az, z); bz = Math.max(bz, z); };
      put(yaw - half); put(yaw + half); put(yaw); for (let q = -4; q <= 4; q++) { const a = q * Math.PI / 2; if (Math.abs(a - yaw) < half) put(a); }
      const lim = HALF - CELL, i0 = Math.ceil(Math.max(-lim, ax) / TREE), i1 = Math.floor(Math.min(lim, bx) / TREE) - 1, j0 = Math.ceil(Math.max(-lim, az) / TREE), j1 = Math.floor(Math.min(lim, bz) / TREE) - 1, r2 = reach * reach, n2 = r0 * r0;
      for (let j = j0; j <= j1 && n < MOST; j++) for (let i = i0; i <= i1 && n < MOST; i++) {
        const dx0 = i * TREE - x0, dz0 = j * TREE - z0, d2 = dx0 * dx0 + dz0 * dz0; if (d2 > r2 || d2 < n2) continue;
        if ((dx0 * fx + dz0 * fz) < ch * Math.sqrt(d2)) continue;
        const a = hash(i, j, 1), b = hash(i, j, 2), x = (i + a) * TREE, z = (j + b) * TREE, u = (x + HALF) / CELL - 0.5, v = (z + HALF) / CELL - 0.5, iu = u | 0, iv = v | 0, k = iv * N + iu, k4 = k * 4;
        const can = sun[k4 + 1] / 255; if (can < 0.2 + b * 0.25 || land[k4] > 90 || land[k4 + 1] > 150 || land[k4 + 3] > 30) continue; // (no woods here; water; bare rock; burnt)
        const fu = u - iu, fv = v - iv, h = (H[k] * (1 - fu) + H[k + 1] * fu) * (1 - fv) + (H[k + N] * (1 - fu) + H[k + N + 1] * fu) * fv, c = hash(i, j, 3), o = n * 4;
        P[o] = x; P[o + 1] = h + can * 12 - 5.5; P[o + 2] = z; P[o + 3] = 9.5 + c * 5;
        const up = Math.max(0, iv - 5) * N + iu, dn = Math.min(N - 1, iv + 5) * N + iu, lf = iv * N + Math.max(0, iu - 5), rt = iv * N + Math.min(N - 1, iu + 5);
        C[o] = c; C[o + 1] = hash(i, j, 4) < sun[k4 + 2] / 255 ? 1 : 0; C[o + 2] = Math.max(-1, Math.min(1, (H[k] - (H[up] + H[dn] + H[lf] + H[rt]) / 4) / 5)); C[o + 3] = hash(i >> 3, j >> 3, 5);
        n++;
      }
    }
    this.n = n; this.geo.instanceCount = n;
    for (const A of [this.P, this.C]) { A.clearUpdateRanges(); A.addUpdateRange(0, n * 4); A.needsUpdate = true; }
  }
}
