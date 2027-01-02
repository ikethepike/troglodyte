import '@fontsource/im-fell-english/400.css';
import '@fontsource/im-fell-english/400-italic.css';
import '@fontsource/im-fell-english-sc/400.css';
import '@fontsource/special-elite/400.css';
import './style.css';
import * as THREE from 'three';

import { G, MATS, initMaterials } from './render/materials.js';
import { Structures } from './game/structures.js';
import { Debris } from './game/debris.js';
import { FloodWreck } from './game/floodwreck.js';
import { Collapse } from './game/collapse.js';
import { HouseFire } from './game/housefire.js';
import { RoomSmoke } from './render/roomsmoke.js';
import { Weathering } from './game/weathering.js';
import * as OBB from './world/structure/obb.js';
const { segObb } = OBB;
import { InkPost, MASK_LAYER, MASKED } from './render/post.js';
import { Environment, DAY_SECONDS } from './render/environment.js';
import { FarLand } from './render/farland.js';
import { Beacons } from './render/beacons.js';
import { makeCampfire, updateFire, Smoke } from './render/fx.js';
import { buildFlora, makeLeafAtlas } from './world/flora.js';
import { SnowDrifts } from './game/snowdrifts.js';
import { SnowGround } from './game/snowground.js';
import { Gamepad } from './game/gamepad.js';
import { ClimbSwim } from './game/climbswim.js';
import { Navigator, dirWord, CLIMB_NAME } from './game/navigation.js';
import { Nature } from './render/nature.js';
import { Tracks } from './render/tracks.js';
import { Forage } from './game/forage.js';
import { Work } from './game/work.js';
import { Folk } from './game/folk.js';
import { Boat } from './game/boat.js';
import { CableCar } from './game/cablecar.js';
import { Overgrowth } from './world/overgrowth.js';
import { Footfall } from './game/footfall.js';
import { Hatch } from './render/hatch.js';
import { buildWaterfalls, updateWaterfalls } from './world/waterfalls.js';
import { RockWakes } from './world/rockwakes.js';
import { ChunkManager } from './world/chunks.js';
import { buildWater } from './world/water.js';
import { buildLandmarks, makeLeanTo } from './world/landmarks.js';
import { updateUnders } from './world/caverns.js';
import { trailDist, initWorld, W, height, groundAt, sample, waterAt, waterSource, nearestWaterDist, forestDensity, GRID, HALF, site } from './world/worldgen.js';
import { resolveCircle, SpatialHash, rockTopAt, solidTopAt } from './util/spatial.js';
import { clamp, lerp, mulberry32, smoothstep } from './util/noise.js';
import { Player } from './game/player.js';
import { Fauna } from './game/fauna.js';
import { Ecology } from './game/ecology.js';
import { Birds } from './game/birds.js';
import { Snakes } from './game/snakes.js';
import { Aftermath } from './world/aftermath.js';
import { LimbCuts } from './world/limbcut.js';
import { Slides } from './game/slides.js';
import { Hunters } from './game/hunters.js';
import { Train } from './game/train.js';
import { Beavers } from './game/beavers.js';
import { Creek } from './game/creek.js';
import { Runoff } from './game/runoff.js';
import { Loose } from './game/loose.js';
import { Freshet } from './game/freshet.js';
import { Jams } from './game/jams.js';
import { Strainers } from './game/strainers.js';
import { handsWant, stepNumb, fumble, CLUMSY, DEAD } from './game/numb.js';
import { Wildfire } from './game/wildfire.js';
import { FireTouch, feel, HURTS } from './game/firetouch.js';
import { Flames } from './render/flames.js';
import { Blowdown } from './game/blowdown.js';
import { Audio } from './game/audio.js';
import { UI } from './game/ui.js';
import { siteName } from './game/sitenames.js';
import { aim } from './game/aim.js';
import { ITEMS, RECIPES, NOTES, TELL } from './game/data.js';
import { Debug } from './game/debug.js';
import { Hotbar } from './game/hotbar.js';
import { Tools } from './game/tools.js';
import { Firefight } from './game/firefight.js';
import { IceStorm } from './game/icestorm.js';
import { Hail } from './game/hail.js';
import { Twister } from './game/twister.js';
import { Powers } from './game/powers.js';
import * as WG from './world/worldgen.js';
import { sheetLift } from './world/waterlay.js';
window.THREE = THREE; window.G = G; window.OBB = OBB; // (debugging: tools/ build test props with them, and drive the shaders' uniforms)
window.WG = { ...WG, W: () => WG.W, GEO: () => WG.GEO }; // debugging: world queries for the console and tools/
window.__RC = THREE.Raycaster; // (tools/rockfit.mjs)
window.__G = G; // (tools/film.mjs: shared uniforms)
window.__DATA = { ITEMS, RECIPES }; // (tools/yeartest.mjs: what there is to carry and to make)

const SAVE_KEY = 'backcountry-save-v6';       // your last rest: a sleep, or a dawn by your fire. Death takes you back here
const SUSPEND_KEY = 'backcountry-suspend-v6'; // where you quit to the title: Continue picks it up once, then it is gone
const NOTES_KEY = 'holler-notes-v1';          // field notes: what the country has taught you, kept from one life to the next
const SET_KEY = 'backcountry-settings-v2';
const SESSION_KEY = 'backcountry-next';
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage unavailable */ } },
};
const session = {
  take() { try { const v = sessionStorage.getItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); return v ? JSON.parse(v) : null; } catch (e) { return null; } },
  put(v) { try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(v)); return true; } catch (e) { return false; } },
};

class Inventory {
  constructor() { this.m = new Map(); }
  count(k) { return this.m.get(k) || 0; }
  has(k) { return this.count(k) > 0; }
  add(k, n = 1) { if (n > 0) this.m.set(k, this.count(k) + n); }
  remove(k, n = 1) { const v = this.count(k) - n; if (v <= 0) this.m.delete(k); else this.m.set(k, v); }
  toJSON() { return [...this.m]; }
}

class Input {
  constructor() {
    this.padDown = new Set(); this.stick = null; // (a gamepad's: game/gamepad.js)
    this.down = new Set(); this.hit = new Set(); this.mouse = [false, false, false]; this.mouseHit = [false, false, false];
    addEventListener('keydown', (e) => { if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.hit.add(e.code); this.down.add(e.code); });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    // (a click on a menu, a button or a power is that thing's, not your hands')
    addEventListener('mousedown', (e) => { if (e.target.closest?.('button, #panel, #dialog, #mapScreen, #title, .slot')) return; this.mouse[e.button] = true; this.mouseHit[e.button] = true; });
    addEventListener('mouseup', (e) => { this.mouse[e.button] = false; });
    addEventListener('contextmenu', (e) => e.preventDefault());
    this.wheel = 0;
    // (on a tablet the wheel is most likely two fingers on a trackpad, a stream of small moves: so far to a notch)
    this.pad = false; let roll = 0;
    addEventListener('wheel', (e) => {
      if (!this.pad || e.deltaMode) { this.wheel += Math.sign(e.deltaY); return; }
      roll += e.deltaY; const n = Math.trunc(roll / 80); roll -= n * 80; this.wheel += n;
    }, { passive: true });
  }
  key(c) { return this.down.has(c) || this.padDown.has(c); }
  pressed(c) { return this.hit.has(c); }
  endFrame() { this.hit.clear(); this.mouseHit = [false, false, false]; this.wheel = 0; }
}

const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const cellIndexOf = (x, z) => WG.cellIndex(x, z);
const _v = new THREE.Vector3();

class Game {
  constructor() {
    this.begin();
    const canvas = document.getElementById('c');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    // The world's matrices, each frame, for only what needs them. The scene itself never moves: left to update
    // its own matrix it would mark itself changed every frame and so force every object's world matrix to be
    // worked out again, the thousand that never move among them. And what is hidden (the pooled animals, the
    // pieces held for later) is passed over, and worked out whole the frame it shows again.
    this.scene.matrixAutoUpdate = false;
    this.scene.updateMatrixWorld = function (force) {
      if (force) return THREE.Object3D.prototype.updateMatrixWorld.call(this, true);
      const ch = this.children;
      for (let i = 0; i < ch.length; i++) {
        const c = ch[i];
        if (!c.visible) { c.userData.__mwStale = true; continue; }
        if (c.userData.__mwStale) { c.userData.__mwStale = false; c.updateMatrixWorld(true); }
        else if (c.matrixWorldAutoUpdate) c.updateMatrixWorld(false);
      }
    };
    this.camera = new THREE.PerspectiveCamera(74, innerWidth / innerHeight, 0.1, 9000);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    let saved = {}; try { saved = JSON.parse(store.get(SET_KEY) || '{}'); } catch (e) { saved = {}; }
    this.isTouch = matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window && !matchMedia('(pointer: fine)').matches);
    // (a tablet may have a keyboard and trackpad on it, and the browser doesn't say: it still calls a finger the pointer.
    // So walking is offered on one, and the first key or move of a mouse settles it, there or on a phone: bindEvents)
    this.tablet = this.isTouch && Math.min(screen.width, screen.height) >= 700;
    this.hasKeys = !this.isTouch;
    // (a phone: light settings to start with)
    this.settings = Object.assign({ sens: 1, vol: 0.85, quality: this.isTouch ? 'low' : 'medium', ink: 0.42, color: 0.65, contrast: 0.5, hatch: 0.5, flash: 1, folk: false, glance: true }, saved);
    // what you have learned outlives you: the field notes are kept apart from any one walk
    try { this.notes = new Set(JSON.parse(store.get(NOTES_KEY) || '[]')); } catch (e) { this.notes = new Set(); }

    initMaterials(makeLeafAtlas());
    this.flora = buildFlora();
    this.colliders = new SpatialHash(8);
    this.rockTops = new SpatialHash(8); // (rocks, stumps and fallen trunks as drawn: ground you stand on, flanks that stop you - world/rocktops.js)
    this.interactables = new SpatialHash(6);
    this.floors = []; this.indoors = []; this.caves = []; this.unders = []; this.crossings = []; this.shelters = []; this.fireRings = []; this.lightSources = [];
    this.fires = []; this.smokes = []; this.snares = []; this.trail = [];
    this.picked = new Set(); this.harvested = new Set(); this.looted = new Set(); this.discovered = new Set(); this.worn = new Set();
    this.inv = new Inventory();
    this.tasks = [];
    this.time = 0;
    this.distanceWalked = 0;
    this.sick = 0;
    this.season = 'autumn';

    this.audio = new Audio();
    this.post = new InkPost(this.renderer);
    this.env = new Environment(this);
    this.snowground = new SnowGround(this); this.drifts = new SnowDrifts(this);
    this.chunks = new ChunkManager(this);
    this.post.before = (camera) => { this.chunks.sync(camera); this.structures.sync(); }; // (what grows, gone through for this frame's view)
    this.nav = new Navigator(this);
    this.climbswim = new ClimbSwim(this);
    this.nature = new Nature(this.scene);
    this.player = new Player(this);
    this.eco = new Ecology(this);
    this.fauna = new Fauna(this);
    this.train = new Train(this); // the railroad, on its timetable (game/train.js)
    this.hunters = new Hunters(this); // the bobcat, the fox, the horned owl (game/hunters.js)
    this.limbCuts = new LimbCuts(this);
    this.aftermath = new Aftermath(this);
    this.structures = new Structures(this); // every building, member by member (world/structure/structure.js)
    this.debris = new Debris(this);         // what falls out of them (game/debris.js)
    this.collapse = new Collapse(this);     // and how it comes down: physics (game/collapse.js)
    this.floodWreck = new FloodWreck(this); // floodwater against them (game/floodwreck.js)
    this.houseFire = new HouseFire(this);   // and fire in them (game/housefire.js)
    this.roomSmoke = new RoomSmoke(this);   // the smoke filling a room (render/roomsmoke.js)
    this.weathering = new Weathering(this); // gales, snow, rot, now (game/weathering.js)
    this.slides = new Slides(this); // landslides in a long wet spell (game/slides.js)
    this.flames = new Flames(this.scene); // every flame there is (render/flames.js)
    this.fire = new Wildfire(this);
    this.burns = new FireTouch(this); // what fire does to what it reaches, and the heat of it (game/firetouch.js)
    this.beavers = new Beavers(this); // the dams they raise, leave and lose (game/beavers.js)
    this.creek = new Creek(this); // the trout, reach by reach (game/creek.js)
    this.freshet = new Freshet(this); // a river over its banks, the crest coming down, the timber in it (game/freshet.js)
    this.loose = new Loose(this); // water let go by a dam or a jam, on the ground (game/loose.js)
    this.strainers = new Strainers(this); // trees down across the current (game/strainers.js)
    this.jams = new Jams(this); // drift at the bridges, beds shifted, the company's dam (game/jams.js)
    this.runoff = new Runoff(this); // what the bare ground upstream does to each creek (game/runoff.js)
    this.blowdown = new Blowdown(this); // whole stands laid over in a storm, and what they burn like after (game/blowdown.js)
    this.icestorm = new IceStorm(this); this.hail = new Hail(this); this.twister = new Twister(this); this.post.twister = this.twister; // the worst of the weather (game/icestorm.js, hail.js, twister.js)
    this.far = new FarLand(this);
    this.beacons = new Beacons(this);
    this.ui = new UI(this);
    this.debug = new Debug(this);
    this.tools = new Tools(this);
    this.firefight = new Firefight(this); // the smoke you breathe, and putting fires out (game/firefight.js)
    this.hotbar = new Hotbar(this);
    this.powers = new Powers(this); // (what you can do to the country while you fly: game/powers.js)
    this.tracks = new Tracks(this.scene); this.tracks.holds = (x, z) => this.snowground.mask(x, z);
    this.forage = new Forage(this); // gathering, thrown stones, racks and traps (game/forage.js)
    this.work = new Work(this);     // the year's work: bee trees, sugaring, snares by sign, wet and dry wood (game/work.js)
    this.boat = new Boat(this);     // a johnboat on the big river (game/boat.js)
    this.cable = new CableCar(this); // a cable car over it, in some worlds (game/cablecar.js)
    this.overgrowth = new Overgrowth(this); // vines, moss and briars on what was left (world/overgrowth.js)
    this.footfall = new Footfall(this); // old boards, and your weight on them (game/footfall.js)
    this.folk = new Folk(this);     // other people in the hills: seasonal camps, barter, news (game/folk.js)
    this.hatch = new Hatch(this);   // the evening rise, and the biting insects (render/hatch.js)
    this.snakes = new Snakes(this); // rattlesnakes on the south rocks, copperheads in the leaves (game/snakes.js)
    this.birds = new Birds(this);   // birds and small life as signs (game/birds.js)
    this.audit = () => { const r = this.debug.audit(); console.table(r); return r; };
    this.sim = (days, step) => this.debug.sim(days, step);
    this.input = new Input(); this.gamepad = new Gamepad(this);
    this.lightPool = [];
    // a fixed pool (light count changes would recompile every shader); every light costs every pixel
    for (let i = 0; i < 2; i++) { const l = new THREE.PointLight(0xffaa55, 0, 20, 1.3); l.layers.enable(MASK_LAYER); this.scene.add(l); this.lightPool.push(l); } // (post.js: every light on the mask layer too)

    this.state = 'loading';
    this.bound = HALF - 12;
    this.applyQuality();
    this.bindEvents();
    this.last = performance.now();
    this.frameEma = 16; this.scaleT = 0; this.fade = 0;
    requestAnimationFrame((t) => this.frame(t));
  }

  // ===================================================================== boot & world creation
  // The world is begun before anything else, and made on its own thread while the rest is set up here (what it says is heard
  // once the constructor is done)
  begin() {
    const next = session.take();
    this.pendingAction = next?.action || null;
    const qs = new URLSearchParams(location.search);
    this.forceSeason = SEASONS.includes(qs.get('season')) ? qs.get('season') : null;
    const seed = next?.seed ?? (+qs.get('seed') || (1 + Math.floor(Math.random() * 999998)));
    const ld = document.getElementById('loading');
    ld.textContent = 'raising the mountains…';
    document.getElementById('titlemenu').style.visibility = 'hidden';
    const w = new Worker(new URL('./world/genWorker.js', import.meta.url), { type: 'module' });
    w.addEventListener('error', (e) => console.error('worker failed:', e.message || e.type, e.filename || '', e.lineno || '')); // (a module worker that fails to load says nothing otherwise)
    w.onmessage = (e) => {
      if (e.data.type === 'progress') ld.textContent = `${e.data.label}… ${Math.round(e.data.p * 100)}%`;
      else if (e.data.type === 'done') { w.terminate(); this.onWorld(e.data.world, e.data.recv); }
    };
    w.postMessage({ seed });
  }

  onWorld(world, recv) {
    // (the workers' copy goes off first, as it was made: what initWorld does to a world is not to be done to it twice)
    this.chunks.init(world);
    initWorld(world); G.uStrike.value.set(Math.cos(WG.GEO.strike), Math.sin(WG.GEO.strike));
    this.seed = world.seed;
    this.nav.init();
    // (the water is laid out by the chunk workers meanwhile; the title waits for it, below)
    let wet = false, built = false; this.water = []; const open = () => { if (wet && built) this.state = 'title'; };
    this.chunks.water((parts) => { this.water = buildWater(this.scene, parts); for (const m of this.water) m.receiveShadow = true; if (this.runoff.max > 0) this.runoff.show(); wet = true; open(); });
    this.falls = buildWaterfalls(this);
    this.wakes = new RockWakes(this); // the water breaking round the rocks in it (world/rockwakes.js)
    buildLandmarks(this);
    {
      // rooms and solid structures (walls, flumes, a mill house): no tree grows through one
      const foot = this.indoors.map((f) => [f.x, f.z, f.hx + 0.8, f.hz + 0.8, f.ca, f.sa]);
      for (const a of this.colliders.map.values()) for (const c of a) if (c.box && c.hx > 0.4 && c.hz > 0.15) foot.push([c.x, c.z, c.hx + 0.6, c.hz + 0.6, c.ca, c.sa]);
      if (this.clearings) foot.push(...this.clearings); // (what is broken open to the sky: world/ruins.js)
      // (and how long each homeplace has stood empty: its old fields grow back by it)
      for (const p of this.folk.place()) foot.push([p.x, p.z, 4.8, 4.8, 1, 0]); // (and the trodden ground of a camp: game/folk.js)
      const ages = W.sites.map((s) => s.age ?? 0.6);
      WG.setFootprints(foot); WG.setSiteAges(ages); this.chunks.footprints(foot, ages);
    }
    this.env.sunField.init();
    this.fire.buildFuels(); // (now, while the world is being made: the first time anything burns is no time to work out the whole range's fuels)
    this.blowdown.old();
    this.runoff.init(recv);
    this.far.init();
    this.env.snow.init(this.env);
    this.creek.init();
    this.beavers.init(); this.hunters.init(); this.train.init();
    this.beacons.init();
    this.work.init();
    this.folk.init();
    this.snakes.init();
    this.boat.init(); this.cable.init(); this.overgrowth.init(); this.strainers.init();
    // buildings and their furniture cast and take shadows
    this.scene.traverse((o) => { if (o.isMesh && (o.material === MATS.build || o.material === MATS.buildDS)) { o.castShadow = true; o.receiveShadow = true; } });
    // a random time of the year, a random morning
    const rnd = mulberry32(world.seed + 31);
    this.season = SEASONS[Math.floor(rnd() * 4)];
    if (this.forceSeason) this.season = this.forceSeason;
    this.env.setSeason(this.season);
    this.env.time = 0.27 + rnd() * 0.1;
    this.env.front = (rnd() - 0.5) * 6;
    this.env.snowCover = this.season === 'winter' ? 0.45 + rnd() * 0.5 : this.season === 'autumn' && rnd() < 0.25 ? 0.3 : 0;
    if (this.season === 'spring') this.env.rainAccum = 2 + rnd() * 2; // spring: wet ground, high water
    this.env.ice = this.season === 'winter' ? 3 + rnd() * 12 : 0; // a winter world starts with the ponds iced over
    const st = site('start');
    this.startSite = st;
    this.player.spawn(st.x + 1.6, st.z + 1.4, rnd() * 6.28);
    this.titleFire = makeCampfire(this, st.x, height(st.x, st.z), st.z);
    this.titleFire.burn = 1e9;
    this.fires.push(this.titleFire);
    this.env.setWeatherTarget(rnd() < 0.6 ? 'clear' : 'overcast');
    Object.assign(this.env.weather, this.env.target);
    built = true; open();
    this.hideVM = true;
    this.player.torchLit = false;
    this.titleOrbit = 0;
    document.getElementById('worldline').textContent = `world ${this.seed} · ${this.season} · the railroad lies ${(this.distToExtraction() / 1000).toFixed(1)} km off as the crow flies`;
    if (this.hasSave()) document.getElementById('btnContinue').classList.remove('hidden');
  }

  // The pointer loose but walking all the same: on a tablet, where the browser may have no way to capture it (Safari on an
  // iPad), or anywhere else that has none. The view follows it as it moves, and goes on turning while it rests near an edge.
  get freeLook() { return !this.locked && this.hasKeys && (this.isTouch || !this.renderer.domElement.requestPointerLock); }
  // a click is for your hands (or a power): the pointer is captured, or never will be
  get aimed() { return this.locked || this.freeLook || this.gamepad.using; }
  edgeLook(dt) {
    const p = this.ptr; if (!p?.on || !this.freeLook) return;
    const push = (v, size) => { const w = Math.min(110, size * 0.12), d = v < w ? v - w : v > size - w ? v - size + w : 0; return Math.sign(d) * (d / w) ** 2; };
    const x = push(p.x, innerWidth), y = push(p.y, innerHeight);
    if (x || y) this.player.look(x * 900 * dt, y * 450 * dt);
  }
  // a keyboard, or a mouse or trackpad, on a touch screen: the walk is on offer after all
  foundKeys() {
    if (this.hasKeys) return;
    this.hasKeys = true;
    document.body.classList.remove('touch');
    document.getElementById('btnNew').classList.remove('hidden');
    const fb = document.getElementById('btnFly'); fb.parentElement.insertBefore(fb, document.getElementById('btnControls'));
    document.querySelector('.footnote').textContent = 'Headphones recommended. Move the pointer to look; rest it near an edge to keep turning.';
  }

  bindEvents() {
    this.renderer.domElement.addEventListener('webglcontextrestored', () => { this.post.restored(); this.chunks.pool.imp.redraw(); this.structures.restored(); this.debris.restored(); });
    addEventListener('resize', () => { this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.post.resize(); });
    const canvas = this.renderer.domElement;
    canvas.addEventListener('click', () => { if (this.state === 'playing' && !this.ui.mode) this.lock(); });
    document.getElementById('clickToPlay').addEventListener('click', () => this.lock());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === canvas;
      if (!this.locked && this.state === 'playing' && !this.ui.mode && !this.suppressPause) { this.ui.openPause(); this.pausedAt = performance.now(); }
      this.suppressPause = false;
      if (this.locked) { this.wantLock = false; if (this.ui.mode) this.unlock(); } // (it came late, with a menu already open: the menu needs the pointer)
    });
    // Esc pauses, and Esc again resumes. With the mouse captured the browser takes the first Esc for itself and
    // only lets the mouse go (above); some send the key as well, so one that comes on the heels of that is the same press.
    addEventListener('keydown', (e) => { if (e.code === 'Escape' && !e.repeat) this.onEscape(); });
    // And a browser will not give the mouse back for an Esc, nor for a second or so after one. So the walk goes on at once,
    // the view follows the loose pointer, and the first key or click it will accept takes the mouse again.
    const retake = (e) => { if (this.wantLock && e.code !== 'Escape' && this.state === 'playing' && !this.ui.mode && !this.isTouch && performance.now() - (this.triedLock || 0) > 300) this.lock(); };
    addEventListener('keydown', retake); addEventListener('mousedown', retake);
    addEventListener('keydown', (e) => { if (e.target.tagName !== 'INPUT') this.foundKeys(); });
    document.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.foundKeys();
      const p = this.ptr; this.ptr = { x: e.clientX, y: e.clientY, on: e.target === canvas };
      if (p && this.freeLook && this.state === 'playing' && !this.ui.mode) this.player.look(e.clientX - p.x, e.clientY - p.y);
    });
    document.documentElement.addEventListener('pointerleave', () => { this.ptr = null; });
    document.addEventListener('mousemove', (e) => { if (!this.freeLook && (this.locked || this.wantLock) && this.state === 'playing' && !this.ui.mode) this.player.look(e.movementX, e.movementY); });
    document.getElementById('btnNew').onclick = () => { this.foundKeys(); this.audio.init(); this.audio.resume(); this.ui.openIntro(() => this.newGame()); };
    document.getElementById('btnContinue').onclick = () => { this.audio.init(); this.audio.resume(); this.loadGame(); };
    document.getElementById('btnWorld').onclick = () => this.restart(null);
    document.getElementById('btnControls').onclick = () => this.ui.openControls();
    document.getElementById('btnFly').onclick = () => this.startFly();
    document.getElementById('flyMenu').onclick = () => { if (this.state === 'playing' && !this.ui.mode) this.ui.openPause(); };
    // free flight by touch: a finger held on the screen flies toward the point under it
    // a floating stick: where the finger first lands is the centre, and how far and which way it has moved
    // from there steers; a second finger held down slows you to a hover to look about
    const stick = document.getElementById('flystick'), knob = stick.firstElementChild;
    // (walking, with a keyboard: a finger turns the view, as a trackpad would, and never takes you up into the air)
    let drag = null;
    const tp = (e) => {
      const t = e.touches[0];
      if (this.hasKeys && !this.fly) {
        if (t && drag?.id === t.identifier && this.state === 'playing' && !this.ui.mode) this.player.look((t.clientX - drag.x) * 1.5, (t.clientY - drag.y) * 1.5);
        drag = t ? { id: t.identifier, x: t.clientX, y: t.clientY } : null;
        this.flyTouch = null; stick.classList.remove('on'); return;
      }
      drag = null;
      if (!t) { this.flyTouch = null; stick.classList.remove('on'); return; }
      if (!this.flyTouch || this.flyTouch.id !== t.identifier) { this.flyTouch = { id: t.identifier, ax: t.clientX, ay: t.clientY, x: t.clientX, y: t.clientY }; stick.style.left = t.clientX + 'px'; stick.style.top = t.clientY + 'px'; stick.classList.add('on'); }
      const T = this.flyTouch; T.x = t.clientX; T.y = t.clientY; T.two = e.touches.length > 1;
      const R = 70, dx = T.x - T.ax, dy = T.y - T.ay, l = Math.hypot(dx, dy), k = l > R ? R / l : 1;
      knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    };
    canvas.addEventListener('touchstart', (e) => { e.preventDefault(); tp(e); if (this.state === 'playing' && !this.ui.mode && !this.fly && !this.hasKeys) this.setFly(true); }, { passive: false });
    canvas.addEventListener('touchmove', (e) => { e.preventDefault(); tp(e); }, { passive: false });
    canvas.addEventListener('touchend', tp);
    canvas.addEventListener('touchcancel', tp);
    if (this.isTouch) {
      // (on a phone there's no walking - no keys - so the mountains are for flying through; until a key is pressed)
      document.body.classList.add('touch', 'pad'); this.input.pad = true;
      if (!this.tablet) document.getElementById('btnNew').classList.add('hidden');
      const fb = document.getElementById('btnFly'); fb.parentElement.prepend(fb);
      document.querySelector('#title .footnote, .footnote').textContent = this.tablet ? 'To walk you need a keyboard, and a trackpad or mouse. With fingers alone, Fly Through: hold one on the screen to fly toward it.' : 'On a phone you fly: hold a finger on the screen to fly toward it. To play, use a mouse & keyboard.';
    }
  }

  // ===================================================================== free flight
  // A camera loose in the world to look around it: WASD flies where you look (Space and C rise and
  // sink, Shift for speed), V lands you again; on a phone, a finger held on the screen flies toward the
  // point under it and turns the view after it, the further from the centre the harder. Survival waits
  // while you fly; the camera never goes into the ground or under water.
  startFly() {
    this.audio.init(); this.audio.resume();
    if (this.state === 'title') { this.titleFire.burn = 60; this.startPlaying(); }
    this.setFly(true);
  }
  setFly(on) {
    const P = this.player;
    if (on && !this.fly) {
      this.dropLook(); this.hotbar.lower();
      this.fly = { p: new THREE.Vector3(P.pos.x, P.pos.y + (P.height || 1.7) + 2, P.pos.z), v: new THREE.Vector3(), hold: 0, god: this.godMode };
      this.godMode = true;
      document.body.classList.add('flying');
      this.toast(!this.hasKeys ? 'Put a finger down and hold it to fly. Slide it to steer, the further the harder. A second finger slows you to a hover. Tap a power to use it where the middle of the screen looks.' : 'Flying. WASD go where you look, Space and C rise and sink, Shift goes faster. 1–9 pick a power, click to use it where you look. V to walk again.', true);
    } else if (!on && this.fly) {
      const f = this.fly; this.fly = null; this.godMode = f.god;
      document.body.classList.remove('flying');
      const pitch = P.pitch; P.spawn(f.p.x, f.p.z, P.yaw); P.pitch = pitch;
    }
  }
  updateFly(dt) {
    const F = this.fly, P = this.player, inp = this.input, cam = this.camera;
    const cy = Math.cos(P.pitch), fwd = _v.set(-Math.sin(P.yaw) * cy, Math.sin(P.pitch), -Math.cos(P.yaw) * cy);
    const want = this._flyWant || (this._flyWant = new THREE.Vector3());
    want.set(0, 0, 0);
    let speed = 11;
    const T = this.flyTouch;
    if (T) {
      // the stick: past a small dead zone, the turn builds with the throw (small moves are gentle, a full
      // throw turns hard), eased so the view never jerks; you fly where the view looks
      const R = 70, dz = 0.12, curve = (v) => Math.sign(v) * Math.pow(Math.max(0, Math.min(1, Math.abs(v)) - dz) / (1 - dz), 1.7);
      const sx = curve((T.x - T.ax) / R), sy = curve(-(T.y - T.ay) / R);
      F.yawRate = (F.yawRate || 0) + (sx * 1.0 - (F.yawRate || 0)) * (1 - Math.exp(-dt * 6));
      F.pitchRate = (F.pitchRate || 0) + (sy * 0.7 - (F.pitchRate || 0)) * (1 - Math.exp(-dt * 6));
      P.yaw -= F.yawRate * dt; P.yawAcc -= F.yawRate * dt;
      P.pitch = clamp(P.pitch + F.pitchRate * dt, -1.3, 1.3);
      want.copy(fwd);
      // speed builds gently while you hold on; slower close to the ground and quicker high up, so the land
      // moves across the screen at about the same pace; a second finger brings you to a hover
      F.hold = Math.min(5, F.hold + dt);
      const clear = Math.max(1, F.p.y - this.groundY(F.p.x, F.p.z));
      speed = T.two ? 0 : (4 + F.hold * 2) * clamp(0.5 + clear / 20, 0.5, 3.5);
    } else {
      F.hold = 0; F.yawRate = 0; F.pitchRate = 0;
      const rx = Math.cos(P.yaw), rz = -Math.sin(P.yaw);
      const f = (inp.key('KeyW') || inp.key('ArrowUp') ? 1 : 0) - (inp.key('KeyS') || inp.key('ArrowDown') ? 1 : 0);
      const r = (inp.key('KeyD') || inp.key('ArrowRight') ? 1 : 0) - (inp.key('KeyA') || inp.key('ArrowLeft') ? 1 : 0);
      const u = (inp.key('Space') ? 1 : 0) - (inp.key('KeyC') ? 1 : 0);
      want.copy(fwd).multiplyScalar(f).add(new THREE.Vector3(rx * r, u, rz * r));
      if (want.lengthSq() > 1) want.normalize();
      if (inp.key('ShiftLeft') || inp.key('ShiftRight')) speed *= 3.5;
    }
    F.v.lerp(want.multiplyScalar(speed), 1 - Math.exp(-dt * (T ? 2 : 3)));
    F.p.addScaledVector(F.v, dt);
    // never into the ground (the highest of it about the camera, so a steep bank doesn't clip the
    // view) or under the water; inside the map, and not off into the sky
    const b = this.bound;
    F.p.x = clamp(F.p.x, -b, b); F.p.z = clamp(F.p.z, -b, b);
    let floor = -1e9;
    for (const [ox, oz] of [[0, 0], [0.7, 0], [-0.7, 0], [0, 0.7], [0, -0.7]]) floor = Math.max(floor, this.groundY(F.p.x + ox, F.p.z + oz));
    const g0 = this.groundY(F.p.x, F.p.z), w = waterAt(F.p.x, F.p.z);
    if (w && w.level > floor) floor = w.level;
    floor += 1.0;
    if (F.p.y < floor) { F.p.y = floor; if (F.v.y < 0) F.v.y = 0; }
    if (F.p.y > g0 + 450) { F.p.y = g0 + 450; if (F.v.y > 0) F.v.y = 0; }
    cam.position.copy(F.p);
    cam.rotation.set(P.pitch, P.yaw, 0, 'YXZ');
    P.pos.set(F.p.x, F.p.y - (P.height || 1.7), F.p.z); P.vel.set(0, 0, 0);
    P.vm.visible = false; P.flame.visible = false; P.torchLight.intensity = 0;
  }


  lock() {
    const c = this.renderer.domElement;
    if (this.locked) return;
    this.wantLock = !this.isTouch; this.triedLock = performance.now();
    const plain = () => { try { c.requestPointerLock()?.catch?.(() => { /* refused: asked again at the next key or click */ }); } catch (e) { /* refused */ } };
    try { const p = c.requestPointerLock?.({ unadjustedMovement: true }); if (p && p.catch) p.catch((e) => { if (e?.name === 'NotSupportedError') plain(); }); }
    catch (e) { plain(); }
  }
  onEscape() {
    const ui = this.ui;
    if (this.state === 'title') { if (ui.panelKind === 'controls' || ui.panelKind === 'intro') ui.hide(); return; }
    if (this.state !== 'playing') return;
    if (!ui.mode) { this.unlock(); ui.openPause(); return; }
    if (ui.panelKind === 'pause' && performance.now() - (this.pausedAt ?? -1e9) < 250) return; // (the press that let the mouse go)
    this.closeMenus();
  }
  // a page of the book (game/book.js), or the map; its own key again shuts it
  openBook(page) { this.unlock(); this.ui.openBook(page); }
  unlock() { if (document.pointerLockElement) { this.suppressPause = true; document.exitPointerLock?.(); } }

  applyQuality() {
    const q = this.settings.quality, dpr = window.devicePixelRatio || 1;
    if (q === 'low') { this.chunks.radius = 2; this.chunks.detailRadius = 80; this.post.dpr = 1; this.maxScale = 0.75; G.uPopDist.value = 32; }
    else if (q === 'high') { this.chunks.radius = 4; this.chunks.detailRadius = 130; this.post.dpr = Math.min(dpr, 2); this.maxScale = 1; G.uPopDist.value = 50; }
    else { this.chunks.radius = 3; this.chunks.detailRadius = 112; this.post.dpr = Math.min(dpr, 1.5); this.maxScale = 1; G.uPopDist.value = 42; }
    // (every limb and spray to 48 m, the light model on to 120 m, a picture of the tree beyond: world/florapool.js)
    Object.assign(this.chunks.pool.lod, q === 'low' ? { near: 32, mid: 85 } : q === 'high' ? { near: 60, mid: 150 } : { near: 48, mid: 120 }); this.chunks.pool.touch();
    // wildfire smoke volume: a fraction of the scene's resolution and march steps (tools/smokeprof.mjs)
    const sm = this.post.smoke; if (sm) { [sm.res, sm.steps] = q === 'low' ? [0.25, 24] : q === 'high' ? [0.5, 48] : [0.35, 36]; }
    // the trees' own shadows near you (light.js): none on low; a bigger, sharper map drawn more often on high
    if (q === 'low') this.env.setShadows(0); else if (q === 'high') this.env.setShadows(2048, 75, 2); else this.env.setShadows(1024, 55, 3);
    this.post.scale = Math.min(this.post.scale, this.maxScale);
    this.post.resize();
    if (this.audio.master) this.audio.master.gain.value = this.settings.vol;
    this.post.uniforms.uInk.value = 0.25 + this.settings.ink * 0.65;
    this.post.uniforms.uColorMix.value = this.settings.color ?? 0.65; // (0 sepia only .. 1 the world's own colours at the ink's values)
    // contrast: the tone curve's S (0 flat .. 0.5 punchy); hatching: how much of it (0 none .. 2 heavy)
    this.post.uniforms.uContrast.value = this.settings.contrast * 0.5;
    this.post.uniforms.uHatch.value = this.settings.hatch * 2;
  }
  setSetting(k, v) {
    this.settings[k] = k === 'quality' ? v : k === 'folk' || k === 'glance' ? v === 'on' : parseFloat(v);
    if (k === 'folk' && this.folk && this.worldReady !== false) this.folk.init(); // (the camps come and go with the setting, there and then)
    store.set(SET_KEY, JSON.stringify(this.settings));
    this.applyQuality();
  }

  // Under the ground: the first look at a mine, water on the rise round your feet, a roof the water has met, and the
  // air that lies in a mine's low dead ends (blackdamp: a flame dies in it before you do)
  underTick(dt) {
    const I = this.inUnder, P = this.player, w = I ? I.cave.water(P.pos.x, P.pos.z) : null, S = (this.under ||= { bad: 0, warn: 0, rise: 0 });
    if (!I) { S.bad = Math.max(0, S.bad - dt * 2); S.rise = 0; return; }
    const U = I.cave;
    if (U.kind === 'mine' && I.u > 1.5 && !U.seen) { U.seen = true; this.toast('An old drift mine. Timber and rust and dripping water. The rails run back to the daylight.'); }
    if (w && U.stream && U.rise > 0.35 && !S.rise) { S.rise = 1; this.toast('The stream in here is up, and brown, and coming up yet. Get out while there is floor to walk on.'); }
    else if (w && !U.stream && U.kind !== 'mine' && U.rise > 0.5 && !S.rise) { S.rise = 1; this.toast('The water has come up the passage since the rain. What was floor is under it.'); }
    if (w && w.level > I.ceil - 0.35 && !this.godMode) { P.hurt(dt * 14, 'drown'); P.stats.stamina = Math.max(0, P.stats.stamina - dt * 20); } // (no air left between the water and the roof)
    if (I.bad > 0.5) {
      S.bad += dt;
      if (S.bad > 2.5 && S.warn < 1) { S.warn = 1; this.toast(P.lightLevel ? 'The flame draws down to a blue bead. The air is bad in here.' : 'Your breath comes short. The air is dead in here.'); }
      if (S.bad > 7) { if (P.torchLit) { P.torchLit = false; this.audio.hiss(); this.toast('The light goes out as if it had been pinched. Blackdamp. Get back the way you came.'); } if (P.lanternLit) { P.useLantern = false; this.toast('The lantern dies. Blackdamp. Get back the way you came.'); } }
      if (S.bad > 14 && !this.godMode) { P.stats.stamina = Math.max(0, P.stats.stamina - dt * 14); P.hurt(dt * 3.5, 'blackdamp'); }
    } else { S.bad = Math.max(0, S.bad - dt * 2); if (S.bad === 0) S.warn = 0; }
    if (U.kind === 'mine' && Math.random() < dt * 0.05) this.audio.creak?.(); // (the timber, taking the weight)
  }
  // ===================================================================== world queries
  groundY(x, z) { return groundAt(x, z); }
  // the top of the ice at a point, where it would hold you (null: open water, thin ice, a hole in it, or dry ground), as
  // high as it is drawn, which on a small creek is a little over the water's level: waterlay.js
  iceTop(x, z) {
    if (!(W.ice >= 1.5)) return null;
    const h = this.iceHole; if (h && this.time < h.until && Math.hypot(x - h.x, z - h.z) < h.r) return null;
    const w = waterAt(x, z); if (!w || !(w.ice >= 1.5)) return null;
    const lv = w.level + (w.w && !w.lake ? sheetLift(w.w) : 0); return lv > groundAt(x, z) ? lv : null;
  }
  // what an animal's foot comes down on: the ground, or the ice over it
  footY(x, z) { return this.iceTop(x, z) ?? groundAt(x, z) + this.snowground.top(x, z) * 0.7; } // (what walks on the snow sinks some way in)
  bareY(x, z) { return this.iceTop(x, z) ?? groundAt(x, z); }
  // inside a cave passage (and at its height), the floor is the cave floor, not the hill above
  caveAt(x, z, y = 1e9) {
    for (const U of this.unders) { const q = U.query(x, z, y); if (q) return q; }
    for (const C of this.caves) {
      if (C.under) continue;
      const dx = x - C.x, dz = z - C.z, u = dx * C.ux + dz * C.uz;
      if (u < C.u0 - 0.5 || u > C.len) continue;
      const v = dx * C.vx + dz * C.vz - C.bend(u);
      if (Math.abs(v) > C.widthAt(u) + 0.3) continue;
      const f = C.floorAt(u);
      if (y < f + 3.5) return { cave: C, floor: f, u };
    }
    return null;
  }
  // what you are sitting in, if anything: the johnboat, or the cable car
  get riding() { return this.boat?.aboard ? this.boat : this.cable?.aboard ? this.cable : null; }
  // (bare: the ground itself, without what lies on it: how steep the hill is has nothing to do with the log beside you)
  surfaceInfo(x, z, y = 1e9, bare = false) {
    if (this.riding && Math.hypot(x - this.player.pos.x, z - this.player.pos.z) < 0.5) return { ground: this.riding.deckY, onFloor: true, boat: true }; // (you are sitting in it)
    const cv = this.caves.length || this.unders.length ? this.caveAt(x, z, y) : null;
    if (cv) return { ground: cv.floor, onFloor: true, cave: cv };
    let gnd = groundAt(x, z), onFloor = false; // the ground as drawn
    // ice thick enough to hold you is ground; where it has broken, it isn't
    { const lv = this.iceTop(x, z); if (lv !== null && y >= lv - 0.4) return { ground: lv, onFloor: false, ice: waterAt(x, z).ice }; }
    for (const f of this.floors) {
      if (Math.abs(x - f.x) > f.br + 0.1 || Math.abs(z - f.z) > f.br + 0.1) continue;
      const dx = x - f.x, dz = z - f.z, lx = dx * f.ca + dz * f.sa, lz = -dx * f.sa + dz * f.ca, fy = f.slope ? f.y + f.slope * lz : f.y; // (slope: an apron, how much it climbs to a metre)
      if (Math.abs(lx) <= f.hx && Math.abs(lz) <= f.hz && fy > gnd && y >= fy - (f.up || 0.65) && (!f.solid || f.solid(x, z))) { gnd = fy; onFloor = true; } // (a floor with boards gone: only where one is left)
    }
    // a boulder's top is ground when your feet are within a step of it (or above it, coming down); a stump's, a log's
    // (and so is the top of anything else solid that you come down on; on a building's floor, only what lies loose on it)
    if (bare) return { ground: gnd, onFloor };
    const r = rockTopAt(this.rockTops, x, z, y, 0.5, onFloor), rw = rockTopAt.wood;
    if (r > gnd) { gnd = r; onFloor = false; }
    const s = onFloor || y > 1e8 ? -Infinity : solidTopAt(this.colliders, x, z, y);
    if (s > gnd) return { ground: s, onFloor: false, rock: true, wood: true };
    if (r === gnd) return { ground: r, onFloor: false, rock: true, wood: rw };
    return { ground: gnd, onFloor };
  }
  // (y: your feet, or where the thing stands. A room up in the air, a fire tower's cab, is not one from the ground under it)
  inside(list, x, z, y) {
    for (const f of list) {
      if (f.floorY != null && y < f.floorY - 0.5) continue;
      const dx = x - f.x, dz = z - f.z, lx = dx * f.ca + dz * f.sa, lz = -dx * f.sa + dz * f.ca;
      if (Math.abs(lx) <= f.hx && Math.abs(lz) <= f.hz) return f;
    }
    return null;
  }
  // under a roof: in a room, and the roof of the building over this spot still there (world/structure)
  roofedAt(x, z, y = -1e9) { if (!this.inside(this.indoors, x, z, y)) return false; let ok = true; this.structures.near(x, z, 1, (S) => { if (S.roofAt(x, z) === 0) ok = false; }); return ok; }
  // a loose board in front of you, on an old building: to pry off for the fire (world/structure)
  salvageSpot() {
    const P = this.player, eye = this.camera.position, f = new THREE.Vector3(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch));
    const b = eye.clone().addScaledVector(f, 2.2);
    let best = null, bt = 1;
    this.structures.near(eye.x, eye.z, 2.5, (S) => {
      if (!S.age) return;
      S.prepare(); const la = S.toLocal(eye), lb = S.toLocal(b);
      for (const m of S.members) {
        if (m.state !== 0 || m.mass > 70 || !(m.mat === 'board' || m.mat === 'paint' || m.mat === 'shake') || m.layer === 'content' && m.kind !== 'bench') continue;
        const t = segObb(m.obb, la, lb, 0.02); if (t >= 0 && t < bt) { bt = t; best = { S, m }; }
      }
    });
    if (!best || best.m.cond > 0.9) return null; // (sound boards nailed fast: not by hand)
    const p = eye.clone().addScaledVector(f, 2.2 * bt);
    return { kind: 'salvage', x: p.x, y: p.y, z: p.z, r: 1, S: best.S, m: best.m, label: best.m.kind === 'floor' ? 'Pry up a floorboard' : best.m.kind === 'roofing' ? 'Pull off loose shakes' : 'Pry a board loose' };
  }
  waterAt(x, z) { return waterAt(x, z); }
  // the water where you are: under the hill it is the cave's or the mine's own, not a creek's running over the top
  waterHere(x, z, y) { const cv = this.unders.length ? this.caveAt(x, z, y) : null; return cv?.cave.water && cv.u > 0 ? cv.cave.water(x, z) : waterAt(x, z); }
  canopyAt(x, z) { return forestDensity(x, z); }
  nearRiver(x, z) { return nearestWaterDist(x, z); }
  safeRadiusAt(x, z) { for (const f of this.fires) if (f.burn > 0 && Math.hypot(x - f.x, z - f.z) < f.r) return f.r; return 0; }
  shelterAt(x, z) { let lv = 0; for (const s of this.shelters) if (Math.hypot(x - s.x, z - s.z) < s.r) lv = Math.max(lv, s.level); return lv; }
  get windVec() { return { x: G.uWind.value.x, z: G.uWind.value.y }; }
  toast(m, big) { this.ui.toast(m, big); }
  smokeAt(pos) { this.smokes.push(new Smoke(this, pos, 1.4)); }
  later(t, fn) { this.tasks.push({ t, fn }); }
  distToExtraction() { const t = this.extraction || site('town'); return t ? Math.hypot(t.x - this.player.pos.x, t.z - this.player.pos.z) : 0; }
  exert(w) { const P = this.player, st = P.stats; st.warmth = Math.min(Math.max(st.warmth, 62), st.warmth + w); P.numb = Math.max(0, (P.numb || 0) - w * 0.02); } // (hard work warms you, so far)
  insulation() { let s = 4 + 3 * (this.player.stuffed || 0); for (const k of this.worn) s += ITEMS[k].insul || 0; return s; }
  nearFire(d) { const P = this.player.pos; return this.fires.some((f) => f.burn > 0 && Math.hypot(f.x - P.x, f.z - P.z) < d && Math.abs(f.y - P.y) < Math.max(4, d)); } // (not one at the foot of the tower you are up)
  // Where a thing goes that you set down in front of you, up to d metres off and r across: { x, y, z, floor }. On a floor
  // (a fire tower's cab, a porch, a room, a deck) it stays on that floor, in the room you are in and on your side of its
  // walls: as far ahead as there is room, else round to one side, else at your feet. from: ahead of there, not of you.
  setDown(d, r = 0.3, from = null, yaw = this.player.yaw) {
    const P = this.player.pos, O = from || P, S = this.surfaceInfo(O.x, O.z, O.y + 0.1), y = S.ground;
    if (!S.onFloor || S.cave || S.boat) { const x = O.x - Math.sin(yaw) * d, z = O.z - Math.cos(yaw) * d; return { x, z, y: this.surfaceInfo(x, z, O.y + 0.3).ground, floor: false }; }
    const room = this.inside(this.indoors, O.x, O.z, y);
    const flat = (x, z) => { const q = this.surfaceInfo(x, z, y + 0.1); return q.onFloor && Math.abs(q.ground - y) < 0.2; };
    const clear = (x, z, w) => { const q = resolveCircle(this.colliders, x, z, w, y - 0.35, true); return Math.hypot(q.x - x, q.z - z) < 0.01; }; // (anything over ankle height)
    for (const a of [0, 0.4, -0.4, 0.8, -0.8, 1.3, -1.3, 1.9, -1.9, 2.5, -2.5, Math.PI]) for (let s = d; s > (a ? 0.6 : 0.4); s -= 0.2) {
      const ux = -Math.sin(yaw + a), uz = -Math.cos(yaw + a), x = O.x + ux * s, z = O.z + uz * s;
      if (![[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([ox, oz]) => flat(x + ox, z + oz)) || this.inside(this.indoors, x, z, y) !== room || !clear(x, z, r)) continue;
      let ok = true; for (let q = 0.3; q < s && ok; q += 0.15) ok = clear(O.x + ux * q, O.z + uz * q, 0.05);
      if (ok) return { x, y, z, floor: true };
    }
    return { x: O.x, y, z: O.z, floor: true };
  }
  // A thing set down on a floor comes down with it when the boards go (a tower felled, a porch burnt). gone(): it has been
  // taken up; to(y): move it there
  perch(o, gone, to) { (this.perched ||= []).push({ o, gone, to }); }
  updatePerched(dt) {
    if (!this.perched?.length || (this.perchT = (this.perchT || 0) - dt) > 0) return; this.perchT = 0.4;
    this.perched = this.perched.filter((Q) => {
      if (Q.gone()) return false;
      const S = this.surfaceInfo(Q.o.x, Q.o.z, Q.o.y + 0.1); if (S.ground > Q.o.y - 0.4) return true;
      Q.to(S.ground); Q.o.y = S.ground; this.audio.thud?.(); return S.onFloor;
    });
  }
  perchFire(f) {
    this.perch(f, () => !this.fires.includes(f), (y) => { const dy = y - f.y; f.mesh.position.y += dy; f.light.pos.y += dy; f.interact.y += dy; f.smoke.points.position.y += dy; f.burn = 0; f.inside = undefined; }); // (scattered: it goes out)
  }

  // ===================================================================== game flow
  newGame() {
    this.snakes.fromJSON(null); this.train.fromJSON(null);
    const rnd = mulberry32(this.seed + 5);
    // what you happen to have on you is part of the challenge
    this.inv.add('matches', 3 + Math.floor(rnd() * 5));
    this.inv.add('tinder', 1 + Math.floor(rnd() * 2));
    this.inv.add('sticks', 2);
    if (rnd() < 0.6) this.inv.add('jerky', 1);
    if (rnd() < 0.5) this.inv.add('tincan', 1);
    if (rnd() < 0.5) this.inv.add('cordage', 1);
    if (rnd() < 0.7) this.inv.add('hatchet', 1);
    if (this.season === 'winter' || rnd() < 0.3) { this.inv.add('coat', 1); this.worn.add('coat'); }
    this.player.torchLit = false;
    this.titleFire.burn = 60;
    this.env.begin(mulberry32(this.seed + 47)); // (some way into the weather, not at the start of a fair spell)
    this.startPlaying();
    this.later(1.5, () => this.toast(`${this.season[0].toUpperCase() + this.season.slice(1)}. Somewhere deep in the mountains.`, true));
    this.later(5, () => this.toast('There is a railroad. It may keep to the big river, or it may only dip into these mountains and out again, over one edge of them. Get up high and look out (Q), and listen for the whistle: mid-morning, and after supper.'));
    this.later(12, () => this.toast('Pick up sticks, stones and tinder as you go. Fires need all three.'));
    { const dens = this.caves.filter((c) => c.under); if (this.season === 'winter' && dens.length && rnd() < 0.7) this.fauna.denBear(dens[Math.floor(rnd() * dens.length)]); } // (not in a railroad tunnel)
    store.set(SUSPEND_KEY, ''); // (a new walk: whatever you quit out of before is over)
    this.story = []; this.tell(`you woke by a dead fire, ${this.season === 'winter' ? 'in the snow' : 'in the ' + this.season}, deep in the mountains.`, 'begin');
    this.save(true);
  }

  startPlaying() {
    document.getElementById('title').classList.add('hidden');
    document.getElementById('hud').classList.remove('hidden');
    document.body.classList.add('playing');
    this.ui.hide();
    this.hideVM = false;
    this.state = 'playing';
    this.fade = 1;
    this.eventT = 140 + Math.random() * 120;
    this.lock();
  }

  restart(seed) { session.put({ seed: seed ?? (1 + Math.floor(Math.random() * 999998)), action: 'new' }); location.reload(); }
  toTitle() { if (this.state === 'playing' && !this.player.dead && !this.won) this.save(true, SUSPEND_KEY); location.reload(); } // (save and quit: picked up once from here)
  closeMenus() { this.ui.hide(); this.pausedAt = undefined; if (this.state === 'playing') this.lock(); }

  onDeath(cause) {
    if (this.state === 'dead') return;
    this.state = 'dead'; this.climbswim.hide(); this.hotbar.lower(); this.ui.map.drop();
    this.unlock();
    setTimeout(() => this.ui.openDeath(cause), 1400);
  }
  // the year has turned into a new season (environment.js turnYear)
  onSeason(name) {
    this.season = name;
    if (name === 'summer' && this.fire?.greenUp() > 0) { this.chunks.regrow(); this.later(6, () => this.toast('Where the fire went the ground is green again under the dead timber.')); }
    if (name === 'autumn' && this.fire) { const ks = new Set([...this.fire.bare.keys()].filter((k) => this.fire.bare[k])); if (this.fire.leafFall()) this.chunks.relitter(ks); } // (new leaves over last year's firebreaks)
    this.chunks.refreshDetail?.(); // (what grows only in its season)
    if (this.forage) { this.forage.gone.clear(); if (name === 'spring') this.forage.frosted = false; } // (a new season's picking)
    this.toast({ spring: 'The buds are breaking. Spring.', summer: 'The woods have closed in green. Summer.', autumn: 'A first red maple on the ridge. Autumn.', winter: 'The last leaves are down. Winter.' }[name], true);
  }

  onDawn() {
    if (this.state !== 'playing') return;
    this.picked.clear(); this.harvested.clear(); // (slept through or not: what was picked over has had its night)
    if (this.sleeping) return;
    this.chunks.refreshDetail();
    this.weathering.dawn();
    this.toast(`Dawn, day ${this.env.day}.`, true);
    if (this.nearFire(5) || this.shelterAt(this.player.pos.x, this.player.pos.z) || this.env.indoor) this.save(true); // (a dawn at rest, by your fire or under a roof)
  }
  onDuskMoon() {
    const m = this.env.moonIllum ?? 0.5;
    if (m > 0.93) this.later(20, () => this.toast('A full moon clears the ridge. You can see your shadow.'));
    else if (m < 0.06) this.later(20, () => this.toast('No moon tonight. It will be black as the inside of a cow under the trees.'));
  }
  onDusk() {
    this.onDuskMoon(); if (this.state === 'playing' && !this.sleeping) this.toast(this.env.valleyTemp < 2 ? 'The light is going, and it is going to be a cold one.' : 'The sun drops behind the ridge.'); }

  onLightning(x, z, dist) {
    const P = this.player;
    if (this.lightningTarget && Math.hypot(x - P.pos.x, z - P.pos.z) < 5) P.hurt(45, 'lightning');
    this.lightningTarget = null;
    const rain = this.env.rainAt(x, z);
    if (dist < 900 && this.houseFire.strike(x, z)) return; // (the tallest thing near: a steeple, a lookout, a house's ridge)
    if (this.env.season !== 'winter' && Math.random() < this.env.drynessAt(x, z) * (1 - Math.min(1, rain) * 0.8) * 0.6) {
      if (this.fire.ignite(x, z) && dist < 600) this.later(4, () => this.toast('Lightning struck the ridge — a column of smoke is rising.'));
    }
  }

  bearingWord(tx, tz) {
    const t = this.extraction || site('town');
    const P = this.player.pos;
    const a = Math.atan2((tx ?? t.x) - P.x, -((tz ?? t.z) - P.z));
    const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    return names[((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8];
  }
  // Can the flag stop be made out from this far off, now? By day by the smoke of its stove (straight up and
  // tallest at the cooking hours, sheared off flat in a strong wind), by night by its lamp; neither through
  // rain, fog or haze beyond what the air lets through (beacons.js draws the same smoke and the same lamp)
  townShows(d) {
    const env = this.env, W_ = env.weather, hr = env.time * 24;
    const fd = 0.0004 + W_.rain * 0.006 + W_.storm * 0.004 + W_.fog * 0.02 + env.snowAir;
    const air = 2.6 / fd, day = env.dayFactor;
    const cooking = (hr > 5.5 && hr < 9.5) || (hr > 16.5 && hr < 20) ? 1 : 0.55;
    const smoke = day * cooking * (1 - Math.min(0.6, Math.max(0, W_.wind - 0.5)));
    const lamp = (1 - Math.min(1, day / 0.35)) * 0.9;
    return d < Math.min(4200, air * Math.max(smoke, lamp));
  }
  knowsWayOut() { const t = site('town'); return !!t && this.discovered.has(t.id); }
  objectiveText() {
    if (this.won) return '<b>made it out</b>The railroad. You can rest now.';
    if (!this.knowsWayOut()) {
      const st = this.startSite || site('start'), t = site('town');
      return `<b>the way out</b>The railroad, somewhere across these mountains<br><i>get up high and look out (Q) · listen for the train, mid-morning and after supper</i>`;
    }
    return `<b>the way out</b>Railroad at Tolliver's Gap<br><i>${(this.distToExtraction() / 1000).toFixed(1)} km ${this.bearingWord()}</i>`;
  }

  // ===================================================================== reading the country
  // Looking out. Q takes you up: a tall conifer you stand at is climbed for real (the eye goes up the trunk, and it
  // sways in the wind up there), hand over hand (game/climbswim.js); anywhere else you straighten up where you stand. Up there you look about as you
  // please, and what you look at goes on your map (Navigator.gaze), named as your eye crosses it. Q again, or a
  // step, brings you down (a wet limb may snap on the way).
  lookOut(fromTower = false) {
    const P = this.player;
    if (this.look) return this.endLook();
    if (P.swimming || P.slide || this.riding || this.climbswim.ladder) return;
    if (this.inUnder || this.inCave) { this.toast('Rock on every side. You will have to get out from under it to see any country.'); return; }
    if (this.env.weather.fog > 0.5) { this.toast('Fog fills everything past arm\'s length. Wait for it to lift.'); return; }
    if (this.inCloud) { this.toast('You are up inside the cloud. Grey on every side. Wait for it to lift, or get down below it.'); return; }
    const tree = fromTower ? null : this.nav.climbableTree(P.pos);
    if (tree) {
      if (P.stats.energy < 10 || P.sprain > 0) { this.toast(P.sprain > 0 ? 'Not on that ankle.' : 'You haven\'t the strength to climb.'); return; }
      if (P.numb >= DEAD) { this.toast('You can\'t feel your hands. They would not hold a limb.'); return; }
      P.stats.energy -= 6; P.stats.stamina = Math.max(0, P.stats.stamina - 40);
      this.toast(`You climb the ${CLIMB_NAME[tree.t] || 'pine'}, branch over branch, until the trunk sways under you.`);
      this.tell(`you climbed a big ${CLIMB_NAME[tree.t] || 'pine'} to look out over the country.`, 'lookout');
    }
    const lift = tree ? Math.max(4, Math.min(34, tree.h - 2.5) - (P.eyeH ?? P.height)) : 0; // (up to where the crown thins: over the cove forest's 25 m, if the tree is a big one)
    this.look = { t: 0, phase: 'up', tree, lift, up: 0, named: new Set(), cells: 0, said: 0, sway: 0 };
    if (tree) this.climbswim.start(tree, lift);
    // straightened up in close woods: nothing to see but the next trunk; say so, and what you might climb
    if (!tree && !fromTower && (this.nav.canopy?.[cellIndexOf(P.pos.x, P.pos.z)] || 0) > 8) {
      const c = this.nav.nearestClimb(P.pos, 45);
      this.toast('Trees close in on every side.' + (c ? ` A big ${CLIMB_NAME[c.c.t] || 'pine'} stands ${Math.round(c.d / 5) * 5} m to the ${dirWord(c.c.x - P.pos.x, c.c.z - P.pos.z)}: you could climb that.` : ' You need higher, more open ground: a ledge, a bald, a tall pine.'));
    }
  }
  // The field glasses on the ground, or anywhere you are not looking out: the country in them goes on your map
  // as it does from up a tree (game/glass.js survey)
  glassGaze(dt) {
    const hb = this.hotbar, P = this.player;
    if (hb.raise < 0.5 || P.swimming || this.inUnder || this.inCave) { this.glass = null; return; }
    const G2 = this.glass ||= { named: new Set(), said: 0 }, eyeY = P.pos.y + (P.eyeH ?? P.height) + (P.liftY || 0);
    hb.glass.survey(dt, eyeY);
    this.namesInView(G2, eyeY, true);
  }
  // ---- where you think you are. The map does not know where you stand: it knows where you were last sure of
  // (a place you have found, a look-out, where you woke) and how you have walked since, and walking by dead
  // reckoning drifts: a small heading bias and a stride that is never quite what you think, so the circle you
  // are somewhere inside grows about twelve metres for every hundred walked.
  fixHere() {
    const P = this.player.pos, R = this.reck ||= {};
    Object.assign(R, { ex: P.x, ez: P.z, lx: P.x, lz: P.z, since: 0, bias: (Math.random() - 0.5) * 0.2, scale: 1 + (Math.random() - 0.5) * 0.12 });
  }
  reckon(dt) {
    const P = this.player.pos, R = this.reck; if (!R) return this.fixHere();
    const dx = P.x - R.lx, dz = P.z - R.lz, d = Math.hypot(dx, dz); R.lx = P.x; R.lz = P.z;
    if (d > 8) return this.fixHere(); // (set down somewhere: a load, a ladder)
    const c = Math.cos(R.bias), s = Math.sin(R.bias);
    R.ex += (dx * c - dz * s) * R.scale; R.ez += (dx * s + dz * c) * R.scale; R.since += d;
    if ((R.chk = (R.chk || 0) - dt) <= 0) { R.chk = 1; for (const q of W.sites) if (this.discovered.has(q.id) && Math.hypot(q.x - P.x, q.z - P.z) < 50) { this.fixHere(); break; } } // (back at a place you know)
  }
  reckonR() { return Math.min(700, 12 + (this.reck?.since || 0) * 0.12); }
  endLook() {
    const L = this.look; if (!L || L.phase === 'down') return;
    L.phase = 'down'; L.t = 0;
  }
  // done with at once, wherever you had got to: set down somewhere else, taken off flying, the tree gone from under you
  dropLook() {
    this.climbswim?.offLadder();
    if (!this.look) return;
    this.climbswim.endClimb(); this.look = null; G.uHideR.value = 0;
    const P = this.player; P.liftY = P.swayX = P.swayZ = 0;
  }
  updateLook(dt) {
    const L = this.look, P = this.player, hb = this.hotbar;
    if (L.tree && !L.tree.r) { this.dropLook(); this.toast('The tree goes from under you.'); return; } // (blown down, or gone with the hillside: aftermath.js, slides.js)
    L.t += dt;
    const CS = L.tree ? this.climbswim : null;
    if (CS) CS.step(L, dt);
    if (L.phase === 'up') { if (!CS) L.up = Math.min(1, L.t / 0.3); if (L.up >= 1) { L.phase = 'top'; L.t = 0; } }
    else if (L.phase === 'down') {
      if (!CS) L.up = Math.max(0, 1 - L.t / 0.3);
      if (L.up <= 0) {
        this.dropLook();
        if (L.tree && (G.uWet.value > 0.3 || this.env.weather.wind > 0.7) && Math.random() < 0.25) { P.hurt(12, 'fall'); this.toast('A wet limb snaps on the way down. You land hard.'); }
        else if (L.cells > 0) this.toast(L.cells * WG.CELL * WG.CELL / 1e6 < 0.005 ? 'Nothing new from up there.' : `You fix the lie of the land in your head (${(L.cells * WG.CELL * WG.CELL / 1e6).toFixed(2)} km² on your map).`);
        return;
      }
    }
    // the eye: swaying with the gusts once it is up there (and up the trunk by the hands: CS.step, above)
    L.sway += dt * (0.9 + this.env.weather.wind * 1.4);
    const sw = CS ? (1 - L.held) * clamp(L.up * 4 - 3, 0, 1) * (0.08 + this.env.weather.wind * 0.35) * (1 + (this.env.gust || 0)) : 0;
    if (!CS) P.liftY = P.swayX = P.swayZ = 0;
    P.swayX += Math.sin(L.sway) * sw; P.swayZ += Math.cos(L.sway * 0.83) * sw * 0.6;
    if (L.phase !== 'top') return;
    if (!L.fixed && L.t > 1.5 && L.cells > 20) { L.fixed = true; this.fixHere(); } // (from up here you can place yourself among what you know)
    // a step, a jump or the light going out brings you down
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].some((k) => this.input.pressed(k))) return this.endLook();
    // the gaze: through the glasses a narrow cone far out, else what the eye takes in
    const glass = hb.raise > 0.5, eyeY = P.pos.y + (P.eyeH ?? P.height) + P.liftY;
    const night = this.env.dayFactor < 0.2, moon = this.env.moonIllum ?? 0.5;
    const reach = night ? 250 + moon * 1100 : 2400 * (1 - (this.env.weather.fog || 0) * 0.8) * (1 - (this.env.weather.rain || 0) * 0.5);
    const n = glass ? hb.glass.survey(dt, eyeY) : this.nav.gaze(P.pos.x, P.pos.z, eyeY, P.yaw, 0.6, reach, 44, 12);
    L.cells += n;
    this.namesInView(L, eyeY, glass);
  }
  // what you are looking at, named as the eye crosses it (once a look-out; the town the once, with its line)
  namesInView(L, eyeY, glass) {
    const P = this.player;
    L.said -= 1 / 60;
    if (L.said > 0) return;
    const hits = this.nav.sightings(P.pos.x, P.pos.z, eyeY, P.yaw, glass ? this.hotbar.glass.half : 0.55, glass ? 1.7 : 1, L.named);
    for (const h of hits) {
      if (h.line) this.toast(h.line, h.s?.kind === 'town');
      if (h.s?.kind === 'town') { this.later(4, () => this.toast('Now you know where you are going.')); this.tell('you saw the depot\'s ' + (this.env.dayFactor > 0.3 ? 'smoke' : 'lamp') + ' from ' + (this.look?.tree ? 'the top of a ' + (CLIMB_NAME[this.look.tree.t] || 'pine') : 'high ground') + ', a long way off.', 'sight'); }
    }
    if (hits.length) { L.said = glass ? 0.7 : 1.8; this.moment('sight'); } // (one at a time: the eye settles on each)
  }
  // ===================================================================== interaction
  focusInteract() {
    const P = this.player, eye = this.camera.position, La = this.climbswim.ladder;
    if (La) { this.focus = this.waterFocus = null; this.ui.prompt(La.dir > 0 ? 'Climb back down · Space lets go' : 'Climb back up · Space lets go', 'E'); return; }
    // (going down the hill there is only one thing to do with your hands)
    if (P.slide && !P.slide.carry) { this.focus = null; this.waterFocus = null; this.ui.prompt(P.trunkNear(5) ? 'Hold, to catch a tree' : ''); return; }
    const f = _v.set(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch));
    let best = null, bs = -1e9;
    this.interactables.query(P.pos.x, P.pos.z, 4.5, (o) => {
      if ((o.kind === 'resin' || o.kind === 'bark' || o.kind === 'deadwood') && this.harvested.has(o.id)) return;
      const up = o.kind === 'pickup' ? this.snowground.lying(o.x, o.z) : o.kind === 'door' ? P.snowUp || 0 : 0; // (it lies on the snow; and a door is no harder to find for standing on a drift before it)
      const s = aim(this, o, up ? (this._eyeS ||= new THREE.Vector3()).set(eye.x, eye.y - up, eye.z) : eye, f, o.kind === 'loot' && this.looted.has(o.id)); // (game/aim.js: a thing with a size is looked at, not a point in it)
      if (s > bs && this.labelFor(o) !== '') { bs = s; best = o; } // (a thing with nothing to offer just now doesn't stand in the way of what has)
    });
    if (!best) best = this.eco.hangSpot() || this.work.tapSpot();   // (a tree to hang the bear bag from, if you carry one)
    if (!best) best = this.salvageSpot();
    this.focus = best;
    this.waterFocus = null;
    if (!best && !P.swimming) {
      const ax = P.pos.x - Math.sin(P.yaw) * 1.8, az = P.pos.z - Math.cos(P.yaw) * 1.8;
      const cw = this.inUnder?.cave.water(ax, az), w = this.inUnder ? cw : waterAt(ax, az);
      if (cw && P.pitch < 0.1) { this.waterFocus = 'water'; this.waterIce = 0; this.waterSrc = cw.mine ? { kind: 'mine', risk: 0.5, stain: 1, text: 'Mine water, orange and sour as pennies.' } : cw.flood ? { kind: 'flood', risk: 0.2, text: 'Brown floodwater, down through the sinkholes from everything above.' } : { kind: 'spring', risk: 0, text: 'Water straight out of the rock: so cold it aches, and clean.' }; }
      else if (w && w.level > height(ax, az) && P.pitch < 0.1) { this.waterFocus = 'water'; this.waterSrc = waterSource(ax, az, w); this.waterIce = this.iceTop(ax, az) === null ? 0 : w.ice; }
      else if (P.crouch && !this.inUnder && this.env.snowAt(P.pos.x, P.pos.z) > 0.25 && P.pitch < -0.4) this.waterFocus = 'snow'; // only when you crouch for it
    }
    { const h = this.hotbar.angle.hint(); if (h) { this.ui.prompt(h, 'CLICK'); return; } }
    const hint = !this.waterFocus && !this.look && !this.fly && (!best || best.kind === 'resin' || best.kind === 'bark') ? this.tools.hint() : '';
    const climb = !best && !this.waterFocus && !this.look && !P.swimming && !this.riding ? this.nav.climbableTree(P.pos) : null;
    if (climb) this.learn('climb', { x: climb.x, y: P.pos.y + 6, z: climb.z, size: 5 });
    if (hint) { this.ui.prompt(hint + (climb ? ' · Q to climb it' : ''), 'CLICK'); return; }
    if (!best && !this.waterFocus && P.onGround && P.gapHere()?.climb) { this.ui.prompt('Climb through', 'SPACE'); return; }
    if (climb) { this.ui.prompt(`Climb the ${CLIMB_NAME[climb.t] || 'pine'} and look out`, 'Q'); return; }
    if (this.look) { this.ui.prompt(this.look.tree ? 'Climb down' : 'Done looking', 'Q'); return; }
    this.ui.prompt(this.riding ? this.riding.prompt() : best ? this.labelFor(best) : this.waterFocus === 'water' ? (this.waterIce > 4 ? 'Break the ice and drink' : 'Drink from the ' + ({ creek: 'creek', quarry: 'quarry', pond: 'pond', beaver: 'beaver pond', lake: 'lake', millpond: 'millpond', spring: 'spring run', river: 'river', brook: 'brook', flood: 'flood water', mine: 'mine water' }[this.waterSrc?.kind] || 'water')) : this.waterFocus === 'snow' ? 'Eat a handful of snow' : '');
  }

  labelFor(o) {
    if (o.on && !o.on()) return ''; // (what it was part of has come down, or it is out of reach from here)
    const wl = this.work.label(o) ?? this.folk.label(o) ?? this.boat.label(o) ?? this.cable.label(o); if (wl != null) return wl;
    switch (o.kind) {
      case 'pickup': return this.forage.label(o) || 'Pick up ' + { sticks: 'sticks', stone: 'a stone (' + WG.rockName(o.x, o.z) + ')', mushroom: 'mushrooms', berry: 'berries', sang: 'herbs' }[o.item];
      case 'resin': return 'Cut boughs and scrape pitch';
      case 'bark': return 'Peel birch bark (tinder)';
      case 'deadwood': return 'Break off dry wood';
      case 'loot': return this.looted.has(o.id) ? '(searched)' : o.label;
      case 'door': return o.door.buried ? (this.env.indoor ? 'Dig your way out' : 'Dig the door out of the snow') : o.door.open ? 'Close the door' : 'Open the door';
      case 'fire': return o.fire.burn > 0 && o.fire.inside && !o.fire.hearth ? (o.fire.inside.R.f.floorY != null ? 'Kick the fire apart (it is on bare boards)' : 'Kick the fire apart (it is smoking up the house)') : o.fire.burn > 0 ? 'Feed the fire (2 sticks)' : 'Rekindle (2 sticks, tinder, a light)';
      case 'hearth': return o.fire && o.fire.burn > 0 ? '' : this.inv.count('sticks') >= 3 ? 'Lay a fire on the hearth' : o.pried ? 'The hearth (you need sticks)' : 'Pry loose boards for the hearth';
      case 'snare': return o.snare.caught ? 'Take the rabbit from the snare' : 'Check the snare';
      default: return o.label || '';
    }
  }

  interact(o) {
    if (this.snakes.hand()) return; // (a hand put down beside a snake)
    if (this.folk.interact(o) || this.work.interact(o) || this.boat.interact(o) || this.cable.interact(o) || this.footfall.interact(o)) return;
    if (o.kind === 'carcass' || o.kind === 'bearbag' || o.kind === 'hangbag') return this.eco.interact(o);
    const P = this.player;
    switch (o.kind) {
      case 'pickup': {
        if (this.forage.take(o)) break;
        const give = { sticks: ['sticks', 2], stone: ['stone', 1], mushroom: ['mushroom', 2], berry: ['berries', 3], sang: ['salve', 1] }[o.item];
        // chert: the nodules weather out of the limestone, and wash down every creek out of limestone country
        if (o.item === 'stone') { const lime = WG.rockAt(o.x, o.z, height(o.x, o.z)) === WG.ROCK.LIMESTONE, wet = !!waterAt(o.x, o.z) || nearestWaterDist(o.x, o.z) < 4; const h = Math.abs(Math.sin(o.x * 12.9898 + o.z * 78.233) * 43758.5453) % 1; if (h < (lime ? 0.3 : wet ? 0.08 : 0.02)) { this.inv.add('chert', 1); this.picked.add(o.id); this.chunks.hidePickup(o); this.audio.pickup(); this.toast('+1 Chert. Glassy and sharp where it broke: flint.'); this.learn('chert'); break; } }
        if (o.item === 'berry' && (this.season === 'winter' || this.season === 'spring')) { give[0] = 'nuts'; give[1] = 1; }
        this.inv.add(give[0], give[1]);
        this.picked.add(o.id);
        this.chunks.hidePickup(o);
        this.audio.pickup();
        this.toast(`+${give[1]} ${ITEMS[give[0]].name}`);
        break;
      }
      case 'resin': this.harvested.add(o.id); this.inv.add('resin', 1); this.inv.add('boughs', 2); this.audio.pickup(); this.toast('+1 Pine Pitch, +2 Boughs'); break;
      case 'bark': this.harvested.add(o.id); this.inv.add('tinder', 2); this.audio.pickup(); this.toast('+2 Tinder'); break;
      case 'deadwood': this.harvested.add(o.id); this.inv.add('sticks', 3); this.audio.pickup(); this.toast('+3 Sticks'); break;
      case 'loot':
        if (this.looted.has(o.id)) { this.toast('Nothing left but mouse droppings.'); break; }
        this.looted.add(o.id); if (o.stash) { o.stash.open(); this.audio.creak?.(); } // (and it is left standing open)
        if (!o.loot || !Object.keys(o.loot).length) { this.toast('Empty. Someone got here first.'); break; }
        for (const [k, n] of Object.entries(o.loot)) this.inv.add(k, n);
        this.audio.pickup();
        this.toast('Found: ' + Object.entries(o.loot).map(([k, n]) => `${n} ${ITEMS[k].name}`).join(', '));
        break;
      case 'sleep': this.unlock(); this.sleepShelter = o.shelter || 1; this.ui.openSleep((h) => this.sleep(h)); break;
      case 'climb': this.climbswim.startLadder(o.ladder, o.up); break; // (game/climbswim.js)
      case 'survey': this.lookOut(o.label && o.label.includes('ladder') ? true : P.pos.y > height(P.pos.x, P.pos.z) + 5); break;
      case 'door': {
        const D = o.door; if (D.buried) { this.drifts.dig(D); break; }
        D.open = !D.open;
        if (D.open) this.colliders.remove(D.collider); else this.colliders.insert(D.collider);
        this.audio.creak?.();
        break;
      }
      case 'spring': {
        const st = P.stats;
        st.thirst = Math.min(100, st.thirst + 40);
        this.audio.drink();
        let msg = 'Spring water, so cold it aches your teeth. Clean — it comes straight out of the mountain.';
        if (this.inv.has('tincan')) { this.inv.add('water', 1); msg += ' You fill your can.'; }
        this.toast(msg);
        break;
      }
      case 'trappermap': {
        if (this.harvested.has(o.id)) { this.toast('You already know what it shows.'); break; }
        this.harvested.add(o.id);
        this.nav.reveal(o.x, o.z, 750);
        for (const s of W.sites) if (Math.hypot(s.x - o.x, s.z - o.z) < 750) this.discovered.add(s.id);
        this.toast('A trapper\'s pencil map of these hollows: the creeks, a trail, an X by a spring. You fix it in your head.');
        break;
      }
      case 'flag': this.train.putOut(); break;
      case 'board': this.train.board(); break;
      case 'salvage': {
        // a board off the old place for the fire: dry if a roof kept it; and what it held may come with it
        const { S, m } = o, n = Math.max(1, Math.min(5, Math.round(m.mass / 6))), dry = m.layer !== 'outer' && m.kind !== 'roofing';
        if (m.carries) { this.audio.creak?.(); this.toast('It gives with a groan: it was holding something up.'); }
        S.remove(m, 'salvage'); S.settle('salvage');
        if (dry) this.work.dryWood(n);
        this.inv.add('sticks', n); this.audio.chop?.();
        this.toast(`You work the ${m.kind === 'floor' ? 'floorboard' : m.kind === 'roofing' ? 'shakes' : 'board'} loose and break it up${dry ? ', dry as tinder' : ''}. (+${n} sticks)`);
        break;
      }
      case 'fire': {
        const f = o.fire;
        if (f.burn > 0 && f.inside && !f.hearth) { // (no flue: scatter it and stamp it out)
          f.burn = 0; this.audio.crash?.(); this.toast(f.burnsHouse ? 'You kick the fire apart, but the boards under it are already burning.' : 'You kick the brands apart and stamp them out. ' + (f.inside.R.f.floorY != null ? 'The smoke drifts off through the open sides.' : 'The smoke hangs under the ceiling.')); break;
        }
        if (this.inv.count('sticks') < 2) { this.toast('You need 2 sticks.'); break; }
        if (f.burn <= 0) {
          if (!this.inv.has('tinder')) { this.toast('You need tinder to rekindle it.'); break; }
          const how = this.ignition();
          if (!how) { this.toast('You need a match, a lit torch, or chert, steel and char cloth.'); break; }
          const cover = f.hearth || this.shelterAt(f.x, f.z) || this.env.indoor, wetness = cover ? 0 : this.env.weather.rain * (this.env.precipSnow ? 0.6 : 1) + this.env.weather.wind * 0.25;
          this.inv.remove('tinder');
          if (!this.strike(how, wetness, this.work.wetLight(wetness))) break;
        }
        this.inv.remove('sticks', 2);
        f.burn = Math.min(1200, f.burn + 160);
        this.work.fed(f);
        this.audio.ignite();
        this.toast('The fire takes the wood.');
        break;
      }
      // The hearth of an old cabin: wood off the place itself if you have none (loose boards, dry under the roof,
      // once), a light, and the fire draws up the chimney whatever the weather; you dry out in front of it, and
      // its smoke stands up out of the chimney for anyone to see
      case 'hearth': {
        if (o.fire && o.fire.burn > 0) break;
        if (this.inv.count('sticks') < 3) {
          if (o.pried) { this.toast('You have had all the loose boards there are. You need sticks.'); break; }
          o.pried = true; this.work.dryWood(6); this.inv.add('sticks', 6); this.audio.chop?.();
          this.toast('You pry the loose floorboards up and break them over your knee. Dry as tinder, under the roof all these years. (+6 sticks)'); break;
        }
        if (!this.inv.has('tinder')) { this.toast('You need tinder to start it.'); break; }
        const how = this.ignition();
        if (!how) { this.toast('You have nothing to light it with.' + (this.inv.has('cordage') ? ' A bow drill would do it, with dry wood.' : '')); break; }
        this.inv.remove('tinder');
        if (!this.strike(how, 0, this.work.wetLight(0))) break;
        this.inv.remove('sticks', 3);
        const f = o.fire && this.fires.includes(o.fire) ? o.fire : makeCampfire(this, o.pos.x, o.pos.y, o.pos.z);
        if (!this.fires.includes(f)) this.fires.push(f);
        f.hearth = true; f.burn = 300; f.smoky = 0; o.fire = f;
        this.work.lit(f); this.audio.ignite(); this.learn('hearth', o.pos);
        this.toast('The old chimney draws. Firelight on the log walls, and the room is warm in a quarter of an hour.');
        this.tell('you lit the hearth in an old cabin and dried out in front of it.', 'hearth');
        break;
      }
      case 'snare': {
        const s = o.snare;
        if (s.caught) { this.inv.add('meat', 1); s.caught = false; s.setAt = this.absTime(); s.mesh.material.color.setHex(0x8a7a60); this.toast('+1 Raw Meat. You reset the snare.'); this.audio.pickup(); }
        else this.toast('Nothing yet.');
        break;
      }
      default: this.forage.interact(o);
    }
  }

  fadeTo(fn, dur = 0.6) { this.fadeDir = 1; this.fadeDur = dur; this.fadeFn = fn; }
  absTime() { return this.env.day + this.env.time; }
  // What the weather does to a fire in the open (awake or asleep): rising water puts it out at once; rain
  // beats it down, the harder the faster, less under trees and not at all under a roof, a lean-to or
  // a rock house. A fire kept up through a wet night is one somebody fed, or built where it was dry.
  weatherFire(f, dt) {
    if (f.burn <= 0 || f === this.titleFire) return;
    const P = this.player.pos, near = Math.hypot(f.x - P.x, f.z - P.z) < 40, w = this.waterHere(f.x, f.z, f.y);
    if (w && w.level > f.y + 0.1) { f.burn = 0; if (near && !f.folk) this.toast('Floodwater swamps your fire.'); return; }
    const rain = near ? this.env.weather.rain : this.env.rainAt(f.x, f.z);
    if (rain < 0.2 || f.folk) return; // (other people know where to build one)
    if (this.work.covered(f.x, f.z, f.y) || this.caveAt(f.x, f.z, f.y)) return;
    f.burn -= dt * rain * (this.env.precipSnow ? 0.5 : 1.8) * (1 - (this.canopyAt?.(f.x, f.z) ?? 0.5) * 0.5);
    if (f.burn <= 0) { f.burn = 0; if (near) { this.toast(this.sleeping ? 'The rain has beaten your fire out while you slept.' : 'The rain has beaten your fire out.'); this.learn('rainfire'); } }
  }
  // a fire of yours in the open, in a dry wind, throws sparks into the leaves (awake or asleep)
  sparks(f, dt) {
    if (f.burn <= 0 || f === this.titleFire || f.folk || f.hearth || Math.random() >= dt * 0.0015 * this.env.drynessAt(f.x, f.z) * this.env.weather.wind) return;
    if (f.inside || this.roofedAt(f.x, f.z, f.y) || this.caveAt(f.x, f.z, f.y)) return; // (under a roof or rock they go nowhere)
    if (this.fire.ignite(f.x + (Math.random() - 0.5) * 12, f.z + (Math.random() - 0.5) * 12)) this.toast('Sparks from your fire catch in the dry leaves!');
  }
  // a snare standing in the world (new, or out of a save: s carries what is known of it)
  setSnare(s) {
    const g = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.01, 4, 10), new THREE.MeshLambertMaterial({ color: s.robbed ? 0x5a4a3a : s.caught ? 0xb08a60 : 0x8a7a60 }));
    const y = s.y ?? height(s.x, s.z); g.position.set(s.x, y + 0.15, s.z); this.scene.add(g); // (s.y: set on a floor)
    s.mesh = g; s.habitat = 1 - forestDensity(s.x, s.z) * 0.4;
    this.snares.push(s);
    const io = { x: s.x, y: g.position.y, z: s.z, r: 1, kind: 'snare', snare: s }; this.interactables.insert(io);
    if (s.y != null) this.perch(s, () => !this.snares.includes(s), (y2) => { g.position.y = io.y = y2 + 0.15; });
    return s;
  }

  drinkOrSnow() {
    const st = this.player.stats;
    if (this.waterFocus === 'water') {
      this.firefight.dip();
      st.thirst = Math.min(100, st.thirst + 30);
      st.warmth = Math.max(0, st.warmth - (this.env.valleyTemp < 5 ? 4 : 1));
      this.audio.drink();
      const src = this.waterSrc || { risk: 0.12, text: 'Cold creek water.' };
      if (Math.random() < src.risk) { this.sick = 140 + src.risk * 120; this.toast(src.text + ' Later, your gut turns.'); if (['beaver', 'river', 'flood', 'millpond', 'pond'].includes(src.kind)) this.learn(src.kind === 'millpond' || src.kind === 'pond' ? 'beaver' : src.kind); }
      else { this.toast(src.text); if (src.kind === 'spring' || src.kind === 'brook') this.learn(src.kind); }
    } else if (this.waterFocus === 'snow') {
      st.thirst = Math.min(100, st.thirst + 10); st.warmth = Math.max(0, st.warmth - 5);
      this.toast('It numbs your mouth and costs you warmth.');
    }
  }

  // ===================================================================== crafting & items
  canCraft(r) {
    for (const [k, n] of Object.entries(r.needs)) if (this.inv.count(k) < n) return false;
    if (r.fire && !this.nearFire(4)) return false;
    if (r.water && !this.forage.atRunningWater()) return false;
    return true;
  }
  scentNow() { this.eco.smell(0); return this.eco.scent; }
  craft(id) {
    const r = RECIPES.find((x) => x.id === id);
    if (!r || !this.canCraft(r)) return;
    const P = this.player, st = P.stats;
    if (this.climbswim.ladder) { this.toast('Both hands are on the ladder.'); return; }
    if (id === 'snowhole') { const no = this.snowground.why() || (st.energy < 6 ? 'You have not the strength left to dig.' : null); if (no) { this.toast(no); return; } }
    if (id === 'stuff' && (this.env.snowDepth(P.pos.x, P.pos.z) > 0.5 || this.canopyAt(P.pos.x, P.pos.z) < 0.2 || this.surfaceInfo(P.pos.x, P.pos.z, P.pos.y).onFloor)) { this.toast(this.env.snowDepth(P.pos.x, P.pos.z) > 0.5 ? 'The leaves are under too much snow. It is deep enough to think of digging in, though.' : 'It wants leaves: the floor of the woods, under the trees.'); return; }
    if (id === 'stuff' && P.stuffed > 0.8) { this.toast('You are stuffed like a tick already.'); return; }
    if (id === 'leanto' && this.surfaceInfo(P.pos.x, P.pos.z, P.pos.y).onFloor) { this.toast('A lean-to wants open ground: poles to set, and leaves to bank against it. Not on a floor.'); return; }
    // (a knot, in fingers that can't feel the cord; at a fire they come round as you work)
    if (r.needs.cordage && id !== 'campfire' && id !== 'bowdrill' && !this.nearFire(4) && fumble(P.numb) > 0) { this.env.time += Math.round(5 + fumble(P.numb) * 35) / 1440; this.toast('Your fingers can\'t feel the cord. You tie it with your teeth as much as your hands, and it takes an age.'); } // (slow, not luck)
    if (id === 'campfire' || id === 'bowdrill') {
      // a step ahead of you; on a floor, on that floor, inside the room (or the tower's cab) you stand in, never through its wall
      const room = this.inside(this.indoors, P.pos.x, P.pos.z, P.pos.y);
      let at = this.setDown(1.8, 0.35);
      if (!at.floor && !this.inUnder) for (const d of [1.8, 1.4, 1.0, 0.7, 0.45]) { at = this.setDown(d); if (!this.inside(this.indoors, at.x, at.z, at.y)) break; } // (nor in at a house from outside it)
      const fx = at.x, fz = at.z, fy = at.y; // (the floor it is built on, not the ground under the house)
      if (this.inUnder && !(this.caveAt(fx, fz, P.pos.y)?.wall > 0.4)) { this.toast('Not against the rock. Turn into the open.'); return; }
      const w = this.waterHere(fx, fz, P.pos.y);
      if (w && w.level > (this.inUnder ? fy : height(fx, fz)) - 0.1) { this.toast('Not in the water.'); return; }
      const how = id === 'bowdrill' ? 'drill' : this.ignition();
      if (!how) { this.toast('You have nothing to light it with.' + (this.inv.has('cordage') && this.inv.count('sticks') >= 6 ? ' You could try a bow drill (B), if the wood is dry.' : this.inv.has('chert') && !this.inv.has('charcloth') ? ' The chert wants char cloth to catch its spark: a rag baked in a can at a fire.' : '')); return; }
      const shelter = this.shelterAt(P.pos.x, P.pos.z) || this.env.indoor;
      const wetness = shelter ? 0 : this.env.weather.rain * (this.env.precipSnow ? 0.6 : 1) + this.env.weather.wind * 0.25;
      const wetWood = this.work.wetLight(wetness); // (wet sticks; fatwood answers it)
      if (!this.strike(how, wetness, wetWood)) { if (how !== 'drill') this.inv.remove('tinder'); return; } // (a drill that made no coal leaves you the wood)
      // (a cold ring of your own where you would have built it is built in again, not built beside)
      const old = this.fires.find((q) => !q.folk && q !== this.titleFire && q.burn <= 0 && Math.hypot(q.x - fx, q.z - fz) < 2.5 && Math.abs(q.y - fy) < 1.5);
      const f = old || makeCampfire(this, fx, fy, fz);
      if (old) { old.burn = 210; old.smoky = 0; old.inside = undefined; } else { this.fires.push(f); if (at.floor) this.perchFire(f); }
      if (room && !f.hearth) this.later(2.5, () => { if (f.burn > 0 && f.inside) this.toast(room.floorY != null ? 'The smoke goes out at the open sides. But it is bare boards under the coals: they will not stand it for long.' : 'There is no chimney over it. The smoke climbs to the ceiling and spreads.'); });
      this.work.lit(f);
      this.toast('You coax a fire out of the tinder. The dark backs off a step.');
      this.tell(how === 'drill' ? 'you made fire with a bow drill.' : how === 'flint' ? 'you struck a fire from chert and steel.' : this.env.weather.rain > 0.3 ? 'you got a fire going in the rain.' : 'you made a fire.', 'fire');
      this.audio.ignite();
    }
    if (id === 'charcloth') { this.inv.add('charcloth', 3); this.toast('Out of the can, black and brittle: three pieces of char cloth. A spark will catch on it.'); this.learn('charcloth'); }
    if (id === 'snowhole') { this.snowground.dig(P.pos.x - Math.sin(P.yaw) * 2, P.pos.z - Math.cos(P.yaw) * 2, P.yaw); this.env.time += 25 / 1440; st.energy = Math.max(0, st.energy - 8); this.exert(8); this.tell('you dug yourself a hole in the snow to lie up in.', 'shelter'); this.learn('snowhole'); }
    if (id === 'stuff') { P.stuffed = 1; this.env.time += 10 / 1440; this.exert(3); this.toast('Dry leaves, down your sleeves and up your back, all you can hold. You crackle, and you itch, and the wind stops at them.'); }
    if (id === 'leanto') this.buildLeanTo(P.pos.x - Math.sin(P.yaw) * 2, P.pos.z - Math.cos(P.yaw) * 2, P.yaw);
    for (const [k, n] of Object.entries(r.needs)) if (!(r.keep || []).includes(k)) this.inv.remove(k, n);
    this.audio.craft();
    switch (id) {
      case 'pitch': st.fuel = Math.min(100, st.fuel + 45); this.toast(P.torchLit ? 'The torch flares up.' : 'Torch pitched. Press F to light it.'); break;
      case 'torchwrap': st.fuel = Math.min(100, st.fuel + 25); this.toast('A rag-wrapped torch. It\'ll do.'); break;
      case 'snare': this.inv.add('snare'); this.toast('A snare. Set it from the satchel in brushy ground.'); break;
      case 'cordage': this.inv.add('cordage'); this.toast('You twist bark into a length of line.'); break;
      case 'bandage': this.inv.add('bandage'); break;
      case 'boil': this.inv.add('water', 2); this.toast('Two cans of boiled water.'); break;
      case 'cook': this.inv.add('cooked'); this.eco.cooked(1); this.toast('The smell alone is worth it.'); break;
      case 'cookfish': this.inv.add('cookedfish'); this.eco.cooked(0.9); this.toast('The skin crisps and splits over the coals.'); break;
      case 'bearbag': this.inv.add('bearbag'); this.toast('A sack and a line. Hang it from a tree (E), away from where you sleep.'); break;
      case 'roast': this.inv.add('roasted'); break;
      case 'coffee': st.warmth = Math.min(100, st.warmth + 15); st.energy = Math.min(100, st.energy + 25); st.thirst = Math.min(100, st.thirst + 10); this.toast('Black coffee, boiled in a can. You could walk all night.'); break;
      case 'lanternfill': st.oil = Math.min(100, st.oil + 60); this.toast('The lantern is filled. L to light it.'); break;
      default: this.work.crafted(id) || this.forage.crafted(id);
    }
  }

  // (or out of a save: quiet)
  buildLeanTo(x, z, yaw, quiet = false) {
    const y = groundAt(x, z);
    const mesh = makeLeanTo(this, x, z, yaw);
    (this.leantos ||= []).push([+x.toFixed(2), +z.toFixed(2), +yaw.toFixed(3)]);
    const L = { x, y, z, mesh, saved: this.leantos.at(-1), shelter: { x, z, r: 2.2, level: 1 }, io: { x, y: y + 0.6, z, r: 1.6, kind: 'sleep', shelter: 1, label: 'Rest under the lean-to' } };
    this.shelters.push(L.shelter); this.interactables.insert(L.io); (this.leanBuilt ||= []).push(L);
    if (!quiet) this.toast('A lean-to. Build a fire in front of it and it will hold the heat.');
  }

  // (gone: burnt)
  dropLeanTo(L) {
    const out = (A, o) => { const i = A.indexOf(o); if (i >= 0) A.splice(i, 1); };
    out(this.leanBuilt, L); out(this.leantos, L.saved); out(this.shelters, L.shelter); this.interactables.remove(L.io); this.scene.remove(L.mesh); L.mesh.geometry.dispose();
  }

  useItem(k) {
    const P = this.player, st = P.stats;
    if (!this.inv.has(k)) return;
    if (this.climbswim.ladder) { this.toast('Both hands are on the ladder.'); return; }
    const it = ITEMS[k];
    if (it.wear) { if (this.worn.has(k)) this.worn.delete(k); else this.worn.add(k); this.toast(this.worn.has(k) ? `You put on the ${it.name.toLowerCase()}.` : `You take off the ${it.name.toLowerCase()}.`); return; }
    const eat = (h, msg, extra) => { st.hunger = Math.min(100, st.hunger + h); this.audio.eat(); this.toast(msg); extra?.(); this.inv.remove(k); };
    if (this.forage.use(k) || this.work.use(k)) return;
    switch (k) {
      case 'berries': return eat(10, 'Tart and seedy.');
      case 'nuts': return eat(14, 'You crack them on a rock. Slow going, but good.');
      case 'mushroom': return eat(7, 'Raw and rubbery.', () => { if (Math.random() < 0.2) { this.sick = 120; this.toast('These were not the good kind.'); } });
      case 'roasted': return eat(22, 'Smoky and filling.');
      case 'fish': return eat(8, 'Raw trout. Not as bad as you feared — but not good.', () => { if (Math.random() < 0.3) this.sick = 120; });
      case 'cookedfish': return eat(20, 'Trout cooked on a stick: flaky, smoky, hot.');
      case 'meat': return eat(12, 'Raw. You may regret that.', () => { if (Math.random() < 0.5) this.sick = 160; this.eco.ate(k); });
      case 'cooked': return eat(45, 'Hot, greasy, life-giving.', () => { st.warmth = Math.min(100, st.warmth + 6); this.eco.ate(k); });
      case 'bearbag': return this.eco.useBag();
      case 'canned': return eat(38, 'Cold beans out of the can. A feast.');
      case 'jerky': return eat(20, 'Tough as boot leather.', () => { st.thirst = Math.max(0, st.thirst - 4); });
      case 'water': st.thirst = Math.min(100, st.thirst + 35); this.audio.drink(); this.inv.remove(k); this.toast('Clean water.'); return;
      case 'shine': st.warmth = Math.min(100, st.warmth + 25); st.health = Math.max(1, st.health - 3); this.drunk = 1; this.audio.drink(); this.inv.remove(k); this.toast('It burns all the way down. (The warmth is a lie your body tells you.)'); this.shineChill = 60; return;
      case 'bandage': if (P.sprain) { P.sprain = 0; this.toast('You bind the ankle tight.'); } else this.toast('You bind the wound.'); P.bleeding = 0; this.inv.remove(k); return;
      case 'salve': st.health = Math.min(100, st.health + 15); P.bleeding = Math.max(0, P.bleeding - 0.4); this.inv.remove(k); this.toast('Bitter-smelling, but it helps.'); return;
      case 'snare': {
        const at = this.surfaceInfo(P.pos.x, P.pos.z, P.pos.y);
        this.setSnare({ x: P.pos.x, z: P.pos.z, ...(at.onFloor && !at.cave ? { y: at.ground } : {}), setAt: this.absTime(), caught: false });
        this.inv.remove(k);
        this.toast('Snare set. Come back in a few hours.');
        return;
      }
    }
  }
  // a pool gives up a fish or two, then it's fished out for a day or so
  fishedOut(x, z) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40), v = (this.fished ||= new Map()).get(k); return v ? Math.max(0, Math.min(0.85, v.n * 0.35 - (this.absTime() - v.t) * 0.8)) : 0; }
  markFished(x, z) { const k = Math.floor(x / 40) + ',' + Math.floor(z / 40), m = (this.fished ||= new Map()), v = m.get(k); m.set(k, { n: (v ? v.n : 0) + 1, t: this.absTime() }); }
  // does the ground here take a print? snow lying on open ground, or the mud and sand by the water
  printable(x, z, y) {
    if (this.inCave) return false;
    if (this.env.snowAt(x, z) > 0.25) return true;
    const info = this._pi || (this._pi = {});
    sample(x, z, info);
    return info.bar > 0.25 || (info.wet > 0.35 && info.riverD > -0.2 && info.riverD < 3);
  }
  // write down a lesson the first time the country teaches it
  // (at: what taught it, where it is: { x, y, z } or anything with a pos. The view turns to it a moment, if it
  // can be seen from here and nothing is happening to you, so you see what the note is about)
  learn(id, at) {
    if (!NOTES[id] || (this.notes ||= new Set()).has(id)) return;
    this.notes.add(id); this.ui?.book.learned(id); this.moment?.('note');
    if (TELL[id]) this.tell(TELL[id], 'note');
    store.set(NOTES_KEY, JSON.stringify([...this.notes]));
    const looked = at && this.glanceAt(at);
    this.later(looked ? 0.7 : 2.5, () => this.toast(`Field notes: ${NOTES[id].match(/^.*?[.!?](?=\s|$)/)?.[0] || NOTES[id]} (J)`));
  }
  // The glance: the view eases round to a thing (0.6 s), holds on it (1.6 s), and eases back. Not when you are
  // running, swimming, sliding, hurt a moment ago or in white water, not if a ridge stands between, not for a
  // thing at your feet; any move of the mouse takes it back at once. Settings: "Turn to what you learn from".
  glanceAt(at) {
    const P = this.player, p = at.pos || at;
    if (this.settings.glance === false || this.state !== 'playing' || this.glance || this.ui.mode) return false;
    if (P.swimming || P.slide || P.hurtT > 0.2 || Math.hypot(P.vel.x, P.vel.z) > 4.5 || this.boat?.roughNow || this.fly || this.climbswim.busy) return false;
    const x = p.x, z = p.z, y = p.y ?? (groundAt(x, z) + 0.6);
    const ex = this.camera.position.x, ey = this.camera.position.y, ez = this.camera.position.z, d = Math.hypot(x - ex, z - ez);
    if (d < 1.4 || d > 2500) return false;
    // a ridge in the way (the ground only: through trees you still turn toward the sound of it)
    const n = Math.floor(d / 8);
    for (let s = 1; s < n; s++) { const f = s / n; if (W.H[WG.cellIndex(ex + (x - ex) * f, ez + (z - ez) * f)] > ey + (y - ey) * f + 2) return false; }
    const yaw1 = Math.atan2(-(x - ex), -(z - ez)), pitch1 = Math.atan2(y - ey, d);
    let dy = yaw1 - P.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.glance = { t: 0, yaw0: P.yaw, pitch0: P.pitch, dy, pitch1: Math.max(-1.2, Math.min(1.2, pitch1)), glass: d > 160 && this.hotbar.held === 'glasses', x, y, z, size: at.size ?? (d > 200 ? 30 : 1.4) };
    return true;
  }
  updateGlance(dt) {
    const Gl = this.glance, P = this.player; if (!Gl) return;
    Gl.t += dt;
    const ease = (u) => u * u * (3 - 2 * u), T1 = 0.6, T2 = 2.2, T3 = 2.7;
    const k = Gl.t < T1 ? ease(Gl.t / T1) : Gl.t < T2 ? 1 : Gl.t < T3 ? 1 - ease((Gl.t - T1 - (T2 - T1)) / (T3 - T2)) : 0;
    P.yaw = Gl.yaw0 + Gl.dy * k; P.pitch = Gl.pitch0 + (Gl.pitch1 - Gl.pitch0) * k;
    if (Gl.glass) this.hotbar.raised = Gl.t > T1 * 0.5 && Gl.t < T2;
    // the ring of ink round it, while the view holds on it
    const ring = document.getElementById('glanceRing');
    if (ring) {
      const d = Math.max(1, this.camera.position.distanceTo(_v.set(Gl.x, Gl.y, Gl.z)));
      _v.project(this.camera); const sx = _v.x, sy = _v.y, on = Gl.t > T1 * 0.8 && Gl.t < T2 && _v.z < 1;
      const px = Math.max(38, Math.min(220, Gl.size / d * innerHeight / (2 * Math.tan(this.camera.fov * Math.PI / 360))));
      ring.style.width = ring.style.height = px + 'px';
      ring.style.transform = `translate(${((sx + 1) / 2) * innerWidth - px / 2}px, ${((1 - sy) / 2) * innerHeight - px / 2}px)`;
      ring.style.opacity = on ? 0.9 : 0;
    }
    if (Gl.t >= T3) this.glance = null;
  }
  quickEat() { for (const k of ['cooked', 'cookedfish', 'canned', 'ashcake', 'friedmorel', 'roasted', 'smokedfish', 'jerky', 'crawboil', 'bakedroot', 'pawpaw', 'nuts', 'apple', 'blackberries', 'berries', 'cattail', 'ramps', 'teaberry', 'mushroom']) if (this.inv.has(k)) return this.useItem(k); this.toast('Nothing to eat.'); }
  quickDrink() { if (this.inv.has('water')) return this.useItem('water'); this.toast('No clean water. Drink from a creek (E), or boil some.'); }

  // How you would light a fire with what you have: a lit torch, a match, or chert struck on steel into char cloth
  ignition() {
    const P = this.player;
    if (P.torchLit || P.lanternLit) return 'torch'; // (or a twist of leaves lit at the lantern)
    if (this.inv.has('matches')) return 'match';
    if (this.inv.has('chert') && this.inv.has('charcloth') && (this.inv.has('firesteel') || this.inv.has('hatchet'))) return 'flint';
    return null;
  }
  // your hands, a step on: colder or warmer, and what you notice of it
  feelHands(dt, s) {
    const P = this.player, was = P.numb || 0, n = P.numb = stepNumb(was, handsWant(s), s, dt);
    if (this.sleeping) return;
    if (was < CLUMSY && n >= CLUMSY) { this.toast('Your fingers are going stiff with the cold. Warm them before you need them.'); this.learn('numb'); }
    else if (was < DEAD && n >= DEAD) this.toast('You can\'t feel your hands.');
    else if (was >= CLUMSY && n < CLUMSY) this.toast('The feeling comes back into your fingers, and it hurts.');
  }
  // Getting cold, and nothing being done about it: what you have, and what could be made of it. Once as it begins to tell on
  // you, and again when it is serious; there is always something, and this says what.
  coldCounsel(dt, dw) {
    const P = this.player, st = P.stats, inv = this.inv; this.counselT = Math.max(0, (this.counselT || 0) - dt);
    if (st.warmth > 55) this.counselled = 0;
    const stage = st.warmth < 22 ? 2 : st.warmth < 42 ? 1 : 0;
    if (!stage || dw >= 0 || stage <= (this.counselled || 0) || this.counselT > 0 || this.nearFire(8) || P.swimming) return;
    this.counselled = stage; this.counselT = 45;
    this.toast((stage === 2 ? 'You are freezing. ' : 'The cold is getting into you. ') + this.counsel(), stage === 2);
  }
  counsel() {
    const P = this.player, inv = this.inv, E = this.env, n = (k) => inv.count(k), ring = n('stone') >= 3 && n('tinder') >= 1;
    if (this.ignition() && ring && n('sticks') >= 4) return 'You have all you need for a fire (B).';
    if (!this.snowground.why()) return 'The snow lies deep enough here to dig into, and there is no wind inside it (B).';
    if (!this.ignition() && ring && n('sticks') >= 6 && n('cordage')) return 'No match, but you have wood and cord: a bow drill, with something over your head (B).';
    if ((P.stuffed || 0) < 0.3 && E.snowDepth(P.pos.x, P.pos.z) < 0.5 && this.canopyAt(P.pos.x, P.pos.z) > 0.3) return 'Dry leaves stuffed down your clothes would hold some of it in (B).';
    const want = [], lack = (k, m, w) => { if (n(k) < m) want.push(w); }, match = this.ignition();
    lack('sticks', match ? 4 : 6, `${match ? 4 : 6} sticks`); lack('stone', 3, 'three stones'); lack('tinder', 1, 'birch bark'); if (!match) lack('cordage', 1, 'cord, twisted out of bark');
    return `${match ? 'A fire' : 'With no match, a bow drill'} still wants ${want.join(', ') || 'a dry place to kneel'}. Keep moving, and get out of the wind.`;
  }
  // a match, in fingers that may not hold it. True if it was dropped
  dropMatch() {
    if (Math.random() >= fumble(this.player.numb)) return false;
    this.toast('Your fingers won\'t close on the match. It drops, and is gone. Get some feeling into your hands first.'); return true;
  }
  // One try at it. A match flares and may die in the wet; a spark has to land on char cloth and be blown into
  // flame in the tinder, which the wet makes harder still, and the back of a hatchet throws a poorer spark
  // than a fire steel. True if it took.
  strike(how, wetness = 0, wetWood = 0) {
    if (how === 'torch') return true;
    if (how === 'drill') return this.bowDrill();
    if (how === 'match') {
      this.inv.remove('matches');
      if (this.dropMatch()) return false;
      if (Math.random() < (wetness + wetWood) * 0.6) { this.toast('The match flares and dies in the wet. (-1 match, -1 tinder)'); this.audio.hiss(); return false; }
      return true;
    }
    this.inv.remove('charcloth');
    const steel = this.inv.has('firesteel'), fail = 0.12 + (steel ? 0 : 0.18) + (wetness * 1.3 + Math.max(0, wetWood)) * 0.75 + fumble(this.player.numb) * 0.7;
    this.audio.chop?.(); this.later(0.25, () => this.audio.chop?.());
    if (Math.random() < fail) { this.toast(steel ? 'Sparks, and sparks, and the char cloth will not take in the damp. (-1 char cloth)' : 'The hatchet\'s back throws a poor spark. Nothing takes. (-1 char cloth)'); return false; }
    this.toast('A spark lands on the char cloth and spreads, a red ring. You fold it into the tinder and blow it into flame.'); this.learn('flint');
    return true;
  }
  // The bow drill: kneeling on a hearth board, sawing the bow until the dust smokes and a coal forms. Long, hard
  // work, and only dry wood (cut, broken off standing dead, or out of a dry pile) will give a coal at all.
  bowDrill() {
    const P = this.player, st = P.stats;
    const shelter = this.shelterAt(P.pos.x, P.pos.z) || this.env.indoor;
    const wetness = shelter ? 0 : this.env.weather.rain * (this.env.precipSnow ? 0.5 : 1) * (1 - this.canopyAt(P.pos.x, P.pos.z) * 0.6);
    const wood = (this.work.wet || 0) * (this.inv.has('hatchet') ? 0.5 : 1), // (split, it is drier inside)
      cold = this.env.tempAt(P.pos.y) < 0 ? 0.1 : 0;
    // (what can never work is said before it costs you anything)
    if (st.energy < 6) { this.toast('You have not the strength left for it. Eat something, or rest out of the wind.'); return false; }
    if (wood > 0.45) { this.toast(this.inv.has('hatchet') ? 'This wood is soaked to the heart; no splitting will help it. Dead limbs still on the tree are dry.' : 'The wood is too wet to make a coal. Dead limbs still on the tree are dry.'); return false; }
    if (wetness > 0.3) { this.toast(`It would be wet before it was warm. Get something over you first: a roof, thick hemlocks, a lean-to${this.snowground.why() ? '' : ', a hole in the snow'}.`); return false; }
    // No luck in it: each spell brings the board so much nearer a coal, and the next goes on from there, if you stay at it.
    // Dry wood in a sound pair of hands does it in one; cold, damp and tired, two or three.
    const H = this.hearthBoard && Math.hypot(this.hearthBoard.x - P.pos.x, this.hearthBoard.z - P.pos.z) < 8 && this.absTime() - this.hearthBoard.t < 0.08 ? this.hearthBoard : (this.hearthBoard = { at: 0 });
    H.x = P.pos.x; H.z = P.pos.z; H.t = this.absTime();
    H.at += Math.max(0.34, 1 - wood * 0.9 - wetness * 0.9 - cold - (st.energy < 30 ? 0.12 : 0) - fumble(P.numb) * 0.8);
    st.energy = Math.max(0, st.energy - 9); st.stamina = 0; this.env.time += 10 / 1440; this.exert(10); // (and sawing at it is warm work)
    if (H.at < 0.7) { this.toast(H.at < 0.5 ? 'Ten minutes sawing. The board is black and the notch is cut, and the dust is warm. At it again.' : 'Brown dust, then black, and a thread of smoke. So nearly: once more will do it.'); return false; }
    this.hearthBoard = null;
    if (this.inv.has('cordage') && Math.random() < 0.15) { this.inv.remove('cordage'); // (when it has done its work, never before)
      this.later(1.5, () => this.toast('The cord frays through on the last strokes.')); }
    this.toast('The dust smokes on its own. A coal. You tip it into the tinder and breathe on it until it flames.'); this.learn('bowdrill');
    return true;
  }
  toggleTorch() {
    const P = this.player;
    if (P.lanternLit && !P.torchLit && !P.swimming && this.hotbar.held === 'torch' && P.stats.fuel > 0) { P.useLantern = false; P.torchLit = true; this.toast('You light the torch at the lantern, and put the lantern out.'); this.audio.ignite(); return; }
    if (P.useLantern && this.inv.has('lantern')) { P.useLantern = false; this.toast('Lantern out.'); return; }
    if (P.torchLit) { P.torchLit = false; this.toast('You snuff the torch.'); this.audio.hiss(); return; }
    if (P.swimming) return;
    if (P.stats.fuel <= 0) { this.toast('No pitch on the torch. Pine pitch + a stick (B).'); return; }
    if (this.nearFire(3)) { P.torchLit = true; this.audio.ignite(); return; }
    const how = this.ignition();
    if (how === 'flint') { // (a spark into char cloth, blown up in a little tinder, and the torch put to it)
      if (!this.inv.has('tinder')) { this.toast('No matches. Chert and char cloth would do it, with a little tinder to blow into flame.'); return; }
      const wet = this.env.indoor ? 0 : this.env.weather.rain;
      if (this.strike('flint', wet, 0)) { P.torchLit = true; this.inv.remove('tinder'); this.audio.ignite(); } return;
    }
    if (!this.inv.has('matches')) { this.toast('No matches. Light it from a fire' + (this.inv.has('chert') ? ', or strike the chert into char cloth.' : '.')); return; }
    if (this.env.weather.rain > 0.6 && !this.env.indoor && Math.random() < 0.35) { this.inv.remove('matches'); this.toast('The match sputters out.'); return; }
    this.inv.remove('matches'); if (this.dropMatch()) return;
    P.torchLit = true; this.audio.ignite();
    this.toast(`You strike a match. (${this.inv.count('matches')} left)`);
  }
  toggleLantern() {
    const P = this.player;
    if (!this.inv.has('lantern')) { this.toast('You have no lantern.'); return; }
    if (P.stats.oil <= 0) { this.toast('The lantern is dry. It needs kerosene.'); return; }
    P.useLantern = !P.useLantern;
    if (P.useLantern) { P.torchLit = false; this.toast('You light the lantern.'); this.audio.ignite(); }
  }

  thrust() {
    const P = this.player;
    if (!P.thrust()) return;
    const origin = this.camera.position.clone();
    const dir = new THREE.Vector3(-Math.sin(P.yaw) * Math.cos(P.pitch), Math.sin(P.pitch), -Math.cos(P.yaw) * Math.cos(P.pitch));
    if (P.torchLit) { this.fauna.thrust(origin, dir); this.later(0.15, () => this.tools.touch()); } // (and it lights what it is put to: game/tools.js)
  }

  // ===================================================================== sleep
  sleepAdvice() {
    const t = this.inCave ? 12 : this.env.tempAt(this.player.pos.y);
    const fire = this.nearFire(5), sh = this.sleepShelter || 0;
    let s = `It is ${Math.round(t)}°C. `;
    if (t < 2 && !fire && sh < 2) s += 'Without a fire you might not wake up.';
    else if (fire) s += 'The fire will need feeding before long.';
    else s += 'You could rest a while.';
    if (this.worn.has('blanket')) s += ' The blanket helps.';
    return s;
  }
  sleep(hours) {
    const env = this.env;
    let secs = hours === 'dawn' ? (((env.sunrise + 0.01 - env.time) + 1) % 1) * DAY_SECONDS : hours / 24 * DAY_SECONDS;
    this.closeMenus();
    this.fadeTo(() => {
      const wasReady = this.audio.ready; this.audio.ready = false;
      this.sleeping = true;
      let woke = null;
      while (secs > 0) {
        const dt = Math.min(4, secs); secs -= dt;
        G.uTime.value += dt; this.time = G.uTime.value;
        env.update(dt, this.player);
        for (const f of this.fires) { updateFire(f, dt); this.weatherFire(f, dt); this.sparks(f, dt); }
        this.fire.update(dt); this.burns.update(dt); this.runoff.update(dt); this.loose.update(dt); this.creek.update(dt);
        this.forage.tick(dt); this.hatch.update(dt); this.work.update(dt); this.folk.update(dt);
        this.updateStats(dt);
        if (this.player.stats.warmth < 12) { woke = 'You wake shaking so hard your teeth rattle. You have to get warm.'; break; }
        if (this.player.dead) break;
        if (this.fire.nearest < 40) { woke = 'You wake choking on smoke — fire!'; break; }
        if ((woke = this.firefight.wake())) break; // (a fire further off, and the wind bringing it)
        if ((woke = this.houseFire.sleepTick(dt))) break; // (the boards under a fire, a room filling with smoke)
        if ((woke = this.eco.sleepTick(dt))) break;   // (what comes to your food while you sleep)
        if ((woke = this.slides.update(dt))) break;    // (the hill coming down near you)
        if ((woke = this.blowdown.update(dt) || this.icestorm.sleepTick() || this.twister.update(dt))) break;
        if ((woke = this.beavers.update(dt) || this.jams.update(dt))) break;
        if ((woke = this.freshet.sleepTick())) break; // (the river, come up to where you lie)
        this.hunters.update(dt);
        if ((woke = this.train.update(dt))) break;
      }
      this.sleeping = false;
      this.audio.ready = wasReady;
      this.chunks.refreshDetail();
      if (!this.player.dead) { this.toast(woke || 'You wake stiff, but rested.', !woke); this.save(true); }
    }, 0.8);
  }

  // ===================================================================== events: the backcountry deals the cards
  // Small things that happen where you stand: a dead tree in the wind under thick timber. Everything bigger (the
  // weather, fire, flood, slides, the animals) comes from the world itself, with its signs before it.
  rollEvent() {
    const env = this.env, P = this.player.pos;
    if (env.weather.wind > 0.5 && forestDensity(P.x, P.z) > 0.5 && Math.random() < 0.5) this.fireEvent('deadfall');
  }
  // ---- the director. It never makes anything happen that the world would not: it watches how long the walk
  // has gone without anything happening to you, and when it has gone quiet too long it brings forward what the
  // world has coming (the next front), sends the nearest real herd, flock or bear to good ground of its own that
  // lies across your way, or lets go a soaked hollow in sight. Never when you are hurt, cold or done in; and the
  // world's own signs always come first (the sky before a front, the scolding before a bear).
  moment(kind) { this.dir ||= { quiet: 0, t: 0, log: [] }; this.dir.quiet = 0; }
  // ---- the telling: what happened on the walk, in the order it did, a line each, where it happened
  tell(text, kind = 'note') {
    if (this.state !== 'playing' || this.fly) return;
    const P = this.player.pos, S = this.story ||= [];
    if (S.length && S[S.length - 1].text === text) return;
    S.push({ text, kind, day: this.env.day, hr: +(this.env.time * 24).toFixed(1), x: Math.round(P.x), z: Math.round(P.z) });
    if (S.length > 120) S.splice(1, 1); // (keep where you began)
  }
  // Over the big river: which bank of it you are on, a second at a time; when it changes, how you came over
  watchCrossing(dt) {
    if ((this.crossT = (this.crossT || 0) - dt) > 0) return; this.crossT = 1;
    const P = this.player.pos;
    if (!this.trunkRi) { let b = null; for (const g of W.segs) if (!b || (g.wa || 0) > (b.wa || 0)) b = g; this.trunkRi = b ? b.ri : -1; }
    let best = null, bd = 120;
    for (const g of W.segs) { if (g.ri !== this.trunkRi) continue; const d = Math.hypot((g.ax + g.bx) / 2 - P.x, (g.az + g.bz) / 2 - P.z); if (d < bd) { bd = d; best = g; } }
    if (!best) return;
    const side = Math.sign((best.bx - best.ax) * (P.z - best.az) - (best.bz - best.az) * (P.x - best.ax));
    if (this.bank && side && side !== this.bank) {
      const B = this.player;
      const how = this.boat?.aboard ? 'you poled the old johnboat over the big river.' : this.cable?.aboard ? 'you pulled yourself over the big river in a box on a cable.' : B.swimming ? 'you swam the big river.' : this.surfaceInfo(P.x, P.z, P.y).onFloor ? 'you crossed the big river on a bridge.' : 'you waded the big river at a ford.';
      if (!this.crossedOnce) { this.crossedOnce = true; this.tell(how, 'cross'); }
    }
    if (side) this.bank = side;
  }
  whenWords(e) {
    const h = e.hr, part = h < 5 ? 'in the night' : h < 9 ? 'at dawn' : h < 12 ? 'in the morning' : h < 17 ? 'in the afternoon' : h < 20.5 ? 'toward evening' : 'in the dark';
    return `Day ${e.day}, ${part}`;
  }
  // the walk told back: where you began, the half dozen things that mattered most, and how it ended
  telling(end) {
    const S = this.story || [], rank = { cross: 5, slide: 5, flood: 5, bear: 5, sight: 4, hurt: 4, hearth: 3, fire: 3, lookout: 2, note: 1 };
    const first = S[0], rest = S.slice(1);
    const keep = rest.map((e, i) => ({ e, i, r: (rank[e.kind] || 1) + i / 1000 })).sort((a, b) => b.r - a.r).slice(0, 6).sort((a, b) => a.i - b.i).map((q) => q.e);
    const lines = [first, ...keep].filter(Boolean).map((e) => `${this.whenWords(e)}: ${e.text}`);
    if (end) lines.push(end);
    return lines;
  }
  direct(dt) {
    const D = this.dir ||= { quiet: 0, t: 0, log: [] }, P = this.player, st = P.stats, env = this.env;
    D.quiet += dt;
    if ((D.t += dt) < 10) return; D.t = 0;
    this.watchFlood();
    if (this.fly || this.sleeping || this.inCave || this.look) return;
    if (D.quiet < (this.settings.pace ?? 300)) return;
    if (st.health < 45 || st.warmth < 35 || st.energy < 20 || P.sprain > 0 || P.venom > 0.05 || this.sick > 0) return; // (it holds off)
    const fwd = { x: -Math.sin(P.yaw), z: -Math.cos(P.yaw) }, ahead = (d) => ({ x: P.pos.x + fwd.x * d, z: P.pos.z + fwd.z * d });
    const hr = env.time * 24, dusk = (hr > 5 && hr < 9) || (hr > 17 && hr < 21), sy = env.syn;
    const options = [];
    if (sy && sy.phase === 'fair' && sy.dur - sy.t > 200 && env.weather.rain < 0.05) options.push(['front', 2]);
    if (this.slides.soil > 0.8) options.push(['slide', 3]);
    if (this.season !== 'winter') options.push(['bear', 0.7]);
    options.push(['deer', dusk ? 3 : 1], ['turkey', !dusk && hr > 8 && hr < 17 && this.season !== 'winter' ? 1.5 : 0]);
    let tot = 0; for (const [, w] of options) tot += w;
    let r = Math.random() * tot;
    for (const [k, w] of options) {
      if ((r -= w) > 0) continue;
      let did = false;
      if (k === 'front') { sy.dur = sy.t + 60; did = true; } // (the next one comes on sooner: the sky shows it a good while before)
      else if (k === 'slide') did = !!this.slides.goNear(P.pos.x, P.pos.z);
      else { const bed = k === 'bear' && this.creek.bedNear(P.pos.x, P.pos.z, 450, 6), p = bed ? { x: bed.bx, z: bed.bz } : ahead(k === 'bear' ? 260 : 180); // (a bear, while the trout are running, comes to them)
        did = !!this.eco.lure(k, p.x, p.z); }
      if (did) { D.quiet = 0; D.log.push({ k, day: env.day, hr: +hr.toFixed(1) }); if (D.log.length > 40) D.log.shift(); }
      break;
    }
  }
  // A flash flood is the runoff model's own: when the headwater reservoir climbs fast under a hard rain and you
  // are down by a small creek in a hollow, you hear it coming (not before it is so). In ten seconds of a hard front a
  // creek's flash comes up 0.025 to 0.05, in steady rain 0.015 at most
  watchFlood() {
    const F = W.flood, P = this.player.pos, D = this.dir;
    // (the creek nearest you: under a burn it answers sooner, and harder)
    const r = { ...WG.riverRaw(P.x, P.z) }, Q = r.d < 60 ? this.runoff.at(r.ri, r.i) : { fast: F.fast, b: 0, ash: 0 }, fast = Q.fast;
    const rise = D.lastRi === r.ri ? fast - (D.lastFast ?? fast) : 0; D.lastFast = fast; D.lastRi = r.ri;
    if (rise > 0.022 && fast > 0.33 && nearestWaterDist(P.x, P.z) < 30 && (!D.floodT || this.time - D.floodT > 300)) {
      D.floodT = this.time; this.audio.roar(); this.moment('flood'); if (r.d < 60) this.freshet.send(r.ri, r.i, clamp(0.3 + rise * 10, 0.5, 1)); // (and the crest of it, on its way down to you)
      const black = Q.b > 0.3 && Q.ash > 0.2;
      this.toast(black ? 'A roar comes down off the burn, and the creek is rising black with ash. Get up out of the bottom!' : 'A roar comes down the hollow, and the creek is rising brown. Get up out of the bottom!', true);
      this.tell(black ? 'the creek came down off the burn in a black flood.' : 'the creek came down the hollow in a brown flood.', 'flood');
      if (black) this.learn('burnflood');
    }
  }
  fireEvent(ev) {
    const env = this.env, P = this.player;
    switch (ev) {
      case 'coldfront':
        env.front -= 7 + Math.random() * 5;
        env.setWeatherTarget(env.valleyTemp < 4 ? 'blizzard' : 'rain'); env.nextWeather = 260;
        this.toast('The wind swings around to the north and the temperature falls like a stone.');
        break;
      case 'storm': env.setWeatherTarget('storm'); env.nextWeather = 200; this.toast('Thunder grumbles over the next ridge. A storm is coming up the valley.'); break;
      case 'drystorm': env.setWeatherTarget('drystorm'); env.nextWeather = 160; this.toast('Dry thunder. Lightning walks the ridges with no rain behind it.'); break;
      case 'deluge': env.setWeatherTarget('storm'); env.target.rain = 1; env.nextWeather = 400; this.toast('The sky opens. It is going to rain for a long time.'); break;
      case 'wildfire': {
        const wv = this.windVec, wl = Math.hypot(wv.x, wv.z) || 1;
        const d = 260 + Math.random() * 260;
        let lit = false;
        for (let i = 0; i < 8 && !lit; i++) lit = this.fire.ignite(P.pos.x - wv.x / wl * d + (Math.random() - 0.5) * 200, P.pos.z - wv.z / wl * d + (Math.random() - 0.5) * 200);
        if (lit) { this.fire.draw(); this.toast(`You smell smoke. Upwind, to the ${this.bearingWord(this.fire.nearestCell?.x ?? P.pos.x, this.fire.nearestCell?.z ?? P.pos.z)}, the sky has gone brown.`); }
        break;
      }
      case 'flashflood':
        { // (a pulse let go some 400 m up the creek you are by, and on its way down it: game/hydrology.js)
          const r = { ...WG.riverRaw(P.pos.x, P.pos.z) }; if (r.d > 200) break;
          const R = W.rivers[r.ri]; let i = r.i; for (let L = 0; i > 0 && L < 400; i--) L += Math.hypot(R[i].x - R[i - 1].x, R[i].z - R[i - 1].z);
          this.runoff.pour(r.ri, i, 900 * Math.max(1, R[r.i].w * R[r.i].w)); this.freshet.send(r.ri, r.i, 1);
        }
        this.audio.roar();
        this.toast('A roar comes down the hollow. FLASH FLOOD — get to high ground!', true);
        break;
      case 'bear': this.fauna.spawnBear(true); break;
      case 'deadfall': {
        const a = P.yaw + (Math.random() - 0.5) * 0.8, d = 2 + Math.random() * 3;
        const x = P.pos.x - Math.sin(a) * d, z = P.pos.z - Math.cos(a) * d;
        this.audio.creak();
        this.toast('Something CRACKS overhead —');
        this.later(1.7, () => { this.dropTree(x, z, a); if (Math.hypot(P.pos.x - x, P.pos.z - z) < 2.8) P.hurt(30, 'tree'); });
        break;
      }
      case 'fog': env.setWeatherTarget('fog'); env.nextWeather = 220; this.toast('Fog comes up out of the hollows until you can barely see the trees.'); break;
      default: break;
    }
  }
  dropTree(x, z, a) {
    const g = new THREE.Mesh(this.flora.near.snag, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    g.position.set(x, height(x, z), z); g.rotation.order = 'YXZ'; g.rotation.y = a;
    this.scene.add(g);
    this.falling = { g, t: 0 };
    this.audio.crash();
    this.shake = 0.4;
    this.colliders.insert({ x, z, r: 0.6, kind: 0 });
  }

  // ===================================================================== save / load
  hasSave() { return !!store.get(SAVE_KEY) || !!store.get(SUSPEND_KEY); }
  hasRest() { return !!store.get(SAVE_KEY); }
  // Saved at rest only (a sleep, a new walk, a dawn by your fire); quitting keeps a one-time place to come back to
  save(quiet = false, key = SAVE_KEY) {
    if (this.state !== 'playing' || this.player.dead) return;
    const P = this.player;
    const burnt = [];
    for (let k = 0; k < this.fire.state.length; k++) if (this.fire.state[k] === 2) burnt.push(k); else if (this.fire.state[k] === 3) burnt.push(-k - 1); // (negative: greened over)
    const d = {
      v: 2, seed: this.seed, pos: [P.pos.x, P.pos.y, P.pos.z], yaw: P.yaw, stats: P.stats, inv: this.inv.toJSON(), worn: [...this.worn],
      time: this.env.time, day: this.env.day, season: this.season, year: this.env.year, yearN: this.env.yearN || 0, snow: this.env.snowCover, snowMap: this.env.snow.toJSON(), ice: this.env.ice, rainAccum: this.env.rainAccum, sky: this.env.toJSON(), numb: +(P.numb || 0).toFixed(2),
      picked: [...this.picked], looted: [...this.looted], kept: 1, disc: [...this.discovered], dist: this.distanceWalked, trail: this.trail.slice(-400), burnt, seen: this.nav.toJSON(), doors: (this.doors || []).filter((D) => D.open).map((D) => D.id), structs: this.structures.toJSON(), held: this.hotbar.held, notes: [...(this.notes || [])], after: this.aftermath.toJSON(), lopped: this.limbCuts.toJSON(), blow: this.blowdown.toJSON(), creek: this.creek.toJSON(), hydro: this.runoff.toJSON(), scour: this.loose.toJSON(), jams: this.jams.toJSON(), beavers: this.beavers.toJSON(), slides: this.slides.toJSON(),
    };
    d.hands = this.forage.toJSON();
    d.eco = this.eco.toJSON(); d.hunters = this.hunters.toJSON(); d.train = this.train.toJSON();
    d.fires = this.fires.filter((f) => !f.folk && f !== this.titleFire).map((f) => [Math.round(f.x * 10) / 10, Math.round(f.z * 10) / 10, Math.round(f.burn), +(f.smoky || 0).toFixed(2), Math.round(f.y * 100) / 100]); // (your own: a ring of stones stays where you made it; at its height, a floor's)
    d.burntHow = burnt.map((k) => this.fire.sev[k < 0 ? -k - 1 : k]); // (and how hard)
    d.wild = this.fire.toJSON(); d.housefire = this.houseFire.toJSON(); d.fight = this.firefight.toJSON(); // (what is alight as you lie down is alight when you wake)
    d.work = this.work.toJSON(); d.leantos = this.leantos || []; d.snowholes = this.snowground.toJSON(); d.digs = this.drifts.toJSON(); d.stuffed = P.stuffed || 0; d.poles = this.poles.toJSON(); d.alight = this.burns.toJSON(); d.power = this.poles.powerJSON();
    d.snares = this.snares.map((s) => { const o = { ...s }; delete o.mesh; return o; });
    d.ice = this.icestorm.toJSON(); d.twister = this.twister.toJSON();
    d.birds = this.birds.toJSON();
    d.snakes = this.snakes.toJSON();
    d.folk = this.folk.toJSON();
    d.boat = this.boat.toJSON(); d.cable = this.cable.toJSON();
    d.reck = this.reck; d.marks = this.marks || []; d.course = this.course || null; d.story = this.story || [];
    store.set(key, JSON.stringify(d));
    if (!quiet) this.toast('Saved.');
  }
  // rest: true takes you back to your last rest (after a death), never to where you quit
  loadGame(rest = false) {
    const sus = !rest && store.get(SUSPEND_KEY), raw = sus || store.get(SAVE_KEY);
    if (!raw) return this.newGame();
    let d; try { d = JSON.parse(raw); } catch (e) { return this.newGame(); }
    if (d.seed !== this.seed || this.state !== 'title') { session.put({ seed: d.seed, action: rest ? 'loadrest' : 'load' }); location.reload(); return; }
    if (sus) store.set(SUSPEND_KEY, ''); // (once: die after this and you wake at your last rest)
    const P = this.player;
    for (const [k, n] of d.inv) this.inv.add(k, n);
    d.worn.forEach((k) => this.worn.add(k));
    Object.assign(P.stats, d.stats); // (as you were: a rest that left you weak leaves you weak)
    this.env.time = d.time; this.env.day = d.day; this.season = d.season; this.env.setSeason(d.season, d.year != null ? d.year % 1 : 0.5); this.env.yearN = d.yearN || 0;
    if (d.snowMap) this.env.snow.fromJSON(d.snowMap); else this.env.snowCover = d.snow || 0; this.env.ice = d.ice || 0; this.env.rainAccum = d.rainAccum || 0; this.env.fromJSON(d.sky); P.numb = d.numb || 0;
    d.picked.forEach((x) => this.picked.add(x)); d.looted.forEach((x) => this.looted.add(x)); if (!d.kept) for (const H of this.stashes || []) if (H.was && this.looted.has(H.was)) this.looted.add(H.id); // (a save from when a house's goods were all in one place: what you have had out of it, you have had) d.disc.forEach((x) => this.discovered.add(x));
    this.distanceWalked = d.dist || 0; this.trail = d.trail || [];
    for (const k of d.burnt || []) if (k < 0) this.fire.state[-k - 1] = 3; else this.fire.state[k] = 2;
    (d.burnt || []).forEach((k, i) => { this.fire.sev[k < 0 ? -k - 1 : k] = d.burntHow?.[i] ?? 96; });
    this.fire.ver++;
    this.nav.fromJSON(d.seen);
    this.slides.fromJSON(d.slides); // (before you are set down: you may have been standing on one)
    this.structures.fromJSON(d.structs, !d.kept); // (the buildings as they were left: what fell, what burned, what the flood took)
    for (const H of this.stashes || []) if (this.looted.has(H.id)) H.open(); // (what you have been through stands open)
    const openIds = Array.isArray(d.doors) ? new Set(d.doors) : null;
    if (d.doors && this.doors) this.doors.forEach((D, i) => { const o = openIds ? openIds.has(D.id) : d.doors[i] === '1'; if (o !== D.open) { D.open = o; D.angle = o ? D.swing : 0; D.mesh.rotation.y = D.yaw + D.angle; if (o) this.colliders.remove(D.collider); else this.colliders.insert(D.collider); } });
    P.spawn(d.pos[0], d.pos[2], d.yaw);
    { const S = this.surfaceInfo(d.pos[0], d.pos[2], d.pos[1] + 0.1); if (S.onFloor && !S.cave && S.ground > P.pos.y) P.pos.y = S.ground; } // (up a fire tower: on its floor, not on the ground under it)
    // (under the ground when it was kept: set down in there, not on the hill over it; and if there is rock there now, a
    // walk kept before the caves were dug as they are, at the nearest mouth)
    if (d.pos[1] < this.groundY(d.pos[0], d.pos[2]) - 1.2) {
      const q = this.caveAt(d.pos[0], d.pos[2], d.pos[1] + 0.2);
      if (q) P.pos.y = q.floor + 0.02;
      else { let U = null, b = 160; for (const u of this.unders) { const r = Math.hypot(u.x - d.pos[0], u.z - d.pos[2]); if (r < b) { b = r; U = u; } } if (U) { const [x, z] = U.P(-3); P.spawn(x, z, d.yaw); } }
    }
    if (d.held) this.hotbar.select(d.held, true);
    for (const n of d.notes || []) this.notes.add(n); // (an older save's notes join the ones you carry)
    store.set(NOTES_KEY, JSON.stringify([...this.notes]));
    this.limbCuts.fromJSON(d.lopped); this.aftermath.fromJSON(d.after); this.blowdown.fromJSON(d.blow); this.icestorm.fromJSON(d.ice); this.twister.fromJSON(d.twister); this.fire.fromJSON(d.wild); this.houseFire.fromJSON(d.housefire); this.firefight.fromJSON(d.fight); this.creek.fromJSON(d.creek); this.runoff.fromJSON(d.hydro); this.loose.fromJSON(d.scour); this.jams.fromJSON(d.jams); this.beavers.fromJSON(d.beavers);
    this.forage.fromJSON(d.hands);
    this.eco.fromJSON(d.eco); this.hunters.fromJSON(d.hunters); this.train.fromJSON(d.train);
    for (const [x, z, burn, smoky, fy0] of d.fires || []) { let H = null; this.interactables.query(x, z, 2, (o) => { if (o.kind === 'hearth' && Math.hypot(o.x - x, o.z - z) < 1.5) H = o; }); const f = makeCampfire(this, x, H ? H.pos.y : fy0 ?? height(x, z), z); f.burn = burn; f.smoky = smoky; if (H) { f.hearth = true; H.fire = f; } this.fires.push(f); if (!H && this.surfaceInfo(x, z, f.y + 0.1).onFloor) this.perchFire(f); } // (a hearth's fire is the hearth's again)
    this.work.fromJSON(d.work);
    this.poles.fromJSON(d.poles); this.poles.powerFrom(d.power);
    for (const [x, z, yaw] of d.leantos || []) this.buildLeanTo(x, z, yaw, true);
    this.snowground.fromJSON(d.snowholes); this.drifts.fromJSON(d.digs); P.stuffed = d.stuffed || 0;
    for (const o of d.snares || []) this.setSnare(o);
    this.burns.fromJSON(d.alight);
    this.birds.fromJSON(d.birds);
    this.snakes.fromJSON(d.snakes);
    this.folk.fromJSON(d.folk);
    this.boat.fromJSON(d.boat); this.cable.fromJSON(d.cable);
    this.story = d.story || [];
    if (d.reck) { this.reck = d.reck; this.reck.lx = P.pos.x; this.reck.lz = P.pos.z; } this.marks = d.marks || []; this.course = d.course || null;
    this.titleFire.burn = 0;
    this.chunks.reset();
    this.startPlaying();
    this.toast('You pick up where you left off.');
  }

  win() {
    if (this.won) return;
    this.won = true;
    this.unlock();
    this.audio.win();
    this.ui.openVictory();
    store.set(SAVE_KEY, ''); store.set(SUSPEND_KEY, '');
  }

  // ===================================================================== frame loop
  frame(now) {
    requestAnimationFrame((t) => this.frame(t));
    let dt = (now - this.last) / 1000;
    this.last = now;
    this.frameEma = lerp(this.frameEma, dt * 1000, 0.05);
    dt = Math.max(1e-4, Math.min(dt, 0.05)); // (a frame can be stamped a hair before the clock was last read; and never none at all: the creeks divide by it)
    const held = this.state === 'playing' && !!this.ui.mode && this.ui.mode !== 'map'; // (paused, or in the book, but not with the map out: the world stands still, and what was to come later waits)
    if (!held) G.uTime.value += dt;
    this.time = G.uTime.value;
    if (!held) for (const t of this.tasks) t.t -= dt;
    const due = this.tasks.filter((t) => t.t <= 0);
    this.tasks = this.tasks.filter((t) => t.t > 0);
    due.forEach((t) => t.fn());

    this.gamepad.update(dt);
    if (this.state === 'title') this.updateTitle(dt);
    else if (this.state === 'playing') this.updatePlaying(dt);
    else if (this.state === 'dead') { this.post.uniforms.uDamage.value = 1; this.camera.position.y -= dt * 0.3; this.camera.rotation.z += dt * 0.15; }

    if (this.fadeDir === 1 && held) { /* (what the dark is for waits as well) */ } else if (this.fadeDir === 1) { this.fade = Math.min(1, this.fade + dt / this.fadeDur); if (this.fade >= 1) { this.fadeFn?.(); this.fadeFn = null; this.fadeDir = -1; } }
    else this.fade = Math.max(0, this.fade - dt / 0.8);
    this.post.uniforms.uFade.value = this.state === 'loading' ? 1 : this.fade;

    if (W) { this.updateLights(); this.updateMist(); }
    this.adaptResolution(dt);
    const u = this.post.uniforms;
    u.uTime.value = this.time;
    u.uBoil.value = Math.floor(this.time * 8) % 64; // (a loop of 64 drawings: kept small, the shader's noise stays exact)
    const ppr = this.post.cssH / (this.camera.fov * Math.PI / 180);
    u.uCamOff.value.set(-this.player.yawAcc * ppr, this.player.pitch * ppr);
    u.uFlash.value = this.env.flash * (this.settings.flash ?? 1);
    if (this.input.pressed('F4')) this.debug.toggle();
    if (W) this.debug.update(dt);
    if (this.input.pressed('F3')) { this.showStats = !this.showStats; document.getElementById('perf').classList.toggle('hidden', !this.showStats); }
    if (this.showStats) {
      this.perfT = (this.perfT || 0) + dt;
      if (this.perfT > 0.5) { this.perfT = 0; const s = this.post.stats || {}; document.getElementById('perf').textContent = `${(1000 / this.frameEma).toFixed(0)} fps · gpu ${this.post.gpuMs >= 0 ? this.post.gpuMs.toFixed(1) + ' ms' : 'n/a'} · res ${(this.post.scale * this.post.dpr).toFixed(2)}x · ${s.calls} draws · ${((s.tris || 0) / 1e6).toFixed(2)}M tris · ${this.chunks.chunks.size} chunks · ${this.fire.burning.size} burning`; }
    }
    this.post.render(this.scene, this.camera);
    this.input.endFrame();
  }

  adaptResolution(dt) {
    this.scaleT += dt;
    if (this.scaleT < 1.5) return;
    this.scaleT = 0;
    const s = this.post.scale, gpu = this.post.gpuMs;
    if (gpu >= 0) {
      if (gpu > 11 && s > 0.5) this.post.setScale(Math.max(0.5, s - 0.1));
      else if (gpu < 6 && s < this.maxScale) this.post.setScale(Math.min(this.maxScale, s + 0.05));
    } else if (this.frameEma > 40 && s > 0.5) this.post.setScale(Math.max(0.5, s - 0.1));
    else if (this.frameEma < 20 && s < this.maxScale) this.post.setScale(Math.min(this.maxScale, s + 0.05));
  }

  // compile every shader and upload every shared geometry now, not mid-walk (each new program
  // costs 100–300 ms on the first frame it is seen)
  warmUp() {
    this.warmed = true;
    const g = this.chunks.warmGroup(this.camera.position);
    // stand-ins for things made later (lean-to, snares, a falling tree) so their shaders exist now
    const box = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    box.setAttribute('color', new THREE.BufferAttribute(new Float32Array(box.attributes.position.count * 3).fill(1), 3));
    for (const m of [new THREE.MeshLambertMaterial({ color: 0x3a3a24, flatShading: true }), new THREE.MeshLambertMaterial({ color: 0x8a7a60 }), new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })]) {
      const mesh = new THREE.Mesh(box, m); mesh.position.copy(this.camera.position).y -= 30; mesh.castShadow = true; g.add(mesh);
    }
    this.scene.add(g);
    for (const k in this.flames.sheets) { const S = this.flames.sheets[k]; S.begin(); S.add(this.camera.position.x, this.camera.position.y - 30, this.camera.position.z, 0.1, 0.1, 0); S.end(); }
    // every object visible and un-culled for one frame, so every program is linked *and used*
    // (a program that is only compiled still stalls on its first link-status check)
    // (but not what is hidden for being far off, unless nothing nearer is drawn with its material; nor, on a phone, what you
    // carry in your hands, for there you only fly: either would send the graphics card a great deal it may never draw)
    const hidden = [], culled = [], mats = new Set();
    this.scene.traverse((o) => { if (o.isMesh && !o.userData.farHid) mats.add(o.material); });
    const skip = (o) => { if (!o.userData.farHid || !mats.has(o.material)) { mats.add(o.material); return false; } return true; };
    const hands = new Set(); if (this.isTouch && !this.tablet) this.camera.traverse((o) => { if (o !== this.camera) hands.add(o); });
    this.scene.traverse((o) => { if (hands.has(o)) return; if (!o.visible) { if (skip(o)) return; hidden.push(o); o.visible = true; } if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; } });
    const r = this.renderer;
    // (every mesh on the mask layer for the frame too, so the ink's mask pass links its variants now -
    // plain, instanced, skinned - and not when the first deer walks out)
    const unmarked = [];
    this.scene.traverse((o) => { if (o.isMesh && !o.layers.isEnabled(MASK_LAYER)) { unmarked.push(o); o.layers.enable(MASK_LAYER); } });
    r.setRenderTarget(this.post.rt);
    // (the shadow map drawn too, so what casts into it - the leaf cards, the buildings - has its depth programs
    // now, not the first time one comes within its reach; and the wildfire's smoke volume, which is drawn only
    // while something burns)
    if (r.shadowMap.enabled) r.shadowMap.needsUpdate = true;
    try {
      r.compile(this.scene, this.camera); r.render(this.scene, this.camera); this.post.render(this.scene, this.camera);
      const sm = this.post.smoke; if (sm) { const was = sm.active, any = sm.any, fn = sm.funnel.visible; sm.funnel.visible = true; const vis = sm.pool.map((m) => m.visible); sm.eye = this.camera; sm.active = true; sm.any = 1; sm.pool.forEach((m) => { m.visible = true; }); sm.render(r, this.post.cam, 0); sm.active = was; sm.any = any; sm.funnel.visible = fn; sm.pool.forEach((m, i) => { m.visible = vis[i]; }); }
    } catch (e) { console.warn('warm-up', e); }
    r.setRenderTarget(null);
    for (const o of unmarked) o.layers.disable(MASK_LAYER);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    this.scene.remove(g); this.flames.clear();
    for (const m of g.children) if (m.isInstancedMesh) { MASKED.delete(m); m.dispose(); }
  }

  updateTitle(dt) {
    const f = this.titleFire;
    this.titleOrbit += dt * 0.035;
    const r = 6.5;
    const cx = f.x + Math.sin(this.titleOrbit) * r, cz = f.z + Math.cos(this.titleOrbit) * r;
    const cy = Math.max(height(cx, cz), height(f.x, f.z)) + 1.8;
    this.camera.position.set(cx, cy, cz);
    this.camera.lookAt(f.x, f.y + 1.6, f.z);
    this.far?.update(dt);
    this.player.pos.set(cx, cy - 1.8, cz);
    this.player.vm.visible = false; this.player.flame.visible = false;
    this.player.torchLight.intensity = 0;
    this.env.update(0, this.player);
    this.chunks.update(cx, cz);
    for (const fi of this.fires) updateFire(fi, 0);
    this.audio.update(dt, { rain: 0, wind: 0.2, riverDist: 100, flood: 0, fireDist: 6, night: this.env.isNight, dread: 0, health: 100 });
    const ready = this.chunks.loadedFraction() > 0.9 && this.chunks.chunks.size > 12;
    if (ready && !this.warmed) this.warmUp();
    document.getElementById('loading').textContent = ready ? '' : 'drawing the forest…';
    document.getElementById('titlemenu').style.visibility = ready ? 'visible' : 'hidden';
    if (ready && this.pendingAction) {
      const a = this.pendingAction; this.pendingAction = null;
      this.audio.init();
      if (a === 'new') this.ui.openIntro(() => this.newGame());
      else if (a === 'load') this.loadGame();
      else if (a === 'loadrest') this.loadGame(true);
    }
  }

  updatePlaying(dt) {
    const P = this.player, st = P.stats, inp = this.input, ui = this.ui;
    document.getElementById('clickToPlay').classList.toggle('hidden', this.aimed || !!ui.mode || this.isTouch);
    if (!ui.mode) this.edgeLook(dt);
    if (inp.pressed('KeyV') && !ui.mode) this.setFly(!this.fly);
    if (!ui.mode || ui.mode === 'map' || ui.book.page || ui.panelKind === 'pause') {
      const now = ui.mode === 'map' ? 'map' : ui.book.page;
      const page = inp.pressed('Tab') || inp.pressed('KeyI') ? 'satchel' : inp.pressed('KeyB') ? 'make' : inp.pressed('KeyJ') ? 'journal' : inp.pressed('KeyM') ? 'map' : null;
      if (page) { if (page === now) this.closeMenus(); else this.openBook(page); } else if (now && now !== 'map') ui.book.keys(inp);
    }
    if (inp.pressed('KeyN') && (!ui.mode || ui.mode === 'map')) ui.map.fold(ui.map.spread || !ui.map.folded);
    if (ui.mode === 'map' && this.debug.on) for (let d = 0; d <= 7; d++) if (inp.pressed('Digit' + d)) { this.debug.layer = d; ui.openMap(); }
    const map = ui.mode === 'map'; // (the map is held up in the country, not over it: all goes on but what wants your hands)
    if (ui.mode && !map) { this.hotbar.overlay.style.opacity = this.hotbar.glass.scale.style.opacity = this.hotbar.glass.el.style.opacity = 0; /* (the glasses don't black out the page; they are back as it shuts) */ this.ui.update(0); this.audio.update(dt, this.audioState()); return; }

    if (map) { /* (both hands are on the sheet) */ } else if (inp.pressed('KeyE') && !this.player.slide) { if (this.riding) this.riding.land(); else if (this.climbswim.ladder) this.climbswim.turnBack(); else if (this.focus) this.interact(this.focus); else if (this.waterFocus) this.drinkOrSnow(); }
    if (inp.pressed('KeyQ')) { if (map) this.closeMenus(); this.lookOut(); }
    if (this.look) this.updateLook(dt); else this.glassGaze(dt);
    this.updateGlance(dt);
    this.nav.updateWash(dt);
    if (inp.pressed('KeyF')) this.toggleTorch();
    if (inp.pressed('KeyL')) this.toggleLantern();
    if (!this.fly && !map) { // (in flight the number keys, the wheel and the click are the powers': game/powers.js)
      ['torch', 'lantern', 'hatchet', 'glasses', 'hands', 'line'].forEach((id, i) => { if (inp.pressed('Digit' + (i + 1))) this.hotbar.select(id); });
      if (inp.wheel && this.aimed) { if (this.hotbar.raised) this.hotbar.glass.turn(-Math.sign(inp.wheel)); else this.hotbar.cycle(Math.sign(inp.wheel)); }
      if (inp.mouseHit[2] && this.aimed && this.hotbar.raise > 0.9) this.hotbar.glass.sight();
      if (inp.pressed('KeyZ')) this.quickEat();
      if (inp.pressed('KeyX')) this.quickDrink();
      if ((inp.mouseHit[0] || inp.mouse[0] && this.hotbar.held === 'hatchet') && this.aimed) this.hotbar.use(); // (held down, the hatchet goes on chopping)
      else if (inp.mouse[0] && this.aimed && this.hotbar.held === 'hands' && this.firefight.target && !this.inv.has('bucketful')) this.firefight.strike(); // (and you on beating at a fire: only that, or the last flame out would be followed by a stone)
    }
    this.firefight.update(dt); this.hotbar.update(dt); this.tools.update(dt);

    const cv = this.caves.length || this.unders.length ? this.caveAt(P.pos.x, P.pos.z, P.pos.y) : null;
    this.inUnder = cv && cv.cave.water && cv.u > -0.6 ? cv : null; this.env.dayIn = this.inUnder ? this.inUnder.cave.dayAt(cv.u) : cv && cv.u > 4 ? 0 : 1;
    updateUnders(this.unders, P.pos); this.underTick(dt);
    this.inCave = cv && cv.u > 1.5 ? cv : null;
    this.env.underground = !!(cv && cv.u > 4);
    this.env.indoor = this.roofedAt(P.pos.x, P.pos.z, P.pos.y) || !!this.inCave; // (in a room with its roof still over you: a hole lets the weather in)
    { const R = this.env.indoor && !this.inCave && this.inside(this.indoors, P.pos.x, P.pos.z, P.pos.y); this.env.airy = R && R.open ? R : null; } // (open-sided: you see the rain come down outside)
    this.env.update(dt, P);
    this.far.update(dt);
    this.beacons.update(dt);
    // ash falls downwind of a big fire
    { const F = this.fire; let ash = 0; if (F.active && F.nearestCell) { const wv = this.windVec, wl = Math.hypot(wv.x, wv.z) || 1; const dx = P.pos.x - F.nearestCell.x, dz = P.pos.z - F.nearestCell.z; const down = (dx * wv.x + dz * wv.z) / (wl * (Math.hypot(dx, dz) || 1)); ash = clamp(1 - F.nearest / 400, 0, 1) * clamp(down + 0.3, 0, 1) * clamp(F.burning.size / 30, 0, 1); } this.nature.ash = ash; }
    this.nature.cam = this.camera; this.nature.temp = this.inCave ? 12 : this.env.tempAt(P.pos.y);
    this.nature.lit = this.player.lightLevel;
    this.nature.update(dt, this.env, this.env.indoor, this.caves, this.player.pos);
    this.tracks.update(dt, this.env, this.env.snowAt(this.player.pos.x, this.player.pos.z));
    this.forage.tick(dt); this.hatch.update(dt);
    if (this.env.snowCover > 0.12 && this.env.snowCover < 0.55 && this.env.valleyTemp > 3) this.learn('south');
    if (this.spinners) { for (const sp of this.spinners) { const turn = this.env.ice > 9 ? 0 : 1 + this.runoff.near(sp.x, sp.z).slow * 0.8 - (W.drought || 0) * 0.7; sp.obj.rotation.x += dt * sp.speed * turn; if (turn > 0 && Math.hypot(sp.x - this.player.pos.x, sp.z - this.player.pos.z) < 40 && Math.random() < dt * 0.6 * turn) this.audio.creak?.(); } }
    { const h = this.iceHole, left = h ? h.until - this.time : 0; G.uIceHole.value.set(h?.x || 0, h?.z || 0, h?.r || 0, Math.min(1, Math.max(0, left / 2))); } // (the hole in the ice, as wide as iceTop has it)
    if (this.falls) updateWaterfalls(this.falls, dt, this.camera.position, this.env.ice || 0);
    this.wakes?.update(dt);
    const px = P.pos.x, pz = P.pos.z;
    this.twister.update(dt); // (before you move: it may have hold of you)
    if (this.fly) this.updateFly(dt); else { this.boat.update(dt, inp); this.cable.update(dt, inp); P.update(dt, inp); this.boat.late(); this.cable.late(); this.hotbar.angle.late(); this.footfall.update(dt); }
    this.climbswim.update(dt);
    this.powers.update(dt); this.powers.tickFlood(dt);
    const moved = Math.hypot(P.pos.x - px, P.pos.z - pz);
    if (moved < 5) this.distanceWalked += moved;
    const lt = this.trail[this.trail.length - 1];
    if (!lt || Math.hypot(lt[0] - P.pos.x, lt[1] - P.pos.z) > 15) { this.trail.push([Math.round(P.pos.x), Math.round(P.pos.z), (this.env.dayFactor < 0.2 ? 1 : 0) + (this.env.weather.rain > 0.3 ? 2 : 0)]); if (this.trail.length > 2000) this.trail.shift(); } // (x, z, and 1 dark, 2 rain)
    this.reckon(dt);
    this.watchCrossing(dt);
    this.chunks.update(P.pos.x, P.pos.z); this.snowground.update(dt); this.drifts.update(dt);
    if (this.debugCam) { const d = this.debugCam; this.camera.position.set(d.x, d.y, d.z); this.camera.rotation.set(d.pitch, d.yaw, 0, 'YXZ'); this.player.vm.visible = false; this.player.flame.visible = false; }
    G.uPlayer.value.copy(P.pos);
    this.eco.update(dt);
    this.birds.update(dt);
    this.snakes.update(dt);
    this.fauna.update(dt); this.hunters.update(dt); this.train.update(dt);
    this.limbCuts.update(dt); this.aftermath.update(dt); this.poles?.update(dt);
    this.blowdown.update(dt); this.icestorm.update(dt); this.hail.update(dt); this.beavers.update(dt); this.jams.update(dt); this.strainers.update(dt);
    this.structures.update(dt); this.overgrowth.update(); this.updatePerched(dt);
    this.collapse.update(dt);
    this.floodWreck.update(dt);
    this.houseFire.update(dt); this.roomSmoke.update(); this.weathering.update(dt);
    this.slides.update(dt);
    for (const D of this.doors || []) {
      const want = D.open ? D.swing : 0;
      if (Math.abs(D.angle - want) > 0.002) { D.angle += (want - D.angle) * Math.min(1, dt * 6); D.mesh.rotation.y = D.yaw + D.angle; }
    }
    this.fire.update(dt); this.burns.update(dt); this.runoff.update(dt); this.freshet.update(dt); this.loose.update(dt); this.creek.update(dt); if ((this.creekT = (this.creekT || 0) - dt) < 0) { this.creekT = 2; this.creek.look(); }
    this.folk.update(dt); // (other people's fires, before the fires burn)
    for (const f of this.fires) {
      updateFire(f, dt);
      this.weatherFire(f, dt);
      if (f.hearth && f.burn > 0) this.houseFire.hearth(f, dt);
      this.sparks(f, dt);
    }
    this.work.update(dt); // (after the fires: it has the last word on their smoke; and it runs the snares)
    if (this.falling) {
      const F = this.falling; F.t += dt;
      F.g.rotation.x = Math.min(Math.PI / 2 - 0.05, F.t * F.t * 2.2);
      if (F.t > 1.5) this.falling = null;
    }
    if (!this.fly) this.eventT -= dt;
    if (this.eventT <= 0) { this.eventT = 150 + Math.random() * 180; this.rollEvent(); }
    if (!this.fly) this.direct(dt);
    this.ambientLife(dt);

    if (!this.fly) this.updateStats(dt); // (survival waits while you fly)
    this.focusInteract();
    this.checkDiscovery(dt);
    this.lightningRisk(dt); this.stormWarning();

    const u = this.post.uniforms;
    P.hurtT = Math.max(0, P.hurtT - dt * 1.5);
    u.uDamage.value = Math.max(P.hurtT * 0.8, st.health < 25 ? 0.25 + Math.sin(this.time * 4) * 0.1 : 0);
    u.uDread.value += ((st.warmth < 20 ? (20 - st.warmth) / 40 : 0) + (st.energy < 10 ? 0.2 : 0) - u.uDread.value) * Math.min(1, dt);
    u.uCold.value = clamp((35 - st.warmth) / 35, 0, 1);
    u.uExposure.value = lerp(4.6, 3.6, this.env.dayFactor);
    this.shake = Math.max(0, (this.shake || 0) - dt * 0.8);
    this.drunk = Math.max(0, (this.drunk || 0) - dt / 60);
    this.audio.update(dt, this.audioState());
    this.audio.fireRoar(this.fire.nearest < 200 ? 1 - this.fire.nearest / 200 : 0);
    this.ui.update(dt);
  }

  ambientLife(dt) {
    this.ambT = (this.ambT || 5) - dt;
    if (this.ambT > 0) return;
    this.ambT = 12 + Math.random() * 25;
    const day = this.env.dayFactor > 0.5;
    if (day && this.env.season !== 'winter') { if (Math.random() < 0.5) this.audio.crow(); else this.audio.woodpecker(); }
    else if (day) this.audio.crow();
  }

  // how far to still water: ponds, millponds, beaver ponds, flooded quarries (frogs live there)
  stillWaterDist(x, z) {
    if (!this._still) {
      this._still = [];
      for (const d of W.dams || []) this._still.push([d.x - d.dx * Math.min(30, d.len * 0.5), d.z - d.dz * Math.min(30, d.len * 0.5)]);
      for (const P of this.beavers.dams) if (P.S && P.up > 0.3) this._still.push([P.x - P.dx * 12, P.z - P.dz * 12]);
      for (const L of W.lakes || []) { if (!L.cells.length) continue; let sx = 0, sz = 0; for (const c of L.cells) { sx += -HALF + ((c % GRID) + 0.5) * 8; sz += -HALF + (((c / GRID) | 0) + 0.5) * 8; } this._still.push([sx / L.cells.length, sz / L.cells.length]); }
      for (const q of W.quarries || []) if (q.level !== null) this._still.push([q.x, q.z]);
    }
    let best = 999; for (const [px, pz] of this._still) best = Math.min(best, Math.hypot(px - x, pz - z));
    return best;
  }
  audioState() {
    const P = this.player;
    let fireDist = 99;
    for (const f of this.fires) if (f.burn > 0) fireDist = Math.min(fireDist, Math.hypot(f.x - P.pos.x, f.z - P.pos.z));
    return {
      blizzard: this.env.blizzard, hail: this.env.hailing, hailRoof: this.env.hailing > 0.03 ? this.hail.roof() : 0, twister: this.twister.level, fury: this.env.weather.fury, rain: this.env.precipSnow ? 0 : this.env.weather.rain, wind: this.env.weather.wind * (1 + (this.env.gust || 0) * 0.7) * (this.terrainWind || 1), indoor: this.env.indoor,
      // a waterfall is heard a long way off
      riverDist: this.inUnder && this.inUnder.u > 5 ? (this.inUnder.cave.stream ? 3 : 99) : Math.max(0, Math.min(this.nearRiver(P.pos.x, P.pos.z), ...(this.falls?.list || []).filter((f) => !f.dry).map((f) => Math.hypot(f.x - P.pos.x, f.z - P.pos.z) * 30 / (30 + f.drop * 6)))), flood: this.runoff.at(...(({ ri, i }) => [ri, i])(WG.riverRaw(P.pos.x, P.pos.z))).fast * 0.5 + W.flood.slow,
      sieve: this.strainers.sound, bore: this.freshet.sound, fireDist, night: this.env.isNight, dread: P.stats.warmth < 25 ? 60 : 0, health: P.stats.health, torch: P.torchLit,
      hush: this.eco.hush, season: this.season, hour: this.env.time * 24, temp: this.inCave ? 12 : this.env.tempAt(P.pos.y), underground: this.env.underground,
      water: this.nearRiver(P.pos.x, P.pos.z), still: this.stillWaterDist(P.pos.x, P.pos.z), canopy: forestDensity(P.pos.x, P.pos.z),
    };
  }

  // ===================================================================== body: heat, water, food, energy
  updateStats(dt) {
    const P = this.player, st = P.stats, env = this.env;
    const sleeping = this.sleeping;
    const T = Math.max(this.inCave ? 12 : env.tempAt(P.pos.y), this.snowground.inHole(P.pos.x, P.pos.z) ? -1 : -99); // deep in the rock it is the same all year; and under a yard of snow never much below freezing
    const room = this.inside(this.indoors, P.pos.x, P.pos.z, P.pos.y);
    const shut = room && room.doors && room.doors.length && room.doors.every((d) => !d.open);
    const shelter = Math.max(this.shelterAt(P.pos.x, P.pos.z), env.indoor ? (shut ? 3 : 2) : 0);
    const canopy = forestDensity(P.pos.x, P.pos.z);
    // every fire there is, by what it throws on you: a campfire and its coals, the woods, a house, a bush going up (game/firetouch.js)
    const heat = this.burns.heat(P.pos.x, P.pos.y + 0.9, P.pos.z, room || (this.inCave ? 'cave' : null)), fireHeat = feel(heat);
    this.heatOnYou = heat;
    // wind chill: exposure falls under canopy and in shelter; the wind itself is stronger on the
    // ridges and summits and dies away in the sheltered hollows and coves
    const k0 = Math.min(GRID - 1, Math.max(0, Math.floor((P.pos.z + HALF) / 8))) * GRID + Math.min(GRID - 1, Math.max(0, Math.floor((P.pos.x + HALF) / 8)));
    const terrainWind = env.airK ?? 0.55 + 0.9 * smoothstep(-6, 12, W.tpi[k0]) + 0.3 * smoothstep(0.6, 0.95, (W.H[k0] - W.lo) / (W.hi - W.lo));
    this.terrainWind = terrainWind;
    const wind = (0.25 + env.weather.wind * 1.9) * terrainWind;
    const exposure = shelter >= 2 ? 0.05 : shelter ? 0.35 : 1 - canopy * 0.55;
    const precipHere = env.weather.rain * (shelter ? 0 : 1 - canopy * 0.45);
    if (P.swimming) P.wet = 1;
    else if (P.wading > 0.2) P.wet = Math.max(P.wet, 0.5 + P.wading * 0.4);
    else if (P.inWater && !this.forage.dryBoots()) {
      if (P.wet < 0.3 && !this.wetFeetT) { this.toast('Cold water pours into your boots.'); this.wetFeetT = 1; }
      P.wet = Math.max(P.wet, 0.32);
    }
    if (!P.inWater && P.wet < 0.1) this.wetFeetT = 0;
    // sun on the body: standing in it is worth several degrees, more in still winter air; a shaded north cove
    // is that much colder than the thermometer says. Sun and wind dry wet clothes; summer sun makes you thirsty.
    const sun = shelter >= 2 || this.inCave ? 0 : (env.sunAt?.(P.pos.x, P.pos.z) ?? 1) * env.dayFactor * (1 - env.weather.cloud * 0.8) * (1 - canopy * (this.season === 'winter' ? 0.25 : 0.6));
    this.sunOnYou = sun;
    if (sun > 0.55 && T < 8 && !sleeping) this.learn('sun');
    P.wet = clamp(P.wet + precipHere * (env.precipSnow ? 0.0008 : 0.004) * dt - (fireHeat * 0.02 + (shelter ? 0.003 : 0.0006) + Math.max(0, T - 10) * 0.0002 + sun * 0.0016 + (shelter ? 0 : wind * exposure * 0.0005 * (T > 0 ? 1 : 0.2))) * dt, 0, 1);
    if (P.swimming && this.inv.has('matches') && !this.matchesSoaked) { this.matchesSoaked = true; const lost = Math.ceil(this.inv.count('matches') / 2); this.inv.remove('matches', lost); this.toast(`Your matches got soaked. ${lost} ruined.`); }
    if (!P.swimming) this.matchesSoaked = false;
    const insul = this.insulation() * (1 - P.wet * 0.65) + (sleeping && this.worn.has('blanket') ? 8 : 0) + (sleeping ? 2 : 0);
    const feels = T - wind * 3 * exposure - P.wet * 6 - (P.swimming ? 12 : 0);
    const comfort = feels + insul * 2.0 + fireHeat * (shelter ? 34 : 26) + (shelter >= 3 ? 12 : shelter >= 2 ? 7 : shelter ? 4 : 0) + (this.shineChill > 0 ? -3 : 0) + sun * 5 - (env.dayFactor > 0.5 && !shelter ? (1 - sun) * 1.2 : 0);
    let dw = (comfort - 15) * 0.012;
    if (!sleeping && P.vel.lengthSq() > 30) dw += st.energy > 12 ? 0.1 : 0.05;
    // (past a certain cold the body shuts its doors, and shivers: the last of the warmth goes a good deal slower than the first)
    if (dw < 0 && st.warmth < 38) dw *= 0.5;
    dw = clamp(dw, -0.7, 1.6);
    if (P.stuffed > 0) P.stuffed = Math.max(0, P.stuffed - dt * (0.0006 + P.wet * 0.006)); // (they work out, and wet they are worth nothing)
    if (!sleeping) this.coldCounsel(dt, dw);
    st.warmth = clamp(st.warmth + dw * dt, 0, 100);
    this.shineChill = Math.max(0, (this.shineChill || 0) - dt);
    // your hands go long before you do (game/numb.js)
    this.feelHands(dt, { T, wind: wind * exposure, wet: P.wet, swimming: P.swimming || !!P.pin, warmth: st.warmth, fireHeat, shelter, sun, gloves: this.worn.has('gloves'), running: !sleeping && P.vel.lengthSq() > 30, flame: P.torchLit || P.lanternLit, tucked: sleeping || (P.crouch && P.vel.lengthSq() < 0.3 && this.hotbar.held === 'hands') });
    // walking on in wet clothes in the cold wears you down until you take sick
    if (P.wet > 0.3 && comfort < 12 && fireHeat < 0.2) this.chill = (this.chill || 0) + dt * P.wet;
    else this.chill = Math.max(0, (this.chill || 0) - dt * 0.5);
    if (this.chill > 420 && this.sick <= 0) { this.chill = 0; this.sick = 150; this.toast('You can\'t stop shivering, and your head aches. You\'ve taken a chill — get dry and warm.'); }
    if (st.warmth < 25 && !sleeping && Math.random() < dt * 0.15) this.audio.shiver();

    const k = sleeping ? 0.45 : 1;
    const moving = P.vel.lengthSq() > 30;
    // (a body runs down over a day, not over a quarter of an hour: hunger and thirst are what you plan round on
    // the walk, not a chore every few minutes; what kills you out here is the cold, the wet and the land)
    const BODY = 0.4;
    st.hunger = Math.max(0, st.hunger - dt * k * BODY * (0.07 + (st.warmth < 40 ? 0.03 : 0) + (moving ? 0.04 : 0)));
    st.thirst = Math.max(0, st.thirst - dt * k * BODY * (0.085 + Math.max(0, T - 22) * 0.006 + (T > 20 ? sun * 0.03 : 0) + (moving ? 0.05 : 0) + (this.sick > 0 ? 0.1 : 0)));
    if (sleeping) st.energy = Math.min(100, st.energy + dt * (0.18 + shelter * 0.05 + fireHeat * 0.08));
    else st.energy = Math.max(0, st.energy - dt * (0.04 + (moving ? 0.06 : 0) + (st.warmth < 30 ? 0.03 : 0)));
    if (this.sick > 0) { this.sick -= dt; st.hunger = Math.max(0, st.hunger - dt * 0.06); }

    // (more than bare skin can stand: wet clothes buy you a little)
    if (heat > HURTS + P.wet * 2 && !sleeping) { P.hurt(dt * Math.min(25, 0.9 * (heat - HURTS - P.wet * 2) ** 1.15), 'fire'); this.learn('fireheat'); }
    this.firefight.breathe(dt, sleeping);
    if (P.swimming && !P.pin) {
      const w = this.waterHere(P.pos.x, P.pos.z, P.pos.y);
      if (w && w.speed > 2.5) { st.stamina = Math.max(0, st.stamina - dt * 9); if (st.stamina <= 0) P.hurt(dt * 6, 'drown'); }
    }

    let hp = 0, cause = null, worst = 0;
    const drain = (v, c) => { hp -= v; if (v > worst) { worst = v; cause = c; } }; // (what kills you is what was taking the most)
    if (st.hunger <= 0) drain(0.25, 'hunger');
    if (st.thirst <= 0) drain(0.45, 'thirst');
    if (st.warmth < 15) drain(0.35 * (15 - st.warmth) / 15, 'cold');
    if (P.bleeding > 0) { drain(P.bleeding * 0.5, 'bleeding'); P.bleeding = Math.max(0, P.bleeding - dt * 0.004); }
    if (st.hunger > 35 && st.thirst > 35 && st.warmth > 40 && !P.bleeding) hp += sleeping ? 0.35 : 0.12;
    st.health = clamp(st.health + hp * dt, 0, 100);
    if (st.health <= 0 && !P.dead) { P.dead = true; this.onDeath(cause || P.lastCause || 'cold'); }
  }

  checkDiscovery(dt) {
    this.discT = (this.discT || 0) - dt;
    if (this.discT > 0) return;
    this.discT = 0.5;
    const P = this.player.pos;
    if (!this.inCave) this.nav.tick(P); // (under the rock you see none of it)
    if (trailDist(P.x, P.z) < 0.8) { if (++this.onTrail > 5) this.learn('deertrail'); } else this.onTrail = 0; // (a few seconds along one)
    for (const c of this.crossings) {
      if (c.seen || Math.hypot(c.x - P.x, c.z - P.z) > 14) continue;
      c.seen = true;
      this.toast(c.kind === 'stones' ? 'A line of flat stones crosses the creek here. Keep your feet dry.' : 'A tree has come down clean across the creek. You could walk it.');
    }
    for (const s of W.sites) {
      if (this.discovered.has(s.id)) continue;
      if (Math.hypot(s.x - P.x, s.z - P.z) < (s.kind === 'reservoir' ? 95 : s.kind === 'ghosttown' ? 110 : s.kind === 'lookout' ? 120 : s.kind === 'falls' ? 70 : s.kind === 'ford' ? 45 : 60)) {
        this.discovered.add(s.id); this.fixHere();
        if (s.kind !== 'start') this.toast(siteName(s), true);
        const lesson = { ford: 'ford', mill: 'dam', beaver: 'dam', cave: 'cave', lookout: 'lookout', overlook: 'lookout', splashdam: 'splashdam', reservoir: 'reservoir' }[s.kind]; if (lesson) this.learn(lesson, { x: s.x, z: s.z });
        if (s.note) this.later(2.5, () => this.toast(s.note));
        if (s.kind === 'overlook') this.later(2.5, () => this.toast('Open rock and a long view. A good place to look out (Q).'));
        if (s.kind === 'quarry') this.later(2.5, () => this.toast(W.ice > 4 ? 'Cut faces of grey stone, and the old pit frozen over, white and silent. How thick is that ice?' : 'Cut faces of grey stone drop into still black water. Mind the edge.'));
        if (s.kind === 'falls') this.later(2.5, () => this.toast((this.env.ice || 0) > 9 ? 'The falls have frozen: a hanging curtain of grey ice, the water still muttering somewhere behind it.' : 'The creek pours off a ledge of hard rock into a pool it has dug for itself.'));
        if (s.kind === 'bridge') this.later(2.5, () => this.toast('An old swinging bridge, cables gone to rust, planks missing. It might still hold you.'));
        if (s.kind === 'ford') this.later(2.5, () => this.toast('A riffle over gravel: knee-deep here, where everywhere else the river is over your head.'));
        if (s.kind === 'cave') this.later(2.5, () => this.toast('Cold air breathes out of the rock. It is the same in there winter and summer — and black as pitch.'));
        if (s.kind === 'spring') this.later(2.5, () => this.toast('Water seeps out of the hillside here: the very start of a creek.'));
        if (s.kind === 'town') this.toast('The flag stop. Wave down the next train from the platform.');
      }
    }
  }

  // a great storm on its way, and in it: what you would notice, each once (environment.js brew)
  stormWarning() {
    const env = this.env, sy = env.syn; if (!sy?.great || this.sleeping || this.inCave || env.nextWeather > 0) return;
    const cold = this.season === 'winter' || env.valleyTemp < 3, F = env.weather.fury, say = (n, a, b) => { if ((sy.said || 0) >= n) return; sy.said = n; this.toast(cold ? a : b, true); };
    if (sy.ice && cold && (sy.icy || sy.phase === 'prefront')) { // (ice instead of snow: game/icestorm.js)
      const L = env.load, tell = (n, m) => say(n, m, m);
      if (sy.phase === 'prefront' && sy.t > sy.dur * 0.55) tell(1, 'It has gone mild overhead and stayed bitter at the ground. There is a ring round the sky, and not a breath of wind. When rain comes down through that it will freeze where it lands. Get wood in, and get out from under the big limbs.');
      if (sy.phase === 'warmfront' && L > 0.2) tell(2, 'The rain is freezing as it lands. Every twig has a skin of glass on it, and the small ones are starting to bow.');
      if (sy.phase === 'warmfront' && L > 0.7) { if ((sy.said || 0) < 3) { this.tell('you were in the woods when the ice brought them down.', 'wind'); this.moment('storm'); } tell(3, 'The whole wood is breaking up, near and far, like rifle fire. Keep out from under everything.'); }
      if (sy.phase === 'postfront' && (sy.said || 0) >= 2 && sy.t > 60) tell(4, 'It stops. The cloud goes off and the cold comes down, dead still, and every tree left standing is made of glass.');
      return;
    }
    if (sy.phase === 'prefront' && sy.t > sy.dur * 0.55) say(1, 'The wind has dropped to nothing. The sky is the colour of slate, and every small bird in the woods is feeding as if it were the last day. Something big is coming. Be under a roof, or dug in, when it gets here.', 'Not a leaf is moving, and the air is like a wet cloth. In the west the cloud is standing up black, with its top spread flat. This will be no ordinary storm. Get off the high ground, away from the water and out from under dead timber.');
    if (sy.phase === 'coldfront' && F > 0.25 * sy.great) say(2, 'It comes through the trees with a noise like a train, and the far side of the clearing is gone.', 'The first gust lays the brush flat. Behind it the whole hillside is roaring.');
    if (sy.phase === 'coldfront' && F > 0.8 * sy.great) { if ((sy.said || 0) < 3) { this.tell(cold ? 'you were out in the great blizzard.' : 'you were out in the great storm.', 'wind'); this.moment('storm'); } say(3, 'It should not be able to get any worse, and it has. You cannot see your own feet. Get out of this wind.', 'It should not be able to get any worse, and it has. Timber is coming down all along the ridge.'); }
    if (sy.phase === 'postfront' && (sy.said || 0) >= 2) say(4, 'It blows itself out. What it leaves is white and dead quiet, and the cold that comes in behind it is worse than the snow.', 'It blows itself out, and everything drips. The creeks will be up for a good while yet.');
  }

  lightningRisk(dt) {
    if (this.env.weather.storm < 0.6 || this.env.indoor) return;
    this.lrT = (this.lrT || 0) - dt;
    if (this.lrT > 0) return;
    this.lrT = 1;
    const P = this.player, info = {};
    sample(P.pos.x, P.pos.z, info);
    if (info.r > 0.62 && info.elev > 0.55 && Math.random() < 0.04) {
      this.toast('Your hair stands on end. The air crackles. MOVE!');
      const x = P.pos.x, z = P.pos.z;
      this.later(1.8, () => { this.lightningTarget = { x, z }; this.env.strike(P, { x, z, d: 0 }); });
    }
  }

  updateMist() {
    const env = this.env, u = this.post.uniforms;
    const dawn = Math.exp(-Math.pow((env.time - env.sunrise - 0.03) / 0.06, 2));
    const humid = clamp(env.rainAccum / 3, 0, 1);
    // radiation fog: clear, calm nights cool the valley floors until fog pools in them by dawn
    const calmClear = (1 - smoothstep(0.15, 0.4, env.weather.wind)) * (1 - smoothstep(0.2, 0.6, env.weather.cloud));
    const nightish = env.isNight ? 0.6 : dawn;
    // smoke from a wildfire drifts and settles into the hollows
    const smoke = this.fire.active ? clamp(1 - this.fire.nearest / 600, 0, 1) * clamp(this.fire.burning.size / 40, 0.2, 1) : 0;
    const target = clamp(0.12 + dawn * 0.6 + calmClear * nightish * 1.1 + humid * 0.35 + env.weather.fog * 2.2 + (env.isNight ? 0.15 : 0) + (env.season === 'autumn' ? 0.15 : 0) + smoke * 1.8, 0, 3.5);
    u.uMist.value += (target - u.uMist.value) * 0.01; if (env.underground) u.uMist.value = 0; // (none of it gets in here; it gathers again as you come out)
    u.uMistY.value = W.lo + 22 + humid * 25 + env.weather.fog * 60 + smoke * 120 - calmClear * nightish * 6;
    // cloud on the ridges: moist air ahead of a front, in the rain, and for a while after it
    const ph = env.syn?.phase, wet = clamp(env.weather.cloud * 1.2 - 0.5, 0, 1) * (0.4 + 0.6 * Math.max(humid, env.weather.rain, ph === 'warmfront' || ph === 'prefront' ? 0.8 : 0));
    const low = clamp(wet + env.weather.fog * 0.5, 0, 1);
    const span = W.hi - W.lo;
    const baseT = lerp(W.hi + 120, W.lo + span * 0.5, low);
    u.uCloudBase.value += (baseT - u.uCloudBase.value) * 0.004;
    u.uCloud.value += ((low > 0.15 ? 0.25 + low * 0.75 : 0) - u.uCloud.value) * 0.004;
    this.inCloud = u.uCloud.value > 0.35 && this.player.pos.y + 1.7 > u.uCloudBase.value + 10;
    const fc = this.scene.fog.color;
    u.uMistCol.value.setRGB(fc.r * 1.25 + 0.04 + smoke * 0.18, fc.g * 1.22 + 0.035 + smoke * 0.06, fc.b * 1.2 + 0.03 - smoke * 0.02);
  }

  updateLights() {
    const P = this.player.pos;
    const cands = [];
    for (const s of this.lightSources) { const d = P.distanceTo(s.pos); if (d < s.range + 40) cands.push([d, s]); }
    for (const f of this.fires) if (f.burn > 0) { const d = P.distanceTo(f.light.pos); if (d < 60) cands.push([d, f.light]); }
    for (const l of this.fire.lights) cands.push([P.distanceTo(l.pos) * 0.5, l]);
    for (const l of this.burns.lights || []) cands.push([P.distanceTo(l.pos) * 0.6, l]);
    if (this.poles.light.intensity) cands.push([P.distanceTo(this.poles.light.pos) * 0.5, this.poles.light]);
    for (const l of this.tools.lights) cands.push([P.distanceTo(l.pos), l]);
    for (const l of this.houseFire.lights) cands.push([P.distanceTo(l.pos) * 0.6, l]);
    cands.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < this.lightPool.length; i++) {
      const L = this.lightPool[i], c = cands[i];
      if (!c) { L.intensity = 0; continue; }
      const s = c[1];
      L.position.copy(s.pos); L.color.copy(s.color); L.distance = s.range;
      L.intensity = s.intensity * (1 + (Math.sin(this.time * 13 + i * 3) * 0.5 + Math.sin(this.time * 31 + i) * 0.3 + (Math.random() - 0.5) * 0.4) * s.flicker);
    }
  }
}

window.game = new Game();
