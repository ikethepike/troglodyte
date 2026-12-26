// How each stream itself stands (game/hydrology.js), for the shader that draws it: one texel to each point of each
// stream (the flash, the flash off bare ground, the swell, the water let go into it, each against the range's own flood),
// and before them where each stream's points begin. materials.js makeWaterMaterial reads it; worldgen riseAt is the same rule.
import * as THREE from 'three';
import { G } from './materials.js';
const WD = 256;
export class LocalWater {
  constructor(H) {
    this.H = H; const R = H.base.length - 1, at = this.at = Math.ceil(R / WD) * WD, h = Math.ceil((at + H.np) / WD), a = this.a = new Float32Array(WD * h * 4);
    for (let r = 0; r < R; r++) a[r * 4] = at + H.base[r];
    const t = this.tex = new THREE.DataTexture(a, WD, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true;
    G.tLoc.value = t; this.still = true;
  }
  show() {
    const { f, b, s, e, np } = this.H, a = this.a; let o = this.at * 4, any = false;
    for (let i = 0; i < np; i++, o += 4) { a[o] = f[i]; a[o + 1] = b[i]; a[o + 2] = s[i]; a[o + 3] = e[i]; if (!any && Math.abs(f[i]) + Math.abs(b[i]) + Math.abs(s[i]) + e[i] > 1e-4) any = true; }
    if (any || !this.still) this.tex.needsUpdate = true; this.still = !any;
  }
}
