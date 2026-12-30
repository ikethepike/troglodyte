import { CONTROLS, INTRO } from './data.js';
import { siteName } from './sitenames.js';
import { Book } from './book.js';
import { W, GRID, HALF } from '../world/worldgen.js';
import { G } from '../render/materials.js';

const $ = (id) => document.getElementById(id);

const BARS = [['health', 'Health'], ['hunger', 'Food'], ['thirst', 'Water'], ['warmth', 'Warmth'], ['energy', 'Energy'], ['stamina', 'Wind'], ['fuel', 'Torch']]; // (wind: your breath, spent running, climbing, swimming)
const GLYPH = { town: '⚑', start: '✕', homestead: '⌂', ghosttown: '⌂⌂', lookout: '♜', still: '♨', camp: '⋀', shack: '⌂', quarry: '⛏', overlook: '△', spring: '◌', falls: '≋', cave: '◖', shelter: '⌒', ford: '⁞', bridge: '⌇', mill: '⊛', beaver: '≈', reservoir: '▤', splashdam: '▥', cokeovens: '∩∩', schoolhouse: '⌂', factory: '▙', tobaccobarn: '⌂', carbank: '▭', fallenbridge: '⌇', cablecar: '⌁' };

export class UI {
  constructor(game) {
    this.game = game;
    this.toastList = [];
    this.bars = {};
    const bw = $('bars');
    for (const [k, label] of BARS) {
      const el = document.createElement('div');
      el.className = 'bar';
      el.innerHTML = `<span>${label}</span><div class="track"><div class="fill"></div></div>`;
      bw.appendChild(el);
      this.bars[k] = { el, fill: el.querySelector('.fill'), label: el.querySelector('span'), last: -1 };
    }
    this.status = document.createElement('div'); this.status.className = 'status'; bw.appendChild(this.status);
    this.compass = $('compass').getContext('2d');
    document.fonts?.ready?.then(() => { this._compassKey = null; }); // (its letters in their own face once it has come)
    // the places' marks are symbols the type has none of: the first time each is drawn the browser looks
    // through the system's fonts for one that has it, a hitch the moment a new kind of place comes on the
    // compass. Drawn once here, where nobody sees it, at the sizes the compass and the map use.
    { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d'), all = Object.values(GLYPH).join('') + '•';
      for (const f of ['15px serif', '22px serif', '30px serif']) { c.font = f; for (const ch of all) c.fillText(ch, 8, 40); } }
    this.seed = 1; this.wobT = 0;
    this.mapImg = null;
    this.mode = null;
    this.book = new Book(this);
    this.page = 'pause'; // (which page of the pause menu)
    $('panel').addEventListener('click', (e) => this.onPanelClick(e));
    $('mapNav').addEventListener('click', (e) => this.onPanelClick(e));
    $('panel').addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-item]'); if (t && this.book.page) this.book.click(t, true); }); // (right click: use it straight off)
    $('panel').addEventListener('input', (e) => { const d = e.target.dataset; if (d.set) this.game.setSetting(d.set, e.target.value); });
    this.keysHint();
    // the pencil: a mark where you click on the map (where you reckon you are, or anything else), rubbed out
    // with a right click
    const toW = (e) => { const r = $('map').getBoundingClientRect(); return { x: -HALF + (e.clientX - r.left) / r.width * HALF * 2, z: -HALF + (e.clientY - r.top) / r.height * HALF * 2 }; };
    $('map').addEventListener('click', (e) => { const g = this.game; if (g.debug?.on) return; const p = toW(e); (g.marks ||= []).push({ x: Math.round(p.x), z: Math.round(p.z) }); if (g.marks.length > 40) g.marks.shift(); this.openMap(); });
    $('map').addEventListener('contextmenu', (e) => { const g = this.game, p = toW(e); let bi = -1, bd = 120; (g.marks || []).forEach((m, i) => { const d = Math.hypot(m.x - p.x, m.z - p.z); if (d < bd) { bd = d; bi = i; } }); if (bi >= 0) { g.marks.splice(bi, 1); this.openMap(); } });
    $('dlgChoices').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && this.dlgCb) this.dlgCb(+b.dataset.i); });
  }

  update(dt) {
    const g = this.game, P = g.player, st = P.stats;
    this.wobT += dt;
    if (this.wobT > 0.125) { this.wobT = 0; this.seed = (this.seed % 97) + 1; $('turb').setAttribute('seed', this.seed); $('turb2').setAttribute('seed', (this.seed * 7) % 97); }
    const lantern = P.useLantern && g.inv.has('lantern');
    for (const [k] of BARS) {
      const b = this.bars[k];
      const v = Math.round(k === 'fuel' && lantern ? st.oil : st[k]);
      if (k === 'fuel') b.label.textContent = lantern ? 'Lamp' : 'Torch';
      if (v !== b.last) { b.last = v; b.fill.style.transform = `scaleX(${Math.max(0, v) / 100})`; b.el.classList.toggle('low', v < 22); }
    }
    this.bars.fuel.el.style.opacity = P.lightLevel ? 1 : 0.45;
    const flags = this.flags();
    const sh = flags.join(' · ');
    if (sh !== this.lastStatus) { this.status.textContent = sh; this.lastStatus = sh; }
    const env = g.env;
    let wname = { clear: 'clear', fog: 'fog', overcast: 'overcast', rain: env.precipSnow ? 'snow' : 'rain', storm: 'thunderstorm', blizzard: 'blizzard', drystorm: 'dry lightning' }[env.kind] || 'clear';
    // a storm is named by what falls where you stand (the front is the same up on the ridge and down in
    // the valley; the snow line between them decides): thundersnow on a cold ridge, heavy rain below one
    if (env.kind === 'storm' || env.kind === 'blizzard') {
      const thunder = (env.weather.storm || 0) > 0.3;
      wname = env.precipSnow ? (thunder ? 'thundersnow' : 'blizzard') : (thunder ? 'thunderstorm' : 'heavy rain');
    }
    if ((env.glaze || 0) > 0.15 && env.weather.rain > 0.1) wname = 'freezing rain';
    const tC = Math.round(g.inCave ? 12 : env.tempAt(P.pos.y));
    // which way the wind is from: it carries your scent, your fire, and the weather
    const WD = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    // (the wind where you are: game/terrainwind.js)
    const lw = g.windVec, lv = Math.hypot(lw.x, lw.z), wa = ((Math.atan2(-lw.x, lw.z) % 6.2832) + 6.2832) % 6.2832;
    const wword = lv < 0.22 ? 'calm' : (lv > 1.6 ? 'strong wind from the ' : lv < 0.45 ? 'a light air from the ' : 'wind from the ') + WD[Math.round(wa / (Math.PI / 4)) % 8];
    const html = `Day ${env.day} · ${env.season}<small>${env.clock} · ${wname} · ${tC}°C · ${g.inCave ? 'still air' : wword}</small>`;
    if (html !== this.lastClock) { $('clock').innerHTML = html; this.lastClock = html; }
    const obj = g.objectiveText();
    if (obj !== this.lastObj) { $('objective').innerHTML = obj; this.lastObj = obj; }
    for (const t of this.toastList) { t.life -= dt; if (t.life < 1.2 && !t.fading) { t.fading = true; t.el.style.opacity = 0; } if (t.life < 0) t.el.remove(); }
    this.toastList = this.toastList.filter((t) => t.life >= 0);
    this.drawCompass();
  }

  // what ails you, in words
  flags() {
    const g = this.game, P = g.player, st = P.stats;
    const flags = [];
    if (P.wet > 0.25) flags.push(P.wet > 0.7 ? 'soaked' : 'damp');
    if (P.numb >= 0.35) flags.push(P.numb >= 0.75 ? 'hands numb' : 'fingers stiff');
    if (P.sprain > 0) flags.push('sprained ankle');
    if (P.bleeding > 0.05) flags.push('bleeding');
    if (g.sick > 0) flags.push('sick');
    if (g.firefight.lungs > 0.2) flags.push(g.firefight.lungs > 0.5 ? 'choking' : 'short of breath');
    if (g.hatch?.bite > 0.25) flags.push(g.hatch.biter);
    if (st.warmth < 25) flags.push('hypothermic');
    return flags;
  }

  prompt(text, key = 'E') {
    if (text + key === this.lastPrompt) return;
    this.lastPrompt = text + key;
    $('prompt').innerHTML = text ? `<kbd>${key}</kbd>${text}` : '';
  }

  toast(msg, big = false) {
    if (this.mode === 'panel' && this.book.page) { this.book.say(msg); return; } // (the book is open over the HUD: it says it itself)
    if (this.toastList.length && this.toastList[this.toastList.length - 1].msg === msg) return;
    const el = document.createElement('div');
    el.className = 'toast' + (big ? ' big' : '');
    el.textContent = msg;
    $('toasts').appendChild(el);
    this.toastList.push({ el, life: big ? 6 : 5.5, msg });
    while (this.toastList.length > 4) this.toastList.shift().el.remove();
  }

  drawCompass() {
    const c = this.compass, g = this.game, P = g.player;
    const Wd = 560;
    const head = -P.yaw, ppr = Wd / Math.PI;
    const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
    // (drawn again only when something on it has moved by half a pixel: the heading, a place's bearing, the way out)
    let key = Math.round(wrap(head) * ppr * 2) + ':' + g.discovered.size;
    for (const s of W ? W.sites : []) {
      if (!g.discovered.has(s.id) || s.kind === 'start' || s.kind === 'town') continue;
      key += ',' + Math.round(wrap(Math.atan2(s.x - P.pos.x, -(s.z - P.pos.z)) - head) * ppr * 2) + (Math.hypot(s.x - P.pos.x, s.z - P.pos.z) > 1200 ? 'f' : '') + (Math.hypot(s.x - P.pos.x, s.z - P.pos.z) > 3500 ? 'F' : '');
    }
    { const t = g.knowsWayOut() ? g.extraction : null; if (t) key += ';' + Math.round(wrap(Math.atan2(t.x - P.pos.x, -(t.z - P.pos.z)) - head) * ppr * 2); }
    if (key === this._compassKey) return;
    this._compassKey = key;
    c.clearRect(0, 0, Wd, 44);
    c.strokeStyle = 'rgba(243,154,44,0.7)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(20, 30); c.lineTo(Wd - 20, 30); c.stroke();
    c.font = '18px "IM Fell English SC", serif'; c.textAlign = 'center';
    for (let a = 0; a < 16; a++) {
      const x = Wd / 2 + wrap((a / 16) * Math.PI * 2 - head) * ppr;
      if (x < 20 || x > Wd - 20) continue;
      c.beginPath(); c.moveTo(x, 30); c.lineTo(x, a % 4 === 0 ? 20 : 25); c.stroke();
    }
    for (const [l, b] of [['N', 0], ['E', Math.PI / 2], ['S', Math.PI], ['W', -Math.PI / 2]]) {
      const x = Wd / 2 + wrap(b - head) * ppr;
      if (x > 20 && x < Wd - 20) { c.fillStyle = l === 'N' ? '#ffd37a' : '#f39a2c'; c.fillText(l, x, 17); }
    }
    c.font = '15px serif';
    for (const s of W ? W.sites : []) {
      if (!g.discovered.has(s.id) || s.kind === 'start' || s.kind === 'town') continue;
      const big = s.kind === 'lookout' || s.kind === 'ghosttown' || s.kind === 'quarry';
      if (Math.hypot(s.x - P.pos.x, s.z - P.pos.z) > (big ? 3500 : 1200)) continue;
      const x = Wd / 2 + wrap(Math.atan2(s.x - P.pos.x, -(s.z - P.pos.z)) - head) * ppr;
      if (x > 20 && x < Wd - 20) { c.fillStyle = '#c86a1c'; c.fillText(GLYPH[s.kind] || '•', x, 44); }
    }
    const tgt = g.knowsWayOut() ? g.extraction : null;
    if (tgt) {
      const x = Wd / 2 + wrap(Math.atan2(tgt.x - P.pos.x, -(tgt.z - P.pos.z)) - head) * ppr;
      if (x > 20 && x < Wd - 20) { c.fillStyle = '#fff3c0'; c.beginPath(); c.moveTo(x, 31); c.lineTo(x - 5, 37); c.lineTo(x, 43); c.lineTo(x + 5, 37); c.closePath(); c.fill(); }
    }
    c.fillStyle = '#ffd37a'; c.beginPath(); c.moveTo(Wd / 2, 32); c.lineTo(Wd / 2 - 4, 39); c.lineTo(Wd / 2 + 4, 39); c.fill();
  }

  show(html, cls = 'paper wob') { const e = $('panelInner'); if (e.className !== cls) e.className = cls; e.innerHTML = html; $('mapScreen').classList.add('hidden'); $('panel').classList.remove('hidden'); this.mode = 'panel'; }
  hide() { this.shutBook(); $('panel').classList.add('hidden'); $('dialog').classList.add('hidden'); $('mapScreen').classList.add('hidden'); this.mode = null; this.panelKind = null; }
  shutBook() { this.book.markRead(); this.book.page = null; }

  openBook(page) {
    this.shutBook();
    if (page === 'map') { $('panel').classList.add('hidden'); this.panelKind = null; this.openMap(); return; }
    this.panelKind = page; this.book.open(page);
  }
  openInventory() { this.openBook('satchel'); }
  // which keys open what, in the corner of the HUD, and how many notes you have not read
  keysHint() {
    const n = this.book.fresh.size, html = `<span><kbd>Tab</kbd>satchel</span><span><kbd>B</kbd>make</span><span class="${n ? 'new' : ''}"><kbd>J</kbd>journal${n ? ` (${n} new)` : ''}</span><span><kbd>M</kbd>map</span>`;
    if (html !== this.lastKeys) { $('keys').innerHTML = html; this.lastKeys = html; }
  }

  // The almanac: where the year stands, and what you know how to read in it today. Every line past the
  // first is a field note put to work: you are told the sap is running only once you know what makes it
  // run. Nothing here is hidden knowledge of the simulation; it is what a person who knew the signs
  // would say on stepping out of the door.
  almanac() {
    const g = this.game, env = g.env, has = (n) => g.notes?.has(n), W_ = env.weather, y = env.year ?? 0, fr = y % 1, out = [];
    const sn = ['spring', 'summer', 'autumn', 'winter'][Math.floor(y) % 4], nx = ['summer', 'autumn', 'winter', 'spring'][Math.floor(y) % 4];
    const left = Math.max(1, Math.ceil((1 - fr) * 6)), ph = env.moonPhase ?? 0;
    const moon = ph < 0.03 || ph > 0.97 ? 'no moon' : ph < 0.22 ? 'a new crescent' : ph < 0.28 ? 'a half moon, waxing' : ph < 0.47 ? 'a moon near full' : ph < 0.53 ? 'the full moon' : ph < 0.72 ? 'a moon past full' : ph < 0.78 ? 'a half moon, waning' : 'an old crescent, up before dawn';
    const head = `${fr < 0.33 ? 'Early' : fr < 0.67 ? 'High' : 'Late'} ${sn}: ${left} ${left > 1 ? 'days' : 'day'} to ${nx}. Tonight, ${moon}.`;
    const T = env.valleyTemp ?? 10, bare = G.uBare.value, phz = env.syn?.phase;
    if (has('swallows') || has('geese')) { if (phz === 'prefront' || phz === 'warmfront') out.push('The air has gone soft and the birds are feeding low. Weather is coming.'); else if (phz === 'postfront') out.push('The wind is round in the north-west behind the front. It will clear and turn cold.'); }
    if (has('sugar') && bare > 0.6) out.push((g.work?.running?.(g.player.pos.y) || 0) > 0 ? 'A freeze and now a thaw: the sap is running in the maples.' : sn === 'winter' || sn === 'spring' ? 'The woods are bare, but the sap wants a freezing night and a thawing day.' : 'A thin fall run of sap is possible after a frost.');
    if (has('beeline')) { const b = g.work?.bloom?.() || 0; if (b > 0.2) out.push(T > 12 && W_.rain < 0.05 ? 'The open ground is in flower and the bees are working it.' : 'There is bloom on the open ground, when it is warm and dry enough for bees.'); }
    if (has('acorn') && (sn === 'summer' || sn === 'autumn')) { const m = g.eco?.mast?.() ?? 0.5; out.push(m > 0.65 ? 'The oaks are loaded this year. The game will be under them come fall.' : m < 0.35 ? 'The oaks have next to nothing on them. A lean fall for everything that eats acorns.' : 'A middling year for acorns.'); }
    if (has('morel') && sn === 'spring') out.push('Morel time in the damp woods' + ((g.fire?.state || []).includes?.(2) ? ', and thick where the fire went.' : '.'));
    if (has('ramps') && sn === 'spring') out.push('Ramps are up in the rich coves, before the leaves close over.');
    if (has('blackberry') && sn === 'summer') out.push('Blackberries are ripe along the old fields and the scars.');
    if (has('pawpaw') && sn === 'autumn') out.push('Pawpaws are dropping in the creek bottoms.');
    if (has('persimmon') && (sn === 'autumn' || sn === 'winter')) out.push(g.forage?.frosted ? 'There has been a frost: the persimmons are sweet.' : 'Persimmons hang ripe to look at, and will pucker your mouth until a frost.');
    if (has('hatch') && sn !== 'winter') out.push(T > 8 && T < 27 && W_.wind < 0.4 && W_.rain < 0.25 ? 'A mild still day. If it holds, there will be flies on the water at dusk and trout up for them.' : 'No hatch to speak of this evening: ' + (T <= 8 ? 'the water is too cold.' : T >= 27 ? 'it is too hot.' : 'the weather is against it.'));
    if (has('wetwood') && (g.work?.damp || 0) > 0.45) out.push('The down wood is soaked through. Burn what was cut standing, or split out the dry heart.');
    if (has('ice') && (env.ice || 0) > 0.5) out.push(`There is ice on the still water, ${Math.round(env.ice)} cm of it or so${env.ice < 8 ? ', and none of it to be trusted' : ''}.`);
    if ((has('south') || has('sun')) && (env.snowCover || 0) > 0.1) out.push('Snow is going from the south slopes first and lying on in the north coves.');
    if (has('geese') && ((y > 2.2 && y < 3.0) || y > 3.8 || y < 0.4)) out.push(y > 2.2 && y < 3.0 ? 'The geese are going south down the big river.' : 'The geese are coming back north.');
    if (has('rainfire') && (phz === 'prefront' || phz === 'warmfront' || W_.rain > 0.2)) out.push('Rain, or rain coming. A fire wants a roof over it tonight.');
    if (has('footing')) { if ((env.glaze || 0) > 0.1) out.push('Everything is glazed with ice. The steep ground is not to be hurried on.'); else if (G.uWet.value > 0.3 && Math.max(G.uAutumn.value * 0.8, bare) > 0.4) out.push('Wet leaves on the hillsides today. Mind your feet going down.'); }
    if (has('slide') && (g.slides?.soil || 0) > 0.62) out.push((g.slides.soil > 0.72 ? 'The ground is soaked through and the springs are running out of the hillsides. ' : 'The ground has taken a deal of water. ') + 'The steep hollows could let go: keep out from under them.');
    if (has('rattler') && g.snakes) out.push(g.snakes.outlook());
    if (has('folk')) out.push({ spring: 'The still up some dark hollow will be running again on quiet nights.', summer: 'Late in the summer the sang diggers come into the coves.', autumn: 'Hunters will be camped on the gaps, and the diggers still about.', winter: 'Only a trapper would be out in this, down by the beaver water.' }[sn]);
    if (env.drynessAt(g.player.pos.x, g.player.pos.z) > 0.75 && (bare > 0.5 || sn === 'summer')) out.push('It is dry, and the woods would burn.');
    return { head, out };
  }

  // Esc: a short list on the left, what it opens on the right. Esc again and you are walking.
  openPause(page = 'pause') {
    this.shutBook();
    this.panelKind = 'pause'; this.page = page;
    const g = this.game, s = g.settings;
    const range = (k, name, v, min = 0, max = 1) => `<label class="set"><span>${name}</span><input type="range" min="${min}" max="${max}" step="0.05" value="${v}" data-set="${k}"></label>`;
    const pick = (k, name, opts, on) => `<label class="set"><span>${name}</span><select data-set="${k}">${opts.map((q) => `<option ${q === on ? 'selected' : ''}>${q}</option>`).join('')}</select></label>`;
    const body = page === 'settings' ? `<h3>Settings</h3>
        <h4>Play</h4>${range('sens', 'Mouse sensitivity', s.sens, 0.3, 2.5)}${range('vol', 'Volume', s.vol)}${pick('glance', 'Turn to what you learn from', ['on', 'off'], s.glance !== false ? 'on' : 'off')}${pick('folk', 'Other people in the hills', ['off', 'on'], s.folk ? 'on' : 'off')}
        <h4>Picture</h4>${pick('quality', 'Quality', ['low', 'medium', 'high'], s.quality)}${range('ink', 'Ink strength', s.ink)}${range('color', 'Colour', s.color ?? 0.65)}${range('contrast', 'Contrast', s.contrast ?? 0.5)}${range('hatch', 'Hatching', s.hatch ?? 0.5)}${range('flash', 'Lightning flash', s.flash ?? 1)}`
      : page === 'controls' ? `<h3>How to survive</h3>${this.controls()}`
      : `<h3>Paused</h3><p>Day ${g.env.day}, ${g.env.season}. ${(g.distanceWalked / 1000).toFixed(1)} km walked.</p><div class="aim">${g.objectiveText()}</div><p class="quiet">The walk is kept when you sleep, and at a dawn by your fire. Save and quit, and you pick up here once.</p><p class="quiet">World ${g.seed}</p>`;
    const tab = (id, name) => `<button class="leaf ${page === id ? 'on' : ''}" data-pause="${id}"><span>${name}</span></button>`;
    this.show(`<div class="page journal pause"><section class="index scroll"><button class="leaf go" data-act="resume"><span>Resume</span><small>Esc</small></button>${tab('pause', 'The walk')}${tab('settings', 'Settings')}${tab('controls', 'How to survive')}<button class="leaf" data-act="title"><span>Save &amp; quit</span></button></section><section class="leafpage scroll">${body}</section></div>`, 'book short');
  }
  controls() { return `<div class="controls">${CONTROLS.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>`; }

  openControls() {
    this.panelKind = 'controls';
    this.show(`<div class="page single"><section class="leafpage scroll"><h3>How to survive</h3>${this.controls()}
      <h4>The ways of the backcountry</h4><p>Cold kills faster than hunger. Wet clothes kill faster than cold.<br>
      Fire answers most things — tinder, sticks, stones and a dry match.<br>Creeks rise in rain; a hollow can flood in minutes. Climb out of it.<br>
      Dry lightning and wind spread wildfire. Rivers and bare rock stop it.<br>Black bears mostly leave you be. Don't run. Don't corner one.</p></section></div>
      <div class="close"><button data-act="closeTitle">Back</button></div>`, 'book short');
  }

  openIntro(cb) {
    this.panelKind = 'intro';
    this.introCb = cb;
    this.show(`<div class="intro">${INTRO(this.game.env.season)}</div><div class="close"><button data-act="intro">Start walking</button></div>`);
  }

  openSleep(cb) {
    this.panelKind = 'sleep';
    this.sleepCb = cb;
    const night = this.game.env.isNight;
    this.show(`<h3>Rest</h3><div class="sub">${this.game.sleepAdvice()}</div>
      <div class="close"><button data-sleep="2">Doze 2 hours</button><button data-sleep="5">Sleep 5 hours</button>${night ? '<button data-sleep="dawn">Sleep till dawn</button>' : ''}<button data-act="close">Not now</button></div>`);
  }

  openDeath(cause) {
    const g = this.game;
    this.panelKind = 'death';
    const why = {
      cold: 'The cold got into you, and you lay down to rest, and that was all.', hunger: 'You ran out of everything a body runs on.',
      thirst: 'Water all around these mountains, and you could not get enough of it.', fall: 'The mountain threw you down.', plunge: 'You fell too far, and the water was no softer than the ground.',
      lightning: 'Lightning found you on the ridge.', coyote: 'The pack came in out of the dark, and you had nothing left to keep them off.', slide: 'The hillside let go under you and took you down with it.', drown: 'The water took you downstream.', drift: 'The flood was full of timber, and a log of it found you.', blackdamp: 'The air in the old workings had nothing in it. You sat down to get your breath.', rapids: 'The river beat you against its rocks.', strainer: 'The river went through the fallen tree, and you did not.', bear: 'You surprised a bear.', snake: 'A snake, and then you ran on it.',
      fire: 'The fire came up the slope faster than you could run.', smoke: 'The smoke had you before the fire could. You lay down in it to get your breath.', bleeding: 'You bled out on the trail.', tree: 'A dead tree came down in the wind.', felled: 'The tree you cut came down where you stood.', power: 'The wire was live.', train: 'You had come all that way to find the railroad, and it found you.',
    }[cause] || 'The mountains kept you.';
    const told = g.telling?.() || [];
    this.show(`<h3>You did not make it out.</h3><div class="sub" style="font-size:22px">${why}</div>
      ${told.length ? `<div class="sub telling">${told.map((l) => `<div>${l}</div>`).join('')}</div>` : ''}
      <div class="sub">Day ${g.env.day} · ${(g.distanceWalked / 1000).toFixed(1)} km walked · ${(g.distToExtraction() / 1000).toFixed(1)} km from the railroad as the crow flies.</div>
      ${g.notes?.size ? `<div class="sub"><i>What the country taught you goes with you: ${g.notes.size} field note${g.notes.size === 1 ? '' : 's'}.</i></div>` : ''}
      <div class="close">${g.hasRest() ? '<button data-act="load">Wake at your last rest</button>' : ''}<button data-act="retry">Same mountains, again</button><button data-act="newworld">New mountains</button></div>`);
  }

  openVictory() {
    const g = this.game;
    this.panelKind = 'victory';
    this.show(`<h3>The train stops for you.</h3><div class="intro">The brakeman looks you up and down — the mud, the smoke, the days in your eyes — and hauls you up into the car without a word.

You came ${(g.distanceWalked / 1000).toFixed(1)} kilometres through the mountains in ${g.env.day} days, in the ${g.env.season}.</div>
      ${(() => { const told = g.telling?.('and on the last of it the train stopped for you.') || []; return told.length ? `<div class="sub telling">${told.map((l) => `<div>${l}</div>`).join('')}</div>` : ''; })()}
      <div class="close"><button data-act="freeplay">Stay in the mountains</button><button data-act="newworld">New mountains</button></div>`);
  }

  onPanelClick(e) {
    const g = this.game;
    const t = e.target.closest('button');
    if (!t || t.disabled) return;
    g.audio.ui();
    if (t.dataset.page) { g.openBook(t.dataset.page); return; }
    if (t.dataset.pause) { this.openPause(t.dataset.pause); return; }
    if (this.book.page) {
      // (a second click on the same thing soon after the first uses it; the page is drawn afresh between, so the browser sees no double click)
      const now = performance.now(), again = t.dataset.item && this.lastPick === t.dataset.item && now - this.lastPickT < 400;
      this.lastPick = again ? null : t.dataset.item; this.lastPickT = now;
      if (this.book.click(t, again)) return;
    }
    if (t.dataset.sleep) { const v = t.dataset.sleep; this.hide(); this.sleepCb?.(v === 'dawn' ? 'dawn' : +v); return; }
    const a = t.dataset.act;
    if (a === 'close' || a === 'resume' || a === 'freeplay') g.closeMenus();
    else if (a === 'title') g.toTitle();
    else if (a === 'closeTitle') this.hide();
    else if (a === 'intro') { this.hide(); this.introCb?.(); }
    else if (a === 'load') g.loadGame(this.panelKind === 'death');
    else if (a === 'retry') g.restart(g.seed);
    else if (a === 'newworld') g.restart(null);
  }

  // ------------------------------------------------------------ map: hillshade from the real heightfield
  buildMap() {
    const res = 300, H = W.H;
    const cv = document.createElement('canvas'); cv.width = res; cv.height = res;
    const cx = cv.getContext('2d');
    const img = cx.createImageData(res, res);
    const idx = (i, j) => Math.min(GRID - 1, Math.floor(j / res * GRID)) * GRID + Math.min(GRID - 1, Math.floor(i / res * GRID));
    const cell = (HALF * 2) / res;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const o = (j * res + i) * 4, k = idx(i, j);
      const h = H[k], hl = H[idx(Math.max(0, i - 1), j)], hr = H[idx(Math.min(res - 1, i + 1), j)], hu = H[idx(i, Math.max(0, j - 1))], hd = H[idx(i, Math.min(res - 1, j + 1))];
      const sh = Math.max(0, Math.min(1, 0.55 + ((hl - hr) * 0.7 + (hu - hd) * 0.7) / (2 * cell) * 0.9));
      const t = sh * (0.4 + 0.6 * (h - W.lo) / (W.hi - W.lo));
      let r = 8 + t * 230, g2 = 2 + t * 110 * t + t * 20, b = 1 + t * 30 * t;
      if (Math.floor(h / 40) !== Math.floor(hr / 40) || Math.floor(h / 40) !== Math.floor(hd / 40)) { r = Math.min(255, r + 60); g2 = Math.min(255, g2 + 40); }
      if (W.lakeId[k] >= 0) { r = 110; g2 = 170; b = 200; }
      img.data[o] = r; img.data[o + 1] = g2; img.data[o + 2] = b; img.data[o + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    cx.strokeStyle = 'rgba(120,180,215,0.9)';
    for (const rv of W.rivers) {
      const w = rv[rv.length - 1].w;
      if (w < 1.4) continue;
      cx.lineWidth = Math.min(3, w / 4);
      cx.beginPath();
      rv.forEach((p, i) => { const x = (p.x + HALF) / (HALF * 2) * res, y = (p.z + HALF) / (HALF * 2) * res; if (i) cx.lineTo(x, y); else cx.moveTo(x, y); });
      cx.stroke();
    }
    // old roads
    cx.strokeStyle = 'rgba(235,200,140,0.8)'; cx.lineWidth = 1.2;
    for (const t of W.roads || []) { cx.beginPath(); t.forEach((p, i) => { const x = (p.x + HALF) / (HALF * 2) * res, y = (p.z + HALF) / (HALF * 2) * res; if (i) cx.lineTo(x, y); else cx.moveTo(x, y); }); cx.stroke(); }
    // the railroad: a hard line with cross-ties
    if (W.rail?.length > 1) {
      const P = W.rail.map((p) => [(p.x + HALF) / (HALF * 2) * res, (p.z + HALF) / (HALF * 2) * res]);
      cx.strokeStyle = 'rgba(40,28,18,0.95)'; cx.lineWidth = 1.6;
      // (through a tunnel the line is dashed, as on a railroad map, and has no ties drawn across it)
      for (let i = 1; i < P.length; i++) { const tun = W.rail[i - 1].tun && W.rail[i].tun; cx.setLineDash(tun ? [3, 2.5] : []); cx.beginPath(); cx.moveTo(P[i - 1][0], P[i - 1][1]); cx.lineTo(P[i][0], P[i][1]); cx.stroke(); }
      cx.setLineDash([]);
      cx.lineWidth = 1;
      for (let i = 1; i < P.length - 1; i += 3) { if (W.rail[i].tun) continue; const [x0, y0] = P[i - 1], [x1, y1] = P[i + 1], l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l * 2.2, ny = (x1 - x0) / l * 2.2; cx.beginPath(); cx.moveTo(P[i][0] - nx, P[i][1] - ny); cx.lineTo(P[i][0] + nx, P[i][1] + ny); cx.stroke(); }
    }
    // the power line: a thin straight line, a dot at each pole
    if (W.power) {
      const S = (v) => (v + HALF) / (HALF * 2) * res; cx.strokeStyle = 'rgba(40,28,18,0.6)'; cx.fillStyle = 'rgba(40,28,18,0.85)'; cx.lineWidth = 0.7;
      cx.beginPath(); W.power.pts.forEach((p, i) => (i ? cx.lineTo(S(p.x), S(p.z)) : cx.moveTo(S(p.x), S(p.z)))); cx.stroke(); for (const p of W.power.poles) cx.fillRect(S(p.x) - 0.8, S(p.z) - 0.8, 1.6, 1.6);
    }
    // game trails, faint and dotted
    cx.strokeStyle = 'rgba(230,190,120,0.55)'; cx.lineWidth = 0.8; cx.setLineDash([1.5, 2]);
    for (const t of W.trails || []) {
      cx.beginPath();
      t.forEach((p, i) => { const x = (p.x + HALF) / (HALF * 2) * res, y = (p.z + HALF) / (HALF * 2) * res; if (i) cx.lineTo(x, y); else cx.moveTo(x, y); });
      cx.stroke();
    }
    cx.setLineDash([]);
    this.mapImg = cv;
  }

  openMap() {
    const g = this.game;
    this.mode = 'map';
    $('mapNav').innerHTML = this.book.nav('map');
    $('mapScreen').classList.remove('hidden');
    const c = $('map').getContext('2d');
    const S = 900;
    c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
    if (this.mapImg) c.drawImage(this.mapImg, 0, 0, S, S);
    // only what you have seen: the rest of the sheet is blank
    const seen = g.nav.seen, dl = g.debug?.layer || 0, LN = g.debug?.constructor.LAYERS || [];
    if (dl && LN[dl] !== 'reveal all') c.drawImage(g.debug.layerImage(LN[dl]), 0, 0, S, S);
    if (seen && !dl) {
      const mk = this.fogCv || (this.fogCv = document.createElement('canvas'));
      mk.width = GRID; mk.height = GRID;
      const mc = mk.getContext('2d'), im = mc.createImageData(GRID, GRID);
      for (let k = 0; k < seen.length; k++) {
        const o = k * 4;
        if (seen[k]) { im.data[o + 3] = 0; continue; }
        const n = ((k * 2654435761) >>> 24) & 15;
        im.data[o] = 14 + n; im.data[o + 1] = 9 + (n >> 1); im.data[o + 2] = 6; im.data[o + 3] = 255;
      }
      mc.putImageData(im, 0, 0);
      c.imageSmoothingEnabled = true;
      c.drawImage(mk, 0, 0, S, S);
    }
    const toS = (x, z) => [(x + HALF) / (HALF * 2) * S, (z + HALF) / (HALF * 2) * S];
    c.textAlign = 'center';
    for (const s of W.sites) {
      if (!g.discovered.has(s.id) && s.kind !== 'start') continue;
      const [sx, sy] = toS(s.x, s.z);
      c.fillStyle = s.kind === 'town' ? '#fff3c0' : '#ffd37a'; c.font = s.kind === 'town' ? '30px serif' : '22px serif';
      c.fillText(GLYPH[s.kind] || '•', sx, sy + 8);
      if (s.kind === 'town' || s.kind === 'ghosttown' || s.kind === 'lookout' || s.kind === 'quarry' || s.kind === 'falls' || s.kind === 'ford' || s.kind === 'mill' || s.kind === 'reservoir') {
        c.font = 'italic 17px "IM Fell English", serif'; c.fillStyle = '#f39a2c'; c.strokeStyle = '#000'; c.lineWidth = 4;
        const n = siteName(s), hw = c.measureText(n).width / 2 + 6, lx = Math.max(hw, Math.min(S - hw, sx)), ly = sy < 34 ? sy + 28 : sy - 14; c.strokeText(n, lx, ly); c.fillText(n, lx, ly); // (kept on the sheet)
      }
    }
    for (const f of g.fires) if (f.burn > 0 && (!f.folk || f.folk.met)) { const [sx, sy] = toS(f.x, f.z); c.fillStyle = '#ffb347'; c.beginPath(); c.arc(sx, sy, 4, 0, 7); c.fill(); }
    if (g.fire.active) {
      c.fillStyle = 'rgba(255,90,20,0.85)';
      for (const b of g.fire.burning.values()) { const [sx, sy] = toS(b.x, b.z); c.fillRect(sx - 1.5, sy - 1.5, 3, 3); }
    }
    // your trail: pale by day, blue in the dark, grey and broken in the rain
    c.lineWidth = 1.8;
    for (let i = 1; i < g.trail.length; i++) {
      const [ax, az] = g.trail[i - 1], [bx, bz, f = 0] = g.trail[i]; const [sx, sy] = toS(ax, az), [tx, ty] = toS(bx, bz);
      if (Math.hypot(tx - sx, ty - sy) > 40) continue;
      c.strokeStyle = f & 2 ? 'rgba(170,175,185,0.8)' : f & 1 ? 'rgba(110,150,255,0.85)' : 'rgba(255,243,192,0.65)';
      c.setLineDash(f & 2 ? [2, 4] : [4, 4]); c.beginPath(); c.moveTo(sx, sy); c.lineTo(tx, ty); c.stroke();
    }
    c.setLineDash([]);
    // and where things happened on it
    c.font = '15px serif'; c.textAlign = 'center';
    for (const e of g.story || []) if (e.kind !== 'note') { const [sx, sy] = toS(e.x, e.z); c.fillStyle = e.kind === 'hurt' || e.kind === 'bear' || e.kind === 'slide' || e.kind === 'flood' ? '#ff7a4a' : '#ffe9a8'; c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeText('✦', sx, sy + 5); c.fillText('✦', sx, sy + 5); }
    // your pencil marks
    c.font = 'italic 15px "IM Fell English", serif'; c.textAlign = 'left';
    for (const m of g.marks || []) { const [mx, my] = toS(m.x, m.z); c.strokeStyle = '#2a1a0c'; c.lineWidth = 3; c.beginPath(); c.moveTo(mx - 6, my - 6); c.lineTo(mx + 6, my + 6); c.moveTo(mx + 6, my - 6); c.lineTo(mx - 6, my + 6); c.stroke(); c.strokeStyle = '#e8d8b0'; c.lineWidth = 1.4; c.stroke(); }
    // where you think you are: sure at a fix, a widening circle by dead reckoning since
    const P = g.player, Rk = g.reck, rr = g.reckonR?.() ?? 0;
    const [px, py] = Rk ? toS(Rk.ex, Rk.ez) : toS(P.pos.x, P.pos.z), rS = rr / (HALF * 2) * S;
    if (rS > 4) { c.strokeStyle = 'rgba(255,243,192,0.75)'; c.lineWidth = 1.5; c.setLineDash([3, 5]); c.beginPath(); c.arc(px, py, rS, 0, 7); c.stroke(); c.setLineDash([]); }
    c.save(); c.translate(px, py); c.rotate(-P.yaw);
    c.fillStyle = '#fff3c0'; c.strokeStyle = '#000'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(0, -14); c.lineTo(-8, 9); c.lineTo(0, 4); c.lineTo(8, 9); c.closePath(); c.stroke(); c.fill();
    c.restore();
    if (rS > 4) { c.font = 'italic 15px "IM Fell English", serif'; c.textAlign = 'center'; c.fillStyle = '#ffd37a'; c.strokeStyle = '#000'; c.lineWidth = 4; const t = 'somewhere about here, by your reckoning', tw = c.measureText(t).width; // (kept on the sheet: below the circle, or above it near the bottom edge)
      const lx = Math.max(tw / 2 + 8, Math.min(S - tw / 2 - 8, px)), ly = py + rS + 16 < S - 8 ? py + rS + 16 : Math.max(20, py - rS - 8); c.strokeText(t, lx, ly); c.fillText(t, lx, ly); }
    c.font = '32px "IM Fell English SC", serif'; c.fillStyle = '#ffd37a'; c.textAlign = 'left'; c.strokeStyle = '#000'; c.lineWidth = 5;
    c.strokeText('The Backcountry', 30, 50); c.fillText('The Backcountry', 30, 50);
    c.font = 'italic 17px "IM Fell English", serif'; c.fillStyle = '#c06a1e';
    if (dl) { c.fillStyle = '#9fe'; c.fillText(`debug layer ${dl}: ${LN[dl]}   (1–7 layers, 0 off)`, 32, 100); c.fillStyle = '#c06a1e'; }
    c.fillText('click: a pencil mark · right-click: rub one out', 32, 98);
    c.fillText(`world ${g.seed} · N is up · ` + (g.knowsWayOut() ? `${(g.distToExtraction() / 1000).toFixed(1)} km to the railroad` : 'the railroad: not yet sighted — look out from high ground (Q)'), 32, 76);
  }
}
