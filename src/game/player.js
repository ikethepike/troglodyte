import * as THREE from 'three';
import { prep, merge, M } from '../world/geometries.js';
import { clamp, lerp } from '../util/noise.js';
import { resolveCircle, resolveLimbs } from '../util/spatial.js';
import { MASK_LAYER } from '../render/post.js';
import { G } from '../render/materials.js';
import { gripHand, leftHand, heldMaterial } from '../render/hands.js';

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
  gl_FragColor = vec4(c * uPower, 1.0);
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
    this.armMesh = new THREE.Mesh(merge(P, false), heldMaterial());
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
    const lh = (parts) => { const m = new THREE.Mesh(merge(parts, false), heldMaterial()); m.visible = false; cam.add(m); return m; };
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
    this.game.scene.add(this.torchLight);
  }

  get eye() { return this.pos.y + this.height; }

  spawn(x, z, yaw = 0) {
    this.pos.set(x, this.game.groundY(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw; this.pitch = 0;
  }

  look(dx, dy) {
    const s = this.game.settings.sens * 0.0022 * (this.game.lookScale ?? 1);
    this.yaw -= dx * s; this.yawAcc -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.45, 1.45);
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
    if (g.boat?.aboard) fx = fz = 0; // (in the boat your feet are still: the keys work the pole, game/boat.js)
    const len = Math.hypot(fx, fz) || 1;
    fx /= len; fz /= len;
    const moving = fx !== 0 || fz !== 0;
    // crouch (C): lower, slower, and much quieter — how you get close to anything wild
    this.crouch = (input.key('KeyC') || !!g.boat?.aboard) && !this.swimming; // (in the boat you sit) // (not Ctrl: Ctrl+W would close the tab)
    const sprint = input.key('ShiftLeft') && moving && st.stamina > 2 && !this.swimming && fz < 0.2 && !this.crouch;
    let speed = 3.6;
    if (sprint) speed = 6.6;
    if (this.crouch) speed = 1.7;
    if (st.health < 30) speed *= 0.85;
    if (st.warmth <= 0) speed *= 0.8;
    if (this.sprain > 0) speed *= 0.6;
    if (this.venom > 0.05) speed *= 1 - 0.35 * Math.min(1, this.venom); // (a snakebite: game/snakes.js)
    if (g.hotbar && g.hotbar.raise > 0.5) speed *= 0.35; // glasses up: you shuffle
    if (st.energy < 15) speed *= 0.78;

    // water
    const surf = g.surfaceInfo(this.pos.x, this.pos.z, this.pos.y);
    const ground = surf.ground;
    const water = surf.ice ? null : g.waterAt(this.pos.x, this.pos.z);
    // thin ice: it creaks, and under a moving weight it may give way
    if (surf.ice && surf.ice < 4 && this.onGround) {
      const moving = Math.hypot(this.vel.x, this.vel.z) > 0.5;
      if (moving && Math.random() < dt * (1 - surf.ice / 4) * (input.key('ShiftLeft') ? 1.6 : 0.6)) {
        g.iceHole = { x: this.pos.x, z: this.pos.z, until: g.time + 25 };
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
        st.stamina = Math.max(0, st.stamina - dv * 9 * dt);
        if (!this.currentWarned || g.time - this.currentWarned > 40) {
          this.currentWarned = g.time;
          g.toast(dv > 1.1 ? 'The current takes your feet out from under you!' : 'The current leans hard on your legs.');
          g.learn?.('current');
        }
        if (dv > 1.1 && (water.speed ?? 0) > 1.3 && Math.random() < dt * 0.6) this.hurt?.(6, 'rapids');
      }
    }

    // slope
    const ahead = new THREE.Vector3(fx, 0, fz).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    if (moving && this.onGround && (!surf.onFloor || surf.cave)) {
      const hA = g.surfaceInfo(this.pos.x + ahead.x * 0.8, this.pos.z + ahead.z * 0.8, this.pos.y).ground;
      const climb = (hA - ground) / 0.8;
      // steep ground slows you to a scramble; a rock face (over ~50°) can't be walked up at all
      if (climb > 1.2) speed = 0;
      else if (climb > 0.55) speed *= clamp(1.3 - climb * 0.75, 0.25, 1);
      // Footing. Ground that is steep and slick puts down anyone who hurries on it: wet leaves in the
      // fall (the worst of it, on a downhill), a glaze of ice after freezing rain, rain-greased clay,
      // crusted snow. Going slowly, or crouched with a hand down, you keep your feet.
      const env = g.env, wet = G.uWet.value, steep = Math.abs(climb) - 0.22;
      this.slipT = Math.max(0, (this.slipT || 0) - dt);
      if (steep > 0 && speed > 3 && !this.slipT && !g.godMode) {
        const leaves = wet * 1.4 * Math.max(G.uAutumn.value * 0.8, G.uBare.value) * (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5);
        const glaze = (env.glaze || 0) * 2.2, clay = wet * 0.5, crust = (env.snowCover || 0) > 0.3 && (env.valleyTemp ?? 5) < -3 ? 0.5 : 0;
        const slick = Math.max(leaves, glaze, clay, crust);
        if (slick > 0.12 && Math.random() < dt * slick * steep * (sprint ? 0.9 : 0.07) * (climb < 0 ? 1.6 : 0.7)) {
          this.slipT = 8; const d = climb < 0 ? 1 : -1;
          this.vel.x += ahead.x * d * 5; this.vel.z += ahead.z * d * 5; this.slow = Math.max(this.slow || 0, 0.85);
          this.hurt(2 + Math.random() * 4, 'fall'); g.audio?.thud();
          const how = slick === glaze ? 'on the ice' : slick === leaves ? 'on the wet leaves' : slick === crust ? 'on the crust' : 'in the wet clay';
          if (sprint && climb < 0 && Math.random() < 0.25) { this.sprain = 1; g.toast(`Your feet go out from under you ${how}, and you come down on a turned ankle. Bind it.`); }
          else g.toast(`Your feet go out from under you ${how}.`);
          g.learn?.('footing');
        }
      }
    }

    const slowF = this.slow || 0;
    speed *= 1 - slowF;
    if (this.slipT > 6.6) speed *= 0.1; // (down, and getting up)
    // deep snow in the open drags at every step; under the trees it lies thinner
    const snow = g.env.snowCover || 0;
    if (snow > 0.3 && !surf.onFloor && this.pos.y > (g.env.snowLineY ?? -1e9)) speed *= 1 - (snow - 0.3) * 0.45 * (1 - (g.canopyAt?.(this.pos.x, this.pos.z) ?? 0.5) * 0.6);

    const tx = ahead.x * speed, tz = ahead.z * speed;
    // on ice your feet barely bite: slow to start, slow to stop
    const glazed = (g.env.glaze || 0) > 0.35 && !g.env.indoor;
    const acc = surf.ice || glazed ? 2.2 : this.onGround || this.swimming ? 12 : 2.5;
    this.vel.x += (tx - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (tz - this.vel.z) * Math.min(1, acc * dt);


    // stamina
    if (sprint) st.stamina = Math.max(0, st.stamina - 22 * dt);
    else st.stamina = Math.min(100, st.stamina + (st.warmth > 0 ? 16 : 6) * dt);

    // jump & gravity
    if (this.onGround && input.pressed('Space') && st.stamina > 8 && !this.swimming) {
      this.vel.y = 5.2; this.onGround = false; st.stamina -= 8;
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

    // limbs first (they only nudge), then trunks, rocks and walls have the final say
    const lr = resolveLimbs(g.colliders, nx, nz, this.pos.y, this.radius, this.crouch ? 1.2 : 1.78);
    nx = lr.x; nz = lr.z;
    if (lr.ceil && this.vel.y > 0) { this.vel.y = 0; ny = Math.min(ny, this.pos.y); }
    if (lr.hits && Math.hypot(this.vel.x, this.vel.z) > 2.5 && Math.random() < dt * 3) g.audio?.brush?.();
    const res = resolveCircle(g.colliders, nx, nz, this.radius, this.pos.y);
    nx = res.x; nz = res.z;
    this.slow = res.slow;
    nx = clamp(nx, -g.bound, g.bound); nz = clamp(nz, -g.bound, g.bound);
    if (g.mine && g.mine.active) {
      const r = g.mine.resolve(nx, nz, this.radius); nx = r.x; nz = r.z;
    }

    const s2 = g.surfaceInfo(nx, nz, this.pos.y);
    const gy = s2.ground;
    const wasGround = this.onGround;
    if (ny <= gy) {
      if (!wasGround && this.fallStartY !== null) {
        const fall = this.fallStartY - gy;
        if (fall > 4.5) { this.hurt((fall - 4.5) * 9, 'fall'); g.audio?.thud(); if (fall > 6 && Math.random() < 0.5) { this.sprain = 1; g.toast('You land wrong. Your ankle is sprained — bind it with a bandage.'); } }
      }
      ny = gy; this.vel.y = Math.max(0, this.vel.y);
      this.onGround = true; this.fallStartY = null;
    } else if (ny - gy < 0.25 && this.vel.y <= 0 && wasGround) {
      ny = gy; this.vel.y = 0; this.onGround = true;
    } else {
      if (this.onGround) this.fallStartY = this.pos.y;
      this.onGround = false;
      if (this.fallStartY === null) this.fallStartY = this.pos.y;
      this.fallStartY = Math.max(this.fallStartY, ny);
    }
    if (this.swimming) { this.onGround = false; this.fallStartY = null; }
    this.pos.set(nx, ny, nz);

    // footsteps
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if ((this.onGround || this.wading > 0) && hs > 0.5) {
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
      if (this.stepAcc > (sprint ? 2.2 : 1.7)) { this.stepAcc = 0; const snowy = (g.env.snowCover || 0) > 0.3 && this.pos.y > (g.env.snowLineY ?? 1e9);
        g.audio?.step(this.wading > 0.1 || this.swimming || this.inWater ? 'water' : surf.ice ? 'ice' : surf.cave ? 'rock' : surf.onFloor ? 'wood' : snowy ? 'snow' : 'leaf', sprint); }
    }
    this.noise = sprint ? 1 : this.crouch ? (moving ? 0.15 : 0.05) : moving ? 0.4 : 0.1;
    this.eyeH = lerp(this.eyeH ?? this.height, this.crouch ? 1.05 : this.height, Math.min(1, dt * 10));

    // torch
    if (this.swimming && this.torchLit) { this.torchLit = false; g.toast('Your torch hisses out in the river.'); g.audio?.hiss(); }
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
    const bobX = Math.cos(this.bob) * 0.03 * clamp(hs / 4, 0, 1.3);
    let shake = g.shake || 0;
    cam.position.set(this.pos.x + bobX, this.pos.y + (this.eyeH ?? this.height) + bobY + (this.swimming ? 0.15 : 0), this.pos.z);
    if (shake > 0) cam.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    const drunk = g.drunk || 0;
    cam.rotation.set(this.pitch + Math.sin(g.time * 1.3) * 0.03 * drunk, this.yaw + Math.sin(g.time * 0.9) * 0.04 * drunk, Math.sin(g.time * 0.7) * 0.05 * drunk + bobX * 0.3, 'YXZ');

    // viewmodel sway
    const vm = this.vm;
    // what you hold lags a little behind a turn of the head and rides your breathing (not the camera: the hands only)
    { const k = 1 - Math.exp(-dt * 9), wy = this.yaw - (this._ly ?? this.yaw), wp = this.pitch - (this._lp ?? this.pitch); this._ly = this.yaw; this._lp = this.pitch;
      this.lagX = lerp(this.lagX || 0, clamp(Math.atan2(Math.sin(wy), Math.cos(wy)) / Math.max(dt, 1e-3) * 0.012, -0.05, 0.05), k); this.lagY = lerp(this.lagY || 0, clamp(-wp / Math.max(dt, 1e-3) * 0.01, -0.04, 0.04), k); }
    const hx = bobX + this.lagX, hy = bobY + this.lagY + Math.sin(g.time * 1.15) * 0.004;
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
    vm.visible = !g.hideVM && torchSide !== 0;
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
    this.lantern.visible = lanSide !== 0 && !g.hideVM;
    this.lanternGlow.visible = this.lanternLit;
    if (lanSide === 1) { this.lantern.position.set(0.2 + hx * 0.3, -0.27 + hy * 0.5, -0.42); this.lantern.scale.setScalar(0.5); }
    else { this.lantern.position.set(-0.21 + hx * 0.3, -0.28 + hy * 0.5, -0.42); this.lantern.scale.setScalar(0.45); }
    this.lantern.rotation.z = Math.sin(g.time * 1.7) * 0.05 + hx * 0.6; // it swings on its bail
    for (const [h, on] of [[this.lanHandR, lanSide === 1], [this.lanHandL, lanSide === -1]]) { h.visible = this.lantern.visible && on; if (h.visible) { const s = this.lantern.scale.x; h.scale.setScalar(s * 0.68); h.position.copy(this.lantern.position); h.position.y += 0.275 * s; } }
    if (this.lanternLit) {
      ti = 15 * (0.97 + Math.sin(g.time * 3) * 0.02) * (1 - g.env.dayFactor * 0.6);
      this.lantern.getWorldPosition(this.torchWorld);
      this.torchLight.position.copy(this.torchWorld).add(new THREE.Vector3(0, 0.1, 0));
      this.torchLight.color.setRGB(1.0, 0.72, 0.4);
    } else this.torchLight.color.setRGB(1.0, 0.6, 0.29);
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

  hurt(amount, cause) {
    if (cause) this.lastCause = cause;
    if (this.dead || this.game.godMode) return;
    this.stats.health -= amount;
    this.hurtT = 1;
    this.game.shake = Math.max(this.game.shake || 0, Math.min(0.35, amount * 0.012));
    this.game.audio?.hurt();
    if (this.stats.health <= 0) { this.stats.health = 0; this.dead = true; this.game.onDeath(cause); }
  }
}
