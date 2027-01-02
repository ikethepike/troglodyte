// How the book is laid out: which pocket of the satchel a thing lives in, what each recipe turns into and what
// it is made at, where a thing you lack is to be had, and the chapters and headings of the field notes. (The
// things, recipes and notes themselves are in data.js. tools/menutest.mjs checks that nothing is missing here and
// that every recipe yields what this says it does.)

import { ITEMS, RECIPES, NOTES } from './data.js';

export const POCKETS = [
  ['food', 'Food & drink', ['water', 'sap', 'canned', 'jerky', 'cooked', 'cookedfish', 'smokedfish', 'ashcake', 'friedmorel', 'roasted', 'bakedroot', 'crawboil', 'honey', 'syrup', 'nuts', 'apple', 'pawpaw', 'persimmon', 'blackberries', 'berries', 'teaberry', 'ramps', 'cattail', 'mushroom', 'morel', 'crawfish', 'fish', 'meat', 'acorns', 'acornmeal', 'coffee']],
  ['fire', 'Fire & light', ['matches', 'tinder', 'chert', 'firesteel', 'charcloth', 'fatwood', 'resin', 'kerosene', 'lantern', 'bucketful']],
  ['makings', 'Makings', ['sticks', 'stone', 'cordage', 'cloth', 'boughs', 'hide', 'tallow']],
  ['tools', 'Tools & traps', ['hatchet', 'glasses', 'tincan', 'snare', 'fishtrap', 'bearbag', 'spile', 'sapbucket']],
  ['physic', 'Physic', ['bandage', 'salve', 'ginseng', 'shine']],
  ['worn', 'Clothing', ['coat', 'vest', 'boots', 'gloves', 'cap', 'kerchief', 'blanket']],
];
export const WEAR = [['cap', 'Head'], ['kerchief', 'Face'], ['coat', 'Coat'], ['vest', 'Vest'], ['gloves', 'Hands'], ['boots', 'Feet'], ['blanket', 'Blanket']];
// what goes in the hand, and which slot of the hotbar holds it
export const HAND = { hatchet: 'hatchet', glasses: 'glasses', lantern: 'lantern', stone: 'hands', bucketful: 'hands', cordage: 'line' };

export const BENCH = [['fire', 'Fire & light'], ['food', 'Food & drink'], ['camp', 'Camp'], ['tools', 'Tools & traps'], ['wear', 'Clothing & physic']];
// at: which part of the bench. out: what it puts in the satchel. gives: what it does instead. icon: its drawing,
// if it is not a thing to carry. shut: it happens out in the world, so the book closes on it.
export const MAKES = {
  campfire: { at: 'fire', icon: 'campfire', gives: 'A fire on the ground in front of you', light: true, shut: true },
  bowdrill: { at: 'fire', icon: 'bowdrill', gives: 'A fire, with no match', dry: true, shut: true },
  charcloth: { at: 'fire', out: ['charcloth', 3] },
  pitch: { at: 'fire', icon: 'torch', gives: 'Nearly half a torch' }, tallowtorch: { at: 'fire', icon: 'torch', gives: 'A third of a torch' },
  fattorch: { at: 'fire', icon: 'torch', gives: 'A third of a torch' }, torchwrap: { at: 'fire', icon: 'torch', gives: 'A quarter of a torch' },
  lanternfill: { at: 'fire', icon: 'lantern', gives: 'More than half a lantern of oil' },
  bucketful: { at: 'fire', out: ['bucketful', 1] }, kerchief: { at: 'wear', out: ['kerchief', 1] },
  boil: { at: 'food', out: ['water', 2] }, cook: { at: 'food', out: ['cooked', 1] }, cookfish: { at: 'food', out: ['cookedfish', 1] },
  roast: { at: 'food', out: ['roasted', 1] }, frymorel: { at: 'food', out: ['friedmorel', 1] }, roastroot: { at: 'food', out: ['bakedroot', 1] },
  boilcraw: { at: 'food', out: ['crawboil', 1] }, leach: { at: 'food', out: ['acornmeal', 1], hours: 2, shut: true }, ashcake: { at: 'food', out: ['ashcake', 1] },
  coffee: { at: 'food', icon: 'tea', gives: 'Warmth and wakefulness, drunk on the spot' }, tea: { at: 'food', icon: 'tea', gives: 'Warmth, drunk on the spot' },
  syrup: { at: 'food', out: ['syrup', 1] }, render: { at: 'food', out: ['tallow', 1] },
  snowhole: { at: 'camp', icon: 'snowhole', gives: 'A hole out of the wind, two steps ahead of you', shut: true }, stuff: { at: 'wear', icon: 'stuff', gives: 'Warmth, while they stay dry', shut: true },
  leanto: { at: 'camp', icon: 'leanto', gives: 'A roof, two steps ahead of you', shut: true }, woodpile: { at: 'camp', icon: 'woodpile', gives: 'A stack in front of you', shut: true },
  rack: { at: 'camp', icon: 'rack', gives: 'A rack over the nearest fire', shut: true }, bearbag: { at: 'camp', out: ['bearbag', 1] },
  cordage: { at: 'tools', out: ['cordage', 1] }, snare: { at: 'tools', out: ['snare', 1] }, weir: { at: 'tools', out: ['fishtrap', 1] },
  spile: { at: 'tools', out: ['spile', 1] }, sapbucket: { at: 'tools', out: ['sapbucket', 1] },
  vest: { at: 'wear', out: ['vest', 1] }, greaseboots: { at: 'wear', icon: 'boots', gives: 'Dry feet at a creek for three days' }, bandage: { at: 'wear', out: ['bandage', 1] },
};
// where a thing you lack is to be looked for
export const WHERE = {
  sticks: 'Deadfall on the forest floor, or dead limbs with a hatchet.', stone: 'Along creeks and on stony ground.', tinder: 'Dry grass, or bark off a birch.',
  resin: 'Pine bark, with a hatchet.', boughs: 'Low hemlock limbs, with a hatchet.', cloth: 'Left behind in cabins and camps.', tincan: 'Left behind in cabins and camps.',
  hatchet: 'Left behind in cabins and camps.', kerosene: 'Left behind in cabins and camps.', lantern: 'Left behind in cabins and camps.', boots: 'Left behind in cabins and camps.', coffee: 'Left behind in cabins and camps.',
  fatwood: 'The heart of an old pine stump on a dry ridge.', hide: 'Off a deer.', meat: 'Snares, and what you find dead and fresh.', fish: 'Pools at dusk, with a pole and line.',
  mushroom: 'Damp woods.', morel: 'Damp woods in spring.', acorns: 'Under the oaks in autumn.', cattail: 'Pond edges.', crawfish: 'Under creek stones in the warm months.', teaberry: 'Dry ridges, under oak and pine.', sap: 'A tapped maple, on a thaw.',
};

// the field notes: chapters, and a heading for each note
export const CHAPTERS = [
  ['water', 'Water & crossings', { spring: 'Springs', brook: 'Brooks', river: 'River water', beaver: 'Below beavers', flood: 'Flood water', highwater: 'High water', driftlog: 'Drift timber', current: 'Fast water', strainer: 'Strainers', ford: 'Fords', dam: 'Dams', ice: 'Ice', boat: 'The johnboat', cablecar: 'Cable cars', oldplanks: 'Old planks', oldspan: 'Rotten spans', splashdam: 'Splash dams', reservoir: 'Company lakes', aground: 'Aground', whitewater: 'White water', boatover: 'A lost boat', overfall: 'Over a fall', boattie: 'Tying up', boatholed: 'A split plank', boatwreck: 'Broken up', burnflood: 'Floods below a burn' }],
  ['fire', 'Fire & shelter', { fireheat: 'The heat of a fire', firesmoke: 'Smoke on the wind', beatfire: 'Beating out a fire', firebreak: 'Firebreaks', backfire: 'Backfires', rainfire: 'Fire in the rain', wetwood: 'Wet wood', fatwood: 'Fatwood', numb: 'Numb hands', chert: 'Chert', charcloth: 'Char cloth', flint: 'Flint & steel', bowdrill: 'The bow drill', snowhole: 'Snow holes', drifts: 'Drifts', hearth: 'Old hearths', cave: 'Caves', smoke: 'Smoking meat', fell: 'Felling a tree' }],
  ['forage', 'What there is to eat', { ramps: 'Ramps', morel: 'Morels', falsemorel: 'False morels', blackberry: 'Blackberries', poke: 'Pokeweed', pawpaw: 'Pawpaws', persimmon: 'Persimmons', acorn: 'Acorns', cattail: 'Cattails', teaberry: 'Teaberry', throw: 'Throwing stones', beeline: 'Lining bees', beesmoke: 'Smoking bees', sugar: 'Sugaring', sang: 'Ginseng' }],
  ['catch', 'Fishing & trapping', { pool: 'Where trout lie', hatch: 'The evening hatch', nofish: 'When not to fish', creeklife: 'Which creeks hold trout', fishkill: 'Creeks gone dead', troutrun: 'The trout run', crawfish: 'Crawfish', weir: 'Fish traps', snaresign: 'Where to set a snare', tracks: 'Tracks' }],
  ['beasts', 'The animals', { alarm: 'Alarm calls', flush: 'Birds going up', carrion: 'Vultures', scent: 'Scent', cycle: 'Lean years & fat', cubs: 'A sow with cubs', rattler: 'Rattlesnakes', copperhead: 'Copperheads', snakebite: 'Snakebite', heron: 'Herons', bearfish: 'Bears at the trout', bobcat: 'Bobcats', catprints: 'Bobcat tracks', catscream: 'A scream at night', cache: 'A cat\'s cache', fox: 'Foxes', foxprints: 'Fox tracks', owl: 'Horned owls', mobbing: 'Crows mobbing', hunting: 'Seeing them hunt', robbed: 'A bear and the pack', fawn: 'Fawns lying still', rut: 'Bucks in the rut', roost: 'Where turkeys sleep', slap: 'A beaver\'s warning', beaverwork: 'Beavers at work', bugs: 'Biting flies' }],
  ['land', 'Ground & sky', { lookout: 'Looking out', climb: 'Climbing pines', deertrail: 'Deer trails', grab: 'Catching a tree', footing: 'Footing', slide: 'Landslides', slidesign: 'Signs of a slide', powerhum: 'The power line', powerline: 'Live wires', blowdown: 'Blowdown', icestorm: 'Ice storms', hail: 'Hail', twister: 'Tornadoes', south: 'South slopes', sun: 'Winter sun', swallows: 'Swallows', thermal: 'Hawks & warm air', geese: 'Geese', butterflies: 'Butterflies' }],
  ['rail', 'The railroad', { whistle: 'The whistle', train: 'Stopping the train', slideline: 'A slide on the line' }],
  ['folk', 'Other people', { folk: 'Smoke on a ridge', still: 'Stills', folkrob: 'Other people\'s camps' }],
];

// Anything added to data.js and not yet filed above still shows, in the likeliest place: a thing you carry that
// the satchel left out would be a thing you could not use. (menutest.mjs fails until it is filed properly.)
export const UNFILED = [];
{ const by = (T, id) => T.find((q) => q[0] === id), filed = new Set(POCKETS.flatMap((p) => p[2])), noted = new Set(CHAPTERS.flatMap((c) => Object.keys(c[2])));
  for (const [k, it] of Object.entries(ITEMS)) if (!filed.has(k)) { UNFILED.push('item ' + k); by(POCKETS, it.wear ? 'worn' : it.use === 'eat' || it.use === 'drink' ? 'food' : 'makings')[2].push(k); }
  for (const r of RECIPES) if (!MAKES[r.id]) { UNFILED.push('recipe ' + r.id); MAKES[r.id] = { at: r.fire ? 'food' : 'tools', icon: r.id, gives: '' }; }
  for (const k of Object.keys(NOTES)) if (!noted.has(k)) { UNFILED.push('note ' + k); by(CHAPTERS, 'land')[2][k] = k[0].toUpperCase() + k.slice(1); } }
