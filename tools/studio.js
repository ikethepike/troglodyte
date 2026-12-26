// The studio (tools/bestiary.mjs): every animal on a bare floor under one plain light, in its poses, drawn by the
// game's own bodies and the game's own animation (fauna.js anim*), with no world to load. Pages of a contact sheet.
import * as THREE from 'three';
import { Fauna } from '../src/game/fauna.js';
import * as C from '../src/game/creatures.js';

const scene = new THREE.Scene(); scene.background = new THREE.Color(0xb9b2a0);
scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a60, 1.6)); const sun = new THREE.DirectionalLight(0xfff2dd, 2.4); sun.position.set(3, 5, 4); scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x9a927c })); scene.add(floor);
const cam = new THREE.PerspectiveCamera(26, 1, 0.05, 60);
const slope = { v: 0 };
export const game = { groundY: (x, z) => z * slope.v, waterAt: () => null, player: { pos: new THREE.Vector3(6, 0, 6), lightLevel: 0 }, env: { dayFactor: 1 }, season: 'autumn', time: 0, tracks: null };
export const F = Object.create(Fauna.prototype); F.game = game;

// one cell: make → an animal; anim(A, dt); set: its state; run it `t` seconds so the pose has settled
export function shot(renderer, c, x, y, w, h) {
  game.season = c.season || 'autumn'; slope.v = c.slope || 0; floor.rotation.x = 0; floor.visible = !c.slope; game.env.dayFactor = c.night ? 0 : 1; game.player.lightLevel = c.night ? 1 : 0;
  const m = c.make(); m.traverse((o) => { if (o.isMesh) o.frustumCulled = false; }); m.visible = true; scene.add(m);
  const A = { m, pos: new THREE.Vector3(), yaw: 0, state: 'off', t: 0, speed: 0, alt: 0, climb: 0, seed: 1, graze: 1, act: 0, grab: 0, twK: -1, tw: 99, ...c.set };
  if (c.build) c.build(A);
  for (let i = 0, n = Math.round((c.t ?? 1.5) * 60); i < n; i++) { if (!c.holdT) A.t += 1 / 60; A.tw = 99; c.anim(A, 1 / 60); }
  m.position.y += c.lift || 0; m.updateMatrixWorld(true);
  const s = c.size, a = c.view ?? 1.15, tgt = new THREE.Vector3(c.dx || 0, s * (c.look ?? 0.42) + (c.up || 0), c.dz || 0);
  cam.position.set(tgt.x + Math.sin(a) * s * 3.1, tgt.y + s * (c.high ?? 0.5), tgt.z + Math.cos(a) * s * 3.1); cam.lookAt(tgt); cam.aspect = w / h; cam.updateProjectionMatrix();
  renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h); renderer.render(scene, cam);
  scene.remove(m);
}
export { THREE, C, scene };
