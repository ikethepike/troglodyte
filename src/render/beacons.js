import * as THREE from 'three';
import { G } from './materials.js';
import { site, groundAt } from '../world/worldgen.js';

// What a person sees of other people from a long way off, now that the far country is there to look at:
//   - by day, smoke: the depot's stove at the railroad, standing up out of the river valley; your own
//     fire's, which is how you find your camp again from the ridge (and how anyone would find you), and
//     the bigger for wet wood on it (work.js smoky);
//   - by night, light: the lamp on its bracket by the depot's door, the operator's window, your fire.
// A column leans with the wind and shears off flat on a windy day; on a still cold morning it stands
// straight up and spreads under the inversion. A light is a point: it carries through thin haze, goes in
// fog and rain, and is hidden by any ridge between (it is drawn in the world, behind the ground).
// Near to, the things themselves are there (the fire, its own smoke), so these fade in with distance.

const MAXS = 6, SEG = 12, MAXL = 12;

export class Beacons {
  constructor(game) { this.game = game; }

  init() {
    const g = this.game;
    // --- smoke columns: a ribbon each, standing on its source
    const nV = MAXS * (SEG + 1) * 2, base = new Float32Array(nV * 4), uv = new Float32Array(nV * 2), idx = [];
    for (let s = 0; s < MAXS; s++) for (let i = 0; i <= SEG; i++) for (let k = 0; k < 2; k++) {
      const v = (s * (SEG + 1) + i) * 2 + k; uv[v * 2] = k - 0.5; uv[v * 2 + 1] = i / SEG;
      if (i < SEG && k === 0) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nV * 3), 3));
    sg.setAttribute('aBase', this.sBase = new THREE.BufferAttribute(base, 4)); this.sBase.setUsage(THREE.DynamicDrawUsage);
    sg.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
    sg.setIndex(idx);
    this.sU = { uTime: G.uTime, uWindV: { value: new THREE.Vector3() }, uLit: { value: new THREE.Color() }, uFogD: { value: 0 }, uLid: { value: 0 } };
    this.smoke = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms: this.sU, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      vertexShader: /* glsl */`
        attribute vec4 aBase; attribute vec2 aUv; uniform vec3 uWindV; uniform float uTime, uFogD, uLid;
        varying vec2 vUv; varying float vA; varying float vSeed;
        void main(){
          float v = aUv.y, H = aBase.w, wind = uWindV.z;
          // it rises fast and hot, then the wind has it: the faster the wind the sooner it lies over; under a
          // morning inversion it stops rising at the lid and spreads there
          float rise = H * (1.0 - exp(-v * 2.2)) / (1.0 + wind * 2.2);
          rise = mix(rise, min(rise, 38.0 + 6.0 * v), uLid);
          float drift = H * v * v * (0.25 + wind * 2.6) + uLid * v * v * 30.0;
          vec3 p = aBase.xyz + vec3(uWindV.x * drift, rise, uWindV.y * drift);
          float seed = fract(aBase.x * 0.137 + aBase.z * 0.291);
          p.xz += vec2(sin(v * 5.0 + uTime * 0.21 + seed * 6.0), cos(v * 4.0 + uTime * 0.17 + seed * 9.0)) * v * H * 0.035;
          vec3 toC = cameraPosition - p; float d = length(toC);
          vec3 side = normalize(cross(vec3(uWindV.x * drift * 2.0, rise + 1.0, uWindV.y * drift * 2.0), toC) + 1e-4);
          p += side * aUv.x * (2.0 + v * H * (0.34 + uLid * 0.25));
          vUv = aUv; vSeed = seed;
          float dc = distance(aBase.xyz, cameraPosition);
          vA = step(1.0, H) * smoothstep(70.0, 190.0, dc) * exp(-pow(d * uFogD * 0.8, 2.0));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uLit; uniform float uTime; varying vec2 vUv; varying float vA; varying float vSeed;
        float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
        void main(){
          float v = vUv.y, u = vUv.x * 2.0;
          float puff = vn(vec2(u * 1.6 + vSeed * 20.0, v * 9.0 - uTime * 0.35)) * 0.6 + vn(vec2(u * 3.7, v * 21.0 - uTime * 0.6 + vSeed * 7.0)) * 0.4;
          float a = (1.0 - smoothstep(0.35, 1.0, abs(u) + (puff - 0.5) * 0.7)) * smoothstep(0.0, 0.05, v) * pow(1.0 - v, 0.8) * (0.35 + 0.65 * puff);
          a *= vA * 0.85;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uLit * (0.8 + 0.3 * puff), a);
        }`,
    }));
    this.smoke.frustumCulled = false; this.smoke.renderOrder = 6;
    g.scene.add(this.smoke);

    // --- lights: points
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', this.lPos = new THREE.BufferAttribute(new Float32Array(MAXL * 3), 3)); this.lPos.setUsage(THREE.DynamicDrawUsage);
    lg.setAttribute('aK', this.lK = new THREE.BufferAttribute(new Float32Array(MAXL * 2), 2)); this.lK.setUsage(THREE.DynamicDrawUsage);
    this.lU = { uTime: G.uTime, uNight: { value: 0 }, uFogD: { value: 0 }, uPx: { value: 1 } };
    this.lights = new THREE.Points(lg, new THREE.ShaderMaterial({
      uniforms: this.lU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: /* glsl */`
        attribute vec2 aK; uniform float uTime, uNight, uFogD, uPx; varying float vK;
        void main(){
          vec4 mv = viewMatrix * vec4(position, 1.0); float d = length(mv.xyz);
          // (a flame wavers; a lamp behind glass only shimmers with the air between)
          float fl = 1.0 - aK.y * 0.35 * (0.5 + 0.5 * sin(uTime * 9.0 + position.x)) * (0.6 + 0.4 * sin(uTime * 23.0 + position.z));
          fl *= 0.88 + 0.12 * sin(uTime * 3.1 + position.x * 0.7 + d * 0.01);
          vK = aK.x * uNight * fl * smoothstep(45.0, 140.0, d) * exp(-pow(d * uFogD * 0.55, 2.0));
          gl_PointSize = clamp(300.0 * sqrt(aK.x) / d, 3.0, 7.0) * uPx;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying float vK;
        void main(){ vec2 c = gl_PointCoord - 0.5; float r = dot(c, c) * 4.0; if (r > 1.0 || vK < 0.01) discard;
          gl_FragColor = vec4(vec3(1.0, 0.72, 0.36) * vK * (1.0 - r) * (1.0 - r) * 3.0, 1.0); }`,
    }));
    this.lights.frustumCulled = false; this.lights.renderOrder = 7;
    g.scene.add(this.lights);
    this.t = 0;
  }

  // everything that shows: [{x, y, z, smoke: column height in m (0: none), light: 0..1, flame}]
  sources() {
    const g = this.game, out = [];
    const d = g.extraction || site('town');
    if (d) {
      const y = groundAt(d.x, d.z);
      out.push({ x: d.x, y: y + 6.5, z: d.z, smoke: 75, light: 0, flame: 0 });           // the depot's stove
      out.push({ x: d.x - 2.8, y: y + 3.0, z: d.z + 1.2, smoke: 0, light: 1, flame: 0 }); // the lamp by its door
      out.push({ x: d.x + 1.5, y: y + 2.2, z: d.z - 1.0, smoke: 0, light: 0.5, flame: 0 }); // the operator's window
    }
    for (const f of g.fires) if (f.burn > 0 && f !== g.titleFire) out.push({ x: f.x, y: f.y + 0.5, z: f.z, smoke: (45 + Math.min(1, f.burn / 60) * 30) * (1 + (f.smoky || 0) * 0.7) * (f.thin || 1), light: 0.55 + Math.min(1, f.burn / 60) * 0.45, flame: 1 });
    return out;
  }

  update(dt) {
    if (!this.smoke) return;
    const g = this.game, env = g.env;
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.5;
      const S = this.list = this.sources(), sb = this.sBase.array, lp = this.lPos.array, lk = this.lK.array;
      let si = 0, li = 0;
      sb.fill(0); lk.fill(0);
      for (const s of S) {
        if (s.smoke > 0 && si < MAXS) { for (let v = 0; v < (SEG + 1) * 2; v++) { const o = (si * (SEG + 1) * 2 + v) * 4; sb[o] = s.x; sb[o + 1] = s.y; sb[o + 2] = s.z; sb[o + 3] = s.smoke; } si++; }
        if (s.light > 0 && li < MAXL) { lp[li * 3] = s.x; lp[li * 3 + 1] = s.y; lp[li * 3 + 2] = s.z; lk[li * 2] = s.light; lk[li * 2 + 1] = s.flame; li++; }
      }
      this.sBase.needsUpdate = true; this.lPos.needsUpdate = true; this.lK.needsUpdate = true;
    }
    const W = env.weather, a = env.windAngle, day = env.dayFactor, under = env.underground;
    this.sU.uWindV.value.set(-Math.sin(a), Math.cos(a), Math.min(1.2, W.wind)); // (downwind, and how hard)
    // lit by the day (white against a dark hillside), a grey ghost under the moon
    const l = 0.08 + day * 0.8 * (1 - W.cloud * 0.35) + (env.moonLight || 0) * 0.1;
    this.sU.uLit.value.setRGB(l, l * 0.98, l * 0.95);
    // (the air's own thickness: the scene's fog also stands for the dark, which a light is not dimmed by)
    const fd = 0.0004 + W.rain * 0.006 + W.storm * 0.004 + W.fog * 0.02 + (env.precipSnow ? W.rain * 0.022 : 0);
    this.sU.uFogD.value = fd; this.lU.uFogD.value = fd;
    // a still, clear, cold dawn: the smoke meets the inversion's lid and lies along it
    const hr = env.time * 24;
    this.sU.uLid.value = Math.max(0, 1 - W.wind * 4) * Math.max(0, 1 - W.cloud * 2) * (hr < 9.5 ? Math.min(1, (9.5 - hr) / 1.5) : hr > 20 ? 1 : 0);
    this.lU.uNight.value = 1 - THREE.MathUtils.smoothstep(day, 0.15, 0.6);
    this.lU.uPx.value = g.renderer.getPixelRatio?.() || 1;
    this.smoke.visible = !under; this.lights.visible = !under && this.lU.uNight.value > 0.01;
  }
}
