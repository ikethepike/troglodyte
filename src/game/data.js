// Items, recipes and clothing for surviving the backcountry.
export const ITEMS = {
  // --- living off the land (game/forage.js). `smell` is how far a food's scent carries (0..1).
  ramps: { name: 'Ramps', glyph: '❧', desc: 'Wild leeks from a rich cove. Strong enough to smell on you for a day.', use: 'eat', smell: 0.5 },
  morel: { name: 'Morels', glyph: '♤', desc: 'Honeycombed and hollow from tip to stem. Better fried.', use: 'eat', smell: 0.1 },
  friedmorel: { name: 'Fried Morels', glyph: '♧', desc: 'The best thing the spring woods give.', use: 'eat', smell: 0.5 },
  blackberries: { name: 'Blackberries', glyph: '⁑', desc: 'Black and soft when ripe. The canes take their price in scratches.', use: 'eat', smell: 0.2 },
  pawpaw: { name: 'Pawpaws', glyph: '◖', desc: 'Custard in a green skin, off the river bottoms. Gone in a week.', use: 'eat', smell: 0.5 },
  persimmon: { name: 'Persimmons', glyph: '●', desc: 'Sweet as dates after a frost. Before one, they turn your mouth inside out.', use: 'eat', smell: 0.3 },
  apple: { name: 'Apples', glyph: '○', desc: 'Small, hard and scabbed, off somebody\'s grandfather\'s tree.', use: 'eat', smell: 0.3 },
  acorns: { name: 'Acorns', glyph: '◓', desc: 'Bitter with tannin. Shell them and leach them in running water first.', use: 'eat', smell: 0.05 },
  acornmeal: { name: 'Acorn Meal', glyph: '▒', desc: 'Leached sweet in the creek. Bake it in the ashes.' },
  ashcake: { name: 'Ash Cake', glyph: '◉', desc: 'Acorn meal baked in the coals. Dense, plain, and it sticks to your ribs.', use: 'eat', smell: 0.3 },
  cattail: { name: 'Cattail Roots', glyph: '⌇', desc: 'Starchy rootstock from the pond edge. Edible raw; better roasted.', use: 'eat', smell: 0.05 },
  bakedroot: { name: 'Roasted Cattail', glyph: '⌇', desc: 'Chew the starch off the fibres.', use: 'eat', smell: 0.2 },
  crawfish: { name: 'Crawfish', glyph: '♏', desc: 'From under the creek stones. Boil them in a can.', use: 'eat', smell: 0.4 },
  crawboil: { name: 'Boiled Crawfish', glyph: '♏', desc: 'Red, sweet, and not much on each one.', use: 'eat', smell: 0.5 },
  teaberry: { name: 'Teaberries', glyph: '∴', desc: 'Wintergreen: red berries and leathery leaves that taste of mint. Steep the leaves at a fire.', use: 'eat', smell: 0.05 },
  smokedfish: { name: 'Smoked Trout', glyph: '⋗', desc: 'Dried hard over a smoky fire. Keeps.', use: 'eat', smell: 0.5 },
  tallow: { name: 'Tallow', glyph: '▢', desc: 'Rendered fat. Burns in a torch; worked into boot leather it keeps the water out.', smell: 0.6 },
  vest: { name: 'Hide Vest', glyph: '▰', desc: 'Stiff, rank and warm.', wear: 'vest', insul: 4 },
  fishtrap: { name: 'Fish Trap', glyph: '⋔', desc: 'A funnel of sticks. Set it in a riffle (click, standing at shallow running water) and come back in the morning.', use: 'set' },
  sticks: { name: 'Sticks', glyph: '⟋', desc: 'Dry deadfall. Kindling, fuel, and the frame of anything you build.' },
  stone: { name: 'Creek Stone', glyph: '◒', desc: 'A fire ring wants three.' },
  tinder: { name: 'Tinder', glyph: '≈', desc: 'Birch bark and dry grass. A fire won\'t catch without it.' },
  resin: { name: 'Pine Pitch', glyph: '❦', desc: 'Resin scraped from a pine. Burns hot and long in a torch.' },
  boughs: { name: 'Evergreen Boughs', glyph: '⺮', desc: 'Hemlock and pine boughs. Thatch for a lean-to, a bed off the cold ground.' },
  cordage: { name: 'Cordage', glyph: '∿', desc: 'Twine, or bark twisted into line. Lashings, snares.' },
  cloth: { name: 'Cloth Rags', glyph: '▤', desc: 'Torn shirting. Bandages, or a torch wrap.' },
  berries: { name: 'Berries', glyph: '⁂', desc: 'Whatever the season has left on the canes.', use: 'eat' },
  nuts: { name: 'Hickory Nuts', glyph: '◍', desc: 'Hard-shelled and rich. Slow to crack, slow to burn off.', use: 'eat' },
  mushroom: { name: 'Mushrooms', glyph: '♠', desc: 'Probably the good kind. Better cooked.', use: 'eat' },
  roasted: { name: 'Roasted Mushrooms', glyph: '♣', desc: 'Smoky and safe.', use: 'eat' },
  meat: { name: 'Raw Meat', glyph: '◆', desc: 'Rabbit. Cook it before you eat it.', use: 'eat' },
  fish: { name: 'Brook Trout', glyph: '≻', desc: 'Speckled, small and cold. Cook it at a fire.', use: 'eat' },
  cookedfish: { name: 'Cooked Trout', glyph: '⋗', desc: 'Flaky and smoky.', use: 'eat' },
  cooked: { name: 'Cooked Meat', glyph: '◈', desc: 'Hot, greasy, life-giving.', use: 'eat' },
  canned: { name: 'Canned Beans', glyph: '▣', desc: 'Company-store beans, dented but sealed.', use: 'eat' },
  jerky: { name: 'Jerky', glyph: '▬', desc: 'Dried venison. Keeps forever.', use: 'eat' },
  coffee: { name: 'Coffee Grounds', glyph: '☕', desc: 'Boiled at a fire with a tin can: warmth and wakefulness.' },
  water: { name: 'Clean Water', glyph: '◌', desc: 'Boiled, or drawn from a spring. Safe to drink.', use: 'drink' },
  tincan: { name: 'Tin Can', glyph: '◫', desc: 'Boil creek water or melt snow over a fire.' },
  matches: { name: 'Matches', glyph: '¡', desc: 'Strike one to light a fire or a torch. Keep them dry.' },
  kerosene: { name: 'Kerosene', glyph: '⛽', desc: 'Lamp oil. Fills a lantern.' },
  lantern: { name: 'Kerosene Lantern', glyph: '☼', desc: 'A steady light that rain won\'t put out. Press L to switch to it.' },
  shine: { name: 'Moonshine', glyph: '♨', desc: 'Warms you from the inside (for a while). Burns in a torch, too.', use: 'drink' },
  bandage: { name: 'Bandage', glyph: '✚', desc: 'Stops bleeding, binds a sprain.', use: 'apply' },
  salve: { name: 'Herb Salve', glyph: '✿', desc: 'Old-time remedy. Mends wounds a little.', use: 'apply' },
  snare: { name: 'Snare', glyph: '∞', desc: 'Set it in brushy ground (E on the ground while holding it — use from the satchel) and come back later.', use: 'set' },
  coat: { name: 'Wool Coat', glyph: '⌂', desc: 'Heavy wool. A great deal warmer.', wear: 'coat', insul: 6 },
  boots: { name: 'Work Boots', glyph: '⌴', desc: 'Dry feet are warm feet.', wear: 'boots', insul: 3 },
  gloves: { name: 'Leather Gloves', glyph: '✋', desc: 'Keeps the fingers working in the cold.', wear: 'gloves', insul: 2 },
  cap: { name: 'Wool Cap', glyph: '◠', desc: 'Most of the heat goes out your head.', wear: 'cap', insul: 2 },
  hatchet: { name: 'Hatchet', glyph: '⚒', desc: 'A short axe. Dead limbs for firewood, pitch from pine bark, hemlock boughs, birch bark for tinder; a hole through ice. Hold it with 3.' },
  glasses: { name: 'Field Glasses', glyph: '∞', desc: 'Brass binoculars. Hold with 4, click to raise; look out (Q) through them to see much further.' },
  blanket: { name: 'Wool Blanket', glyph: '▥', desc: 'Sleep warmer anywhere.', wear: 'blanket', insul: 0 },
  hide: { name: 'Deer Hide', glyph: '◭', desc: 'Green hide off a deer, rolled hair-side in. Heavy, and it smells of what it is.', smell: 0.5 },
  bearbag: { name: 'Bear Bag', glyph: '☊', desc: 'A sack on a long line. Face a tree and hang your food out of reach (E, or from here), well away from where you sleep.', use: 'hang' },
};

export const RECIPES = [
  // --- living off the land (game/forage.js)
  { id: 'rack', name: 'Drying Rack', needs: { sticks: 6, cordage: 1 }, desc: 'Built beside a fire. Hang meat or fish on it and keep the fire smoking a few hours: jerky.', fire: true },
  { id: 'weir', name: 'Fish Trap', needs: { sticks: 8, cordage: 1 }, desc: 'A stick funnel to set in a riffle overnight. A flood will take it.' },
  { id: 'leach', name: 'Leach Acorns', needs: { acorns: 3 }, desc: 'At running water: shelled, pounded and washed until the bitterness is gone. Takes a couple of hours.', water: true },
  { id: 'ashcake', name: 'Bake Ash Cake', needs: { acornmeal: 1 }, desc: 'At a fire.', fire: true },
  { id: 'frymorel', name: 'Fry Morels', needs: { morel: 2 }, desc: 'At a fire. Cooking drives off what makes the wrong ones dangerous.', fire: true },
  { id: 'roastroot', name: 'Roast Cattail Roots', needs: { cattail: 2 }, desc: 'At a fire.', fire: true },
  { id: 'boilcraw', name: 'Boil Crawfish', needs: { crawfish: 2, tincan: 1 }, keep: ['tincan'], desc: 'At a fire.', fire: true },
  { id: 'tea', name: 'Teaberry Tea', needs: { teaberry: 2, tincan: 1 }, keep: ['tincan'], desc: 'At a fire. Wintergreen steeped hot: warmth, and something for the aches.', fire: true },
  { id: 'render', name: 'Render Tallow', needs: { meat: 1, tincan: 1 }, keep: ['tincan'], desc: 'At a fire. The fat cooked out of the meat.', fire: true },
  { id: 'tallowtorch', name: 'Tallow the Torch', needs: { tallow: 1, sticks: 1 }, desc: 'Fat burns slow and smoky. Refuels the torch.' },
  { id: 'greaseboots', name: 'Grease Your Boots', needs: { tallow: 1, boots: 1 }, keep: ['boots'], desc: 'Tallow worked into the leather: creek water stays out for a few days.' },
  { id: 'vest', name: 'Hide Vest', needs: { hide: 1, stone: 1, cordage: 1 }, keep: ['stone'], desc: 'Scraped with a stone and laced up the side.' },
  { id: 'campfire', name: 'Build a Campfire', needs: { sticks: 4, stone: 3, tinder: 1 }, desc: 'Needs a match to light. Burns about two hours; feed it sticks.' },
  { id: 'pitch', name: 'Pitch the Torch', needs: { resin: 1, sticks: 1 }, desc: 'Refuel your torch.' },
  { id: 'torchwrap', name: 'Rag Torch', needs: { cloth: 1, sticks: 1 }, desc: 'A rag soaked in whatever will burn. Refuels the torch a little.' },
  { id: 'leanto', name: 'Lean-to Shelter', needs: { sticks: 8, boughs: 6, cordage: 1 }, desc: 'Keeps off rain, snow and wind. Sleep here. Best with a fire in front.' },
  { id: 'snare', name: 'Rabbit Snare', needs: { sticks: 2, cordage: 1 }, desc: 'Set it in brush and check back in a few hours.' },
  { id: 'cordage', name: 'Twist Cordage', needs: { tinder: 3 }, desc: 'Inner bark twisted into line.' },
  { id: 'bandage', name: 'Bandage', needs: { cloth: 1 }, desc: 'Clean strips of cloth.' },
  { id: 'boil', name: 'Boil Water', needs: { tincan: 1 }, keep: ['tincan'], desc: 'At a fire, by water or in snow. Makes safe drinking water.', fire: true },
  { id: 'cook', name: 'Cook Meat', needs: { meat: 1 }, desc: 'At a fire.', fire: true },
  { id: 'cookfish', name: 'Cook Trout', needs: { fish: 1 }, desc: 'On a green stick over the coals.', fire: true },
  { id: 'roast', name: 'Roast Mushrooms', needs: { mushroom: 2 }, desc: 'At a fire.', fire: true },
  { id: 'coffee', name: 'Boil Coffee', needs: { coffee: 1, tincan: 1 }, keep: ['tincan'], desc: 'At a fire. Warms you and keeps you going.', fire: true },
  { id: 'lanternfill', name: 'Fill the Lantern', needs: { kerosene: 1, lantern: 1 }, keep: ['lantern'], desc: 'Lantern oil for several nights.' },
  { id: 'bearbag', name: 'Bear Bag', needs: { cloth: 1, cordage: 2 }, desc: 'A sack and a throwing line, to hang food where nothing can reach it.' },
];

export const CONTROLS = [
  ['WASD', 'walk'], ['SHIFT', 'run'], ['C', 'crouch: quiet and low; duck limbs, stalk game, eat snow'], ['SPACE', 'jump'], ['MOUSE', 'look'],
  ['E', 'interact · pick up · drink · forage'], ['Q', 'look out over the country (climbs a big pine if you stand at one)'],
  ['1–6 · WHEEL', 'torch · lantern · hatchet · field glasses · bare hands · pole & line (if you have cordage)'], ['LEFT CLICK', 'use it: swing the torch, chop, raise the glasses, cast a line'],
  ['F', 'snuff / light torch'], ['L', 'light / put out lantern'], ['TAB', 'satchel, clothing & crafting'], ['M', 'map'],
  ['Z / X', 'eat / drink'], ['ESC', 'pause'], ['F4', 'field notes (debug inspector)'],
];

export const INTRO = (season, days) => `You come to beside a dead fire, somewhere deep in the mountains. ${season[0].toUpperCase() + season.slice(1)}, and the air already tells you what the night will be.

Two ridges back is nothing but wilderness. The railroad flag stop at Tolliver's Gap is the only way out. You know it lies along the big river, somewhere across these mountains, and not much more.

The map in your pocket is blank but for where you have been. Get up high — a rock ledge, a bald, a fire tower, the top of a tall pine — and look out. Water runs downhill to the river.

Between here and there: hollows, rivers, weather, and whatever lives in the woods.

Keep warm. Keep fed. Keep moving.`;

// Field notes: what the country teaches you, written down the first time you learn it.
export const NOTES = {
  // --- living off the land (game/forage.js)
  ramps: 'Ramps come up in the rich, wet coves before the trees leaf out, two broad leaves to a bulb, and are gone by summer.',
  morel: 'Morels come up in spring: under dying trees, in old orchards, and thickest of all on ground a fire went over.',
  falsemorel: 'A true morel is hollow from tip to stem, one chamber. Cottony or chambered inside, with a brain-wrinkled cap: leave it.',
  blackberry: 'Blackberries ripen in high summer wherever the canopy has opened: a treefall gap, an old field, a fence row.',
  poke: 'Pokeweed: purple berries on a red stalk, in old fields. They look like food and are not.',
  pawpaw: 'Pawpaws grow in patches in the shade of the river bottoms, and drop their fruit in early autumn.',
  persimmon: 'A persimmon before the frost draws your mouth shut. After a hard frost it is the sweetest thing in the woods.',
  acorn: 'Acorns are bitter with tannin. Shelled, pounded and washed in running water, they make meal.',
  cattail: 'Where there are cattails there is something to eat in any month: the rootstock, under the mud.',
  crawfish: 'Turn the flat stones in a riffle in the warm months. Not in mine water, and not in a flood.',
  teaberry: 'Teaberry keeps its red berries all winter on the dry ridges, under the oaks and pines.',
  hatch: 'On a warm evening the mayflies come off the pools and the trout rise to them. Cast where the rings are.',
  bugs: 'Mosquitoes and blackflies keep to still air near water at dawn and dusk. Smoke, wind and cold are the cures.',
  smoke: 'Meat hung in the smoke of a slow fire for a few hours dries to jerky and keeps.',
  throw: 'A thrown stone will knock fruit out of a tree. A flat one, thrown low, skips on still water.',
  sun: 'In winter, the sun on a south slope is worth a coat. A north cove never gets it.',
  weir: 'A stick trap in a riffle fishes all night while you sleep. High water takes it.',
  spring: 'Water that comes straight out of the hill, from a cave or a seep, is the cleanest there is.',
  beaver: 'Never drink below beavers. Still water, and they foul it.',
  river: 'Big-river water has been past every farm upstream. Boil it.',
  flood: 'In a flood, all water is bad water.',
  current: 'Water deeper than your knees and faster than a walk will take your feet. Cross where it spreads wide and shallow over gravel: at a riffle, at a ford.',
  brook: 'The little fast brooks off the high ground run clean, mostly.',
  pool: 'Trout lie in the deep pool under a cut bank, on the outside of a bend. Fish there, at dusk.',
  nofish: 'Muddy water, warm water, the middle of a summer day: no fish will look at a hook.',
  dam: 'A mill dam or a beaver dam is a dry way across a creek.',
  ford: 'Where a river spreads wide and riffles white over gravel, it is shallow enough to wade.',
  tracks: 'Snow and creek mud keep a record. Deer trails go to water, and to the places where a creek can be crossed.',
  ice: 'Clear black ice is strong. Grey, slushy ice over moving water is not.',
  lookout: 'Get up high and look out. Field glasses show twice as far.',
  south: 'Snow goes first off the south-facing slopes; the north coves hold it, and the cold, longest.',
  cave: 'Inside the hill it is the same in winter and summer, cool, still and dry.',
  alarm: 'When the jays and squirrels start scolding, something is walking under them, and the side it comes from is where. When the whole woods go quiet at once, it is close.',
  carrion: 'Vultures turning low over one place, day after day, mean something is dead under them. Crows on the ground mean there is still meat on it.',
  scent: 'Meat, fish, blood and cooking carry a long way downwind, and everything with a nose comes to see. Hang food in a tree, away from your bed, and keep a fire.',
};

// How far each thing carries on the wind, 0..1 (ecology.js: scent). An item that sets its own `smell` keeps it.
const SMELL = { meat: 0.9, fish: 0.85, cooked: 0.75, cookedfish: 0.75, hide: 0.5, jerky: 0.35, canned: 0.05, berries: 0.2, roasted: 0.3, mushroom: 0.08, nuts: 0.08, coffee: 0.1, salve: 0.1 };
for (const k of Object.keys(SMELL)) if (ITEMS[k]) ITEMS[k].smell ??= SMELL[k];
