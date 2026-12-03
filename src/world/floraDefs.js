// Shared (worker + main) catalogue of every placeable plant/thing and how it is drawn.
// layer:
//   tree   – drawn at every distance: LOD0 near, LOD1 mid, a far proxy beyond
//   under  – shrubs & saplings, near + mid
//   ground – ground cover, near only, pops in by distance
//   rock   – near + mid
//   pickup – near only, interactable
// Canopy species come in two growth forms: `oak` (forest-grown) and `oak_o` (open-grown).

export const CANOPY = ['hemlock', 'whitepine', 'pitchpine', 'spruce', 'poplar', 'oak', 'maple', 'beech', 'birch', 'sycamore'];
export const baseOf = (t) => (t.endsWith('_o') ? t.slice(0, -2) : t);
export const TREES = [...CANOPY, ...CANOPY.map((s) => s + '_o'), 'snag', 'chestnut', 'dogwood'];
const FAR_BASE = {
  hemlock: 'farCon', whitepine: 'farPine', pitchpine: 'farPine', spruce: 'farSpire', poplar: 'farTall', oak: 'farBroad',
  maple: 'farBroad', beech: 'farBroad', birch: 'farTall', sycamore: 'farBroad', snag: 'farSnag', chestnut: 'farSnag', dogwood: null,
};
export const FAR_OF = Object.fromEntries(TREES.map((t) => [t, FAR_BASE[baseOf(t)]]));
export const UNDER = ['rhodo', 'laurel', 'blueberry', 'sapling', 'bramble', 'cane', 'sumac', 'cedar', 'apple', 'pawpawtree', 'persimmontree'];
export const GROUND = ['fern', 'cfern', 'xfern', 'grass', 'goldenrod', 'aster', 'reeds', 'moss', 'mayapple', 'trillium', 'branchfall', 'log', 'stump', 'shroom', 'pebbles',
  'broomsedge', 'rub', 'scrape', 'scratching', 'bvstump', 'bvlog', 'claws', 'claws_o', 'wrack', 'logjam'];
export const ROCKS = ['rock', 'mrock', 'outcrop', 'windthrow', 'fencepost', 'fencewire', 'oldstump', 'tornlog'];
// things to gather that follow the land and the calendar (game/forage.js): each grows where it would, and shows
// only in its season; `crawstone` is a flat stone in a riffle with (maybe) a crawfish under it
export const FORAGE = ['ramps', 'morel', 'blackberry', 'pawpaw', 'persimmon', 'hickory', 'acorn', 'cattail', 'teaberry', 'crawstone', 'poke'];
export const PICKUPS = ['sticks', 'stone', 'mushroom', 'berry', 'sang', ...FORAGE];
export const RESIN = new Set(['hemlock', 'whitepine', 'pitchpine', 'spruce'].flatMap((s) => [s, s + '_o']));
export const BIRCH = new Set(['birch', 'birch_o']);
// plants that only show above ground part of the year
export const SEASONAL = {
  fern: ['spring', 'summer', 'autumn'], cfern: ['spring', 'summer', 'autumn'], mayapple: ['spring', 'summer'],
  trillium: ['spring'], aster: ['summer', 'autumn'], goldenrod: ['summer', 'autumn'],
  // forage: ramps and morels are up for a few weeks of spring; blackberries ripen in high summer; pawpaws drop in
  // early autumn; persimmons and nuts lie into the winter; teaberries hold their fruit under the snow
  ramps: ['spring'], morel: ['spring'], blackberry: ['summer'], pawpaw: ['autumn'], persimmon: ['autumn', 'winter'],
  hickory: ['autumn', 'winter'], acorn: ['autumn', 'winter'], teaberry: ['autumn', 'winter', 'spring'],
  crawstone: ['spring', 'summer', 'autumn'], poke: ['summer', 'autumn'],
  scrape: ['autumn', 'winter'], scratching: ['autumn', 'winter', 'spring'], // (the rut; the flocks working the mast)
};

// material class for each type (see materials.js MATS)
export const MAT_OF = {
  ...Object.fromEntries(TREES.map((t) => [t, 'tree'])),
  farCon: 'tree', farSpire: 'tree', farPine: 'tree', farBroad: 'tree', farTall: 'tree', farSnag: 'tree',
  rhodo: 'bush', laurel: 'bush', blueberry: 'bush', sapling: 'bush', bramble: 'bush', cane: 'tall',
  fern: 'flora', cfern: 'tall', xfern: 'flora', grass: 'flora', goldenrod: 'tall', aster: 'flora', reeds: 'tall', moss: 'static',
  mayapple: 'flora', trillium: 'flora',
  branchfall: 'static', log: 'static', stump: 'static', shroom: 'static', pebbles: 'static',
  rock: 'static', mrock: 'static', outcrop: 'static', windthrow: 'static',
  sticks: 'pickup', stone: 'pickup', mushroom: 'pickup', berry: 'pickup', sang: 'pickup',
  ...Object.fromEntries(FORAGE.map((t) => [t, 'pickup'])), pawpawtree: 'bush', persimmontree: 'bush',
  chestnut: 'tree', sumac: 'bush', cedar: 'bush', apple: 'bush', broomsedge: 'flora',
  rub: 'static', scrape: 'static', scratching: 'static', bvstump: 'static', bvlog: 'static', claws: 'static', claws_o: 'static', wrack: 'static',
  fencepost: 'static', fencewire: 'static', oldstump: 'static', tornlog: 'static', logjam: 'static',
};

export const ALL_TYPES = [...TREES, ...UNDER, ...GROUND, ...ROCKS, ...PICKUPS];
