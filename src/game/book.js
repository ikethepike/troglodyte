// What you carry, what you can make, and what you have written down: three pages of one book, each on its own
// key. (The map has a tab here but is no page of it: it is a sheet of its own, map.js.) A page fills a fixed frame and never grows past it: lists scroll inside their
// own columns, and the buttons stay where they are. What a page answers ("You eat...") is said at its foot.
//   Tab / I  the satchel     B  the bench     J  the journal     M  the map (map.js)
//   arrows pick, Enter does it, Q and E turn the page, the page's own key or Esc shuts the book
import { NOTES, ITEMS, RECIPES } from './data.js';
import { POCKETS, WEAR, HAND, BENCH, MAKES, WHERE, CHAPTERS } from './bookdata.js';
import { drawing } from './icons.js';
import { words, kbd } from './padwords.js';
import { W } from '../world/worldgen.js';
import { siteName } from './sitenames.js';

export const PAGES = [['satchel', 'Satchel', 'Tab'], ['make', 'Make & Mend', 'B'], ['journal', 'Journal', 'J'], ['map', 'Map', 'M']];
const STANDING = [['health', 'Health'], ['hunger', 'Food'], ['thirst', 'Water'], ['warmth', 'Warmth'], ['energy', 'Energy']];
const VERB = { eat: 'Eat', drink: 'Drink', apply: 'Use', set: 'Set it here', hang: 'Hang it here' };
const OUTSIDE = new Set(['set', 'hang']); // (done out in the world: the book shuts first)
const RECIPE = Object.fromEntries(RECIPES.map((r) => [r.id, r]));
const MAKER = {}; for (const r of RECIPES) if (MAKES[r.id]?.out) MAKER[MAKES[r.id].out[0]] ??= r.id;
const KINDS = { hurt: 'bad', bear: 'bad', slide: 'bad', flood: 'bad', note: 'note' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);

export class Book {
  constructor(ui) {
    this.ui = ui; this.game = ui.game;
    this.page = null;
    this.item = null; this.pocket = 'all';
    this.recipe = null; this.bench = 'all'; this.order = [];
    this.leaf = 'today';
    this.fresh = new Set(); // notes learned and not yet read
    this.said = '';
  }

  nav(on) {
    return `<nav class="tabs">${kbd('', '{LB}')}${PAGES.map(([id, name, key]) => `${id === 'map' ? kbd('', '{RB}') : ''}<button class="tab ${id === on ? 'on' : ''}" data-page="${id}">${drawing('p_' + id)}<span>${name}</span>${kbd(key, id === 'map' ? '{R3}' : '')}${id === 'journal' && this.fresh.size ? `<i class="fresh">${this.fresh.size}</i>` : ''}</button>`).join('')}<button class="tab shut" data-act="close"><span>Close</span>${kbd('Esc', '{B}')}</button></nav>`;
  }

  open(page) {
    this.page = page; this.said = '';
    if (page === 'make') this.sortBench();
    this.render(true);
  }
  say(msg) { this.said = msg; const e = document.getElementById('bookSay'); if (e) e.textContent = msg; }

  // drawn afresh whole; each column keeps its place unless the page is new
  render(fresh = false) {
    const inner = document.getElementById('panelInner'), at = {};
    if (!fresh) inner.querySelectorAll('[data-keep]').forEach((e) => { at[e.dataset.keep] = e.scrollTop; });
    this.ui.show(`${this.nav(this.page)}<div class="page ${this.page}">${this[this.page]()}</div><div class="say" id="bookSay" aria-live="polite"></div>`, 'book');
    this.say(this.said);
    inner.querySelectorAll('[data-keep]').forEach((e) => { if (at[e.dataset.keep]) e.scrollTop = at[e.dataset.keep]; });
    if (fresh) inner.querySelector('.pick.on')?.scrollIntoView({ block: 'nearest' });
  }

  // ------------------------------------------------------------------ the satchel
  shown() {
    const g = this.game;
    return POCKETS.map(([id, name, ks]) => [id, name, ks.filter((k) => g.inv.has(k))]).filter(([id, , ks]) => ks.length && (this.pocket === 'all' || this.pocket === id));
  }
  satchel() {
    const g = this.game;
    if (this.pocket !== 'all' && !this.shown().length) this.pocket = 'all';
    const pockets = this.shown(), ks = pockets.flatMap((p) => p[2]);
    // (what you were looking at is used up: the next thing along from where it was)
    if (!ks.includes(this.item)) this.item = ks[Math.min(this.itemAt || 0, ks.length - 1)] ?? null;
    this.itemAt = Math.max(0, ks.indexOf(this.item));
    const have = new Set(POCKETS.filter(([, , l]) => l.some((k) => g.inv.has(k))).map((p) => p[0]));
    const chips = `<div class="chips"><button class="chip ${this.pocket === 'all' ? 'on' : ''}" data-pocket="all">Everything</button>${POCKETS.filter((p) => have.has(p[0])).map(([id, name]) => `<button class="chip ${this.pocket === id ? 'on' : ''}" data-pocket="${id}">${name}</button>`).join('')}</div>`;
    const grid = pockets.map(([, name, l]) => `<h4>${name}</h4><div class="grid">${l.map((k) => this.slot(k)).join('')}</div>`).join('') || '<p class="quiet">Your satchel is empty. Look for sticks and stones on the forest floor.</p>';
    return `<aside class="you">${this.you()}</aside>
      <section class="list">${chips}<div class="scroll" data-keep="grid">${grid}</div></section>
      <section class="card">${this.item ? this.itemCard(this.item) : ''}</section>`;
  }
  slot(k) {
    const g = this.game, n = g.inv.count(k), worn = g.worn.has(k), held = HAND[k] && g.hotbar.held === HAND[k];
    return `<button class="slot pick ${k === this.item ? 'on' : ''} ${worn ? 'worn' : ''}" data-item="${k}" title="${ITEMS[k].name}">${drawing(k)}<span class="nm">${ITEMS[k].name}</span>${n > 1 ? `<b>${n}</b>` : ''}${worn ? '<i>worn</i>' : held ? '<i>in hand</i>' : ''}</button>`;
  }
  you() {
    const g = this.game, st = g.player.stats;
    const smell = g.scentNow();
    return `<h4>You</h4>${STANDING.map(([k, n]) => `<div class="stand ${st[k] < 22 ? 'low' : ''}"><span>${n}</span><div><i style="width:${Math.max(0, Math.min(100, st[k]))}%"></i></div></div>`).join('')}
      <p class="quiet">${this.ui.flags().join(' · ') || 'Sound in wind and limb.'}</p>
      <h4>Wearing</h4><div class="wear">${WEAR.map(([k, where]) => { const on = g.worn.has(k), has = g.inv.has(k); return `<button class="peg ${on ? 'on' : ''}" ${has ? `data-item="${k}"` : 'disabled'} title="${has ? `${ITEMS[k].name}${on ? '' : ' (in the satchel, not on)'}` : 'Nothing to wear here'}">${drawing(k)}<span>${where}</span></button>`; }).join('')}</div>
      <p class="quiet">Warmth of your clothes: <b>${g.insulation()}</b></p>
      <p class="quiet ${smell > 0.45 ? 'warn' : ''}">${smell > 0.6 ? 'You smell of food a long way downwind.' : smell > 0.3 ? 'What you carry can be smelled downwind.' : 'Little about you to smell.'}</p>`;
  }
  // the one thing Enter or a double click does with it
  action(k) {
    const g = this.game, it = ITEMS[k];
    if (it.wear) return ['use', g.worn.has(k) ? 'Take it off' : 'Put it on'];
    if (it.use) return ['use', VERB[it.use] || cap(it.use)];
    if (HAND[k] && g.hotbar.held !== HAND[k]) return ['hold', k === 'cordage' ? 'Take up pole & line' : 'Take in hand'];
    return null;
  }
  itemCard(k) {
    const g = this.game, it = ITEMS[k], act = this.action(k), hold = it.use || it.wear ? null : HAND[k];
    const facts = [];
    if (it.insul) facts.push(`Warmth ${it.insul}`);
    if ((it.smell || 0) >= 0.5) facts.push('Smells a long way off'); else if ((it.smell || 0) >= 0.2) facts.push('Has a smell to it');
    if (hold && g.hotbar.held === hold) facts.push('In your hand');
    const uses = RECIPES.filter((r) => r.needs[k]);
    return `<div class="scroll" data-keep="card"><div class="big">${drawing(k)}<b>${g.inv.count(k)}</b></div><h3>${it.name}</h3>
      ${facts.length ? `<div class="facts">${facts.map((f) => `<span>${f}</span>`).join('')}</div>` : ''}<p>${words(it.desc)}</p>
      ${uses.length ? `<h4>Goes into</h4><div class="links">${uses.map((r) => `<button class="link ${g.canCraft(r) ? 'ready' : ''}" data-goto="${r.id}">${r.name}</button>`).join('')}</div>` : ''}</div>
      ${act ? `<div class="do"><button class="act" data-do="${act[0]}">${act[1]}${kbd('Enter', '{A}')}</button></div>` : ''}`;
  }
  doItem() {
    const g = this.game, k = this.item, act = k && g.inv.has(k) && this.action(k);
    if (!act) return;
    if (act[0] === 'hold') { g.hotbar.select(HAND[k]); this.say(k === 'cordage' ? 'You rig a pole and line.' : `You take the ${ITEMS[k].name.toLowerCase()} in hand.`); }
    else if (OUTSIDE.has(ITEMS[k].use)) { g.closeMenus(); g.useItem(k); return; }
    else g.useItem(k);
    this.render();
  }

  // ------------------------------------------------------------------ the bench
  // what you could make first, then what you are nearest to. Settled when the page opens and left alone after,
  // so nothing moves under the cursor as you use things up.
  sortBench() {
    const g = this.game, near = (r) => { const e = Object.entries(r.needs); return e.reduce((s, [k, n]) => s + Math.min(1, g.inv.count(k) / n), 0) / e.length; };
    this.order = RECIPES.map((r) => ({ id: r.id, s: (g.canCraft(r) ? 2 : 0) + near(r) })).sort((a, b) => b.s - a.s).map((q) => q.id);
  }
  make() {
    const g = this.game, ready = RECIPES.filter((r) => g.canCraft(r)).length;
    const pass = (id) => this.bench === 'all' || (this.bench === 'ready' ? g.canCraft(RECIPE[id]) || id === this.recipe : MAKES[id].at === this.bench);
    const ids = this.order.filter(pass);
    if (!ids.includes(this.recipe)) this.recipe = ids[0] ?? null;
    const chip = (id, name) => `<button class="chip ${this.bench === id ? 'on' : ''}" data-bench="${id}">${name}</button>`;
    const row = (id) => { const r = RECIPE[id], ok = g.canCraft(r), n = Object.entries(r.needs), have = n.filter(([k, c]) => g.inv.count(k) >= c).length;
      return `<button class="rec pick ${id === this.recipe ? 'on' : ''} ${ok ? 'ready' : ''}" data-recipe="${id}">${this.recIcon(id)}<span>${r.name}</span><small>${ok ? 'ready' : have === n.length ? (r.fire && !g.nearFire(4) ? 'needs a fire' : 'needs a creek') : `${have} of ${n.length}`}</small></button>`; };
    const groups = this.bench === 'all' || this.bench === 'ready' ? BENCH.map(([b, name]) => [name, ids.filter((id) => MAKES[id].at === b)]) : [['', ids]];
    const list = groups.filter((q) => q[1].length).map(([name, l]) => `${name ? `<h4>${name}</h4>` : ''}<div class="recs">${l.map(row).join('')}</div>`).join('') || '<p class="quiet">Nothing you can make with what you have. Gather sticks, stones and tinder as you go.</p>';
    return `<section class="list"><div class="chips">${chip('all', 'Everything')}${chip('ready', `Ready to make (${ready})`)}${BENCH.map(([b, n]) => chip(b, n)).join('')}</div><div class="scroll" data-keep="recs">${list}</div></section>
      <section class="card">${this.recipe ? this.recipeCard(RECIPE[this.recipe]) : ''}</section>`;
  }
  recIcon(id) { const m = MAKES[id]; return drawing(m.icon || m.out[0]); }
  recipeCard(r) {
    const g = this.game, m = MAKES[r.id], ok = g.canCraft(r);
    const needs = Object.entries(r.needs).map(([k, n]) => {
      const h = g.inv.count(k), short = h < n, how = short && MAKER[k] && MAKER[k] !== r.id ? MAKER[k] : null, kept = r.keep?.includes(k);
      return `<${how ? `button data-goto="${how}"` : 'div'} class="need ${short ? 'short' : ''}">${drawing(k)}<span>${ITEMS[k].name}${kept ? ' <em>kept</em>' : ''}${short ? `<small>${how ? 'You can make this. ' : ''}${words(WHERE[k] || (how ? '' : ITEMS[k].desc))}</small>` : ''}</span><b>${h}/${n}</b></${how ? 'button' : 'div'}>`;
    }).join('');
    const conds = [];
    if (r.fire) conds.push([g.nearFire(4), 'Beside a burning fire']);
    if (r.water) conds.push([g.forage.atRunningWater(), 'At running water']);
    if (m.light) { const how = g.ignition(); conds.push([!!how, { torch: 'Lit from your torch', match: `A match to light it (${g.inv.count('matches')})`, flint: 'Lit from chert and steel' }[how] || 'Something to light it with']); }
    if (m.light || m.dry) { const wet = g.work.wet || 0; if (wet > 0.3 && !(m.light && g.inv.has('fatwood'))) conds.push([false, m.dry ? 'Your sticks are wet: they will not make a coal' : 'Your sticks are wet: it may not take']); }
    if (m.hours) conds.push([true, `Takes about ${m.hours} hours`]);
    const times = ok ? Math.min(...Object.entries(r.needs).filter(([k]) => !r.keep?.includes(k)).map(([k, n]) => Math.floor(g.inv.count(k) / n))) : 0;
    return `<div class="scroll" data-keep="card"><div class="big">${this.recIcon(r.id)}${m.out && m.out[1] > 1 ? `<b>${m.out[1]}</b>` : ''}</div><h3>${r.name}</h3><p>${words(r.desc)}</p>
      <div class="facts"><span>${m.out ? `Makes ${m.out[1] > 1 ? m.out[1] + ' × ' : ''}${ITEMS[m.out[0]].name}${g.inv.has(m.out[0]) ? ` (you have ${g.inv.count(m.out[0])})` : ''}` : m.gives}</span></div>
      <h4>Takes</h4><div class="needs">${needs}</div>${conds.length ? `<ul class="conds">${conds.map(([y, t]) => `<li class="${y ? 'yes' : 'no'}">${t}</li>`).join('')}</ul>` : ''}</div>
      <div class="do"><button class="act" data-do="make" ${ok ? '' : 'disabled'}>${ok ? 'Make it' : 'Not yet'}${ok ? kbd('Enter', '{A}') : ''}</button>${Number.isFinite(times) && times > 1 ? `<small>enough for ${times}</small>` : ''}</div>`;
  }
  doMake() {
    const g = this.game, id = this.recipe;
    if (!id || !g.canCraft(RECIPE[id])) return;
    if (MAKES[id].shut) { g.closeMenus(); g.craft(id); return; }
    const was = this.said; this.said = '';
    g.craft(id);
    if (!this.said) this.said = MAKES[id].out ? `You make ${ITEMS[MAKES[id].out[0]].name.toLowerCase()}.` : was;
    this.render();
  }

  // ------------------------------------------------------------------ the journal
  chapters() { const g = this.game; return CHAPTERS.filter(([id, , ns]) => id !== 'folk' || g.settings.folk || Object.keys(ns).some((n) => g.notes.has(n))); }
  journal() {
    const g = this.game, chs = this.chapters();
    const item = (id, name, n = '', fresh = 0) => `<button class="leaf pick ${this.leaf === id ? 'on' : ''}" data-leaf="${id}"><span>${name}</span>${fresh ? `<i class="fresh">${fresh} new</i>` : ''}<small>${n}</small></button>`;
    const index = item('today', 'Today') + item('walk', 'The walk so far') + item('places', 'Places found') + `<h4>Field notes</h4>` + chs.map(([id, name, ns]) => { const all = Object.keys(ns); return item(id, name, `${all.filter((n) => g.notes.has(n)).length} of ${all.length}`, all.filter((n) => this.fresh.has(n)).length); }).join('');
    const ch = chs.find((c) => c[0] === this.leaf);
    const body = ch ? this.chapter(ch) : this.leaf === 'walk' ? this.walk() : this.leaf === 'places' ? this.places() : this.today();
    return `<section class="index scroll" data-keep="index">${index}</section><section class="leafpage scroll" data-keep="leaf:${this.leaf}">${body}</section>`;
  }
  today() {
    const g = this.game, a = this.ui.almanac();
    return `<h3>Day ${g.env.day}</h3><p>${a.head}</p><div class="aim">${g.objectiveText()}</div>
      <h4>Signs you can read today</h4>${a.out.length ? `<ul class="signs">${a.out.map((l) => `<li>${l}</li>`).join('')}</ul>` : '<p class="quiet">None yet. As the country teaches you things, what they mean for the day is written here.</p>'}
      <h4>So far</h4><p>${(g.distanceWalked / 1000).toFixed(1)} km walked. ${g.notes.size} field note${g.notes.size === 1 ? '' : 's'} written down.</p>`;
  }
  walk() {
    const g = this.game, S = g.story || [], days = new Map();
    for (const e of S) { if (!days.has(e.day)) days.set(e.day, []); days.get(e.day).push(e); }
    return `<h3>The walk so far</h3>${[...days].reverse().map(([d, es]) => `<h4>Day ${d}</h4><ol class="walk">${es.map((e) => `<li class="${KINDS[e.kind] || ''}"><small>${cap(g.whenWords(e).split(', ')[1])}</small><span>${cap(e.text)}</span></li>`).join('')}</ol>`).join('') || '<p class="quiet">Nothing written yet.</p>'}`;
  }
  places() {
    const g = this.game, R = g.reck, x = R?.ex ?? g.player.pos.x, z = R?.ez ?? g.player.pos.z;
    const names = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
    const L = W.sites.filter((s) => g.discovered.has(s.id) || s.kind === 'start').map((s) => ({ s, d: Math.hypot(s.x - x, s.z - z), w: names[((Math.round(Math.atan2(s.x - x, -(s.z - z)) / (Math.PI / 4)) % 8) + 8) % 8] })).sort((a, b) => a.d - b.d);
    return `<h3>Places found</h3><p class="quiet">Nearest first, by your own reckoning of where you are.</p><ul class="places">${L.map(({ s, d, w }) => `<li><span>${siteName(s) || 'A place'}</span><small>${d < 60 ? 'here' : `${d < 1000 ? Math.round(d / 50) * 50 + ' m' : (d / 1000).toFixed(1) + ' km'} ${w}`}</small></li>`).join('')}</ul><div class="links"><button class="link" data-page="map">Open the map</button></div>`;
  }
  chapter([, name, ns]) {
    const g = this.game, ids = Object.keys(ns), got = ids.filter((n) => g.notes.has(n)), left = ids.length - got.length;
    got.sort((a, b) => this.fresh.has(b) - this.fresh.has(a));
    const html = `<h3>${name}</h3>${got.map((n) => `<article class="${this.fresh.has(n) ? 'new' : ''}"><h5>${ns[n]}${this.fresh.has(n) ? ' <i class="fresh">new</i>' : ''}</h5><p>${words(NOTES[n])}</p></article>`).join('')}${left ? `<p class="quiet">${got.length ? `${left} more still to learn.` : 'Nothing yet. The country writes these for you as you meet them.'}</p>` : ''}`;
    this.read = got; // (read now; no longer new when you turn away)
    return html;
  }
  turnLeaf(id) {
    this.markRead(); this.leaf = id;
    this.render(); document.querySelector('.leafpage')?.scrollTo(0, 0);
  }
  markRead() { for (const n of this.read || []) this.fresh.delete(n); this.read = null; this.ui.keysHint(); }
  learned(id) { this.fresh.add(id); this.ui.keysHint(); }

  // ------------------------------------------------------------------ clicks and keys
  click(t, again) {
    const d = t.dataset;
    if (d.item) { this.item = d.item; if (this.pocket !== 'all' && !this.shown().some((p) => p[2].includes(d.item))) this.pocket = 'all'; if (again) this.doItem(); else this.render(); }
    else if (d.pocket) { this.pocket = d.pocket; this.render(); }
    else if (d.recipe) { this.recipe = d.recipe; this.render(); }
    else if (d.bench) { this.bench = d.bench; this.sortBench(); this.render(); }
    else if (d.goto) this.goto(d.goto);
    else if (d.leaf) this.turnLeaf(d.leaf);
    else if (d.do === 'make') this.doMake();
    else if (d.do) this.doItem();
    else return false;
    return true;
  }
  goto(id) { this.recipe = id; this.bench = 'all'; this.game.openBook('make'); }
  keys(inp) {
    if (inp.pressed('KeyQ') || inp.pressed('KeyE')) { const n = PAGES.length - 1, i = PAGES.findIndex((p) => p[0] === this.page); this.game.openBook(PAGES[(i + (inp.pressed('KeyE') ? 1 : n - 1)) % n][0]); return; }
    if (inp.pressed('Enter') || inp.pressed('NumpadEnter')) { if (this.page === 'satchel') this.doItem(); else if (this.page === 'make') this.doMake(); return; }
    const dx = inp.pressed('ArrowRight') - inp.pressed('ArrowLeft'), dy = inp.pressed('ArrowDown') - inp.pressed('ArrowUp');
    if (dx || dy) this.step(dx, dy);
  }
  // the next thing along that way, by where they are drawn
  step(dx, dy) {
    const els = [...document.querySelectorAll('#panelInner .pick')], cur = els.find((e) => e.classList.contains('on'));
    if (!cur) return;
    const mid = (e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [cx, cy] = mid(cur);
    let best = null, bs = 1e9;
    for (const e of els) { if (e === cur) continue; const [x, y] = mid(e), along = (x - cx) * dx + (y - cy) * dy, off = Math.abs((x - cx) * dy) + Math.abs((y - cy) * dx); if (along < 4) continue; const s = along + off * (dx ? 6 : 1.5); if (dx && off > 20) continue; if (s < bs) { bs = s; best = e; } }
    if (!best) return;
    this.click(best); document.querySelector('#panelInner .pick.on')?.scrollIntoView({ block: 'nearest' });
  }
}
