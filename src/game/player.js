import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { clamp, lerp, smoothstep } from '../util/noise.js';
import { resolveCircle, resolveLimbs, rockBlocked, flankAt } from '../util/spatial.js';
import { MASK_LAYER } from '../render/post.js';
import { G } from '../render/materials.js';
import { trailDist } from '../world/worldgen.js';
import { underFall } from '../world/waterfalls.js';
import { slickHow, SLICK_TRAIL } from '../world/slick.js';
import { gripHand, leftHand, heldMaterial } from '../render/hands.js';
import { slim, weld } from '../util/packed.js';
const _out = { px: 0, pz: 0 }; // (rockBlocked's way out)

const FLAME_V = /* glsl */`
uniform float uTime; varying vec2 vUv; varying float vH;
void main(){
  vUv = uv; vec3 p = position;
  float h = uv.y;
  p.x += sin(uTime*13.0 + h*6.0) * 0.025 * h + sin(uTime*7.3) * 0.015 * h;
  p.z += cos(uTime*11.0 + h*5.0) * 0.02 * h;
  vH = h;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FLAME_F = /* glsl */`
uniform float uTime; uniform float uPower; uniform vec3 uTint; varying vec2 vUv;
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
  gl_FragColor = vec4(c * uPower, 1.0 + (0.3 + 0.65 * core) * uPower); // (alpha: how hot, for the ink - post.js)
}`;

export class Player {
  constructor(game) {
    this.game = game;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0;
    this.yawAcc = 0;
    this.onGround = false;
    this.height = 1.65;
    this.radius = 0.35;
    this.stats = { health: 100, hunger: 80, thirst: 80, warmth: 85, energy: 90, stamina: 100, fuel: 100, oil: 0 };
    this.useLantern = false;
    this.wet = 0;
    this.sprain = 0;
    this.bleeding = 0;
    this.torchLit = true;
    this.swimming = false;
    this.wading = 0;
    this.bob = 0;
    this.stepAcc = 0;
    this.thrustT = 0;
    this.torchWorld = new THREE.Vector3();
    this.fallStartY = null;
    this.hurtT = 0;
    this.dead = false;
    this.buildViewModel();
  }

  buildViewModel() {
    const cam = this.game.camera;
    const vm = new THREE.Group();
    // arm + hand + torch
    const SLEEVE = [0.34, 0.22, 0.13], SKIN = [0.7, 0.52, 0.38], STICK = [0.38, 0.26, 0.16], WRAP = [0.5, 0.4, 0.28];
    const P = [];
    P.push(...gripHand(0.037, { xf: M(0, 0.02, 0) })); // (render/hands.js)
    P.push(prep(new THREE.CylinderGeometry(0.034, 0.042, 0.62, 7), STICK, M(-0.01, 0.12, 0, 0, 0, 0)));
    P.push(prep(new THREE.CylinderGeometry(0.075, 0.05, 0.2, 8), WRAP, M(-0.01, 0.48, 0, 0, 0, 0), 0.3));
    P.push(prep(new THREE.CylinderGeometry(0.06, 0.07, 0.05, 8), [0.12, 0.09, 0.07], M(-0.01, 0.58, 0)));
    this.armMesh = new THREE.Mesh(weld(slim(merge(P, false))), heldMaterial());
    vm.add(this.armMesh);
    // flame quads (crossed)
    this.flameU = { uTime: { value: 0 }, uPower: { value: 1 }, uTint: { value: new THREE.Color(1, 0.6, 0.2) } };
    const fm = new THREE.ShaderMaterial({ vertexShader: FLAME_V, fragmentShader: FLAME_F, uniforms: this.flameU, side: THREE.DoubleSide, depthWrite: true });
    const fg = new THREE.PlaneGeometry(0.34, 0.44, 1, 6); fg.translate(0, 0.19, 0);
    this.flame = new THREE.Group();
    for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(fg, fm); f.rotation.y = (i * Math.PI) / 4; f.frustumCulled = false; this.flame.add(f); }
    this.tip = new THREE.Object3D();
    this.tip.position.set(-0.01, 0.58, 0);
    vm.add(this.tip);
    this.flame.renderOrder = 2;
    this.game.scene.add(this.flame);
    // embers
    const eg = new THREE.BufferGeometry();
    const N = 24;
    const ep = new Float32Array(N * 3), es = new Float32Array(N);
    for (let i = 0; i < N; i++) es[i] = Math.random();
    eg.setAttribute('position', new THREE.BufferAttribute(ep, 3));
    eg.setAttribute('aS', new THREE.BufferAttribute(es, 1));
    this.emberU = { uTime: this.flameU.uTime, uOn: { value: 1 } };
    this.embers = new THREE.Points(eg, new THREE.ShaderMaterial({
      uniforms: this.emberU, transparent: true, depthWrite: false,
      vertexShader: `attribute float aS; uniform float uTime; uniform float uOn; varying float vA;
        void main(){ float t = fract(uTime*0.6 + aS); vec3 p = vec3(sin(aS*40.0 + uTime)*0.1*t, t*0.6 + 0.05, cos(aS*31.0)*0.1*t);
          vA = (1.0 - t) * uOn; vec4 mv = modelViewMatrix * vec4(p,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = 3.0 * (1.0 - t) + 1.0; }`,
      fragmentShader: `varying float vA; void main(){ if (vA < 0.05) discard; gl_FragColor = vec4(vec3(2.4, 1.2, 0.3) * vA, 1.0); }`,
    }));
    this.embers.frustumCulled = false;
    this.flame.add(this.embers);
    // hag lantern (held in other hand, hidden until obtained)
    const LP = [];
    LP.push(prep(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 8), [0.2, 0.18, 0.16], M(0, 0, 0)));
    LP.push(prep(new THREE.CylinderGeometry(0.06, 0.07, 0.02, 8), [0.2, 0.18, 0.16], M(0, 0.2, 0)));
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; LP.push(prep(new THREE.BoxGeometry(0.01, 0.2, 0.01), [0.2, 0.18, 0.16], M(Math.cos(a) * 0.065, 0.1, Math.sin(a) * 0.065))); }
    LP.push(prep(new THREE.TorusGeometry(0.05, 0.006, 4, 8, Math.PI), [0.2, 0.18, 0.16], M(0, 0.22, 0)));
    this.lantern = new THREE.Group();
    this.lantern.add(new THREE.Mesh(merge(LP), new THREE.MeshLambertMaterial({ vertexColors: true })));
    this.lanternGlow = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.8, 0.8) }));
    this.lanternGlow.position.y = 0.1;
    this.lantern.add(this.lanternGlow);
    this.lantern.visible = false;
    this.lantern.scale.setScalar(0.5);
    cam.add(this.lantern);
    // the hand that carries it by the bail (it doesn't swing with the lantern), a right and a left
    const lh = (parts) => { const m = new THREE.Mesh(weld(slim(merge(parts, false))), heldMaterial()); m.visible = false; cam.add(m); return m; };
    const bail = M(0, 0, 0, 0.4, 0, Math.PI / 2);
    this.lanHandR = lh(gripHand(0.012, { xf: bail, elbow: new THREE.Vector3(0.35, -0.5, 0.8) })); this.lanHandL = lh(leftHand(0.012, { xf: bail, elbow: new THREE.Vector3(-0.35, -0.5, 0.8) }));
    // the hand and whatever it holds go on the mask layer (outlined firmly, hatched lightly: post.js),
    // including tools put in it later
    const mark = (o) => o.traverse((c) => { if (c.isMesh) c.layers.enable(MASK_LAYER); });
    mark(vm);
    vm.add = (...os) => { os.forEach(mark); return THREE.Group.prototype.add.apply(vm, os); };
    this.vm = vm;
    cam.add(vm);
    this.vmBase = new THREE.Vector3(0.19, -0.215, -0.4);
    vm.scale.setScalar(0.4);
    vm.position.copy(this.vmBase);
    vm.rotation.set(-0.32, 0.15, 0.38);

    this.torchLight = new THREE.PointLight(0xff9a4a, 20, 34, 1.3);
    this.torchLight.layers.enable(MASK_LAYER); // (post.js: every light is on the mask layer too)
    this.game.scene.add(this.torchLight);
  }

  get eye() { return this.pos.y + this.height; }

  spawn(x, z, yaw = 0) {
    this.game.dropLook?.();
    this.pos.set(x, this.game.groundY(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
    this.pin = null; this.slide = null; this.footing = 1; this.steepT = 0; this.lurch = 0; this.lurchSide = 1; this.buried = 0; this.getupT = 0; this.stuckT = 0; this.slideLook = 0; this.stepY = 0; this.jumpT = 0; this.offT = 1; this.flankT = 0;
    this.fallStartY = null; this.onGround = true; // (set down here: not a fall from wherever you were before)
  }

  look(dx, dy) {
    if (this.game.glance && Math.abs(dx) + Math.abs(dy) > 2) { this.game.glance = null; const r = document.getElementById('glanceRing'); if (r) r.style.opacity = 0; } // (you look where you like)
    if (Math.abs(dx) + Math.abs(dy) > 2) this.game.climbswim?.free();
    const s = this.game.settings.sens * 0.0022 * (this.game.lookScale ?? 1);
    this.yaw -= dx * s; this.yawAcc -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.45, 1.45);
  }

  // A hole in a wall (boards pried off it, a window with its sash out: world/structure holes) by you: duck, how high your
  // eye may be under its head, if you are in one low enough to duck for; climb, the way through one in front of you whose
  // foot is too high to step over ({ x0, z0, y0 } to { x1, z1 } over y). (fx, fz: the way you are pressing, else you look)
  gapHere(fx = 0, fz = -1) {
    const g = this.game, P = this.pos; if (g.riding || g.inUnder || this.swimming || !g.structures) return null;
    if (!fx && !fz) fz = -1;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), wx = fx * c + fz * s, wz = -fx * s + fz * c; let duck = 0, climb = null, bd = 1e9;
    g.structures.near(P.x, P.z, 1.5, (S) => S.gapNear(P.x, P.z, 1.05, (G) => {
      const foot = G.y0 - P.y, dx = P.x - G.x, dz = P.z - G.z, o = dx * -G.tz + dz * G.tx, t = dx * G.tx + dz * G.tz, sd = Math.sign(o) || 1;
      if (foot <= 0.5) { if (Math.abs(o) < G.T + 0.5 && G.y1 > P.y && G.y1 - P.y < 1.8) duck = Math.max(0.5, G.y1 - P.y - 0.15); return; }
      if (foot > 1.5 || (wx * -G.tz + wz * G.tx) * -sd < 0.55 || Math.abs(o) > bd) return;
      const e = Math.max(0, G.half - 0.3), tt = clamp(t, -e, e), far = -sd * (G.T + this.radius + 0.12), x1 = G.x + G.tx * tt - G.tz * far, z1 = G.z + G.tz * tt + G.tx * far;
      const r = resolveCircle(g.colliders, x1, z1, this.radius * 0.8, P.y, true); if (Math.hypot(r.x - x1, r.z - z1) > 0.45) return; // (something stands behind it)
      bd = Math.abs(o); climb = { x0: P.x, z0: P.z, y0: P.y, x1, z1, y: G.y0 - 0.02, room: Math.max(0.5, G.y1 - G.y0 - 0.12), T: 0.55 + foot * 0.25 };
    }));
    // (and under a low roof, a loft's, or what is left of one, you go bent)
    g.structures.near(P.x, P.z, 0.5, (S) => { if (S.kind !== 'building' && !S.age || !S.prepared) return; const h = S.headroom(P.x, P.y, P.z) - 0.12; if (h < 1.68) duck = Math.min(duck || 9, Math.max(0.5, h)); });
    return duck || climb ? { duck, climb } : null;
  }

  update(dt, input) {
    const g = this.game, st = this.stats;
    if (this.dead) return;
    // ---------- movement intent
    let fx = 0, fz = 0;
    if (input.key('KeyW') || input.key('ArrowUp')) fz -= 1;
    if (input.key('KeyS') || input.key('ArrowDown')) fz += 1;
    if (input.key('KeyA') || input.key('ArrowLeft')) fx -= 1;
    if (input.key('KeyD') || input.key('ArrowRight')) fx += 1;
    const pad = input.stick; if (pad) { fx = pad.x; fz = pad.y; }
    if (g.riding || g.look || g.climbswim.ladder) fx = fz = 0; // (in the boat your feet are still: the keys work the pole, game/boat.js; up a tree, you hold on)
    const len = Math.hypot(fx, fz) || 1;
    fx /= len; fz /= len;
    const moving = fx !== 0 || fz !== 0;
    // crouch (C): lower, slower, and much quieter — how you get close to anything wild
    const gap = this.gapHere(fx, fz), V = this.vault;
    const low = !!V || gap?.duck || g.snowground.inHole(this.pos.x, this.pos.z) || g.inUnder && g.inUnder.ceil - this.pos.y < 1.85; // (no room to stand up in: you go on bent double)
    this.crouch = (input.key('KeyC') || !!g.riding || low) && !this.swimming && !g.climbswim.climb && !g.climbswim.ladder; // (in the boat you sit) // (not Ctrl: Ctrl+W would close the tab)
    const sprint = input.key('ShiftLeft') && !g.ui.map.spread && moving && st.stamina > 2 && !this.swimming && fz < 0.2 && !this.crouch && !(g.hotbar?.raise > 0.5); // (glasses up, Shift is your breath: glass.js)
    let speed = 3.6;
    if (sprint) speed = 6.6;
    if (this.crouch) speed = 1.7;
    if (pad && !sprint) speed *= Math.max(0.3, pad.l); // (a stick half over is half a walk)
    if (st.health < 30) speed *= 0.85;
    if (st.warmth <= 0) speed *= 0.8;
    if (this.sprain > 0) speed *= 0.6;
    if (this.venom > 0.05) speed *= 1 - 0.35 * Math.min(1, this.venom); // (a snakebite: game/snakes.js)
    if (g.hotbar && g.hotbar.raise > 0.5) speed *= 0.35; // glasses up: you shuffle
    if (st.energy < 15) speed *= 0.78;

    // water
    const surf = g.surfaceInfo(this.pos.x, this.pos.z, this.pos.y);
    const ground = surf.ground;
    const water = surf.ice ? null : g.waterHere(this.pos.x, this.pos.z, this.pos.y);
    // thin ice: it creaks, and under a moving weight it may give way
    if (surf.ice && surf.ice < 4 && this.onGround) {
      const moving = Math.hypot(this.vel.x, this.vel.z) > 0.5;
      if (moving && Math.random() < dt * (1 - surf.ice / 4) * (input.key('ShiftLeft') ? 1.6 : 0.6)) {
        g.iceHole = { x: this.pos.x, z: this.pos.z, r: 2.2, until: g.time + 25 };
        g.toast('The ice cracks like a shot — and gives way under you!');
        g.learn?.('ice');
        g.audio?.crash?.();
      } else if (Math.random() < dt * 0.4) g.audio?.creak?.();
    }
    let depth = water ? water.level - ground : 0;
    this.wading = 0;
    this.swimming = false;
    // any water over your boot soles soaks your feet; deeper slows you and soaks you through
    this.inWater = !!(water && depth > 0.05 && this.pos.y < water.level - 0.02);
    // the current: what it does to you goes by depth × speed. Under about half a square metre a
    // second you only wade slowly; past that it leans on you and carries you downstream; past about
    // 1.1 it takes your feet and you go with it, and in a rapid it knocks you against the rocks
    this.drift = 0;
    if (water && depth > 0.25 && this.pos.y < water.level - 0.2) {
      const v = water.vel ?? 0.3, dv = depth * v;
      this.wading = clamp(depth / 1.3, 0, 1);
      speed *= lerp(1, 0.5, this.wading) * (1 - clamp(dv / 1.6, 0, 0.55));
      if (depth > 1.3 || dv > 1.1) { this.swimming = true; speed = depth > 1.3 ? 2.1 : 1.2; }
      this.drift = this.swimming ? v * 0.85 : clamp((dv - 0.45) / 0.65, 0, 1) * v * 0.8;
      if (dv > 0.45) {
        if (!this.pin) st.stamina = Math.max(0, st.stamina - dv * (this.log ? 2 : 9) * dt); // (an arm over a drift log: game/freshet.js) (held on a strainer, it is that which tires you)
        if (!this.currentWarned || g.time - this.currentWarned > 40) {
          this.currentWarned = g.time;
          g.toast(dv > 1.1 ? 'The current takes your feet out from under you!' : 'The current leans hard on your legs.');
          g.learn?.('current');
        }
        if (dv > 1.1 && !this.pin && (water.speed ?? 0) > 1.3 && Math.random() < dt * 0.6) this.hurt?.(6, 'rapids');
      }
    }

    // (at the lip of one: remembered a few seconds, for what is said of the drop: plunged)
    for (const R of g.falls?.list || []) if (R.drop > 2 && !R.dry && Math.abs(this.pos.x - R.f.x) < 2.5 && Math.abs(this.pos.z - R.f.z) < 2.5 && this.pos.y > R.f.top - Math.min(1.5, R.drop * 0.4)) this.lip = { R, t: g.time };
    // under a waterfall: it comes down on your head and shoulders, wets you to the skin, and shoves you out from under it
    const veil = !g.fly && !g.inUnder && !g.riding ? underFall(g.falls, this.pos.x, this.pos.y, this.pos.z) : null; this.veil = !!veil;
    if (veil) {
      const k = Math.min(1.6, 0.6 + veil.R.f.w * 0.35) * (1 + g.falls.veilU.uFlow.value * 0.6), s = veil.side * k * 4.5 * dt; this.wet = 1; st.stamina = Math.max(0, st.stamina - k * 7 * dt); speed *= 0.55; this.vel.x += veil.R.dx * s; this.vel.z += veil.R.dz * s; if (!this.onGround && !this.swimming) this.vel.y -= 6 * dt;
      g.shake = Math.max(g.shake || 0, 0.03 * k); if (this.fallStartY === null && this.pos.y < veil.R.f.bottom + 1.5 && (!this.veilT || g.time - this.veilT > 60)) { this.veilT = g.time; g.toast('The fall comes down on your head and shoulders and beats you out from under it.'); }
    }

    // your pace goes with the stroke, on through the pull and off in the glide
    if (this.swimming) speed *= g.climbswim.swim(dt, moving ? 1 : 0, water.level);

    // ---------- the ground under you
    // (natural ground: not a floor, a cave, ice, the boat or deep water)
    // (on a rock's top you stand on the rock: its own shape says where you can stand - world/rocktops.js - and the
    // ground's slope rules, a slide or a face, are not about it)
    const natural = !surf.onFloor && !surf.cave && !surf.ice && !surf.boat && !surf.rock && !this.swimming;
    // (the hill's own shape: a log or a stone beside you is not a slope, to be slid down, refused as a face or not sprung from)
    const gAt = (x, z) => g.surfaceInfo(x, z, this.pos.y, true).ground;
    let gx = 0, gz = 0, slope = 0;
    if (natural && this.onGround) { const e = 0.45; gx = (gAt(this.pos.x + e, this.pos.z) - gAt(this.pos.x - e, this.pos.z)) / (2 * e); gz = (gAt(this.pos.x, this.pos.z + e) - gAt(this.pos.x, this.pos.z - e)) / (2 * e); slope = Math.hypot(gx, gz); }
    this.groundSlope = slope;
    const ahead = new THREE.Vector3(fx, 0, fz).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const env = g.env, wet = G.uWet.value;
    // how slick the ground is here (0 holds .. 1 like soap): wet leaves in the fall (the worst of it), a glaze of
    // ice after freezing rain, rain-greased clay, crusted snow; a fresh slide's raw earth is clay at its worst
    const slickHere = (down = false) => {
      const leaves = wet * 1.4 * Math.max(G.uAutumn.value * 0.8, G.uBare.value) * (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5);
      const raw = g.slides?.rawAt?.(this.pos.x, this.pos.z) || 0;
      const glaze = (env.glaze || 0) * 2.2, clay = wet * (0.5 + raw * 0.9), crust = G.uCrust.value > 0 && env.snowAt(this.pos.x, this.pos.z) > 0.3 ? 0.5 : 0;
      const m = Math.max(leaves, glaze, clay, crust);
      this.slickKind = m === glaze ? 'on the ice' : m === leaves ? 'on the wet leaves' : m === crust ? 'on the crust' : raw > 0.3 ? 'in the raw mud of the slide' : 'in the wet clay';
      if (down) return m; // (once you are down you take the loose of it along with you)
      // (in patches, as it shines - world/slick.js - and hardly at all where the animals have trodden it down)
      const off = clamp((trailDist(this.pos.x, this.pos.z) - 0.7) / 0.4, 0, 1);
      return m * slickHow(this.pos.x, this.pos.z) * (SLICK_TRAIL + (1 - SLICK_TRAIL) * off);
    };
    this.slipT = Math.max(0, (this.slipT || 0) - dt);
    let wear = 0; // (how fast your feet are going from under you)
    this.grabT = Math.max(0, (this.grabT || 0) - dt);
    this.hold = this.slide || this.footing < 0.75 ? this.trunkNear(this.slide ? 1.15 : 0.95) : null;
    if (this.hold && !this.grabT) {
      if (!this.slide) this.steady(this.hold);
      else if (input.key('KeyE') && !this.slide.carry && this.slide.t > 0.15) this.grab(this.hold);
    }
    if (this.slide) this.updateSlide(dt, input, gx, gz, slope, slickHere);
    else if (moving && this.onGround && (!surf.onFloor || surf.cave)) {
      const hA = gAt(this.pos.x + ahead.x * 0.8, this.pos.z + ahead.z * 0.8);
      const climb = surf.rock ? 0 : (hA - ground) / 0.8; // (on top of a thing, the ground round it is not a climb)
      // steep ground slows you to a scramble that takes your wind (hands down, crouched, you keep your grip);
      // a rock face (over ~50°) can't be walked up at all, by any line (the move itself is checked below)
      if (climb > 1.2) speed = 0;
      else if (climb > 0.55) {
        speed *= clamp(1.3 - climb * 0.75, 0.25, 1);
        st.stamina = Math.max(0, st.stamina - (climb - 0.55) * (this.crouch ? 14 : 26) * dt);
        if (st.stamina < 6) speed *= 0.45; // (blown: a step at a time)
      }
      // going down it is the same: past ~35° you go heels first, not at a run
      else if (climb < -0.7 && natural) speed *= clamp(1.35 + climb * 0.5, 0.6, 1);
      // Footing: ground that is steep and slick wears away the feet of anyone who runs on it (never of a walker).
      // Nothing is left to chance: it goes by how steep and how slick, never faster than you can feel it going
      // (the boots skid, the view lurches down the hill) and ease off. Run on regardless and it takes you down.
      if (sprint && natural && !this.slipT && !g.godMode) {
        const steep = Math.abs(climb) - ((env.glaze || 0) > 0.1 ? 0.26 : 0.36), slick = steep > 0 ? slickHere() : 0;
        if (slick > 0.15) { wear = Math.min(0.6, slick * (0.12 + steep * 1.7) * (climb < 0 ? 1 : 0.35)); speed *= 0.82 + 0.18 * this.footing; }
      }
    }
    const foot0 = this.footing;
    this.footing = clamp(foot0 + (wear ? -wear : sprint ? 0.5 : 1.4) * dt, 0, 1);
    if (wear) {
      if ((foot0 > 0.72 && this.footing <= 0.72) || (foot0 > 0.36 && this.footing <= 0.36)) this.skid(gx, gz, slope, this.footing < 0.5 ? 1 : 0.6, this.slickKind);
      if (this.footing <= 0) { this.footing = 1; this.startSlide({ how: this.slickKind, run: true }); g.learn?.('footing'); }
    }
    // ground too steep to stand on (over ~50°, or ~45° at a run, and going on down the hill) takes you
    if (this.wedged && this.wedgeAt && Math.hypot(this.pos.x - this.wedgeAt.x, this.pos.z - this.wedgeAt.z) > 0.8) this.wedged = 0; // (held up against something: until you move off it)
    // - but not at once: your heels go first, and a bank you are over in a stride or two is only a bank
    let going = false;
    if (!this.slide && natural && this.onGround && slope > 1.0 && !this.wedged && !(this.getupT > 0) && !g.godMode && !g.riding) {
      const dx = -gx / slope, dz = -gz / slope;
      // (a face over 50° holds nobody; between 45° and 50° it is going down it that takes you: climbing, you scramble)
      const down = moving ? (ahead.x * dx + ahead.z * dz) : 1;
      // (working up or across a face there is no such grace, or it could be climbed by inches)
      if (down <= 0.2) { if (slope > 1.19 && ground - gAt(this.pos.x + dx * 1.6, this.pos.z + dz * 1.6) > 1.5) this.startSlide({ how: 'steep', run: false }); }
      // (45° to 50° can be gone down heels first, at a walk: it is running on it, or a face steeper than that, that takes you)
      else if ((sprint || slope > 1.19) && ground - gAt(this.pos.x + dx * 2.6, this.pos.z + dz * 2.6) > 2.5) {
        going = true;
        if (!this.steepT) this.skid(gx, gz, slope, 0.8, 'steep');
        this.steepT = (this.steepT || 0) + dt * (slope > 1.19 ? 1.8 : 1);
        if (this.steepT > 0.7) { this.steepT = 0; this.startSlide({ how: 'steep', run: false }); }
      }
    }

    if (!going) this.steepT = Math.max(0, (this.steepT || 0) - dt * 2);

    const slowF = this.slow || 0;
    speed *= 1 - slowF;
    // deep snow in the open drags at every step; under the trees it lies thinner
    const snow = g.env.snowDepth(this.pos.x, this.pos.z); // (1 = 40 cm: a drift in a north cove is worse than that)
    if (snow > 0.3 && !surf.onFloor) speed *= 1 - (snow - 0.3) * 0.45 * (1 - (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5) * 0.6);
    const deep = g.env.indoor || this.swimming ? 0 : g.drifts.at(this.pos.x, this.pos.z); if (deep > 0.5) speed *= Math.max(0.3, 1 - (deep - 0.5) * 0.7); // (over a drift, on all fours as often as not)
    if (this.getupT > 0) { this.getupT -= dt; speed *= 0.1; } // (down, and getting up)
    if (this.buried > 0) { this.buried -= dt; speed = 0; if (this.buried <= 0) g.toast('You drag yourself up out of the dirt.'); }

    if (!this.slide) {
      if (g.env.blizzard > 0.2 && !g.env.indoor && !surf.onFloor && moving) { const w = g.env.airWind, l = w?.length() || 1; if (w) speed *= 1 - 0.22 * g.env.blizzard * Math.max(0, -(ahead.x * w.x + ahead.z * w.y) / l) * (1 - (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5) * 0.5); } // (leaning into it; not with it behind you, or in thick timber)
      let tx = ahead.x * speed, tz = ahead.z * speed;
      // a great storm's gusts shove you bodily: less in the timber, hardly at all got down low
      if (g.env.weather.fury > 0.3 && this.onGround && !g.env.indoor && !surf.onFloor && !g.inCave && !this.swimming) {
        const w = g.env.airWind, l = w?.length() || 1, push = w ? 1.9 * g.env.weather.fury * clamp((g.env.gust || 0) - 0.25, 0, 1) * (this.crouch ? 0.15 : 1) * (1 - (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5) * 0.7) : 0;
        if (push > 0.05) { tx += w.x / l * push; tz += w.y / l * push; }
      }
      if (g.twister?.push.x || g.twister?.push.z) { tx += g.twister.push.x; tz += g.twister.push.z; } // (the wind of a tornado: game/twister.js)
      // on ice your feet barely bite: slow to start, slow to stop
      const glazed = (g.env.glaze || 0) > 0.35 && !g.env.indoor;
      const acc = surf.ice || glazed ? 2.2 : this.onGround || this.swimming ? 12 : 2.5;
      this.vel.x += (tx - this.vel.x) * Math.min(1, acc * dt);
      this.vel.z += (tz - this.vel.z) * Math.min(1, acc * dt);
    }

    // stamina
    if (sprint && !this.slide) st.stamina = Math.max(0, st.stamina - 22 * dt);
    else if (!this.pin && !this.veil && !(moving && this.onGround && this.groundSlope > 0.55)) st.stamina = Math.min(100, st.stamina + (st.warmth > 0 ? 16 : 6) * dt);

    const rung = g.climbswim.stepLadder(dt, input); // (on a ladder: where that has your feet)
    // jump & gravity
    // (Space a moment before you come down is a jump as you do, and a moment after you have stepped off an edge is one from it)
    this.jumpT = input.pressed('Space') ? 0.13 : Math.max(0, (this.jumpT || 0) - dt);
    if (this.onGround) { this.offT = 0; this.springs = this.groundSlope < 0.84; } else this.offT = (this.offT ?? 1) + dt; // (no footing to spring from on ground over ~40°)
    const free = !V && !this.slide && !(this.buried > 0) && !this.swimming && !g.riding && this.jumpT > 0 && !this.pin;
    if (free && gap?.climb && this.onGround && st.stamina > 6) { this.jumpT = 0; this.vault = { ...gap.climb, t: 0 }; this.vel.y = 0; st.stamina -= 6; g.audio?.rustle?.(); }
    else if (free && (this.onGround || this.offT < 0.1 && this.vel.y <= 0) && st.stamina > 8 && this.springs) {
      this.jumpT = 0; this.offT = 1; this.vel.y = 5.2; this.onGround = false; st.stamina -= 8; if (this.fallStartY == null) this.fallStartY = this.pos.y;
    }
    if (this.swimming) {
      const target = water.level - 1.35;
      this.vel.y += (target - this.pos.y) * 6 * dt;
      this.vel.y *= 0.85;
    } else this.vel.y -= 16 * dt;

    let nx = this.pos.x + this.vel.x * dt;
    let nz = this.pos.z + this.vel.z * dt;
    if (this.drift > 0 && water) { const fl = Math.hypot(water.fx, water.fz) || 1; nx += water.fx / fl * this.drift * dt; nz += water.fz / fl * this.drift * dt; } // carried downstream
    let ny = this.pos.y + this.vel.y * dt;
    const wantX = nx, wantZ = nz;

    // through a hole in a wall: up onto its foot, over it bent double, and down on the other side
    if (this.vault) {
      const Q = this.vault, k = Math.min(1, (Q.t += dt / Q.T)), e = k * k * (3 - 2 * k), up = Math.min(1, k / 0.4);
      nx = lerp(Q.x0, Q.x1, e); nz = lerp(Q.z0, Q.z1, e); ny = Q.y0 + (Q.y - Q.y0) * up * (2 - up); this.vel.set((Q.x1 - Q.x0) * 0.8, 0, (Q.z1 - Q.z0) * 0.8);
      if (k >= 1) this.vault = null;
    }
    if (rung) { nx = rung.x; ny = rung.y; nz = rung.z; this.vel.set(0, 0, 0); }
    const over = !!V || !!this.vault || !!rung;
    // limbs first (they only nudge), then trunks, rocks and walls have the final say
    const within = g.inUnder; // (inside the hill: the woods on top of it are nothing to you)
    const lr = within || over ? { x: nx, z: nz, hits: 0, ceil: false } : resolveLimbs(g.colliders, nx, nz, this.pos.y, this.radius, this.crouch ? 1.2 : 1.78);
    nx = lr.x; nz = lr.z;
    if (lr.ceil && this.vel.y > 0) { this.vel.y = 0; ny = Math.min(ny, this.pos.y); }
    if (lr.hits && Math.hypot(this.vel.x, this.vel.z) > 2.5 && Math.random() < dt * 3) g.audio?.brush?.();
    const res = over ? { x: nx, z: nz, slow: 0 } : resolveCircle(g.colliders, nx, nz, this.radius, this.pos.y, true, !!within);
    nx = res.x; nz = res.z;
    { // (what you are already in - come down against it, a door shut on you - eases you out of it; it never throws you)
      const dx = nx - this.pos.x, dz = nz - this.pos.z, d = Math.hypot(dx, dz), most = Math.hypot(wantX - this.pos.x, wantZ - this.pos.z) + 3 * dt;
      if (!over && d > most) { nx = this.pos.x + dx / d * most; nz = this.pos.z + dz / d * most; }
    }
    this.slow = this.slide ? 0 : res.slow;
    if (res.slow > 0.25 && Math.hypot(this.vel.x, this.vel.z) > 1.2 && Math.random() < dt * 2.5) g.audio?.brush?.(); // (shouldering through brush)
    // rocks (stumps, fallen trunks), by the shape they are drawn: no move takes you further into one than you are
    // (you slide round it along its flank); against one (stepped off its top and dropped down beside it, set down
    // there), you are eased out of it
    if (g.rockTops && !within && !over) {
      const rr = this.radius * 0.95, y = this.pos.y, p0 = rockBlocked(g.rockTops, this.pos.x, this.pos.z, y, rr) + 1e-4;
      if (rockBlocked(g.rockTops, nx, nz, y, rr, _out) > p0) {
        // along its flank: the move less what of it goes in (the way out of where it would put you is the flank's normal)
        const l = Math.hypot(_out.px, _out.pz), ux = l > 1e-6 ? _out.px / l : 0, uz = l > 1e-6 ? _out.pz / l : 0;
        let mx = nx - this.pos.x, mz = nz - this.pos.z; const dn = mx * ux + mz * uz; if (dn < 0) { mx -= ux * dn; mz -= uz * dn; }
        // (a flank is a stair of 20 cm cells: along it you may brush a few cm further in, and are eased out below)
        if (l > 1e-6 && rockBlocked(g.rockTops, this.pos.x + mx, this.pos.z + mz, y, rr) <= p0 + 0.04) { nx = this.pos.x + mx; nz = this.pos.z + mz; }
        else if (rockBlocked(g.rockTops, nx, this.pos.z, y, rr) <= p0) nz = this.pos.z;
        else if (rockBlocked(g.rockTops, this.pos.x, nz, y, rr) <= p0) nx = this.pos.x;
        else { nx = this.pos.x; nz = this.pos.z; }
      }
      const pen = rockBlocked(g.rockTops, nx, nz, y, rr, _out);
      if (pen > 0) { const l = Math.hypot(_out.px, _out.pz); if (l > 1e-6) { const k = Math.min(pen, 2.5 * dt) / l; if (rockBlocked(g.rockTops, nx + _out.px * k, nz + _out.pz * k, y, rr) < pen) { nx += _out.px * k; nz += _out.pz * k; } } }
    }
    // a tree down across the current: it holds you, or is only in the way (game/strainers.js)
    if (this.pin && (within || g.riding)) this.pin = null;
    if (!within && !over && !g.riding) { const q = g.strainers.hold(this, nx, nz, dt, water, depth, moving || input.key('Space')); if (q) { nx = q.x; nz = q.z; } }
    nx = clamp(nx, -g.bound, g.bound); nz = clamp(nz, -g.bound, g.bound);
    // the walls of a cave or a mine, and its roof over your head (in the water too, if that is where it has you)
    if (within) {
      const r = within.cave.resolve(nx, nz, this.radius); nx = r.x; nz = r.z;
      const top = within.ceil - (this.swimming ? 1.6 : this.crouch ? 1.2 : 1.78); if (this.swimming) { if (ny > top) { ny = Math.max(within.floor, top); this.vel.y = Math.min(0, this.vel.y); } } // (where the roof comes down under the water you go down with it, not up into the rock)
      else if (ny > top && this.vel.y > 0) { ny = Math.max(this.pos.y, top); this.vel.y = 0; }
    }
    // what you ran into: a slide stopped by a trunk or a rock hurts by how hard it stopped you
    const blocked = Math.hypot(wantX - nx, wantZ - nz) / Math.max(dt, 1e-3);
    // (what you hit at: the speed you lose, never more than you had: a shove out of a rock is not a crash)
    if (this.slide && blocked > 2.6) this.slideImpact(Math.min(blocked, Math.hypot(this.vel.x, this.vel.z)));

    // No way up a face by any line. The part of the move that climbs ground steeper than ~50° (over the
    // next 0.8 m, along the way you are actually going: strafing or zigzagging finds no way round it) is
    // taken off, and what is left runs along the contour
    if (this.onGround && natural && !this.slide) {
      let dx = nx - this.pos.x, dz = nz - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-4) {
        const face = (ux, uz) => (gAt(this.pos.x + ux * 0.8, this.pos.z + uz * 0.8) - ground) / 0.8 > 1.19;
        if (face(dx / d, dz / d)) {
          const mx = this.pos.x + dx / d * 0.4, mz = this.pos.z + dz / d * 0.4, e = 0.4;
          const hx = (gAt(mx + e, mz) - gAt(mx - e, mz)) / (2 * e), hz = (gAt(mx, mz + e) - gAt(mx, mz - e)) / (2 * e), hl = Math.hypot(hx, hz) || 1;
          const up = (dx * hx + dz * hz) / hl;
          if (up > 0) { dx -= hx / hl * up; dz -= hz / hl * up; }
          const d2 = Math.hypot(dx, dz);
          if (d2 < 1e-4 || face(dx / d2, dz / d2)) { dx = 0; dz = 0; }
          nx = this.pos.x + dx; nz = this.pos.z + dz;
          const vu = (this.vel.x * hx + this.vel.z * hz) / hl; if (vu > 0) { this.vel.x -= hx / hl * vu; this.vel.z -= hz / hl * vu; }
        }
      }
    }

    // in the water and against the edge of the ice: you haul out onto it, never on under it
    if (!within && !over && !g.riding && !surf.cave) {
      const top = g.iceTop(nx, nz), up = top === null ? 0 : top - this.pos.y;
      if (up > 0.4 && up < 1.9) { this.pos.y = ny = top; this.vel.y = 0; this.swimming = false; this.wading = 0; this.fallStartY = null; this.stepY = -up; st.stamina = Math.max(0, st.stamina - 12); }
    }
    let s2 = g.surfaceInfo(nx, nz, this.pos.y);
    let gy = s2.ground;
    const wasGround = this.onGround;
    // No climbing a wall by landing on it: ground standing more than a short step over your feet where you
    // would come down (or rising more than a stride in one step) is a wall, not a place to stand
    // (reckoned from where your feet were, not from how far under the ground a fast fall and a slow frame would put them;
    // the top of a rock or a log within a step of your feet is one, though: you get a foot up on it: below)
    if (!s2.onFloor && !s2.cave && !s2.rock && !this.swimming && gy - Math.max(Math.min(ny, this.pos.y), this.pos.y - 0.15) > (wasGround ? 0.5 : 0.35)) {
      nx = this.pos.x; nz = this.pos.z; this.vel.x *= 0.2; this.vel.z *= 0.2;
      if (this.slide) this.slideImpact(Math.hypot(this.slide.vx || 0, this.slide.vz || 0));
      s2 = g.surfaceInfo(nx, nz, this.pos.y); gy = s2.ground;
    }
    // The side of a low stone under your feet as the hill drops away beside it: you walk over it, never down through it
    // (what is no more than your toes' height over where your feet were, and not a step off the ground: no way up, and no perch)
    if (wasGround && !s2.onFloor && !s2.cave && !this.slide && !this.swimming && !within && !over && this.vel.y <= 0) {
      const low = flankAt(g.rockTops, nx, nz, this.pos.y - 0.05, gy + 0.12);
      if (low && low.y - gy < 0.5) { gy = low.y; s2 = { ...s2, ground: gy, rock: true }; }
    }
    // Off a rock's top, walking (not jumping): onto ground too steep to stand on you go down it as you would have walking
    // onto it (on your back, a slide), not out into the air over it; a step down is a step (the eye follows over a moment),
    // and anything deeper you drop
    if (wasGround && surf.rock && !s2.onFloor && !s2.cave && !this.slide && !this.swimming && this.vel.y <= 0 && ny - gy > 0.25 && ny - gy < 3.5) {
      let steep = false;
      if (!s2.rock) { const e = 0.45, gA2 = (x, z) => g.surfaceInfo(x, z, gy, true).ground; steep = Math.hypot((gA2(nx + e, nz) - gA2(nx - e, nz)) / (2 * e), (gA2(nx, nz + e) - gA2(nx, nz - e)) / (2 * e)) > 1.0; }
      if (flankAt(g.rockTops, nx, nz, this.pos.y, gy + 0.12)) { /* (not down through the side of what you are stepping off: you slip down it, below) */ }
      else if (steep) { ny = gy; this.startSlide({ how: 'steep', run: false }); } // (the eye follows, as after any step: below)
      else if (ny - gy < 0.55) ny = gy;
    }
    // Down onto a flank too steep to stand on: never into it. You slip off it, onto the top if that is by you, else down
    // the side; wedged where there is no way off (between two rocks), you have your feet
    const flank = !wasGround && !this.swimming && !within && !over && this.vel.y <= 0 ? flankAt(g.rockTops, nx, nz, this.pos.y, Math.max(ny, gy + 0.02)) : null;
    if (flank) {
      ny = flank.y; this.vel.y = Math.max(this.vel.y, -1.5); this.vel.x += (flank.dx * 2.6 - this.vel.x) * Math.min(1, 14 * dt); this.vel.z += (flank.dz * 2.6 - this.vel.z) * Math.min(1, 14 * dt);
      this.flankT = (this.flankT || 0) + dt; this.landed(ny); this.fallStartY = ny; // (it breaks your fall, and what a fall breaks)
      if (this.flankT > 0.4) { gy = ny; this.fallStartY = null; }
    } else if (this.onGround || ny <= gy) this.flankT = 0;
    // nor by jumping at it: you can't come down on a face (over ~50°); you hit it and drop
    if (ny <= gy && !wasGround && !s2.onFloor && !s2.cave && !s2.rock && !this.swimming) {
      const e = 0.45, fx2 = (g.surfaceInfo(nx + e, nz, ny, true).ground - g.surfaceInfo(nx - e, nz, ny, true).ground) / (2 * e), fz2 = (g.surfaceInfo(nx, nz + e, ny, true).ground - g.surfaceInfo(nx, nz - e, ny, true).ground) / (2 * e);
      if (Math.hypot(fx2, fz2) > 1.19 && gy > this.pos.y - 0.3) { nx = this.pos.x; nz = this.pos.z; this.vel.x = 0; this.vel.z = 0; s2 = g.surfaceInfo(nx, nz, this.pos.y); gy = s2.ground; }
    }
    // on the way up, a foot on the edge of what you are jumping onto: up onto it if that is all the jump had left, else on over it
    // (to the height the jump would have reached, no higher, and with your pace)
    const lift = gy - ny, left = this.vel.y * this.vel.y - 32 * lift;
    if (lift > 0 && !wasGround && this.vel.y > 0.5 && s2.rock && left > 0.5) {
      ny = gy; this.vel.y = Math.sqrt(left); if (lift > 0.05) this.stepY = clamp((this.stepY || 0) - lift, -2, 2);
    } else if (ny <= gy) {
      if (!wasGround && gy - this.pos.y > 0.03) this.stepY = clamp((this.stepY || 0) - (gy - this.pos.y), -2, 2);
      if (!wasGround) this.landed(gy);
      ny = gy; this.vel.y = Math.max(0, this.vel.y);
      this.onGround = true; this.fallStartY = null;
    } else if (ny - gy < (this.slide ? 0.6 : 0.25) && this.vel.y <= 0 && wasGround && !(surf.rock && flankAt(g.rockTops, nx, nz, this.pos.y, gy + 0.12))) {
      ny = gy; this.vel.y = 0; this.onGround = true;
    } else {
      if (this.onGround) this.fallStartY = this.pos.y;
      this.onGround = false;
      if (this.fallStartY === null) this.fallStartY = this.pos.y;
      this.fallStartY = Math.max(this.fallStartY, ny);
    }
    if (this.vault || rung) { this.onGround = false; this.fallStartY = null; }
    if (this.swimming) { if (this.fallStartY !== null && water) this.plunged(this.fallStartY - water.level, depth); this.onGround = false; this.fallStartY = null; }
    // Stuck: pressing on and going nowhere against something you can't see a way round (not a face: that is
    // the ground's doing and you can see it) puts you at the nearest free spot, and says where (F4)
    const moved = Math.hypot(nx - this.pos.x, nz - this.pos.z);
    if (moving && !this.slide && speed > 1 && this.onGround && moved < speed * dt * 0.1 && (blocked > 0.5 || res.slow > 0)) this.stuckT = (this.stuckT || 0) + dt;
    else this.stuckT = Math.max(0, (this.stuckT || 0) - dt * 2);
    // (only if you are held all round: up against a log with the way back open you are only standing there)
    if (this.stuckT > 1.5) { this.stuckT = 0; const f = this.pinned(nx, nz) && this.unstick(nx, nz, ahead); if (f) { nx = f.x; nz = f.z; ny = Math.max(ny, f.y); this.freed = true; } }
    // a step up onto a rock or down off one: the eye follows over a moment, not in one frame
    if (wasGround && this.onGround && Math.abs(ny - this.pos.y) > 0.12) this.stepY = clamp((this.stepY || 0) - (ny - this.pos.y), -2, 2);
    this.stepY = (this.stepY || 0) * Math.exp(-dt * 9);
    this.pos.set(nx, ny, nz);

    // footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.swimming) { this.bob = 0; this.stepAcc = 0; } // (no steps: the stroke has its own rise and sound, game/climbswim.js)
    else if ((this.onGround || this.wading > 0) && hs > 0.5) {
      this.bob += dt * hs * 2.1;
      this.stepAcc += dt * hs;
      this.printAcc = (this.printAcc || 0) + dt * hs;
      if (this.printAcc > 0.74 && !this.wading && !this.swimming) {
        this.printAcc = 0; this.printSide = -(this.printSide || 1);
        if (g.tracks && g.printable(this.pos.x, this.pos.z, this.pos.y)) {
          const yaw = Math.atan2(this.vel.x, this.vel.z), s = this.printSide;
          g.tracks.add(0, this.pos.x + Math.cos(yaw) * 0.12 * s, this.pos.y, this.pos.z - Math.sin(yaw) * 0.12 * s, yaw, s);
        }
      }
      if (this.stepAcc > (sprint ? 2.2 : 1.7)) { this.stepAcc = 0; const snowy = g.env.snowAt(this.pos.x, this.pos.z) > 0.3;
        g.audio?.step(this.wading > 0.1 || this.swimming || this.inWater ? 'water' : surf.ice ? 'ice' : surf.wood ? 'wood' : surf.cave || surf.rock ? 'rock' : surf.onFloor ? 'wood' : snowy ? 'snow' : 'leaf', sprint); }
    }
    this.noise = sprint ? 1 : this.crouch ? (moving ? 0.15 : 0.05) : moving ? 0.4 : 0.1;
    // on your back going down the hill, or getting up out of the dirt, your eye is low
    this.eyeH = lerp(this.eyeH ?? this.height, this.swimming ? clamp(water.level + 0.3 - this.pos.y, 0.7, this.height) : this.slide ? 0.7 : this.buried > 0 ? 0.55 : this.getupT > 0 ? 1.0 : V || this.vault ? Math.min(0.8, (V || this.vault).room) : this.crouch ? Math.min(1.05, gap?.duck || 9) : this.height, Math.min(1, dt * (this.slide ? 14 : 10)));

    // on the snow you go in to the shins and stand so much the higher
    { const on = this.onGround && !this.swimming && !g.inCave && !g.env.indoor ? g.snowground.top(this.pos.x, this.pos.z) : 0, up = on < 0.5 ? on * 0.55 : on - 0.225; this.snowUp = lerp(this.snowUp || 0, up, Math.min(1, dt * 5)); }

    // torch
    if (this.swimming && this.torchLit) { this.torchLit = false; g.toast(within ? 'The water closes over the torch. Black.' : 'Your torch hisses out in the river.'); g.audio?.hiss(); }
    if (this.lanternLit) { st.oil = Math.max(0, st.oil - dt * 0.05); if (st.oil <= 0) { this.useLantern = false; g.toast('The lantern runs dry.'); } }
    if (this.torchLit) {
      const rain = g.env.indoor ? 0 : g.env.weather.rain;
      st.fuel -= dt * (0.26 + rain * 0.32);
      if (st.fuel <= 0) { st.fuel = 0; this.torchLit = false; g.toast('The torch gutters and dies.'); g.audio?.hiss(); }
    }
    this.thrustT = Math.max(0, this.thrustT - dt);

    // camera
    const cam = g.camera;
    const bobY = Math.sin(this.bob * 2) * 0.045 * clamp(hs / 4, 0, 1.3);
    const bobX = this.swimming ? 0 : Math.cos(this.bob) * 0.03 * clamp(hs / 4, 0, 1.3);
    let shake = g.shake || 0;
    cam.position.set(this.pos.x + bobX + (this.swayX || 0) * (g.look ? 1 : 0), this.pos.y + (this.eyeH ?? this.height) + bobY + (this.swimming ? g.climbswim.lift : 0) + (this.liftY || 0) + (this.stepY || 0) + (this.snowUp || 0), this.pos.z + (this.swayZ || 0) * (g.look ? 1 : 0));
    if (g.inUnder && !g.look) cam.position.y = Math.min(cam.position.y, Math.max(this.pos.y + 0.3, g.inUnder.ceil - 0.24)); // (never up into the rock)
    if (shake > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    const drunk = g.drunk || 0;
    // a slide throws the view about: tipped back and rolling as you go, more the faster
    const sv = this.slide ? Math.min(1, Math.hypot(this.vel.x, this.vel.z) / 6) : 0;
    this.slideLook = lerp(this.slideLook || 0, this.slide ? 1 : 0, Math.min(1, dt * (this.slide ? 8 : 2.5)));
    this.lurch = Math.max(0, (this.lurch || 0) - dt * 2.4); // (a skid: quick out, and gathered in again)
    const lu = Math.sin(Math.min(1, this.lurch) * Math.PI) * 0.055 * (this.lurchSide || 1);
    cam.position.y -= Math.abs(lu) * 1.3;
    const sl = this.slideLook, sr = sl * (Math.sin(g.time * 7.3) * 0.09 + Math.sin(g.time * 13.1) * 0.04) * (0.4 + sv);
    if (sv > 0.2) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * 0.05 * sv, (Math.random() - 0.5) * 0.05 * sv, (Math.random() - 0.5) * 0.05 * sv));
    const gl = g.hotbar?.glass; // (the glasses swim in your hands)
    cam.rotation.set(this.pitch + (gl?.swayY || 0) + Math.sin(g.time * 1.3) * 0.03 * drunk + sl * 0.22 + sr * 0.5 + (this.swimming ? g.climbswim.nod : 0), this.yaw + (gl?.swayX || 0) + Math.sin(g.time * 0.9) * 0.04 * drunk, Math.sin(g.time * 0.7) * 0.05 * drunk + bobX * 0.3 + sr - lu + (this.climbRoll || 0), 'YXZ');

    // viewmodel sway
    const vm = this.vm;
    // what you hold lags a little behind a turn of the head and rides your breathing (not the camera: the hands only)
    { const k = 1 - Math.exp(-dt * 9), wy = this.yaw - (this._ly ?? this.yaw), wp = this.pitch - (this._lp ?? this.pitch); this._ly = this.yaw; this._lp = this.pitch;
      this.lagX = lerp(this.lagX || 0, clamp(Math.atan2(Math.sin(wy), Math.cos(wy)) / Math.max(dt, 1e-3) * 0.012, -0.05, 0.05), k); this.lagY = lerp(this.lagY || 0, clamp(-wp / Math.max(dt, 1e-3) * 0.01, -0.04, 0.04), k); }
    const flail = Math.max(this.slideLook || 0, Math.abs(lu) * 9); // (sliding: the hands go up and grab at things)
    // (and cold hands shake: numb.js)
    const shiver = Math.max(0, (this.numb || 0) - 0.25) * 0.012 * (0.6 + 0.4 * Math.sin(g.time * 2.3));
    const hx = bobX + this.lagX + flail * Math.sin(g.time * 11) * 0.05 + Math.sin(g.time * 47) * shiver, hy = bobY + this.lagY + Math.sin(g.time * 1.15) * 0.004 + flail * (0.06 + Math.sin(g.time * 9.7) * 0.04) + Math.sin(g.time * 39 + 1) * shiver;
    this.bobX = hx; this.bobY = hy;
    // which hand holds the light: the right if it's the chosen tool, else the left while it's lit
    const hb = g.hotbar, held = hb ? hb.held : 'torch', up = hb ? hb.raise > 0.5 : false;
    const torchSide = up ? 0 : held === 'torch' ? 1 : this.torchLit ? -1 : 0;
    const lanSide = up ? 0 : held === 'lantern' ? 1 : this.lanternLit ? -1 : 0;
    const th = torchSide === 1 && this.thrustT > 0 ? Math.sin((1 - this.thrustT / 0.35) * Math.PI) : 0;
    if (torchSide === 1) {
      vm.position.set(this.vmBase.x + hx * 0.4 - th * 0.06, this.vmBase.y + hy * 0.3 + th * 0.06 + (this.torchLit ? 0 : -0.03), this.vmBase.z - th * 0.2);
      vm.rotation.set(-0.32 - th * 0.7, 0.15, 0.38 - th * 0.15);
      vm.scale.set(0.4, 0.4, 0.4);
    } else {
      vm.position.set(-0.2 + hx * 0.3, -0.29 + hy * 0.25, -0.42);
      vm.rotation.set(-0.3, -0.15, -0.34);
      vm.scale.set(-0.4, 0.4, 0.4);
    }
    // (put away while your hands are at something else: climbswim.js)
    const away = smoothstep(0, 1, g.climbswim.stow); vm.position.y -= away * 0.5;
    vm.visible = !g.hideVM && torchSide !== 0 && away < 0.98;
    this.flame.visible = this.torchLit && vm.visible;
    vm.updateMatrixWorld(true);
    this.tip.getWorldPosition(this.flame.position);
    this.emberU.uOn.value = this.torchLit ? 1 : 0;
    this.flameU.uTime.value = g.time;
    const fp = 0.4 + Math.min(1, st.fuel / 40) * 0.6;
    this.flameU.uPower.value = fp;
    this.flame.scale.setScalar((0.42 + fp * 0.33) * 0.5);

    // torch light
    this.torchWorld.copy(this.flame.position);
    const fl = 0.85 + Math.sin(g.time * 17) * 0.05 + Math.sin(g.time * 7.3) * 0.06 + (Math.random() - 0.5) * 0.06;
    this.torchLight.position.copy(this.torchWorld).add(new THREE.Vector3(0, 0.25, 0));
    let ti = this.torchLit ? 20 * fl * fp * (1 - g.env.dayFactor * 0.6) : 0;
    // kerosene lantern
    this.lantern.visible = lanSide !== 0 && !g.hideVM && away < 0.98;
    this.lanternGlow.visible = this.lanternLit;
    if (lanSide === 1) { this.lantern.position.set(0.2 + hx * 0.3, -0.27 + hy * 0.5, -0.42); this.lantern.scale.setScalar(0.5); }
    else { this.lantern.position.set(-0.21 + hx * 0.3, -0.28 + hy * 0.5, -0.42); this.lantern.scale.setScalar(0.45); }
    this.lantern.position.y -= away * 0.5;
    this.lantern.rotation.z = Math.sin(g.time * 1.7) * 0.05 + hx * 0.6; // it swings on its bail
    for (const [h, on] of [[this.lanHandR, lanSide === 1], [this.lanHandL, lanSide === -1]]) { h.visible = this.lantern.visible && on; if (h.visible) { const s = this.lantern.scale.x; h.scale.setScalar(s * 0.68); h.position.copy(this.lantern.position); h.position.y += 0.275 * s; } }
    if (this.lanternLit) {
      ti = 15 * (0.97 + Math.sin(g.time * 3) * 0.02) * (1 - g.env.dayFactor * 0.6);
      this.lantern.getWorldPosition(this.torchWorld);
      this.torchLight.position.copy(this.torchWorld).add(new THREE.Vector3(0, 0.1, 0));
      this.torchLight.color.setRGB(1.0, 0.72, 0.4);
    } else this.torchLight.color.setRGB(1.0, 0.6, 0.29);
    if (g.inUnder) this.torchLight.position.y = Math.min(this.torchLight.position.y, Math.max(this.pos.y + 0.6, g.inUnder.ceil - 0.42)); // (held down under a low roof, not up through it)
    // (put away, it is slung behind you: not between you and the bark, where it would burn it white)
    if (away > 0) { this.torchLight.position.lerp(new THREE.Vector3(cam.position.x + Math.sin(this.yaw) * 0.45, cam.position.y + 0.35, cam.position.z + Math.cos(this.yaw) * 0.45), away); ti *= 1 - away * 0.6; }
    this.torchLight.intensity = ti;
    this.torchLight.distance = 34;
  }

  get lanternLit() { return this.useLantern && this.stats.oil > 0 && this.game.inv.has('lantern') && !this.swimming; }
  get lightLevel() { return this.torchLit || this.lanternLit ? 1 : 0; }

  thrust() {
    if (this.thrustT > 0 || this.dead) return false;
    this.thrustT = 0.35;
    this.game.audio?.whoosh(this.torchLit);
    if (this.torchLit) this.stats.fuel = Math.max(0, this.stats.fuel - 1.5);
    return true;
  }

  // ---------- down the hill
  // Your feet go out from under you on slick steep ground (or the ground is too steep to stand on, or the
  // hillside itself lets go under you: game/slides.js) and you go down the fall line on your back, faster as it
  // steepens and the slicker it is, until it eases, you dig in (crouch, after a beat: heels and hands), or
  // something stops you. What stops you hurts by how hard.
  startSlide({ how = 'steep', run = false, carry = null, cause = 'fall', v = 0 } = {}) {
    const g = this.game;
    if (this.slide || this.dead || g.godMode || this.swimming) return;
    this.slide = { t: 0, how, carry, cause, hurt: 0, stopT: 0, sound: 0, run };
    this.slipT = 8;
    if (v) { this.vel.x += (carry?.ux || 0) * v; this.vel.z += (carry?.uz || 0) * v; }
    g.audio?.thud?.();
    if (carry || how !== 'steep') this.hurt(carry ? 6 + Math.random() * 6 : 1 + Math.random() * 2, cause); // (going over is a jolt; sliding off steep ground is not, until something stops you)
    // what is in your hands: a light may go into the wet and out, the glasses come down, sticks spill
    const hb = g.hotbar;
    if (hb) hb.raised = false;
    const lit = this.torchLit && (hb?.held === 'torch' || !hb);
    if (lit && Math.random() < 0.5) { const wetGround = G.uWet.value > 0.3 || g.env.snowAt(this.pos.x, this.pos.z) > 0.3; if (wetGround || Math.random() < 0.4) { this.torchLit = false; g.later?.(0.6, () => g.toast(wetGround ? 'The torch goes into the wet and hisses out.' : 'The torch is knocked out of your hand and out.')); g.audio?.hiss?.(); } }
    if (g.inv?.count?.('sticks') >= 2 && Math.random() < 0.5) { const n = 1 + (Math.random() < 0.4 ? 1 : 0); g.inv.remove('sticks', n); g.later?.(1.4, () => g.toast(n > 1 ? 'A couple of your sticks go off down the slope.' : 'A stick goes off down the slope.')); }
    // (said the once, with what to do about it; after that the fall speaks for itself)
    if (!carry && g.time - (this.fallTold ?? -1e9) > 300) { this.fallTold = g.time; g.toast(how === 'steep' ? 'Too steep to stand. Crouch to dig your heels in.' : `Your feet go ${how}. Crouch to dig your heels in.`); }
  }
  // your boots let go for an instant and catch: the scrape of it, a lurch of the view down the hill and the hands
  // thrown out. This is the warning, and mostly the only one; the first couple of times it is put in words too.
  skid(gx, gz, slope, amt, kind) {
    const g = this.game, s = slope || 1;
    const right = (-gx * Math.cos(this.yaw) + gz * Math.sin(this.yaw)) / s; // (which way is downhill, across your view)
    this.lurch = amt; this.lurchSide = Math.abs(right) > 0.25 ? Math.sign(right) : Math.random() < 0.5 ? -1 : 1;
    g.audio?.skid?.(kind === 'on the ice' || kind === 'on the crust' ? 'ice' : kind === 'on the wet leaves' ? 'leaf' : 'dirt', amt);
    if (kind !== 'steep' && (this.skidTold || 0) < 2 && g.time - (this.skidTime ?? -1e9) > 45) { this.skidTold = (this.skidTold || 0) + 1; this.skidTime = g.time; g.toast(`Your boots skid ${kind}. Ease off to a walk.`); }
  }
  // the nearest standing trunk within arm's length (reach: from your side to its bark), thin enough to get a hand round
  trunkNear(reach) {
    let best = null, bd = 1e9; const x = this.pos.x, z = this.pos.z, y = this.pos.y;
    this.game.colliders.query(x, z, reach + 1.2, (c) => {
      if (c.kind || !c.nat || c.rock || c.box || c.r > 0.75 || (c.y1 !== undefined && c.y1 < y + 1.3)) return;
      const d = Math.hypot(c.x - x, c.z - z) - c.r - this.radius;
      if (d < reach && d < bd) { bd = d; best = c; }
    });
    return best;
  }
  // a hand on a trunk as you pass it, when your boots have begun to go: it gives you back some of your feet
  steady(c) {
    this.grabT = 2.5; this.footing = Math.min(1, this.footing + 0.45); this.lurch = 0.35;
    this.lurchSide = Math.sign((c.x - this.pos.x) * Math.cos(this.yaw) - (c.z - this.pos.z) * Math.sin(this.yaw)) || 1;
    this.game.audio?.hold?.(0.5);
  }
  // going down the hill and reaching out (E held): you get an arm round a trunk and it stops you. At a good pace
  // it wrenches; at a great one it is torn out of your hands and only slows you.
  grab(c) {
    const g = this.game, v = Math.hypot(this.vel.x, this.vel.z), st = this.stats;
    this.grabT = 0.7; g.audio?.hold?.(1); g.shake = Math.max(g.shake || 0, Math.min(0.25, v * 0.03));
    st.stamina = Math.max(0, st.stamina - 6 - v);
    if (v > 7.5 || st.stamina < 1) { this.vel.x *= 0.45; this.vel.z *= 0.45; return; }
    if (v > 5) this.hurt(1 + (v - 5) * 1.5, 'fall');
    this.vel.x = 0; this.vel.z = 0;
    this.endSlide(); this.getupT = 0.35; this.footing = 1;
    this.wedged = 1; this.wedgeAt = { x: this.pos.x, z: this.pos.z }; // (you have hold of it: the steep doesn't take you again till you let go and move off)
    g.learn?.('grab');
  }
  updateSlide(dt, input, gx, gz, slope, slickHere) {
    const S = this.slide, g = this.game;
    S.t += dt;
    if (S.carry && S.carry.on) {
      // the ground carries you: you go with it, as the trees on it do
      this.vel.x += (S.carry.vx - this.vel.x) * Math.min(1, dt * 6); this.vel.z += (S.carry.vz - this.vel.z) * Math.min(1, dt * 6);
    } else {
      const c = 1 / Math.sqrt(1 + slope * slope), sn = slope * c;
      // friction: dry litter holds (0.6); slick takes it away; dug in (crouched, after a beat) it bites
      let mu = 0.62 - Math.min(0.4, slickHere(true) * 0.36) + Math.min(0.5, S.t * 0.24); // (you scrabble, and grab at roots: it bites more as it goes)
      if ((input.key('KeyC') || input.key('KeyS')) && S.t > 0.4) mu += 0.5; // (crouching or pulling back: either is what the hands do by themselves)
      if (slope > 1e-3) { this.vel.x += (-gx / slope) * 9.8 * sn * dt; this.vel.z += (-gz / slope) * 9.8 * sn * dt; }
      const hv = Math.hypot(this.vel.x, this.vel.z), fr = mu * 9.8 * c * dt;
      if (hv > 1e-4) { const k = Math.max(0, hv - fr) / hv * (hv > 9 ? 9 / hv : 1); this.vel.x *= k; this.vel.z *= k; }
      // it eases, and you stop: a moment on the ground, then up
      if (Math.hypot(this.vel.x, this.vel.z) < 0.35 && slope < mu + 0.08) S.stopT += dt; else S.stopT = 0;
      if (S.stopT > 0.5 || S.t > 14 || this.inWater) this.endSlide();
    }
    S.vx = this.vel.x; S.vz = this.vel.z;
    // the sound of it: leaves, scree and grabbing at roots
    const hv = Math.hypot(this.vel.x, this.vel.z);
    S.sound -= dt; if (hv > 0.8 && S.sound <= 0) { S.sound = 0.12 + Math.random() * 0.12; g.audio?.step?.(G.uBare.value > 0.5 || G.uAutumn.value > 0.5 ? 'leaf' : 'rock', true); if (Math.random() < 0.3) g.audio?.brush?.(); }
  }
  slideImpact(v) {
    const S = this.slide; if (!S) return;
    const hit = Math.max(0, v - 3.0);
    if (hit > 0.3) {
      this.hurt(hit * 3.5, S.cause); // (a bruising, mostly: it is the drop off a ledge at the end of it that kills)
      this.game.audio?.thud?.(); this.game.shake = Math.max(this.game.shake || 0, Math.min(0.4, hit * 0.08));
      if (hit > 3.5 && Math.random() < 0.5 && !this.sprain) { this.sprain = 1; this.game.toast('You fetch up hard against it, and your ankle turns under you. Bind it.'); }
      else if (hit > 1.2) this.game.toast('You fetch up hard against it.');
    }
    this.vel.x *= 0.15; this.vel.z *= 0.15;
    if (!S.carry?.on) { this.endSlide(); this.wedged = 1; this.wedgeAt = { x: this.pos.x, z: this.pos.z }; } // (it holds you: you can stand against it, and go round)
  }
  endSlide() {
    const S = this.slide; if (!S) return;
    this.slide = null; this.slow = Math.max(this.slow || 0, 0.9); this.getupT = 0.9; // (down, and getting up)
    if (S.carry) { this.buried = 2.2 + Math.random() * 1.5; this.stats.energy = Math.max(0, this.stats.energy - 5); this.game.toast('It lets you go at the foot, half under the dirt.'); }
  }
  // come down at y from as high as you were: what the fall does to you
  landed(y) {
    if (this.fallStartY === null) return;
    const fall = this.fallStartY - y; if (fall <= 4.5) return;
    this.hurt((fall - 4.5) * 9, 'fall'); this.game.audio?.thud();
    if (fall > 6 && Math.random() < 0.5) { this.sprain = 1; this.game.toast('You land wrong. Your ankle is sprained — bind it with a bandage.'); }
  }
  // come down into water over your depth, h metres: it takes a fall better than ground does, the deeper the better, but from
  // the top of a waterfall you hit it hard and go on down to the bottom
  plunged(h, depth) {
    const g = this.game, f = this.lip && g.time - this.lip.t < 6 && this.pos.y < this.lip.R.f.bottom + 1 ? this.lip.R : null; if (h < 2 && !f) return; this.lip = null; this.wentOver = f; // (off the top of a fall, not off a rock beside its pool)
    const st = this.stats, k = clamp((depth - 1.3) / 1.7, 0, 1), safe = lerp(4.5, 8, k); this.wet = 1; g.audio?.splash?.(); g.shake = Math.max(g.shake || 0, Math.min(0.5, h * 0.035));
    if (f) this.veilT = g.time;
    if (h < safe) { if (f) g.toast('You go over with the water and under in the pool, and come up.'); return; }
    st.stamina = Math.max(0, st.stamina - 25); g.audio?.thud?.();
    g.toast(f ? 'You go over the fall with the creek. The pool hits you like a floor, and then you are on the bottom of it.' : 'You hit the water like a floor, and go on down.', true); if (f) g.learn?.('overfall');
    this.hurt((h - safe) * lerp(9, 4.5, k), 'plunge');
    if (!this.dead && h > 10 && Math.random() < 0.35) { this.sprain = 1; g.toast('Your ankle found the bottom first. It is sprained: bind it with a bandage.'); }
  }
  // held all round: hardly a way you could take a short step (a rock you could step up onto is a way)
  pinned(x, z) {
    const g = this.game, y = this.pos.y, U = g.inUnder?.cave, rr = this.radius * 0.95, p0 = !U && g.rockTops ? rockBlocked(g.rockTops, x, z, y, rr) + 0.02 : 0; let open = 0;
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, px = x + Math.cos(a) * 0.25, pz = z + Math.sin(a) * 0.25, q = resolveCircle(g.colliders, px, pz, this.radius, y, true, !!U);
      if (Math.hypot(q.x - px, q.z - pz) > 0.08 || q.slow > 0.8) continue;
      if (U) { const w = U.resolve(px, pz, this.radius); if (Math.hypot(w.x - px, w.z - pz) > 0.08) continue; } else if (g.rockTops && rockBlocked(g.rockTops, px, pz, y, rr) > p0) continue;
      if (Math.abs(g.surfaceInfo(px, pz, y).ground - y) < 0.6) open++;
    }
    return open < 2;
  }
  // the nearest free place to stand, for when the woods have you pinned: round you, nearest first and the way
  // you meant to go first, standing ground, nothing in it, and no more than a step up
  unstick(x, z, ahead) {
    const g = this.game, y0 = this.pos.y, U = g.inUnder?.cave;
    // (inside the hill: clear of the walls, and no wall between; and what grows on the hill over you is nothing to do with it)
    const rock = (px, pz) => { for (let t = 0.25; t < 1; t += 0.25) if (U.read(U.g.wd, x + (px - x) * t, z + (pz - z) * t) < 0.1) return true; const q = U.resolve(px, pz, this.radius); return Math.hypot(q.x - px, q.z - pz) > 0.02; };
    for (const r of [0.5, 0.8, 1.2, 1.8, 2.5]) {
      let best = null, bs = -1e9;
      for (let k = 0; k < 16; k++) {
        const a = k / 16 * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (U && rock(px, pz)) continue;
        const q = resolveCircle(g.colliders, px, pz, this.radius, y0, true, !!U);
        if (Math.hypot(q.x - px, q.z - pz) > 0.02 || q.slow > 0.3) continue;
        const gy = g.surfaceInfo(px, pz, y0).ground;
        if (Math.abs(gy - y0) > 0.45 || (g.rockTops && !U && rockBlocked(g.rockTops, px, pz, gy, this.radius) > 0)) continue;
        const sc = Math.cos(a) * ahead.x + Math.sin(a) * ahead.z;
        if (sc > bs) { bs = sc; best = { x: px, z: pz, y: gy }; }
      }
      if (best) {
        const near = []; g.colliders.query(x, z, 2.5, (c) => { if (c.kind !== 2 && Math.hypot(c.x - x, c.z - z) < c.r + 0.8) near.push(c.rock ? 'rock' : c.box ? 'box' : c.kind === 1 ? 'brush' : 'k' + c.kind + (c.y1 !== undefined ? `≤${(c.y1 - y0).toFixed(1)}m` : '')); });
        (g.stuckLog ||= []).push({ x: +x.toFixed(1), z: +z.toFixed(1), r, near: near.join(' ') });
        if (g.stuckLog.length > 50) g.stuckLog.shift();
        return best;
      }
    }
    return null;
  }

  hurt(amount, cause) {
    if (cause) this.lastCause = cause;
    if (this.dead || this.game.godMode) return;
    if (amount > 3) this.game.moment?.('hurt');
    if (amount >= 10 && amount < this.stats.health && this.game.tell) this.game.tell({ plunge: this.wentOver ? 'you went over a waterfall with the creek.' : 'you fell a long way into deep water.', fall: 'you went down hard on the steep ground.', bear: 'a bear came for you.', slide: 'the hillside let go under you and carried you down.', lightning: 'lightning struck the ridge beside you.', tree: this.game.env.load > 0.5 ? 'a tree came down on you under the ice.' : 'a tree came down on you in the wind.', limb: 'a limb came down on you out of the ice.', hail: 'the hail beat you to your knees.', twister: 'the tornado had hold of you, and let you go.', felled: 'the tree you were cutting came down on you.', snake: 'a snake struck.', rapids: 'the river beat you on its rocks.', fire: 'the fire caught you.', power: 'a live wire had you, and let you go.', drift: 'a drift log ran you down in the flood.' }[cause] || 'you were hurt.', cause === 'slide' ? 'slide' : cause === 'bear' ? 'bear' : 'hurt');
    this.stats.health -= amount;
    this.hurtT = 1;
    this.game.shake = Math.max(this.game.shake || 0, Math.min(0.35, amount * 0.012));
    this.game.audio?.hurt();
    if (this.stats.health <= 0) { this.stats.health = 0; this.dead = true; this.game.onDeath(cause); }
  }
}
