import * as THREE from 'three';
import { prep, merge, M, jitter } from '../world/geometries.js';
import { MATS, G } from './materials.js';
import { makeFlame } from './flames.js';
export { makeFlame };

let campGeom = null;
function campfireGeom() {
  if (campGeom) return campGeom;
  const P = [];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    P.push(prep(jitter(new THREE.IcosahedronGeometry(0.2, 0), 0.08, i), [0.5, 0.47, 0.42], M(Math.cos(a) * 0.62, 0.1, Math.sin(a) * 0.62)));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.3;
    P.push(prep(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 5), [0.3, 0.2, 0.13], M(Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2, 0, -a, 1.1)));
  }
  P.push(prep(new THREE.CylinderGeometry(0.4, 0.45, 0.04, 8), [0.12, 0.08, 0.06], M(0, 0.02, 0)));
  campGeom = merge(P);
  return campGeom;
}

export function makeCampfire(game, x, y, z) {
  const grp = new THREE.Group();
  grp.position.set(x, y, z);
  grp.add(new THREE.Mesh(campfireGeom(), MATS.build));
  const flame = makeFlame(0.95, 1.6);
  flame.position.y = 0.05;
  grp.add(flame);
  game.scene.add(grp);
  const fire = { x, y, z, r: 7.5, burn: 210, mesh: grp, flame, light: { pos: new THREE.Vector3(x, y + 0.8, z), color: new THREE.Color(1, 0.55, 0.22), intensity: 22, flicker: 0.3, range: 26 } };
  fire.interact = { x, y: y + 0.4, z, r: 1.6, kind: 'fire', fire, label: 'Feed the fire (2 sticks)' };
  game.interactables.insert(fire.interact);
  fire.smoke = new Smoke(game, new THREE.Vector3(x, y + 1.2, z), 0.6, { q: 0.04, r0: 0.24, dens: 1.5, tint: 0.15 });
  return fire;
}

// Burning, it lays down a bed of coals; burnt out, they give their heat back for some minutes yet, and glow
export function updateFire(f, dt) {
  f.burn = Math.max(0, f.burn - dt);
  const p = Math.min(1, f.burn / 40); f.coal = f.burn > 0 ? Math.min(1, (f.coal ?? 0.3) + dt / 150) : (f.coal || 0) * Math.exp(-dt / 170);
  f.flame.userData.u.uPower.value = p;
  f.flame.scale.setScalar(p > 0 ? 0.45 + p * 0.65 : 0.001);
  f.light.intensity = 22 * p + 3.5 * f.coal * (1 - p);
  f.smoke.rate = Math.max(p, f.coal > 0.25 ? 0.25 * f.coal : 0); if (f.smoke.plume) { f.smoke.plume.q = 0.006 + 0.036 * p; f.smoke.plume.glow = p; f.smoke.plume.dens = 1.5 + 3 * (f.smoky || 0); }
}
// What a campfire gives off, kW: twelve just caught, some forty burning well, and the coals after
export const fireKW = (f) => (f.burn > 0 ? 14 + 28 * Math.min(1, f.burn / 120) : 0) + 8 * (f.coal || 0) * (f.burn > 0 ? 0.3 : 1);

// ------------------------------------------------------------ smoke
const SMOKE_V = /* glsl */`
attribute float aS;
uniform float uTime; uniform vec2 uWind; uniform float uRate; uniform float uScale;
varying float vA;
void main(){
  float t = fract(uTime * 0.07 + aS);
  vec3 p = position;
  p.y += t * 9.0 * uScale;
  p.xz += uWind * t * t * 6.0 + vec2(sin(aS * 50.0 + uTime * 0.5), cos(aS * 31.0 + uTime * 0.4)) * t * 1.3;
  vA = (1.0 - t) * smoothstep(0.0, 0.1, t) * uRate;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = (90.0 + t * 260.0) * uScale / -mv.z;
}`;
const SMOKE_F = /* glsl */`
varying float vA; uniform float uAmb;
void main(){
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  if (d > 0.5) discard;
  float a = (1.0 - smoothstep(0.15, 0.5, d)) * vA * 0.5;
  gl_FragColor = vec4(vec3(0.33, 0.3, 0.27) * max(min(uAmb, 1.0), 0.3) * a, a); // (dim at night: only the fire under it lights it)
}`;

// A smoke. Near you it is a volume of its own (volsmoke.js: a plume, by how hot the fire under it is: q MW, r0 the m across it leaves by, dens how
// thick, tint 0 pale .. 1 black); far off, or with that turned off, a column of soft points. plume null: only ever the points (dust)
export class Smoke {
  constructor(game, pos, scale = 1, plume = { q: 0.05 * scale, r0: 0.25 * scale, dens: 1.3, tint: 0.2 }) {
    const N = 26;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(N * 3), s = new Float32Array(N);
    for (let i = 0; i < N; i++) { s[i] = i / N + Math.random() * 0.02; }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('aS', new THREE.BufferAttribute(s, 1));
    this.u = { uTime: G.uTime, uWind: G.uWind, uRate: { value: 1 }, uScale: { value: scale }, uAmb: G.uAmb };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: SMOKE_V, fragmentShader: SMOKE_F, uniforms: this.u, transparent: true, depthWrite: false }));
    this.points.position.copy(pos);
    this.points.frustumCulled = false;
    game.scene.add(this.points);
    if (plume) { this.plume = { glow: 0, seed: Math.random() * 50, ...plume, at: this.points.position, rate: 1, points: this.points }; this.vol = () => game.post?.smoke; this.vol()?.plumes.add(this.plume); }
  }
  set rate(v) { this.u.uRate.value = v; if (this.plume) { this.plume.rate = v; this.vol()?.plumes.add(this.plume); } }
  get rate() { return this.u.uRate.value; }
  dispose(scene) { if (this.plume) this.vol()?.plumes.delete(this.plume); scene.remove(this.points); this.points.geometry.dispose(); }
}

// -------------------------------------------------------------- salt ring ward
export function makeSaltRing(game, x, y, z) {
  const P = [];
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    P.push(prep(new THREE.BoxGeometry(0.35, 0.03, 0.12), [0.95, 0.93, 0.88], M(Math.cos(a) * 4.5, 0.03, Math.sin(a) * 4.5, 0, -a, 0)));
  }
  const m = new THREE.Mesh(merge(P), MATS.build);
  m.position.set(x, y, z);
  game.scene.add(m);
  return { x, z, r: 4.5, t: 150, mesh: m };
}
