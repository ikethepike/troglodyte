// What to call a control on screen: the key, or with a gamepad in your hands the button, by the name printed on that
// pad. The game's own lines are all written for the keyboard; words() puts them in the pad's terms as they are shown.
// (A new line that names a key wants a phrase it knows, or one added here: tools/padwordstest.mjs looks for strays.)
const XBOX = { A: 'A', B: 'B', X: 'X', Y: 'Y', LB: 'LB', RB: 'RB', LT: 'LT', RT: 'RT', BACK: 'View', START: 'Menu', L3: 'left stick click', R3: 'right stick click', UP: 'D-pad ↑', DOWN: 'D-pad ↓', LEFT: 'D-pad ←', RIGHT: 'D-pad →' };
const NAMES = {
  xbox: XBOX,
  sony: { ...XBOX, A: '✕', B: '○', X: '□', Y: '△', LB: 'L1', RB: 'R1', LT: 'L2', RT: 'R2', BACK: 'Create', START: 'Options', L3: 'L3', R3: 'R3' },
  nintendo: { ...XBOX, A: 'B', B: 'A', X: 'Y', Y: 'X', LB: 'L', RB: 'R', LT: 'ZL', RT: 'ZR', BACK: '−', START: '+' }, // (the letters the other way about: what matters is where the button is)
};
export const PAD = { using: false, make: 'xbox' };
const makeOf = (id) => (/\b0?57e\b|nintendo|pro controller|joy-?con|switch/i.test(id) ? 'nintendo' : /\b0?54c\b|sony|playstation|dualshock|dualsense/i.test(id) ? 'sony' : 'xbox');
const fill = (s) => s.replace(/\{(\w+)\}/g, (_, k) => NAMES[PAD.make][k] || k);

// the keys as prompts give them
const KEY = { E: '{X}', Q: '{Y}', CLICK: '{RT}', SPACE: '{A}' };
export const keyName = (k) => (PAD.using && KEY[k] ? fill(KEY[k]) : k);

// the phrases, longest first
const SAY = [
  [/WASD go where you look, Space and C rise and sink, Shift goes faster\. 1–9 pick a power, click to use it where you look\. V to walk/, 'The left stick goes where you look (click it to go faster), {A} and {B} rise and sink. {LB} and {RB} pick a power, {RT} uses it where you look. {Y} to walk'],
  [/W poles, S backs her, A and D turn/, 'the left stick poles, backs her and turns'],
  [/hold W or Space/, 'push on with the left stick or hold {A}'],
  [/\(W(, S)?\)/g, '(left stick)'],
  [/wheel: power · right-click: mark · Shift: steady/, '{LB} / {RB}: power · {LT}: mark · {L3}, held: steady'],
  [/Hold it with 3, and hold the click to/, 'Take it in hand with {LB} / {RB}, and hold {RT} to'],
  [/Hold with 4, click to raise\. The wheel changes the power, right-click sights a thing and pencils it on your map, Shift holds/, 'Take them in hand with {LB} / {RB}, {RT} to raise. Then {LB} / {RB} change the power, {LT} sights a thing and pencils it on your map, {L3} (held) holds'],
  [/\(click, standing/, '({RT}, standing'], [/\bclick to throw/, '{RT} to throw'],
  [/Right-click:/g, '{LT}:'], [/Click:/g, '{RT}:'], [/Hold to run the clock \(right button: faster\)/, 'Hold {RT} to run the clock ({LT}: faster)'],
  [/\(E\b/g, '({X}'], [/\bhold E\b/g, 'hold {X}'],
  [/\(Q\)/g, '({Y})'], [/\bQ (to climb|again)/g, '{Y} $1'],
  [/\bPress F\b/g, 'Press {UP}'], [/\bPress L\b/g, 'Press {DOWN}'], [/\bL to light/g, '{DOWN} to light'],
  [/\(B\)/g, '({BACK}, then {RB})'], [/\(J\)/g, '({BACK}, then {LB})'],
  [/\bSpace lets go/, '{A} lets go'],
];
export function words(s) {
  if (!PAD.using || !s) return s;
  for (const [re, to] of SAY) s = s.replace(re, to);
  return fill(s);
}

// a key and its button side by side, the style sheet showing whichever is in hand (either may be none)
export const kbd = (key, pad) => `${key ? `<kbd class="forkeys">${key}</kbd>` : ''}${pad ? `<kbd class="forpad" data-pad="${pad}">${fill(pad)}</kbd>` : ''}`;
export const padSpan = (pad) => `<span class="forpad" data-pad="${pad}">${fill(pad)}</span>`;
export const padEnd = (pad) => { const e = document.createElement('span'); e.className = 'padend forpad'; e.dataset.pad = pad; e.textContent = fill(pad); return e; };

// taken up, or put down for the keyboard; true if anything changed
export function inHand(using, id = '') {
  const make = using ? makeOf(id) : PAD.make;
  if (using === PAD.using && make === PAD.make) return false;
  PAD.using = using; PAD.make = make;
  document.body.classList.toggle('gamepad', using);
  for (const e of document.querySelectorAll('[data-pad]')) e.textContent = fill(e.dataset.pad);
  return true;
}

export const PAD_CONTROLS = [
  ['left stick', 'walk: gently over, a slow walk; in the boat, pole her'], ['{L3}', 'run, until you ease off'], ['right stick', 'look'],
  ['{A}', 'jump'], ['{B}', 'crouch, while held: quiet and low; duck limbs, stalk game, eat snow'], ['{X}', 'interact · pick up · drink · forage'],
  ['{Y}', 'look out over the country: climb a big pine, hemlock or spruce at its trunk, or stand up on open high ground. Again to come down'],
  ['{LB} / {RB}', 'what is in your hand'], ['{RT}', 'use it: swing the torch, or put it to something to light it; chop (hold to go on); raise the glasses; cast a line, strike when the cork goes under, then hold to bring the fish in and let go when it runs'],
  ['{LT}', 'with the glasses up, sight a thing onto your map ({LB} / {RB} change their power, {L3}, held, steadies them)'],
  ['{UP}', 'snuff / light torch'], ['{DOWN}', 'light / put out lantern'], ['{LEFT} / {RIGHT}', 'eat / drink'],
  ['{BACK}', 'satchel; then {LB} / {RB} turn to the bench and the journal'], ['{R3}', 'map: right stick moves it, {LT} / {RT} look further and closer, {X} comes back to you, {Y} keeps it folded in your hand or puts it by'],
  ['{START}', 'pause, and again to resume'],
];
