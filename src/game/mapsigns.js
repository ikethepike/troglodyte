// The signs on the map: one drawing for each kind of place, told apart by its shape at the size of a fingernail,
// and by the colour of what it is to you (a roof, water, a way over, a height, rock). The same signs stand on the
// compass, in the list beside the map and on the sheet, so the list is the map's key.
// Each is on a 24-unit square: '#' fills a shape solid, '=' cuts one back out of it, '~' is a fine line, and the rest
// is drawn in line.
const O = (x, y, r, ry = r) => `M${x - r} ${y}a${r} ${ry} 0 1 0 ${r * 2} 0a${r} ${ry} 0 1 0 ${-r * 2} 0z`;
const WAVES = (y) => `M2 ${y}q2.5-2.6 5 0t5 0 5 0 5 0`;

// kind of place: [group, rank (what keeps its room when the sheet is crowded), what it is good for, drawing]
export const SIGNS = {
  town: ['rail', 9, 'The way out. Wave down a train from the platform.', ['#M5 3h9v2h5v6h1.5v5H3v-5h2z', '=M7 5.5h4.5v4H7z', '#' + O(7, 18.5, 3), '#' + O(15.5, 18.5, 3), '#M16 2h3v3.5h-3z', '~M1 22.5h22']],
  start: ['you', 6, 'Where you came round, by a dead fire.', ['M4 21l16-5M4 16l16 5', '#M12 1.5q1 4.5 4 7t-1 6q-3 2.5-6 0-3-3 0-6 1 2 2 1.5Q10 6 12 1.5z']],
  homestead: ['roof', 5, 'Walls, a hearth, and whatever was left behind.', ['#M1.5 12L12 3l10.5 9H20v9H4v-9z', '#M16.5 2.5h3v6h-3z', '=M10 14h4v7h-4z']],
  ghosttown: ['roof', 8, 'A whole street of empty houses. Look in all of them.', ['#M0.5 14L5 9.5 9.5 14v7h-9z', '#M7.5 9L12.5 3.5 17.5 9v12h-10z', '#M15 14l4-4 4.5 4v7H15z', '=M11 14h3v7h-3zM10.8 8.5h3.4v2.6h-3.4z', '=M9.3 14h.7v7h-.7zM14.8 12h.7v9h-.7z']],
  shack: ['roof', 3, 'Hardly a roof, but something may be under it.', ['#M3 11.5L19 5l3 4.5-3.5 1.3L19 21H6L5 12.5z', '=M10 14.5l4-.6.3 7.1H10zM15.5 8.5l3-1.2.8 2.4-2.8 1z']],
  camp: ['roof', 3, 'Boughs over a pole: a dry place to lie up.', ['M12 3L2.5 21M12 3l9.5 18M10.5 1l3 4M13.5 1l-3 4', '#M12 8l6 13h-3.5L12 14l-2.5 7H6z']],
  still: ['roof', 3, 'Somebody’s copper. Somebody may come back to it.', ['#M9.5 2h5v4q5 2 5 8 0 5-3 7.5h-9Q4.5 19 4.5 14q0-6 5-8z', '=M8 11l2.5 3L8 17M16 11l-2.5 3 2.5 3M7.5 10.5h9v.9h-9zM7.5 17h9v.9h-9z', 'M15 7.5q6-3 5 4']],
  schoolhouse: ['roof', 5, 'One room, one stove, no children.', ['#M1.5 13L12 7l10.5 6v8h-21z', '#M9.5 1.5h5V8h-5z', '=M11 3h2v2.5h-2zM10.3 15h3.4v6h-3.4zM4.5 15h3v3h-3zM16.5 15h3v3h-3z']],
  church: ['roof', 5, 'The roof may still hold. The bell may still ring.', ['M12 0.5v6M9.5 2.5h5', '#M12 5l4 6v2l6 3v5H2v-5l6-3v-2z', '=M10.5 16.5q1.5-2.5 3 0V21h-3z']],
  factory: ['roof', 7, 'Kilns and a stack. Iron, brick, and bad floors.', ['#M2.5 1.5h4L7.5 12h-6z', '#M1.5 11h5.5l5-3.5V11l5-3.5V11l5.5-3.5V21h-21z', '=M9 14.5h3v3H9zM14.5 14.5h3v3h-3z']],
  tobaccobarn: ['roof', 4, 'Tall and airy, with poles to hang things from.', ['#M3 9.5L12 1.5l9 8V21.5H3z', '=M6 10h1.2v9H6zM8.9 8h1.2v11H8.9zM13.9 8h1.2v11h-1.2zM16.8 10H18v9h-1.2z']],
  cokeovens: ['roof', 4, 'Brick beehives in the bank. Out of the wind.', ['#M1 21V10q11-5 22 0v11z', '=M4 21v-4.5a3.2 3.2 0 0 1 6.4 0V21zM13.6 21v-4.5a3.2 3.2 0 0 1 6.4 0V21z']],
  carbank: ['roof', 3, 'Old cars dumped to hold the creek off. Good scrap.', ['#M1.5 16v-4l3-1 3-5h8l3.5 5 3.5 1v4z', '=M9 7.5h2.6V11H7.2zM13 7.5h1.8l2.3 3.5H13z', '#' + O(6.5, 17, 2.6), '#' + O(17.5, 17, 2.6)]],
  mill: ['roof', 5, 'A dam to cross on, and a deep pond with trout in it.', [O(12, 12, 8), O(12, 12, 2.5), 'M12 1v22M1 12h22M4.2 4.2l15.6 15.6M19.8 4.2L4.2 19.8']],
  lookout: ['high', 8, 'Climb it. You will see over everything.', ['#M5.5 6L12 1l6.5 5v5h-13z', '=M7.5 7h9v2h-9z', 'M8 11L4.5 22.5M16 11l3.5 11.5M7 14.5l10.5 4M17 14.5l-10.5 4']],
  overlook: ['high', 5, 'Bare rock and a long view. Look out from here (Q).', ['#M0.5 20.5L8.5 5l4.5 8 3-4.5 7.5 12z', '=M8.5 5l3 5.3-2 1.7-1.7-1.5-2 .8z']],
  quarry: ['rock', 6, 'Cut stone, still water, and a drop.', ['M4.5 21L18 6M19.5 21L6 6', '#M1.5 9Q4 2.5 11 2 7 5 5 9.5z', '#M13.5 5l4-3.5 5 5L19 10z']],
  cave: ['rock', 4, 'Dry, and the same cold winter and summer. Bring a light.', ['#M0.5 21.5Q2 6 12 3.5 22 6 23.5 21.5z', '=M6.5 21.5q0-10 5.5-10t5.5 10z']],
  shelter: ['rock', 4, 'An overhang to sit out the weather under.', ['#M1 4.5Q12-.5 21.5 5q2 4-1 4.5-9-1-12 4-2 4-2 8H1.5z', '~M13 21.5h9M15 18.5q3-3 5.5 0']],
  spring: ['water', 3, 'Clean water, straight out of the hill.', ['#M12 1.5q7 8.5 7 13.5a7 7 0 0 1-14 0q0-5 7-13.5z', '=M8 14.5q.5 4.5 4.5 5v-1.5q-2.7-.5-3-3.5z']],
  falls: ['water', 5, 'White water over a ledge, and a deep pool below.', ['#M1 2.5h13v5.5H1z', 'M15 4.5q3 .5 3 5v7M11.5 9.5v7M7.5 9.5v7', WAVES(21)]],
  beaver: ['water', 3, 'A dry way across, and water you should boil.', ['#M3 15Q5 4 12 4t9 11z', '=M7 12l5-5 .7.7-5 5zM12 13l5-5 .7.7-5 5z', WAVES(18), WAVES(22)]],
  reservoir: ['water', 6, 'The company’s dam. Do not camp below it.', ['#M10 3h4.5l4.5 18.5H10z', 'M1 7q2-2 4 0t4 0M1 12q2-2 4 0t4 0M1 17q2-2 4 0t4 0']],
  splashdam: ['water', 4, 'A logging dam, broken through the middle.', ['#M1 5h7.5l1.5 5-2 4 1.5 7.5H1zM23 5h-6l-1 6 1.5 3.5-1 7H23z', '=M1 9.5h7v.9H1zM1 14.5h6.5v.9H1zM17 9.5h6v.9h-6zM17.5 14.5h6v.9h-6z', '~M12 8v13M14 11v10']],
  ford: ['cross', 6, 'Wade here at ordinary water. Not in a flood.', [WAVES(4), WAVES(20), '#' + O(4, 12, 2.7, 2), '#' + O(12, 12, 2.7, 2), '#' + O(20, 12, 2.7, 2)]],
  bridge: ['cross', 6, 'A footbridge on old cables. It might still hold you.', ['M4.5 3v18.5M19.5 3v18.5M0.5 7l4-3q7.5 11 15 0l4 3', 'M0.5 15h23', '~M8 9.5V15M12 10v5M16 9.5V15']],
  fallenbridge: ['cross', 3, 'The cables have parted. No way over here.', ['M4.5 3v18.5M19.5 3v18.5M0.5 7l4-3q1 4 4 6.5M23.5 7l-4-3q0 7-2 12', '~M0.5 15h6M20 15h3.5M10 13l3 7']],
  cablecar: ['cross', 6, 'A box on a cable. Pull yourself over, dry.', ['M0.5 3L23.5 7', '#' + O(12, 5, 2.2), 'M12 5L6.5 12M12 5l5.5 7', '#M4 12h16v8.5H4z', '=M6 14h12v1.3H6z']],
};
// what you can pencil in, for yourself
export const PENCIL = {
  x: ['A mark', ['M5 5l14 14M19 5L5 19']],
  camp: ['A camp', ['M12 4L3 20h18z', 'M12 11l-4 9M12 11l4 9']],
  water: ['Water', ['M12 3q6 7 6 11.5a6 6 0 0 1-12 0Q6 10 12 3z']],
  food: ['Food', ['M12 8q-7-3-7 4t7 9q7-2 7-9t-7-4z', 'M12 8q0-4 3-5.5']],
  danger: ['Danger', ['M12 3l10 18H2z', 'M12 9.5v5.5M12 18v.3']],
  way: ['A way through', ['M4 20q0-9 8-9h6M13.5 6l5 5-5 5']],
  doubt: ['Not sure', ['M7.5 8q0-5 4.5-5t4.5 4.5Q16.5 11 12 13v3M12 20v.3']],
};
export const INK = { rail: '#8e1d10', you: '#8a4a12', roof: '#2b1a10', high: '#7c3610', rock: '#4a3a2c', water: '#17495f', cross: '#0f5f56' }; // (on the paper)
export const LIT = { rail: '#ffe7a8', you: '#f3b45a', roof: '#f0a040', high: '#ffb45a', rock: '#d9a878', water: '#8fcbe0', cross: '#93d8c4' }; // (on the dark: the compass)
export const signOf = (s) => (s.kind === 'schoolhouse' && s.church ? 'church' : s.kind);

const cut = new Map();
const strokes = (S) => { let P = cut.get(S); if (!P) cut.set(S, P = S.map((d) => ['#=~'.includes(d[0]) ? d[0] : '', new Path2D('#=~'.includes(d[0]) ? d.slice(1) : d)])); return P; };
// one of them, its middle at x, y and so wide; ground: the paper round it (its halo, and what is cut out of it)
export function drawSign(c, S, x, y, size, ink, ground, halo = 3) {
  const k = size / 24, P = strokes(S);
  c.save(); c.translate(x - size / 2, y - size / 2); c.scale(k, k); c.lineCap = c.lineJoin = 'round';
  if (halo) { c.strokeStyle = ground; for (const [t, p] of P) if (t !== '=') { c.lineWidth = (t === '#' ? 0 : 2) + halo * 2 / k; c.stroke(p); } }
  c.strokeStyle = c.fillStyle = ink;
  for (const [t, p] of P) { if (t === '=') { c.fillStyle = ground; c.fill(p); c.fillStyle = ink; } else if (t === '#') c.fill(p); else { c.lineWidth = t === '~' ? 1.2 : 2.1; c.stroke(p); } }
  c.restore();
}
export const signSVG = (S, ground = 'var(--paper)') => `<svg class="sign" viewBox="0 0 24 24" aria-hidden="true">${S.map((d) => (d[0] === '#' ? `<path d="${d.slice(1)}" fill="currentColor"/>` : d[0] === '=' ? `<path d="${d.slice(1)}" fill="${ground}"/>` : `<path d="${d[0] === '~' ? d.slice(1) : d}" fill="none" stroke="currentColor" stroke-width="${d[0] === '~' ? 1.2 : 2.1}" stroke-linecap="round" stroke-linejoin="round"/>`)).join('')}</svg>`;
