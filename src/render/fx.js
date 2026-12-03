import * as THREE from 'three';
import { prep, merge, M, jitter } from '../world/geometries.js';
import { MATS, G } from './materials.js';

const FLAME_V = /* glsl */`
uniform float uTime; uniform float uSeed; varying vec2 vUv;
void main(){
  vUv = uv; vec3 p = position; float h = uv.y;
  p.x += sin(uTime*9.0 + h*5.0 + uSeed) * 0.06 * h;
  p.z += cos(uTime*7.0 + h*4.0 + uSeed) * 0.05 * h;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FLAME_F = /* glsl */`
uniform float uTime; uniform float uPower; uniform float uSeed; varying vec2 vUv;
float h21(vec2 p){ p = fract(mod(p, 289.0)*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
void main(){
  vec2 uv = vUv;
  float n = vn(vec2(uv.x*5.0, uv.y*3.0 - uTime*7.0)) * 0.6 + vn(vec2(uv.x*12.0, uv.y*8.0 - uTime*11.0)) * 0.4;
  float x = uv.x - 0.5 + (n - 0.5) * 0.45 * uv.y + sin(uv.y * 7.0 - uTime * 9.0) * 0.06 * uv.y;
  float w = pow(1.0 - uv.y, 1.15) * 0.32 + 0.01;
  float tongues = sin(uv.x * 19.0 + n * 7.0 - uTime * 4.0) * 0.5 + 0.5;
  float top = 0.72 + (tongues - 0.5) * 0.3 + (n - 0.5) * 0.3;
  if (abs(x) > w || uv.y > top) discard;
  float core = 1.0 - smoothstep(0.0, w * 0.8 + 0.01, abs(x));
  core *= 1.0 - smoothstep(0.1, top, uv.y);
  vec3 c = mix(vec3(1.0, 0.32, 0.05), vec3(2.2, 1.35, 0.42), core);
  gl_FragColor = vec4(c * uPower, 1.0);
}`;

export function makeFlame(w = 0.9, h = 1.5) {
  const u = { uTime: G.uTime, uPower: { value: 1 }, uSeed: { value: Math.random() * 10 } };
  const m = new THREE.ShaderMaterial({ vertexShader: FLAME_V, fragmentShader: FLAME_F, uniforms: u, side: THREE.DoubleSide });
  const g = new THREE.PlaneGeometry(w, h, 1, 6); g.translate(0, h / 2, 0);
  const grp = new THREE.Group();
  for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(g, m); f.rotation.y = (i * Math.PI) / 3; grp.add(f); }
  grp.userData.u = u;
  return grp;
}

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
  const flame = makeFlame(0.85, 1.35);
  flame.position.y = 0.05;
  grp.add(flame);
  game.scene.add(grp);
  const fire = { x, y, z, r: 7.5, burn: 210, mesh: grp, flame, light: { pos: new THREE.Vector3(x, y + 0.8, z), color: new THREE.Color(1, 0.55, 0.22), intensity: 22, flicker: 0.3, range: 26 } };
  fire.interact = { x, y: y + 0.4, z, r: 1.6, kind: 'fire', fire, label: 'Feed the fire (2 sticks)' };
  game.interactables.insert(fire.interact);
  fire.smoke = new Smoke(game, new THREE.Vector3(x, y + 1.2, z), 0.6);
  return fire;
}

export function updateFire(f, dt) {
  f.burn = Math.max(0, f.burn - dt);
  const p = Math.min(1, f.burn / 40);
  f.flame.userData.u.uPower.value = p;
  f.flame.scale.setScalar(0.5 + p * 0.6);
  f.light.intensity = 22 * p;
  f.smoke.rate = p;
}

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

export class Smoke {
  constructor(game, pos, scale = 1) {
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
  }
  set rate(v) { this.u.uRate.value = v; }
  dispose(scene) { scene.remove(this.points); this.points.geometry.dispose(); }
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
