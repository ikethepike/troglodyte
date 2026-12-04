import * as THREE from 'three';
import { G } from './materials.js';

// Smoke filling a room: a hot layer under the ceiling that comes down the walls as the fire on the floor
// feeds it (game/housefire.js keeps its level). Drawn as the room's own box, marched from the eye through
// it: from inside you see the ceiling go grey and the layer come down to you; from outside, only through the
// windows and the open door (the walls are drawn in front of it), and puffing out of them.
const VERT = /* glsl */`
varying vec3 vW;
void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const FRAG = /* glsl */`
uniform mat4 uInv; uniform vec3 uHalf; uniform float uLevel, uTime, uAmb; uniform vec3 uGlow;
varying vec3 vW;
float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
void main(){
  vec3 ro = (uInv * vec4(cameraPosition, 1.0)).xyz, pe = (uInv * vec4(vW, 1.0)).xyz, rd = pe - ro;
  float L = length(rd); rd /= L;
  vec3 inv = 1.0 / rd, t0 = (-uHalf - ro) * inv, t1 = (uHalf - ro) * inv, tn = min(t0, t1);
  float ta = max(max(max(tn.x, tn.y), tn.z), 0.0), tb = L;
  if (tb <= ta) discard;
  float layer = uHalf.y - 2.0 * uHalf.y * uLevel, dt = (tb - ta) / 14.0, T = 1.0;
  float t = ta + dt * h31(vec3(gl_FragCoord.xy, uTime));
  for (int i = 0; i < 14; i++) {
    vec3 p = ro + rd * t; t += dt;
    float n = vn3(p * 1.6 + vec3(0.0, uTime * 0.25, uTime * 0.1)) * 0.6 + vn3(p * 3.7 - uTime * 0.3) * 0.4;
    float rho = smoothstep(layer - 0.35, layer + 0.15 + n * 0.3, p.y) * uLevel * (0.8 + n) * 3.2;
    T *= exp(-rho * dt);
  }
  float a = 1.0 - T;
  if (a < 0.01) discard;
  vec3 col = vec3(0.24, 0.23, 0.22) * clamp(uAmb, 0.2, 0.7) + uGlow; // (a grey-brown smoke, lit dim: it takes the light, not gives it)
  gl_FragColor = vec4(col, a); // (blended over the room: it hides what is behind it as it thickens)
}`;

export class RoomSmoke {
  constructor(game) { this.game = game; this.list = []; }
  // a room (boxCollider form, with its floor and ceiling from st.y0, st.y1)
  add(f, st) {
    const h = st.y1 - st.y0, g = new THREE.BoxGeometry(f.hx * 2, h, f.hz * 2);
    const u = { uInv: { value: new THREE.Matrix4() }, uHalf: { value: new THREE.Vector3(f.hx, h / 2, f.hz) }, uLevel: { value: 0 }, uTime: G.uTime, uAmb: { value: 1 }, uGlow: { value: new THREE.Color(0, 0, 0) } };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: u, transparent: true, depthWrite: false, side: THREE.BackSide }));
    m.position.set(f.x, (st.y0 + st.y1) / 2, f.z); m.rotation.y = Math.atan2(-f.sa, f.ca); // (boxCollider: lx = dx·ca + dz·sa)
    m.updateMatrixWorld(); u.uInv.value.copy(m.matrixWorld).invert();
    m.frustumCulled = false; m.renderOrder = 5;
    this.game.scene.add(m);
    const V = { m, u, st }; this.list.push(V); return V;
  }
  remove(V) { if (!V) return; this.game.scene.remove(V.m); V.m.geometry.dispose(); V.m.material.dispose(); this.list.splice(this.list.indexOf(V), 1); }
  update() {
    const cam = this.game.camera.getWorldPosition(new THREE.Vector3()), lp = new THREE.Vector3();
    for (const V of this.list) {
      // (seen from inside the room, nothing in it hides the smoke from you: the joists and walls would cut
      // holes in its far faces; from outside, the walls hide it but for the windows and the door)
      lp.copy(cam).applyMatrix4(V.u.uInv.value); const h = V.u.uHalf.value;
      V.m.material.depthTest = !(Math.abs(lp.x) < h.x + 0.3 && Math.abs(lp.y) < h.y + 0.3 && Math.abs(lp.z) < h.z + 0.3);
      V.u.uLevel.value = V.st.level; V.u.uAmb.value = G.uAmb?.value ?? 1;
      const burning = this.game.houseFire?.burning.get(V.st.S);
      V.u.uGlow.value.setRGB(burning ? 0.14 : 0.02, burning ? 0.05 : 0.008, burning ? 0.01 : 0.0).multiplyScalar(V.st.level);
    }
  }
}
