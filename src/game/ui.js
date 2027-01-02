import { PAD, PAD_CONTROLS, words, keyName, kbd, padSpan } from './padwords.js';
import { CONTROLS, INTRO } from './data.js';
import { Book } from './book.js';
import { MapSheet } from './map.js';
import { SIGNS, LIT, signOf, drawSign } from './mapsigns.js';
import { W } from '../world/worldgen.js';
import { G } from '../render/materials.js';

const $ = (id) => document.getElementById(id);

const BARS = [['health', 'Health'], ['hunger', 'Food'], ['thirst', 'Water'], ['warmth', 'Warmth'], ['energy', 'Energy'], ['stamina', 'Wind'], ['fuel', 'Torch']]; // (wind: your breath, spent running, climbing, swimming)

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
    this.seed = 1; this.wobT = 0;
    this.mode = null;
    this.book = new Book(this);
    this.map = new MapSheet(this);
    this.page = 'pause'; // (which page of the pause menu)
    $('panel').addEventListener('click', (e) => this.onPanelClick(e));
    $('panel').addEventListener('contextmenu', (e) => { const t = e.target.closest('[data-item]'); if (t && this.book.page) this.book.click(t, true); }); // (right click: use it straight off)
    $('panel').addEventListener('input', (e) => { const d = e.target.dataset; if (d.set) this.game.setSetting(d.set, e.target.value); });
    this.keysHint();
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
    if (env.weather.fury > 0.45 && env.weather.rain > 0.3) wname = env.precipSnow ? 'a killing blizzard' : 'a violent storm';
    if ((env.glaze || 0) > 0.15 && env.weather.rain > 0.1) wname = env.load > 0.45 ? 'an ice storm' : 'freezing rain';
    if (env.hailing > 0.15) wname = 'hail'; if (g.twister.on && g.twister.seen > 0.4) wname = 'a tornado';
    const tC = Math.round(g.inCave ? 12 : env.tempAt(P.pos.y));
    // which way the wind is from: it carries your scent, your fire, and the weather
    const WD = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    // (the wind where you are: game/terrainwind.js)
    const lw = g.windVec, lv = Math.hypot(lw.x, lw.z), wa = ((Math.atan2(-lw.x, lw.z) % 6.2832) + 6.2832) % 6.2832;
    const wword = lv < 0.22 ? 'calm' : (lv > 1.6 ? 'strong wind from the ' : lv < 0.45 ? 'a light air from the ' : 'wind from the ') + WD[Math.round(wa / (Math.PI / 4)) % 8];
    const html = `Day ${env.day} · ${env.season}<small>${env.clock} · ${wname} · ${tC}°C · ${g.inCave ? 'still air' : wword}</small>`;
    if (html !== this.lastClock) { $('clock').innerHTML = html; this.lastClock = html; }
    const obj = words(g.objectiveText());
    if (obj !== this.lastObj) { $('objective').innerHTML = obj; this.lastObj = obj; }
    for (const t of this.toastList) { t.life -= dt; if (t.life < 1.2 && !t.fading) { t.fading = true; t.el.style.opacity = 0; } if (t.life < 0) t.el.remove(); }
    this.toastList = this.toastList.filter((t) => t.life >= 0);
    this.drawCompass();
    this.map.update(dt);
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
    text = words(text); key = keyName(key);
    if (text + key === this.lastPrompt) return;
    this.lastPrompt = text + key;
    $('prompt').innerHTML = text ? `<kbd>${key}</kbd>${text}` : '';
  }

  toast(msg, big = false) {
    msg = words(msg);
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
    { const c = g.course, e = c && this.map.reckoned(); if (c) key += 'c' + Math.round(wrap(Math.atan2(c.x - e.x, -(c.z - e.z)) - head) * ppr * 2); }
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
    for (const s of W ? W.sites : []) {
      if (!g.discovered.has(s.id) || s.kind === 'start' || s.kind === 'town') continue;
      const big = s.kind === 'lookout' || s.kind === 'ghosttown' || s.kind === 'quarry';
      if (Math.hypot(s.x - P.pos.x, s.z - P.pos.z) > (big ? 3500 : 1200)) continue;
      const x = Wd / 2 + wrap(Math.atan2(s.x - P.pos.x, -(s.z - P.pos.z)) - head) * ppr;
      if (x > 20 && x < Wd - 20) { const k = signOf(s), S = SIGNS[k]; if (S) drawSign(c, S[3], x, 37, 13, LIT[S[0]], '#120802', 0); }
    }
    const tgt = g.knowsWayOut() ? g.extraction : null;
    if (tgt) {
      const x = Wd / 2 + wrap(Math.atan2(tgt.x - P.pos.x, -(tgt.z - P.pos.z)) - head) * ppr;
      if (x > 20 && x < Wd - 20) { c.fillStyle = '#fff3c0'; c.beginPath(); c.moveTo(x, 31); c.lineTo(x - 5, 37); c.lineTo(x, 43); c.lineTo(x + 5, 37); c.closePath(); c.fill(); }
    }
    // the course you have set on the map, from where you reckon you are
    if (g.course) { const e = this.map.reckoned(), x = Wd / 2 + wrap(Math.atan2(g.course.x - e.x, -(g.course.z - e.z)) - head) * ppr, q = Math.max(20, Math.min(Wd - 20, x)); c.fillStyle = c.strokeStyle = '#ff6a3a'; c.lineWidth = 2; c.beginPath(); if (q === x) { c.moveTo(x, 30); c.lineTo(x, 8); c.stroke(); c.beginPath(); c.moveTo(x, 8); c.lineTo(x + 11, 12); c.lineTo(x, 16); } else { const s = q < x ? 1 : -1; c.moveTo(q + s * 8, 30); c.lineTo(q - s * 3, 24); c.lineTo(q - s * 3, 36); } c.fill(); }
    c.fillStyle = '#ffd37a'; c.beginPath(); c.moveTo(Wd / 2, 32); c.lineTo(Wd / 2 - 4, 39); c.lineTo(Wd / 2 + 4, 39); c.fill();
  }

  show(html, cls = 'paper wob') { const e = $('panelInner'); if (e.className !== cls) e.className = cls; e.innerHTML = html; this.map.shut(); $('panel').classList.remove('hidden'); this.mode = 'panel'; }
  hide() { this.shutBook(); $('panel').classList.add('hidden'); $('dialog').classList.add('hidden'); this.map.shut(); this.mode = null; this.panelKind = null; }
  shutBook() { this.book.markRead(); this.book.page = null; }

  openBook(page) {
    this.shutBook();
    if (page === 'map') { this.openMap(); return; }
    this.panelKind = page; this.book.open(page);
  }
  openInventory() { this.openBook('satchel'); }
  // which keys open what, in the corner of the HUD, and how many notes you have not read
  keysHint() {
    const n = this.book.fresh.size, fresh = n ? ` (${n} new)` : '', html = PAD.using ? `<span class="${n ? 'new' : ''}">${kbd('', '{BACK}')}satchel, bench and journal${fresh}</span><span>${kbd('', '{R3}')}map</span>`
      : `<span><kbd>Tab</kbd>satchel</span><span><kbd>B</kbd>make</span><span class="${n ? 'new' : ''}"><kbd>J</kbd>journal${fresh}</span><span><kbd>M</kbd>map</span><span><kbd>N</kbd>map in hand</span>`;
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
      : `<h3>Paused</h3><p>Day ${g.env.day}, ${g.env.season}. ${(g.distanceWalked / 1000).toFixed(1)} km walked.</p><div class="aim">${words(g.objectiveText())}</div><p class="quiet">The walk is kept when you sleep, and at a dawn by your fire. Save and quit, and you pick up here once.</p><p class="quiet">World ${g.seed}</p>`;
    const tab = (id, name) => `<button class="leaf ${page === id ? 'on' : ''}" data-pause="${id}"><span>${name}</span></button>`;
    this.show(`<div class="page journal pause"><section class="index scroll"><button class="leaf go" data-act="resume"><span>Resume</span><small class="forkeys">Esc</small>${padSpan('{B}').replace(/span/g, 'small')}</button>${tab('pause', 'The walk')}${tab('settings', 'Settings')}${tab('controls', 'How to survive')}<button class="leaf" data-act="title"><span>Save &amp; quit</span></button></section><section class="leafpage scroll">${body}</section></div>`, 'book short');
  }
  controls() {
    return `<div class="controls forkeys">${CONTROLS.map(([k, v]) => `<kbd>${k}</kbd><span>${v}</span>`).join('')}</div>
      <div class="controls forpad">${PAD_CONTROLS.map(([k, v]) => `${kbd('', k)}${padSpan(v)}`).join('')}</div>`;
  }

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
      fire: 'The fire came up the slope faster than you could run.', smoke: 'The smoke had you before the fire could. You lay down in it to get your breath.', bleeding: 'You bled out on the trail.', tree: g.env.load > 0.5 ? 'A tree came down under the ice, and you were where it fell.' : 'A tree came down in the wind.', limb: 'You heard it crack. The limb and the ice on it came down together.', hail: 'There was nothing over your head, and the sky was full of stones.', twister: 'The cloud came down to the ground, and you were in its way.', felled: 'The tree you cut came down where you stood.', power: 'The wire was live.', train: 'You had come all that way to find the railroad, and it found you.',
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

  openMap() { this.shutBook(); $('panel').classList.add('hidden'); this.panelKind = null; this.map.open(); }
}
