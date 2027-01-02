# HOLLER — walk out of the mountains alive

A first-person backcountry survival game set in procedurally generated Appalachian wilderness, drawn in boiling ink.

Every run builds a new range of mountains, 5 km on a side. You wake by a dead fire in one corner. The railroad flag stop at Tolliver's Gap lies somewhere on the far side of the big river, and you have to find it: in some worlds the line keeps to the river, in others it only dips in over one edge and out again. In between are ridges, cliff bands, hollows, rivers, weather, wildfire and wildlife. The season and starting gear are random too.

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # static build in dist/
```

Play it at **https://ikethepike.github.io/troglodyte/**. Every push to `main` rebuilds and redeploys it (`.github/workflows/pages.yml`).

## Controls

| Key | Action |
| --- | --- |
| WASD / Shift / Space | walk / run / jump |
| Mouse | look (click the game to capture the mouse) |
| E | interact, pick up, drink from water, harvest |
| Q | look out over the country (climbs a big pine if you are standing at one) |
| 1–6 / mouse wheel | what's in your hand: torch · lantern · hatchet · field glasses · bare hands · pole & line |
| Left click | use it: swing the torch, light the lantern, chop, raise the glasses to your eyes, cast a line |
| F / L | torch on/off / lantern on/off |
| Tab (or I) | satchel: what you carry and wear |
| B | make & mend: the bench |
| J | journal: the almanac, the walk so far, places found, field notes |
| M | map: the country goes on while you read it (see [the map](#the-map-srcgamemapjs)) |
| N | keep the map folded in your hand as you go; − and + look closer |
| Esc | pause; again to resume (it also shuts the satchel, bench or journal, and puts the map away) |
| Z / X | eat / drink |
| C | crouch (quiet, low; eat snow from here) |
| F3 / F4 | performance overlay / debug inspector |
| V | fly: free flight to look around the world (survival waits); V again to land |

### Gamepad

Any pad the browser knows as standard (Xbox, PlayStation and the like); press a button and it is on (`src/game/gamepad.js`). A key or a click hands back to the keyboard and mouse. Browsers don't count a pad's button as leave to play sound, so if it is silent, press a key or click once.

| Pad | Walking | Map |
| --- | --- | --- |
| Left stick / click | walk / run | walk |
| Right stick / click | look / open the map | move the map / shut it |
| A / B (by place: Nintendo's B / A, and its Y / X below) | jump / crouch | – / shut it |
| X / Y | interact / look out | back to yourself / keep it folded in hand, or put it by |
| RT / LT | use / sight through the glasses | closer / further |
| LB / RB | what's in your hand | |
| D-pad up, down, left, right | torch, lantern, eat, drink | |
| Back / Start | satchel / pause | satchel / shut it |

With a pad in hand, what the game says on screen names its buttons: prompts, messages, the hotbar, the book, the map and How to Survive, by the letters on an Xbox, PlayStation or Nintendo pad (`src/game/padwords.js`; `tools/padwordstest.mjs` looks for lines that still name a key). A key or a click puts the keys back.

In menus the D-pad or left stick picks, A does it, B goes back, and the right stick scrolls; in the book LB and RB turn the page. Flying, A and B rise and sink, LB and RB pick a power, RT uses it, and Y lands.

### Flying through (and on a phone)

**Fly Through** on the title screen, or V in the game, lets a camera loose in the world.
- **Desktop:** WASD flies where you look, Space and C rise and sink, Shift goes faster, and V lands you where you are.
- **Phone or tablet:** put a finger down and hold it to fly. Where it lands is the centre of a floating stick (a ring shows it); slide from there to steer, gently near the centre and harder further out, eased so the view never jerks. Speed builds while you hold, slower near the ground and quicker high up. A second finger brings you to a hover to look about. The ☰ button opens the menu with its settings.
- **Limits:** the camera never goes into the ground (the highest ground around it, so a steep bank doesn't clip the view) or under water. It stays inside the map and below 450 m over the ground.
- **While you fly** hunger, cold and the random events wait, and the survival HUD steps aside.
- **Powers** (`src/game/powers.js`): in flight the hotbar becomes a row of powers, and a mark lies on the ground where you look (1–9 or the wheel picks, a click uses; on a phone, tap a power to use it at the middle of the screen). **Fire** lights the ground under the mark, and the hint says whether it is dry enough to run (right-click puts out what burns near it). **Lightning** strikes the mark. **Weather** steps through clear, fog, overcast, rain, a thunderstorm, a gale, snow (a cold snap), the great storms, hail and an ice storm, coming in over seconds and holding about fifteen minutes. **Landslide** outlines the waiting hollow under the mark and brings it down. **Flood** sends the creeks and rivers up a step (right-click lets them down); aimed at the company dam, it breaks it. **Time** runs the clock while held, and **Season** turns the year. **Tornado** (9) sets one down at the mark, to go the way the weather goes (right-click lifts it). Each one drives the world's own systems, so a fire lit in a gale runs, and a slide dams the creek it comes down on. `tools/powerstest.mjs` tries each one.
- **On a touch screen** the game starts on light settings. Walking needs a keyboard, so a phone's title offers flying only, until a key is pressed or a mouse moved.

### On a tablet with a keyboard and trackpad

An iPad calls a finger its pointer even with a keyboard on it, so the title offers **Start Walking** on any tablet, and the first key or move of the trackpad turns the desktop controls on.
- **Looking:** if the browser can't capture the pointer, the view follows it as it moves, and goes on turning while it rests near an edge of the screen (faster the nearer). A finger dragged on the screen turns the view too, and doesn't start you flying.
- **Hands:** a click uses what you hold and a two-finger click is the right button. Two fingers scrolled go through the hotbar; so do 1–6.
- **Menu:** the ☰ button, for a keyboard with no Esc.
- `tools/padtest.mjs` tries it, as a tablet whose browser has no pointer lock.

### The satchel, the bench and the journal

Three pages of one book (`src/game/book.js`), each on its own key, with a tab for the map. The world stands still while any of the three is open; [the map](#the-map-srcgamemapjs) is no page of it, and nothing waits for that.
- **Satchel:** everything you carry as drawings, sorted into pockets, with how you are and what you are wearing beside it. Pick a thing to read about it, see what it goes into, and eat, wear, set or take it in hand (Enter, a double click or a right click does it straight off).
- **Make & Mend:** every recipe by kind, what you can make now first. The card shows what it takes against what you have, whether you are by a fire or a creek, what it makes, and for what you lack, where to look or how to make it. Things built in the world shut the book as you build them.
- **Journal:** today's almanac and the signs you know how to read, the walk so far by day, the places you have found, and the field notes in chapters.

Arrows pick, Enter does it, Q and E turn the page. The frame is a fixed size and long lists scroll inside their own columns. The drawings are pen strokes in `src/game/icons.js`; pockets, recipe results and note headings are in `src/game/bookdata.js`. `tools/menutest.mjs` checks that nothing spills at five window sizes, that nothing lacks a place or a drawing, that every recipe yields what the bench says, and that Esc pauses and resumes.

**Esc and the mouse.** A browser will not hand the mouse back on an Esc press, nor for about a second after one. So the walk resumes at once, the view follows the loose pointer, and the next key or click takes the mouse again.

### The map (`src/game/map.js`)

A sheet of paper you hold up in the country, not a screen over it: time, weather and bears go on while you read it.
- **Spread (M):** the pointer is on the paper. Drag to move it, wheel to look closer at what is under the pointer (from the whole 5 km sheet down to about 30 cm to a pixel), H to come back to yourself, 0 for the whole sheet. WASD still walks: the sheet comes down into your lap so that you see over it. Drag the country behind it to turn your head. If you are hurt, or start to swim, slide or climb, it is out of your hands at once.
- **In hand (N):** folded small in the corner, following you, while you play as ever. It drops away while you run or raise the glasses. Climb and look out with it in your hand and the country is inked in as you look.
- **The ground** (`src/render/mapground.js`) is drawn from the height grid in a small shader of its own: contours every 50 and 25 m on the whole sheet, 10 m nearer and 2 m close to, with shading, woods, still water and burnt country. It is drawn only when something on it changes. Country you have not seen is bare paper.
- **The signs** (`src/game/mapsigns.js`): one drawing for each kind of place, in the colour of what it is to you (a roof, water, a way over, a height, rock). The list beside the map is their key, nearest first; a click on it goes there. The same signs stand on the compass. When the sheet is crowded the greater places keep their signs and names, and the lesser are dots until you look closer.
- **Pencil:** click for a mark, pick its sign and write a note; right-click rubs it out.
- **A course:** a click on any place or mark says how far, which way, and how the ground rises and falls between, as far as you have seen it. *Set a course* rules a line to it and puts a flag on the compass.
- **By night** it is as dark as you are, and lit by your torch, lantern or fire.
- With the debug inspector on (F4), 1–7 show data layers on it and 0 turns them off.

`tools/maptest.mjs` checks it.

### What's in your hands

Everything is held by the same hand (`src/render/hands.js`), and the hand is sculpted, not assembled: fingers, palm, thumb and wrist are soft volumes blended into one another the way flesh joins, and the one skin over them is meshed when the game loads. Built from separate tubes and balls, every piece gets its own ink outline and the hand reads as bones; as one skin, the ink draws only its outline and the creases between the fingers. Four jointed fingers close round whatever the handle is, tighter on a thin one, with the thumb locked over the near side; the skin darkens in the creases, the knuckles are a little redder and the nails paler. Behind it are a turned-back cuff and a wool sleeve leaving the picture where your elbow would be. Both hands show on the field glasses, and the lantern hangs from fingers hooked through its bail. What you hold lags a little behind a turn of your head and rides your breathing, and never burns out to white beside its own torch. `tools/handsview.mjs` photographs each tool from your own eye, then the hand alone turned about (`STUDIO=1` for only that).

- **Torch (1):** your light, your only weapon against animals, and a flame: swing it at something that will burn. It lights a laid fire or a cold hearth, the boards of an old house (hold it there twice; soaked boards only hiss), and dry leaves or brush at your feet, which burn small for seven seconds before the woods have them. Damp leaves gutter out. If it is out, F lights it from a lit lantern. A lit torch or lantern moves to your left hand when you take a one-handed tool in your right.
- **Lantern (2):** steady light that rain doesn't put out. It burns kerosene.
- **Hatchet (3):** click to swing, hold to keep chopping (`src/game/tools.js`). The prompt under the crosshair says what you are about to cut and how many strokes are left in it:
  - **a standing tree:** 6 to 22 strokes by its thickness, cut out of the trunk as you go. **It falls to the side you notch first**: open that side (the prompt says which way it will go), then walk round and cut from behind. While the notch is shallow, each stroke turns it toward where you stand. With a notch less than a fifth of the way in, it goes toward the deeper cut instead. Stand under it and it will hurt or kill you. The log and the stump part along the cuts you made, and stay
  - **a downed trunk** is cut up for green sticks; **a limb** within reach comes off: the very one under the crosshair, with every twig and leaf on it, in 1 to 8 strokes by its thickness, and it stays off (`src/world/limbcut.js`; `tools/lopview.mjs` photographs it). **Brush and saplings** are cleared. All of it is kept with the walk
  - and E, with the hatchet in your hand, takes what a tree can spare:
  - deadwood from snags
  - a blaze in pine bark that weeps pitch for the torch
  - hemlock boughs for a lean-to
  - birch bark for tinder
  - a hole through the ice to clean water

  You may start with one. If not, they turn up at homesteads and shacks.
- **Field glasses (4, `src/game/glass.js`):** click to raise them to your eyes; you shuffle while they're up. They are the quickest way there is to fill in the map. The fire towerman always left his.
  - **The survey:** everything in the view, up, down and across, goes on your map. It rolls out from you to the skyline in under half a second along every line you look down, and runs on after you have panned past, so one sweep round from a height takes in all that can be seen from there: about 3 to 5 km² from 40 m up, in a second and a half. Folds up to 25 m deep are filled in; a deeper hollow behind a ridge stays blank until you find a place that looks into it. In close woods the trees stand in the way, so climb. Fog, rain and the dark shorten it.
  - **Power:** the wheel turns a turret of three eyepieces, 4, 6 and 10 power. A stronger one makes things out further off and takes a narrower line of country at a time.
  - **Steadiness:** they swim in your hands, more in wind, cold, tired or walking, and more is seen of it at 10 power. Crouching braces them. Shift holds your breath for up to six seconds; hold it to the end and you are blown for three.
  - **Sighting:** right-click reads the ranging scale (ten mils to a long stroke) against whatever is in the middle: about how far and which way, and a pencil mark on the map. The reading is a few per cent out, less with a strong glass held steady, and it is laid off from where you *reckon* you are, so the mark is wrong by as much as you are.
  - **Animals** held in the middle are named, with what they are about and how far off, unless the ground or a trunk is in the way.
  - `tools/glasstest.mjs` checks all of it.
- **Both hands (`src/game/climbswim.js`):** climbing a tree and swimming take both, so what you hold is put away for them and comes back after.
  - **Climbing** goes limb over limb. Dead limbs stand out of the bole to left and right all the way up, a pull (about 1.15 m) apart; a hand takes one over your head, keeps it while you go up past it, and goes on to the next but one. The holds are drawn as part of the tree and the hands follow its lean in the wind, so neither slips on the other. It goes at about 3 m/s, in heaves, and a little faster down. Your view goes to the work until you move the mouse. Every pose depends only on how far up you are, so **Q** half way turns you back from where you are.
  - **Swimming** (water over about 1.3 m, or a current that has your feet) is a breaststroke, with a slow sculling when you stay in one place. The hands are at the water's own level whichever way you look: they reach along the surface, sweep apart, go under and come up again, leaving rings, and your pace and your eye rise and fall with the stroke.
  - `tools/climbswimtest.mjs` steps both a frame at a time, checks them and photographs them.
- **Bare hands (5):** at a fire, they beat or stamp it out, or throw a bucket of water (see *Wildfire*). Otherwise quiet, free, and empty unless you carry a stone, which then sits in your hand where you can see it. Click to throw a stone you are carrying (see *Living off the land*).
- **Pole & line (6, if you carry cordage):** click to cast where you are looking, 2 to 9 m out, and watch the cork (`src/game/angling.js`). It is all played where you stand, with the clock running as usual and nothing about you waiting for it.
  - **The bite:** the cork rides down the current. A fish mouthing the bait makes it dip and come up: strike then and you pull it away. When it goes under and stays, click, within about a second.
  - **The fight:** hold the button to bring it in, let go when it runs. Hold through a run and the line parts; leave it slack for more than two seconds and it shakes the hook. The pole bends and the line creaks before it goes.
  - **The fish you see are the ones you catch.** The one that comes is the nearest lying by the bait, and a bait with none near it waits longer. Drop it on their heads, or walk up on them, and they are gone.
  - Trout hold where the river makes cool, deep water:
  - **Where:** best in the scoured pool under a cut bank on the outside of a bend, then millponds, rivers and beaver ponds. Brooks and spring runs hold few, and quarry ponds none.
  - **When:** dawn and dusk are best, and a light rain washes food in. Summer afternoons and warm water are poor, because warm water holds little oxygen.
  - **Conditions:** muddy flood water spoils it. In winter you fish through a hole you chop in the ice.
  - **Fishing out:** a pool gives up a fish or two, then needs a day. The creek itself holds only so many: see [the trout](#the-trout-srcgamecreekjs).

### Field notes
The country teaches you, and you write it down the first time:
- spring water is clean; beaver water and flood water are not
- trout lie under cut banks
- a dam is a dry way across, and a wide gravel riffle can be waded
- snow keeps a record of who passed
- grey ice over moving water won't hold you
- the south slopes melt first
- scolding jays and squirrels mean something is walking under them
- vultures turning low mean something dead; crows on the ground mean meat still on it
- meat, blood and cooking carry downwind, and food is hung in a tree away from your bed

The first line of a note appears as a toast when you learn it, and the whole of it is written in the journal (J), marked new until you have read it. **Your view turns to what taught it**: the kettle of vultures, the jay scolding over the bear, the heron on the shallows, the rattlesnake on its stone, the fresh slide scar, the ford, the big pine. It eases round to it, holds while the note is written, and gives the view back; never through a ridge, never for a thing at your feet, not while you are running, swimming, sliding or hurt, and a move of the mouse ends it (Settings: *Turn to what you learn from*). `tools/glancetest.mjs` runs it. **They outlive you.** They are kept apart from any one walk, so what the country taught you in one life you know in the next, in these mountains or new ones; the death screen tells you how many you carry. Only the first walk has everything to learn.

### The telling
The walk keeps its own story as it goes (`main.js` tell): where you woke, the first time the country taught you each thing that matters (a ford, a rattlesnake on its stone, the cracks across a soaked hollow), hard knocks, a hillside coming down, a creek in flood, a fire made in the rain or struck from chert, a hearth lit, a big pine climbed, the depot first seen and how, and how you came over the big river (waded at a ford, on a bridge, in the boat, or swimming). On the map your trail is drawn pale by day, blue in the dark and broken grey in the rain, with a mark wherever something happened. When the walk ends, the train or the mountains, the screen tells it back, a line to each of the things that mattered most, in order and by the time of day. It is kept in the save. `tools/tellingtest.mjs`.

### The walk is kept at rest
There is no saving anywhere. The walk is kept when you sleep, at a dawn you meet by your fire or under a roof, and when a new one starts. **Save & quit** (Esc) keeps where you stand, once: Continue picks it up and it is gone. Die, and **Wake at your last rest** takes you back to the last sleep or fireside dawn, never to where you quit, and as you were then: a rest that left you weak leaves you weak. `tools/staketest.mjs` runs it through: a note learned, a quit, a Continue, a death, a new world.

**The almanac** heads the journal (J): where the year stands, the moon, and what you know how to read in the day. Each line past the first is a field note put to work, so the page grows as you learn: the sap is running, the oaks are loaded or have failed, weather is coming, there will be a hatch at dusk, the down wood is soaked, who is likely camped in the hills this season. It tells you nothing the signs would not tell a person who knew them.

### Tracks
Snow lying on open ground, and the mud and gravel along the water, take prints:
- your own boots behind you
- the split hearts of deer, filing along a trail or bounding wide apart when they flee
- a bear's broad pad and five toes
- turkey crosses

A deer group you come across in the snow has left its back-trail behind it. New snowfall fills old prints in, and they melt out with the snow. Snow itself lies by its own map (see [the snow](#the-snow-srcrendersnowfieldjs)): off the south-facing slopes first, deep and late in the north-facing coves.

### Water is not all the same
The drink prompt names where the water comes from, and that decides how likely it is to make you sick:
- **Spring run out of a cave:** clean.
- **Fast brook off the high ground:** nearly clean.
- **Creek:** a risk.
- **Big river:** worse, since it has been past every farm and camp upstream.
- **Still pond or millpond:** worse again.
- **Beaver pond:** the old-timers called what it gives you beaver fever.
- **Flood water:** the worst.

A dry spell makes everything but spring water worse. Boiling (a tin can at a fire) makes any of it safe.

## Finding your way

- **The river between.** You wake across the big river from the flag stop, so every walk out has the river at the end of it: a ford at ordinary water (not in a flood), the swinging bridge if you find it, one of the old johnboats, or the railroad's own span. Which of them will do depends on the water you have been watching all along. (A world whose river leaves by a side of the map, with no way over it, sets you down on the near bank instead.) `tools/cruxtest.mjs` checks it on eight worlds, and `game.audit()` that the railroad is still reachable on foot.
- **Nobody tells you which way.** The flag stop is on the big river, toward one end of it or the other, or in about half of worlds off up a side hollow where a line only dips in (see [the railroad](#the-railroad-terraingenjs-features-worldgenjs-sample-landmarksjs-buildrailroad)); you wake in the far corner on one side or the other (`terrainGen.js`, from the seed). The HUD says only that the railroad may keep to the river or may not, and to listen for the whistle. Following the water down is no longer sure to bring you to it; a stranger will tell you which sort of line it is.
- **Your map starts blank.** It holds only the ground you have seen. Walking reveals your surroundings: plenty in the open, little under the trees.
- **The map does not know where you are.** It knows where you were last sure (a place you have found, a look-out, where you woke) and how you have walked since, by dead reckoning, which drifts: a small bias in your heading and a stride never quite what you think. Your mark on the map sits inside a circle that grows about twelve metres for every hundred walked, and closes again at the next place you know. Your trail on the map ends at that same mark, and distances and bearings on it are from there, not from where you really are; so is a course on the compass.
- **The depot is seen by its smoke or its lamp** (`main.js` townShows, as `beacons.js` draws them): its stove's smoke by day, tallest at the cooking hours and lost when a strong wind lays it flat, its lamp by night; neither through rain, fog or thick haze. When you climb to look out is part of finding it. `tools/navtest.mjs` checks all of this across seeds.
- **Get up high and look out (Q).** You are really up there (`main.js` lookOut, `navigation.js` gaze):
  - **A tree:** at the trunk of a big white pine, hemlock or red spruce the prompt says so ("Climb the hemlock and look out", and a field note the first time). Q climbs it, hand over hand: your eye goes up the trunk to where the crown thins, over the cove forest's 25 m if the tree is a big one, and sways with the gusts up there. It costs energy and wind, and a wet limb can snap on the way down.
  - **Open high ground:** anywhere else Q stands you up to look about where you are. Rock overlooks stand at the rim of a ledge with the trees below under your eye; fire towers (the ladder) put you over everything. In close woods you are told so, and of the nearest tree you could climb.
  - **A fire tower:** E takes hold of the ladder, and you climb it rung by rung, up or down (`climbswim.js`). E turns you back, W and S pick the way, and Space lets go: you fall from where you are. Every timber is solid where it is drawn and goes when it falls (`landmarks.js` solid), so a tower whose legs are gone brings down the cab, you, and what you left in it. What you set down in the cab (a fire, a woodpile, a rack, a snare, a dropped stone) stays on its floor, inside its walls (`main.js` setDown; the same on any floor). The cab is a room, open over its walls: up there you are out of the rain and the wind (on the ground under it you are not), your fire is not rained out and wood dries, and you see the weather come down outside. A fire's smoke goes out at the sides, but its coals are on bare boards, and in two minutes or so they catch. `tools/towertest.mjs` checks all of it.
  - **What you look at goes on your map, and only that.** Up there you look about freely; the country in front of you is cast against the real terrain, the canopy in the way, a cone at a time, and what is new to you is drawn in on the land itself: a warm light rolls outward over ground and crowns, the contours of the far ridges stand inked behind it a moment, and it settles. Places are named as your eye crosses them, one at a time. Q again, or a step, brings you down.
  - **The field glasses** take in everything in their view (see *What's in your hands*) out to three and a half kilometres in clear air at 6 power (2.9 at 4, 4.5 at 10; past that the country is a flat wash with nothing in it to read), on the ground or up top, and a far glimpse fixes the lie of the land round it (a ridge's face seen across the country tells you the ridge). From a fire tower the eye and the glasses between them take in about a third of the map.
  - The view is best from fire towers, rock overlooks, balds and cliff edges, and the top of a tall conifer. Fog, cloud, rain and the dark close it in (a moonlit night lets you make out a little).
  - (The eye is never put under the 8 m height grid's own cell: on a knob or a ledge that cell can stand a metre or two above the drawn ground, which used to blind every look-out from a rock overlook.) `tools/lookouttest.mjs` climbs the nearest pine and checks all of this.
- **Sightings are named:** chimney smoke at the railroad, fire towers on knobs, quarry scars, coal camps, the big creek in the valley and which way it runs.
- **The compass marks the railroad only once you have sighted it.** Until then you know only that it is over the big river, and what a whistle tells you.
- **Trapper's maps:** a pencil map tacked up in some shacks fills in the hollows around it.

## Surviving

- **Body heat comes from a real model.** It depends on air temperature, wind chill (exposure is lower under canopy and in shelter), wetness, clothing insulation and fires.
- **Crossing water costs you.** Any creek water fills your boots, and walking on wet and cold eventually gives you a chill (sickness). The big river is over your head. The dry ways across are unmarked and have to be found:
  - lines of flat stepping stones on riffles, which go under when the creek rises
  - trees fallen bank to bank over narrow creeks
  - one old swinging bridge over the big river
  - the roads' bridges over the creeks, and the railroad's trestles and spans
  - shallow fords, which are knee-deep: wet, but no swim
- **Doors:** cabin, house, barn, outhouse and shed doors open and close (E). A building with every door shut is noticeably warmer.
- **Wildlife:**
  - Deer are crepuscular. They lie up in thick cover at midday and flush when you get close, graze in openings at dawn and dusk, and travel single file along their trails.
  - Who you meet goes by the season. In summer, does have spotted fawns at heel and bucks carry velvet. In autumn and winter the coats turn grey-brown and the bucks' antlers are hard, with two to four points a side. By spring the antlers are cast. An alert deer stares, stamps a forefoot and half-raises its tail; when it bolts, the tail goes up as the white flag. Wild turkeys are gobblers strutting with their fans up in spring, and hens with poults in summer.
  - Animals steer around ledges, deep water, trunks and boulders, and away from fire.
  - Black bears follow the season: berry patches and heath in summer, under the oaks in autumn, denned in a cave in winter. Don't wake one.
  - Wild turkeys feed in open woods, then run and burst up to a limb, and sit there till you have gone. At sundown the flock flies up to roost, and comes down again at first light; in spring the toms gobble from the limb, and will answer an owl.
  - They mind each other as well as you (`src/game/wary.js`): see *Each other*, under the food web.
  - Bats stream out of the caves at dusk.
  - Overhead: turkey vultures teetering in a kettle with their wings in a shallow V, crows rowing past, and small birds whirring and dipping. A flock of crows down in a field walks and pecks with its wings folded, and goes up all at once if you come near.
  - How they're built (`src/game/creatures.js`). Each animal is one skinned mesh: bodies swept through shaped rings (a deer's deep chest and tucked belly, a bear's heavy round barrel), jointed legs, and markings coloured facet by facet. A deer has its white throat, eye ring, muzzle band, belly and flag; a bear its tan muzzle; a turkey its bronze rows, barred wings, beard and bare red-white-and-blue head.
  - Necks bend. A neck's skin is shared between its joints and the chest (`Rig.flex`, `Rig.supple`), so a deer grazing, a fox at a carcass or a hen pecking is one unbroken line from shoulder to nose, and each frame the neck gives or takes until the mouth is on the ground, on any slope.
  - How they move. Legs walk, trot and bound in proper footfall order, with the hip's sweep set by the stride length so the feet don't skate. Bodies pitch and lean to the slope. Each frame the body settles so the planted feet meet the ground, and a leg over higher ground bends to its footing (checked by `tools/faunafeet.mjs`).
  - Deer and bears smell you twice as far off if the wind carries your scent to them; come at them from downwind. The HUD shows where the wind is from.
- **Night and sound:**
  - The moon goes through its month: full-moon nights are bright enough to walk, new-moon nights are black under the trees.
  - The woods sound like their season. Spring and summer have a dawn chorus and cicadas in the summer heat. On warm nights there are spring peepers by water and katydids and crickets, which fall silent when it's cold. Barred owls call year round, whip-poor-wills only in the warm months, and coyotes sound far off.
  - Thunder arrives at the speed of sound.
  - Polaris stands due north at the latitude's height, with the Dipper's pointers below it, so you can steer by it on a clear night.
  - Your breath shows in cold air. Footsteps crunch in snow, knock on ice and scrape on rock.
  - Hoarfrost whitens everything after a clear, freezing night and burns off in the morning sun.
  - Game trails and old roads show as packed tracks in the snow.
  - Brook trout hold in the creeks nose to the current and dart when you come on them: crouch, and come up from below. Look down into the water, not across it. In mid-autumn they run up to spawn, and bears, raccoons and herons come to them ([the trout](#the-trout-srcgamecreekjs)).
  - Caves have stalactites, columns, flowstone, rimstone pools and dripping water.
- **Game trails:** a net of deer and bear trails, about 70 km of it, runs between meadows, springs, crossings and the gaps in the ridges, so most ground is within 200 m of one. They are routed by least effort (steep ground dear, a way already trodden cheap, so trails join and part), then eased up or down the slope to the most even going. The tread is a hand or two wide, bare of leaves and packed hard: the brush is broken through along it, and it holds your boots when the hillside won't. The tread is drawn finer than the ground's own lattice, from how far each point lies off the trail and on which side (`worldgen.js` trailSide, `materials.js`).
- **Sign:** the animals mark the woods, so you can read them before you see anything.
  - A buck's rub line runs along a trail at the woods' edge: saplings with the bark scraped off from knee to chest height, the top broken.
  - In autumn and winter he paws scrapes on the trail itself: bare dark ovals under a licking branch.
  - A bear leaves rotten logs torn open for grubs and the dark healed scars of its claws in the grey bark of beeches.
  - Turkeys scratch through the leaves under the oaks in V-shaped patches.
  - Round a beaver pond the stumps are gnawed to points, with saplings felled toward the water.
- **Springs give clean water.** Drink from creeks and risk sickness, boil it, or find a stone-lined spring at the foot of a slope. It is cold and clean, and it fills your can.
- **Getting wet makes you cold.** Rain, wading and swimming soak your clothes and roughly double heat loss until you dry by a fire.
- **Your hands go first** (`src/game/numb.js`, `main.js` feelHands). Wet and wind take the feeling out of your fingers in a minute or two, long before the rest of you is in danger, and what they can't do is just what would warm you. Stiff, they drop matches (up to nearly half of them), miss with the flint and drill, and slip the knots in anything made with cordage away from a fire; they are slower up a tree, and numb they won't take you up one at all. What you hold shakes. Dry gloves keep it off (wet ones hardly), a fire brings them back in half a minute, and without one: get out of the wind, or crouch still with empty hands (5, C) and tuck them under your arms. `tools/numbtest.mjs`.
- **Your body runs down,** over a day, not a quarter of an hour: hunger and thirst are things to plan round on the walk (a full water bar lasts about half an hour walking), not a stop every few minutes. What kills you out here is the cold, the wet and the land. Creek water can make you sick, so boil it in a tin can at a fire.
- **An old cabin's hearth.** Where a log cabin's fieldstone chimney still stands, E at the hearth lays a fire there: loose boards pried up off the floor give six dry sticks if you have none (once to a house), and it lights by any way you have and draws whatever the weather. You dry out and warm up in front of it, its sparks start no fire in the woods, and its smoke stands up out of the chimney for anyone to see. `tools/hearthtest.mjs`.
- **Fire takes three things:** tinder (birch bark), sticks and a stone ring, and something to light it. Matches are the quick and sure way, and they run out; there are fewer of them lying about than there were (`main.js` ignition, strike, bowDrill; `tools/flinttest.mjs`).
  - **A match** flares and may die in the wet; rain and wind kill it, and a swim ruins half of what you carry.
  - **Chert and steel.** Chert weathers out of the limestone beds and washes down the creeks out of limestone country (about three loose stones in ten on limestone, fewer in the creeks, rarely elsewhere: you are told when one is). Struck on a fire steel (an old striker turns up in one homestead drawer in three) or the back of a hatchet (a poorer spark), it throws sparks into **char cloth**, a rag baked black in the tin can at a fire, three pieces to a rag and one to a try. Dry, about seven strikes in eight take on a steel; in a hard rain hardly one in eight. It lights the torch too, with a little tinder.
  - **The bow drill** wants nothing but cord and dry wood: six sticks (cut, broken off standing dead, or from a dry pile), the ring's stones and tinder. There is no luck in it. In sound hands with dry wood one spell of ten minutes makes a coal; cold, damp or worn out it takes two or three, and each goes on from the last if you stay at it. It warms you as you work. What could never catch (soaked wood, snow or rain falling on it) is refused before it costs you anything.
  - **With no fire at all** (`tools/snowgroundtest.mjs`): dry leaves stuffed down your clothes are as good as a coat till they get wet, and snow over your knees can be dug into, a hole with no wind in it that stays about freezing and will see you through any night. Below a certain cold the last of your warmth goes slower than the first, and as it starts to tell you are told what you have and what could be made of it.
- **Shelter:** build a lean-to from sticks, evergreen boughs and cordage. You can sleep there, in a cabin or by a fire. Sleeping in the cold without a fire can kill you.
- **Food:** forage, set rabbit snares, cook what you catch, and scavenge abandoned homesteads, tumbledown shacks, hunters' camps, moonshine stills, old quarry powder sheds and coal-camp ghost towns. Coats, boots, gloves, caps, blankets, a lantern and kerosene are scattered through them.
- **Fire lookouts** reveal the country around them on your map.

### Living off the land

What there is to eat follows the land and the calendar. Each plant is placed where it would grow, shows only in its season, and is written into your field notes the first time you find it (`src/world/chunkWorker.js` places them, `src/game/forage.js` is what your hands do with them).

- **Spring:**
  - **Ramps** (wild leeks) come up in colonies on the damp, north-facing floors of the rich coves, and are gone by summer.
  - **Morels** stand in the dead leaves, a few in any woods, more at the feet of dead trees and old apple trees, and thick on ground a wildfire went over. About one find in five is a **false morel**. Until you have the note for it you will pick it with the rest, and eating one raw teaches you the note. Frying drives it off.
- **Summer:**
  - **Blackberries** fruit where the light gets in: treefall gaps and old fields going back to brush.
  - **Pokeweed** grows on the same rank ground. Its berries pass for the good ones ("Pick berries") until one makes you sick; after that it is named, and you leave it.
- **Autumn:**
  - **Pawpaws** grow as patches of slim trees on the river bottoms and drop their fruit in early autumn.
  - **Persimmons** stand in old fields and thin dry woods. The fruit turns your mouth to chalk until there has been a frost; after one it is the sweetest thing in the woods, and it hangs on the bare tree into winter.
  - **Hickory nuts** lie in the dry oak woods of the mid slopes, and **acorns** under the oaks themselves. Acorns are bitter with tannin: leach three of them at running water (a couple of hours' work at a creek) for acorn meal, and bake that into an ash cake at a fire.
- **Winter:** **teaberry** (wintergreen) keeps its red berries under the snow on the dry ridge heath. Two handfuls and a tin can at a fire make a hot tea.
- **All year:**
  - **Cattails** stand in the shallow margins of ponds and slow water. The roots are starch; roast them.
  - **Crawfish** live under the flat stones in the riffles. Turn a stone (E) in the warm months. Nothing is under them in cold water, in a muddy flood, or below a mine.
- **Throwing stones:** with bare hands, a click throws a carried stone along your eye at about 22 m/s. It flies a true arc under gravity with a little air drag, and lands where it lands, where you can pick it up again. It will:
  - ask the animals each step of its flight whether it hit one (`fauna.stoneHit`), and stop there if so
  - knock apples, persimmons, pawpaws and acorns out of a tree in season, once a day for each tree
  - skip on still water if thrown flat and hard (under about 20° and faster than 8 m/s), losing a quarter of its speed each touch, and ring on ice
  - sink for good in deep water
- **The evening rise** (`src/render/hatch.js`): on a mild, still evening in spring and summer (less in autumn, a little at dawn) mayflies come off the water and dance over the pools, and trout rise to them: rings spreading where a trout holds, which is the same water the pole finds them in. There is no hatch when the water is cold (below about 8 °C) or hot (above about 27 °C), in wind, hard rain or a muddy flood, and no rises below a mine. Fishing a rising pool is up to two and a half times as good.
- **Biting insects:** mosquitoes by still water on summer evenings and through warm nights; blackflies along running water on spring days. They need warmth (above 11 °C) and still air. A breeze, rain or the cold puts them down, and smoke keeps them off: a fire nearly entirely, a lit torch by half. You hear them and see them about your head, the HUD names them, and they cost you energy, most of all a night's sleep.
- **Fire-side work:**
  - A **drying rack** (6 sticks, cordage, built at a fire) takes six strips of meat or fish. Three hours of smoke make jerky and smoked trout, half as fast in rain. Raw meat left on a cold rack turns in about a day, sooner in the heat. Crouch and press E on an empty rack to take it down.
  - **Tallow** is rendered from meat in a tin can. It refuels the torch, or worked into your boots keeps creek water out of them for three days (not a wade or a swim).
  - A **raw hide**, scraped with a stone and laced with cordage, is a vest.
  - A **fish trap** (8 sticks, cordage) is set in shallow running water: a riffle, not a pool. It takes up to three trout, mostly at night, few in winter, none in mine water. A flood takes it. Crouch and press E to take it up.
- **Sun and shade:** standing in the sun is worth several degrees, most in winter under bare trees; the shaded side of a hollow is that much colder. Sun and wind dry wet clothes, and summer sun raises your thirst.

### The year's work

Some things can only be done when the calendar, the weather and the land all say so (`src/game/work.js`; `tools/worktest.mjs` runs each of them to its ends).

- **Bee-lining.** A few hollow snags deep in the grown woods are bee trees, and the old fields and balds within about 750 m of one have flowers in them while anything is in bloom (spring, summer, and the goldenrod of early autumn).
  - On a warm, dry day (above about 11 °C, no rain, not too much wind) **E** at the flowers cups a bee and lets it go. It circles and lines out for home: you are told the bearing to sixteen points, and how long it is gone, which is how far.
  - One line is a direction. A second bee from a second patch gives a second line, and the tree is where they cross.
  - A hatchet opens the tree. With **smoke** (a lit torch in your hand, or a fire within 5 m) the bees gorge and let you work: about three-quarters of the store. Without it you take less than half and are badly stung.
  - The store builds through the bloom and is eaten down over winter. A tree you have robbed will give no more until it has built back above one comb; a tree opened in winter dies.
  - Bears know the bee trees too. Any tree with honey in it and a bear within 600 m (off the food web's map) may be torn open while you are elsewhere, most often in autumn.
  - Honey keeps, feeds you well, and smells (0.8): it draws what meat draws, so it goes in the bear bag.
  - A patch out of bloom offers nothing and has no prompt; neither has a fatwood stump once it is cut.
- **Sang.** Ginseng grows in a few rich coves and nowhere else: damp ground (moisture 0.56 up), under big hardwoods (cover 0.62 up, no hemlock shade), on a slope that faces north, low in the hollow. Sixteen patches to a world, three or four plants each, 160 m or more apart.
  - It is up from mid-spring, carries a knot of **red berries** from late summer through autumn, yellows and is gone by winter. Out of season there is nothing to find.
  - A digging stick (a stick in the satchel) or the hatchet takes the root. Dug **red**, the berries go back in the hole and the patch is there again next year. Dug **green**, it is gone for good.
  - Ten look-alike patches of wild sarsaparilla grow in the same kind of place: no berries at the top of the stalk, and nothing under them.
  - The root is the best trade there is (the digger gives most), and it can be chewed (a little energy). The digger works the patches within 700 m of his camp himself, red ones only (so they come back), the nearest first, on most days he is about, and never one you are within 80 m of.
- **Sugaring.** A **spile** (a stick and the hatchet) and a **bark bucket** (tinder and cordage), with the hatchet in your hand at the trunk of a big maple: **E** taps it. Up to six taps.
  - The sap runs on freeze and thaw. A spell below −1 °C in the valley loads the trees (about a fifth of a day fills them); when it then stands between 1 and about 12 °C the sap comes down, and the run spends what the freeze put by. No freeze behind the thaw, no run; frozen, no run; a warm spell stops it and uses up the charge.
  - Only in bare woods: a maple in leaf gives nothing, and a run in the fall is a third of one in late winter.
  - A bucket holds four. Sap is clean drink as it is. Four of sap and four sticks at a fire boil down to one of **maple syrup**. Crouch and **E** on an empty bucket pulls the tap.
- **Snares catch by sign.** Where a snare is set now decides what it does: the brushy edge between woods and open (forest cover 0.2 to 0.65), damp ground and hollows are good; the bare floor of big timber is poor. You are told which when you set it.
  - It is baited from your satchel if you carry nuts, fruit or honey, with the cheapest of them (acorns first, honey last), once each time it is set or reset with you standing at it; you are told with what. Baited it has 1.8 times the catch, catches more at night, and half as much within 450 m of where the coyote pack is hunting.
  - A catch left hanging is found by something else, mostly at night, and sooner on the pack's ground. It is safe while you are within 25 m and awake. A robbed snare reads "sprung and empty".
- **Wet wood and dry.** Rain soaks the dead wood on the ground in about an hour, and it takes a day or two of sun and wind to dry (melting snow keeps it half wet).
  - Sticks **picked up off the ground** come as wet as the ground is. Wood you **cut** (hatchet in hand), **break off** dead timber, or take out of a building, or off a drying rack you pull down, is dry in any weather. The satchel shows "Sticks (damp)" or "(wet)": the armful is as wet as its mix.
  - Wet wood adds up to 48 points to the chance a match is wasted, starts a fire that lasts as much as 40% less, gives as little as half the burn when fed, and makes the fire **smoke**: `fire.smoky` (0..1) multiplies its smoke for a couple of minutes.
  - Sticks dry in a few minutes by a fire, slowly under a roof. A **woodpile** (six sticks; up to four piles) under a lean-to, a roof or a rock house stays dry and dries out; one in the open takes the weather.
  - **Fatwood**: the stumps of old pines on the dry ridges, about seventy to a world, split with the hatchet for two pieces each, once. One in the satchel is burnt to light a fire whenever the wood or the weather is wet, and it cancels both. It also feeds the torch.

### On the river

An old flat-bottomed **johnboat** lies pulled up on the bank of the big river in two places, a mile or so of water apart (`src/game/boat.js`; found from the seed: a slow, wide reach with a bank low enough to drag a boat up, and forty metres of clear water below it, so she is not set straight down on a bar). **E** at it shoves it down the bank and puts you in it (the keys are on the prompt till you have used them a while); **E** again, with a bank in reach, steps you out on the side you are looking at and pulls it up.

- **Tie it up.** Pulled up, it is tied to a tree if there is one within 12 m, the length of its line, which is about five banks in six; on a wide bar there may be none, and you are told so. Tied, it rides out high water where it is. Not tied, a river that comes up under it takes it, and leaves it on some bank below. You find both boats tied to a stake.
- **It goes where the river goes.** The boat rides the water that is drawn, and is carried by the same current the river model gives the spot it floats on (Manning's equation on the depth and slope there): the thread runs, typically 1.5–1.9 m/s on the trunk, the pools above a ledge crawl at under half a metre a second, and the shallow edges and the insides of bends hardly move at all. Left alone it drifts.
- **The pole.** **W** leans on the pole, a shove every couple of seconds, good for about 1.5 m/s through the water where it finds bottom and less than half that where it doesn't (over about 2.6 m it is only a paddle); **S** backs her; **A** and **D** turn her, and your eye turns with her. The hull holds its line along its length and slips sideways only slowly. It costs a little wind. With empty hands you see the pole in them; take up the fishing pole or the glasses and she drifts while you use them.
- **Shoal water.** She draws about 14 cm. On a bar she grinds to a stop and has to be shoved along the bottom a hand at a time, or you get out and walk. At ordinary water most of the river's ledges and riffles are too thin to float her: she fetches up on the lip and is shoved over, which is slow; a river well up carries her over them, and that is when they are white. A bank turns her along itself, and leaning on the pole always brings her bow round and gets her off into the stream. Rocks and standing timber stop whichever end of her meets them, and she swings on it.
- **White water** throws her about and comes in over the side; the bilge fills as the square of how rough it is, and you bail it slowly in quiet water, quicker with a tin can. Half full she warns you. Full, or over the lip of a fall, she rolls: you are in the river, wet through and swimming, and the empty boat goes on down with the current until it grounds or the river slackens under it, where it can be found again, bottom up, and righted. A fallen tree turns an empty boat aside, out round its end. A river in spate is white water from bank to bank.
- **She can be broken.** A rock met at more than about 1.4 m/s, one just awash included, or a shoal in fast water at more than 1.7, splits a plank; a slow bump, or a bar in quiet water, does nothing, and being held on a rock is not being hit by it again. Split, she leaks for as long as she floats: a small split you can stay ahead of if you rest the pole and bail, a bad one only with a tin can, and left alone a bad one sinks her in under a minute. Pulled up, **E** patches her with one pine pitch and a rag or birch bark, twenty minutes a patch, and a bad split wants two. No blow does more than a third of what she can take, but they add up unmended: past that she breaks up under you for good and her boards wash up along the banks below. There are only the two. Going over a fall or being rolled on a fallen tree does her harm too. Measured on seven-minute runs, someone who only follows the middle of the river usually splits a plank, and someone who steers for deep water mostly doesn't. `tools/breaktest.mjs`.
- **Reading the rocks** (`src/world/rockwakes.js`). A rock in the current shows on the water: heaped against its upstream side, broken water behind it, a line of it off either shoulder, all drawn out downstream and bending as the river does. In still water, where one just under splits a boat poled hard at it all the same, the water shoals over it and laps round it. Nothing is laid on the river: they are a map (within about 45 m) of where the water is troubled, made from the same circles the boat strikes, and the water's own shader breaks its own foam there and carries it on its own current. Well under, nothing shows. `tools/falltest.mjs` checks both, and the waterfalls.
- **Ice** holds her where she lies until it goes out.
- You sit low, your eye a little over a metre off the water, and she rocks.

`tools/boattest.mjs` finds the boats, pushes one out and leaves it alone for a minute (downstream, on the water, at about the water's speed), poles and turns it, lands it, takes it through a save, grounds it on a bar, ices it in and fills it until it goes over (`SHOTS=dir` photographs the river from the boat). `tools/moortest.mjs` holds W and never steers, puts her bow to the bank, lands her, brings the river up round her tied and untied, sends her empty onto fallen trees, and rolls and rights her.

### Other people in the hills

**This is a setting, and it is off unless you turn it on** (Settings: *Other people in the hills*). Off, there are no camps, no barter and no visitor: the hills are yours alone, which is the game as it is meant. Turning it on or off takes effect at once.

You are not the only one out here, only nearly (`src/game/folk.js`; `tools/folktest.mjs` runs all of it to its ends). A few people make their living off this country by the season, each camped where his work is, placed from the world's seed:
- **The sang digger:** late summer and fall, in a rich damp cove near water.
- **The man at the still:** spring to fall, up a dark hollow on a cold branch. He runs only on still nights (in wind the smoke lies down and tells on him), and nobody is there by day.
- **The hunter:** fall and early winter, camped on a gap.
- **The trapper:** winter, on low ground by the slow water.

Each is in the country only in his season and not every day. He keeps hours: a fire at dawn and from dusk until he turns in, out at his work through the day, in camp all day when it rains. **The first you know of any of them is a smoke on a far ridge that is not yours, or a light at night** (their fires are drawn among the far smokes and lights with your own; a still's is thin). A camp's fire is put on your map once you have been to it.

- **Trade.** E at the man by his fire: he says who he is, then offers the swaps he would make for what is in your satchel, one at a time (E again takes it; let it lapse and he thinks of another). Each reckons by his own needs: what the country gives you (honey, syrup, hides, fish, morels, fruit) for what a store gives him (matches, salve, snares, kerosene, whiskey, a blanket). His outfit is what he came in with for the season, and it runs out.
- **News.** What he tells you is always so, because it is read off the simulation: the weather a day ahead (the front that is coming), where the deer are using and why, where the pack is running, a fire in the woods and which way, the nearest bee tree, which way the railroad lies, whether the trout are rising. If he has seen the smoke of your wet wood he says that too.
- **A still is come up on with your light showing.** Walk in on one in the dark and there is a kicked-apart fire and nobody, for days.
- **A camp gone through** while its owner is out gives you one of each thing lying to hand. He knows who did it (who else is there?), will not deal with you again that season, and may be gone by the next day.
- **Sang** is what all of them want most: the digger gives coffee, tins or a blanket for it, the others their best.
- **A camp is a place.** The ground of a camp is trodden bare (nothing grows inside about 5 m of the fire), the tarp and the kit are solid, and the man in it breathes, and turns to look at you when you come inside 9 m.
- **Heard before seen.** From about 20 to 230 m off an occupied camp you hear it now and then: an axe on dry wood, a cough, the digger whistling. Not a still; a still is run quiet.
- **A visitor.** Keep a good fire of an evening (17:30 to 20:30, burning well, you beside it) within 150 m to 1.5 km of a camp whose man is in, in dry settled weather, and he may walk over: about one evening in seven, two in five if your fire is smoking or he has seen you about. He comes in out of the dark from 110 m, hails you, sits across the fire, trades and tells the news as he would at his own, and goes home when the fire dies, you leave, or it gets on for ten. Not the man at the still, not one you have robbed, not in rain, storm or with fire in the woods, and not two evenings in three days.
- **A night is one night.** Who is home, and whether he knows you, is settled by the day the night began on and holds till noon: midnight changes nobody's mind. Whether you have been hailed in is kept in the save.
- **His fire ring** is yours to use while he is out (he banks it once when he leaves; what you put on after is left alone), and it goes with the camp when the camp is struck.
- **Fire in the woods moves anybody:** a camp with fire inside 160 m is left.
- **The hunter hunts.** On about half his days a deer comes out of the nearest herd that is not standing in front of you, and the gut pile he leaves a little way from camp draws what a carcass draws (`ecology.js`). He will tell you where it is, so you can go round.

## What the backcountry throws at you

Nothing comes out of nowhere. The weather is the fronts' own (the sky tells you a day ahead: mares' tails, a ring round the sun, swallows low, no hawks at noon), fire comes from lightning and embers, a flash flood from the runoff model rising under a hard rain (you hear it coming down the hollow as it does), a landslide from soil soaked through (and before it goes, cracks across the slope at its head, trees leaning out, a bank running brown), and the animals are the food web's own. Only small things are left to chance: a dead tree coming down in the wind under thick timber, with a crack first.

**The director** (`main.js` direct). It never makes anything happen that the world would not. It keeps count of how long the walk has gone without anything happening to you (a field note, something seen from a height, a herd or a bear about, a hurt, a slide), and when it has gone quiet for about five minutes it brings forward what the world has coming: the next front sooner (it still shows itself in the sky first), the nearest real herd, flock or bear bound for good ground of its own that happens to lie across your way (`ecology.js` lure), or a soaked hollow in sight let go. Never while you are hurt, cold, worn out, lame, bitten or sick. `tools/directortest.mjs` holds the quiet open and watches what it does.

- **Weather:** cold fronts, blizzards, thunderstorms, dry lightning, multi-day deluges, fog.
- **Flash floods** come down narrow hollows as a wall of water and timber, and you hear one before you see it. Rivers swell more slowly in a long rain, then leave their banks and take the bottomland: camps, meadows, roads and houses. Go up, not along.
- **Strainers** (`src/game/strainers.js`): trees down across the current on the outsides of bends, about twenty to a world, over half of them on the big river. The water goes through the branches and you don't: swim or wade down onto one in a real current and it holds you there. Hold W or Space to haul yourself over the top, which takes a few seconds and most of your wind, longer with numb hands; out of wind, you are half under while you do it, and if you do nothing you drown. The johnboat is stopped, and rolled if she is left there. They never reach all the way over, so the inside of the bend is open; you can see them, and hear the water hiss through them from 50 m. Never near a ford, a crossing or a bridge, though the drift a flood lodges at a road bridge does the same. In slack water one is only a tree in the way. `tools/strainertest.mjs` (`OUT=dir` photographs one).
- **Wildfires** start from lightning, from embers on the wind, or from your own careless campfire. In the leaves on a still day one goes at about a metre a minute and you can walk round it; in dry grass, up a slope, or in the crowns with a gale behind it, it can outrun you.
- **Black bears** usually leave, sometimes bluff-charge, and rarely attack. Two things make them dangerous: running (from a huff or a bluff, it comes on for real), and a bear on a carcass, which will not give up its meat. Once it has rumbled at you, take another step toward it and it charges. Crows on the ground and vultures turning low say where the meat is; come at it from downwind and it smells you sooner. And a **sow with cubs** (about two bears in five, spring to autumn, one or two cubs at her heels: `fauna.js` cubsOut) will not give way at all: come within thirty metres of the cubs and they go up the nearest tree like squirrels while she rears to face you; a step more and she charges. Back off past forty metres and she lets you go. `tools/cubtest.mjs`.
- **Falling dead trees** in high wind.
- **Rain on a fire:** an open fire burns down two and three times as fast in rain and a hard rain beats it out, awake or asleep; thick timber overhead helps, and a lean-to, a roof or a rock house keeps it altogether. With wet wood smoking and matches failing in the wet (`work.js`), where the fire is built is most of keeping one through a wet night.
- **Landslides** (`game/slides.js`): in a long soaking rain a steep hollow can let go.
  - **When:** the ground takes up the rain over about a day and gives it back over days. Only the wettest spells soak it through: a few days in a wet year, and never while it is frozen. Then about one a year goes somewhere in the range, and one under a burn goes five times as readily, because the dead roots no longer hold the soil.
  - **Where:** never within 30 m of you, on top of anything you have made, or over anyone else's camp.
  - **What it comes down on:** some of the hollows waiting to go stand over something. What happens depends on what it is:
    - **A road:** the heap buries it; where the chute crossed it, the road is gone.
    - **The railroad:** buried under metres of earth where it runs in a cutting or along the foot of a slope.
    - **A homeplace, shack, camp or still:** the toe's front edge comes in against it. The building is racked over down the slope, shoved along and buried to the sills. Its doors no longer shut, it gives no shelter or warmth, and half of what could be searched in it is under the dirt.
    - **A small creek:** the heap stops it. The water backs up behind it into a pond, which fills at the rate the creek brings water down (a day or two in a wet spell) and spills over the top. Within a day or two of that, sooner in high water, the dam breaks out: the creek's channel is cut back down through the heap, the pond drains away, and a flood surge runs down the creek below. Asleep near enough, it wakes you.
  - **Caught on it:** you go down with the ground, as the trees on it do (further the higher up the chute you stood), and it lets you go at the foot half under the dirt; it takes a few seconds and some strength to drag yourself out.
  - **What you notice:** most go far off and are only heard, a long low roar arriving late at the speed of sound. One in sight starts with a crack like a rifle shot. The trees on it go over and ride the ground down, dust goes up off it, and the raw chute and heaped toe open as you watch. Caught on it, you are knocked down and carried. Close enough, it wakes you.
  - **Before it goes:** when the ground is soaked near through, the heads of the waiting hollows round you begin to part from the hill (`world/slides.js` crackShape): two ragged cracks open across the slope near the crown, raw soil showing in them and the ground below the upper one let down a hand's breadth, and the trees on the sheet lean out downhill. They are in the ground you stand on and the ground drawn alike, and close again when it drains. `tools/cracktest.mjs`.
  - **Reading the danger:** the first fresh scar you come to is written into your field notes. After that the almanac tells you when the ground is soaked enough for the steep hollows to go.
- **Footing** (`player.js`): the ground holds you only where it would.
  - **No way up a face.** Ground steeper than about 50° can't be climbed by any line: the part of your move that would climb it is taken off along the way you are actually going (so strafing and zigzagging find no way round it), you can't come down on a face from a jump, ground more than a short step over your feet where you would land is a wall, and there is no springing off ground over about 40°. The scree under a face is a scramble, and fair. `tools/cliftest.mjs` stands at the foot of the steepest faces in a world and tries every way up (14 of 14 climbed by jumping before; none now).
  - **Steep ground takes your wind.** Climbing 30–50° is a slow scramble that spends your wind (crouched, with a hand down, less); blown, it is a step at a time.
  - **A slip is never bad luck.** Running on steep ground that is slick wears your footing away: wet leaves in the fall the worst of it, then a glaze after freezing rain, rain-greased clay, crusted snow, and a fresh slide's raw earth worst of all in the wet; downhill far more than up. It begins at about 20° (15° on a glaze) and goes by steepness and slickness alone, with no dice in it. Walking never costs you your feet, and easing off gives them back within a second.
    - **You feel it going.** The boots skid and catch, with the scrape of whatever is under them, the view lurches down the hill, your hands go out, and you lose a little pace; then once more, harder. There is always more than half a second between the first skid and the fall, and mostly two or three. Only the first couple of skids are put in words.
    - **You can see it.** Slick ground lies in patches of 5–8 m, darker and glinting with the wet (or the glaze, or a hard crust of snow), with sounder ground between: the shine is drawn from the same field that takes your feet (`world/slick.js`), so a line picked between the patches is a line that holds. A trodden game trail hardly slips at all.
    - **A tree is a brake.** Pass within arm's length of a trunk when your boots have begun to go and a hand on it steadies you. Going down, hold **E** to get an arm round the next one: it stops you short, though at a fair speed it wrenches, and at a great one it is torn out of your hands and only slows you.
    - **Run on, and it is a fall down the hill.** You go down the fall line on your back until it eases, you dig in (crouch, or pull back), or something stops you, which hurts by how hard you hit it; a hard one can turn your ankle. A lit torch may go into the wet and out, and a stick or two goes off down the slope.
    - **Too steep to stand** (over about 50° going down, or 45° at a run) takes you the same way, but your heels go first, and a bank only a couple of metres high is just a bank.
    - `tools/sliptest.mjs` counts the falls, the warning before each and how far each takes you, and catches hold of a tree.
  - **Brush drags by what it is.** Rhododendron holds you hardest, then laurel and cane, briars, sumac; a knee-high laurel is pushed through, and only a shrub tall enough to have a woody core has one to go round.
  - **Rocks are what they look like.** A boulder, a ledge block, a stump, a fallen trunk (long down, or put down by a storm or your hatchet), a logjam or a loose timber off a building is solid exactly where it is drawn and nowhere else. Each one is rasterised from above in the chunk worker (`world/rocktops.js`, 20 cm cells: its top and its underside as the instance lies), and that is all the player meets. You stand on a rock's top where you see it, hop up onto one up to about a metre and a quarter high, step up onto a low stone rather than wade through it, and drop off one onto the ground beside it. Where its flank rises past your ankle you are stopped, at whatever height the ground meets it (on a slope too, where the downhill side of a boulder used to let you in), and you slide round it along its flank. A flank too steep to stand on (over ~48°) and more than a step off the ground is not a top, so you can't perch on one, and none of it is a way up a cliff. The side of a low stone, where the hill drops away beside it, you walk over, not down through. Come down on such a flank and you slip off it, onto the top if that is by you, else down the side, never into it. Stepping off a boulder at the lip of a face takes you down the face as walking onto it would (a slide), not out into the air over it. Footsteps knock on rock and on wood. `tools/rockjump.mjs` drives the player at rocks of every height, walking and jumping, and counts frames with the body inside the drawn rock: none now, where the old knee-to-head circles let you into about 40% of rocks walking at them, and two-thirds or more of those between knee and hip height; `RT=stump,oldstump,log,tornlog` for the wooden ones.
  - **Getting onto things.** A foot on the edge of what you are jumping at takes you up onto it with your pace, and the eye follows over a moment. A step down (to half a metre) is a step; anything deeper you drop. Space pressed just before you land jumps as you do, and just after you have walked off an edge still counts. How steep the ground is (for a slide, a face, or footing to spring from) is reckoned on the hill alone, not on the log beside you. What you come to be inside of (a door shut on you) eases you out and never throws you. Things with only a plain collider (a wall burnt to the knee) are stood on at their top. `tools/hoptest.mjs` runs, stands, walks along and hops about on fallen trees, logs, stumps, rocks and loose timbers and counts shoves, pops of the eye, sinking in, jumps killed or not answered, freezes and false slides.
  - **Never pinned.** Pressing on and going nowhere against something for a second and a half, held on every side, puts you at the nearest free place (the F4 inspector keeps where, and what was round you, in `game.stuckLog`). `tools/stucksurvey.mjs` walks long legs through the woods and `tools/rockwalk.mjs` along the feet of cliffs, up bouldery creeks and past rock houses, and say what held the walker; `tools/banktest.mjs` walks out of forty creeks to be sure no bank keeps you in (only the walls of a gorge do).

## How the world is built

### Geology (`src/world/geology.js`)

The rock is modelled as Southern Appalachian sedimentary country, with a crystalline core.

- **The layers:** repeating cycles of shale, limestone, shale and a massive 15 m sandstone cap.
- **Folding:** anticlines and synclines run parallel to the ridges, so a ledge climbs and falls across the country instead of lying level.
- **Crystalline belts:** in the granite and gneiss of the old core there are no beds, so no ledges and few caves.
- **What follows from the rock:**
  - Differential erosion turns hard sandstone into cliff lines and ledges, and soft shale into benches. The height grid is only 8 m, so `sample()` takes out the grid's cell-wide version and weathers the beds again at its own point (from the unweathered heights, kept for it). A sandstone ledge is a real step in the ground, a near-vertical face 10–15 m high a few metres wide, running along the contour wherever the bed outcrops.
  - **A cliff is the ground.** No rock is placed to make one. The terrain shader draws any face steeper than ~55° as rock, from the world position: bedding planes of uneven thickness running level across it, partings that fade in and out, joints breaking it into blocks. Sandstone faces are pale, so rimrock shows as pale lines through the woods. Nothing roots in a bare face; a block juts from it here and there, and blocks fallen from it gather as talus at its foot (`chunkWorker.js`). Fallen trunks lie only where the ground stays under their whole length.
  - **Nothing lies level on a slope.** Everything set on the ground meets it (`world/settle.js`). Sticks, stones, nuts, pebbles, moss, fallen branches, logs, windthrown trunks and a flood's wrack and logjams lie along the ground under their footprint (a plane fitted to it, the model sheared to it) and are let down to touch its lowest point, so none hangs over a dip or off the downhill side. A moss pad over ground too curved for it is a smaller pad. Boulders and ledge blocks lean partway with the slope and are bedded until their girth is in the ground all round; stumps stand plumb with their downhill side on the ground. `tools/propfit.mjs` rasterises every drawn instance and measures the air under it against the same model on level ground: things hovering more than 10 cm went from 60–95% of sticks, moss, branches, pebbles, logs and stumps (and two-thirds of ledge blocks, some by metres) to none of the small things and an eighth of the ledge blocks, those on faces of 70° and more, where a block jutting from the face is what it is. `tools/propview.mjs` photographs them along the contour.
  - Creeks fall where they cross sandstone.
  - Rock shelters ("rock houses") form where shale weathers out from under a sandstone cap.
  - Caves dissolve out of limestone where it outcrops on a valley wall.
- **Eleven rocks to look at.** Four classes (sandstone, shale, limestone, crystalline) shape the land. Within them, what you see is one of eleven, by its height in the beds and where it is in the country: sandstone, conglomerate, grey shale, red mudstone, limestone, dolomite, chert, coal, granite, gneiss and greenstone (`geology.js` kindAt).
  - Each has its own face, drawn in the terrain shader from the world position (`render/rockface.js`): cross-bedded sandstone, pebbles in the conglomerate, fissile shale, fluted limestone with chert in it, banded and folded gneiss, jointed granite, sheared greenstone. The bed is found at each pixel's own height, so a contact is where it is, however coarse the ground's lattice.
  - **How one passes into another** is drawn for what it is: shale and limestone in thin beds turn about till one has it all; a ragged dolomite front with chert strung along it; pale seat-earth under the coal, and old river channels scoured into the top of it; the conglomerate's pebbles thinning upward into sandstone; granite sending dikes into the gneiss and holding lumps of it.
  - **The old core lies on the beds along a thrust** tilted at 34° (`contact`): the beds under it dragged up, then broken to rusty rubble and a skin of clay, then the core ground out into streaks. Granite lies under gneiss under greenstone. What shapes the land (`layerAt`) still goes by the old upright line, so terrain is unchanged; the two lines on the map are within some 65 m.
  - The thrust keeps at least 18 m clear of every cave and mine mouth (`GEO.keep`), so the hill around one is the rock it is dug in. `rockAt` goes by what is seen and named (`classAt`).
  - **Joints** stand along the folds and square across them. The ledges on the cliffs are turned to them and drawn as the rock they stand out of (`materials.js` makeBedrock), so a bed runs on from the cliff through the block.
  - `tools/contactview.mjs` finds and photographs the contacts.
  - The soil takes some of its colour, and the boulders are the rock they lie on or fell from: slabs of the bedded rocks, rounded blocks of the crystalline ones, and a stranger here and there. A stone you pick up is named for its rock.
  - `tools/rockview.mjs` photographs the best face of each in a world.

### Under the ground (`src/world/underground.js`, `src/world/caverns.js`)

Caves and coal workings are the same thing underneath: a net of passages laid out from the world's seed inside the hill as it really stands, never with less than about a metre and a half of rock overhead. A cave keeps to the limestone, going with the bed as it bends (a spring's floor may be cut a little into the shale that turned the water out).

- **One plan for everything.** The net is laid on a 40 cm grid: walls, floor, roof, distance from daylight, water. You walk on it, are stopped by it and wade in it; and the rock is meshed from the same grid (surface nets), so what you see is what stops you. Where there is no headroom you go on bent double.
- **Caves** wander 40–80 m in along the beds, opening into rooms, with a squeeze here and there and two to four lesser ways off. Drip-stone grows in clumps where the roof drips, and joins into columns; flowstone comes down the walls, rimstone rings the pools, slabs lie under the roof they fell from. The find is at the far end of the longest side way.
  - A **spring cave** climbs along its stream to the pool it wells up in.
  - A **dry cave** goes down to standing water.
- **Mines** are room and pillar: in from the portal, then a heading turned to run along the seam where it lies nearest level, others beside it, crosscuts between, some closed by falls. Every mine is its own maze of some 2000 m². Timber sets, lagging, track, a coal car, cribs. The floor is the seam's own floor, wherever the folds take it, so the coal runs black along the walls with a parting of clay through it and pebbly sandstone for a roof. What lies below the portal stands in orange water, and where that would reach the roof they stopped. **Blackdamp** lies in some of the low dead ends: the flame goes blue, then out, and then it is you.
- **Water rises in there.** A spring cave's stream backs up over a metre in a flood while it stands level with its creek at the mouth, and runs hard toward the daylight; a dry cave's pool comes up the passage as the hills fill. Where it meets the roof there is no air. The surface mirrors the walls and the torch.
- **Light:** the day fades with the metres in from the mouth, and past that there is what you carry.
- **Checks:** `tools/undergen.mjs` lays out a run of worlds with no browser (roof thickness, caves in limestone and mines on their seam, every way reachable, no hole in the rock, no hillside through the passage). `tools/undertest.mjs` walks every way in and out with the player's own legs, blunders into the walls, and tries the bad air, the flood and a save. `tools/underview.mjs` photographs them and draws their plans.

### Landslides (`src/world/slides.js`; sited in `terrainGen.js` siteSlides)

- **What a slide is.** Appalachian slides are shallow: the metre or few of soil and broken rock on a steep hollow slips off the bedrock as a sheet and runs down the fall line. Like every landform here it is a shape in the ground (`worldgen.js` sample, before the streams are cut, so a creek keeps its own channel), dressed by the ordinary rules. Nothing is placed to make it.
  - **The crown scarp:** a ragged horseshoe step at the head, 1.6–3.8 m, with lower scarps down both sides. When fresh it is a near-vertical cut bank of raw soil, not a ledge, so no outcrop juts from it.
  - **The chute:** the ground let down by the depth that went.
  - **The toe:** what came down, a hummocky lobe heaped with about the volume the chute lost, wider and thinner. Its front is a steep rounded lip, and it runs out on the gentler ground below.
- **Where.** Hollows of 29–42°, with the upper soil on shale or the old crystalline rock (never on the sandstone that holds up the cliffs), where the fall line runs on long enough to carry a run-out. They are kept clear of creeks, roads, the railroad, game trails, sites, caves and falls, and the coal mines keep off them.
- **Old scars.** About fourteen went long ago and lie in the world at every age:
  - **Fresh (a few years):** raw olive-brown earth on shale, red-orange clay on the crystalline rock. Uprooted trunks lie jumbled down the chute and toe, each following the fall of the ground under it, half buried rather than bridging a hollow. Blocks of the broken rock lie among them, and the trees that rode the toe down stand at all angles (the "drunken forest").
  - **Healing (ten to forty years):** the chute grows back the way an old field does: broomsedge and blackberry, then a crowded pole stand of tulip poplar and pine, every stem the same age.
  - **Old (a century and more):** a step and some lumps under full forest.
  - **From far off,** a fresh chute is a raw stripe down the hillside (`farland.js`).
- **Waiting.** Another thirty-odd hollows are sited the same way and are waiting to go (see *Landslides* above).
- **Over something.** Another six to twelve wait over something, and only these come down on anything (`siteReaching`):
  - **Roads, and small creeks:** slides whose run-out happens to cross one.
  - **The railroad:** a crown up the slope from where the line is cut in or runs along the foot. Those valley sides are gentler than a hollow's head, so 16° is enough there: the line undercuts them.
  - **A homeplace:** a shallow slide whose toe's front edge, a metre or so deep, comes in against the buildings, behind homesteads, shacks, camps and stills.
  - **A creek:** a valley side whose toe comes down across the creek with open water above and below it, in a valley narrow enough to fill.
  - **Never:** the big river, a lake, a fall, a mill or beaver dam, a ford or crossing, a bridge, a trestle, a high fill, a tunnel mouth, the flag stop or where you wake.
- **Lying over what was there.** For these, `sample()` lays the slide's ground over everything shaped after it: the road bed, the track bed, the levelled yard and the creek's channel. The toe heaps over them, and the chute takes them away; the road's ruts and the ballast are no longer drawn there.
- **Slide dams.** Where a toe crossed a creek, the heap fills the valley floor from side to side. It is a ridge 2.5–5.5 m over the creek where it comes out from under the heap, with faces at 1:2.5, reaching across until the valley sides stand above it (measured at siting). A dam on a floor too broad for that gets none, and the creek goes round the toe.
  - **The pond:** found by a flood over a 4 m grid of the ground about the dam, from the creek above to the lowest way out below, run a few rows a frame. It is drawn as a lake's still sheet at its own rising level, and is water in `waterAt`: it can be drunk from, waded, swum and frozen over. It never stands over a homeplace, a crossing or ford, a road, the track or your camp: it rises no higher than a hand under the lowest of them in its basin. In a flood the creek running into it stands over the pond's own level, and there `waterAt` gives the creek's water, as is drawn.
  - **The break-out:** the pond's own volume goes down the valley, over the ground if you are near (`loose.js`), by the creek's reaches if you are not (`hydrology.js`).
  - **The ponds made:** on the worlds measured, 2.7–5.4 m deep over about a fifth of a hectare in the narrow valleys, smaller or none elsewhere.
- **A slide going while you watch.**
  - **The new build:** the chunks it crosses are built again in the workers with it in them, and held back until it settles. A worker lays the plants out on the ground as it was, then lets the ground go under them: it takes away what stood on the chute, re-seats or tilts what rides the toe, and adds the slide's debris after everything else. So every tree, rock and stick outside the slide keeps its place and its index, and things picked up, blown-down trees and deadwood keep their names.
  - **The old ground meanwhile:** the old mesh is moved vertex by vertex through the same shape at each step of the way, so what you stand on is always what is drawn. Its colour turns to the new build's raw earth.
  - **The swap:** when it settles, the new build is swapped in, the trees and rocks inking over the old ones.
  - **What it comes down on:** a vertex where the slide lies over something built or cut is taken from the ground itself at each step. Buildings rack over as it reaches them. A chunk that loads while a slide is going joins it as far as it has got; one asked for before the workers heard of the slide is asked for again.
  - **Checks:** `tools/slidetest.mjs` checks the seam while it goes and after (drawn ground against `groundAt`), every instance outside the slide unchanged, nothing standing on the chute or floating on the toe, the longest frame, and a save and reload.

### Terrain (`src/world/terrainGen.js`, run in a worker)

1. **The mountains are worn, not drawn** (`src/world/erosion.js`, a landscape evolution model). The land is pushed up slowly, faster in some places than others, while water cuts it down. Every cell drains to a neighbour, the water gathers down the tree that makes, and a stream wears its bed in proportion to its slope and the water it carries (the stream power law, solved implicitly: Whipple & Tucker 1999; Braun & Willett 2013).
   - What comes of it is what noise can't give: valleys that branch as rivers do, hollows that lead somewhere, spurs that run down between two streams to where they meet, and valley floors that fall evenly to the river.
   - It is worked out coarse first and then finer, on grids of 32, 16, 8 and 4 m, so the big valleys settle before the hollows are cut into them. `tools/relief.mjs` draws the result as a shaded relief map.
   - **Each range is its own country** (`character`). The same water on the same upland wears the same hills every time, so the seed also says what kind of country it is: how open, from tight gorges to old, worn-down land with broad valleys. How steep the streams stand, how wide the floors are, how many coves there are and how wide the river's bottom is follow that loosely. How strongly the ridges run with the folds and how much one rock outlasts another are drawn apart from it. Ground a house could stand on (under 14%) runs from about 13% of a map to 40%.
   - **Coves:** basins floored with soft rock, long with the strike, that rose little and wore fast: broad level ground with mountains all round it, as Cades Cove is.
2. **Slopes.** Between the streams the soil creeps, which rounds the crests, and no slope stands steeper than its rock can hold. Median slopes run from 10° in the most open country to 18° in the tightest, and the steepest 10% run past 23–32°: long, steady Appalachian hillsides rather than alpine walls.
3. **Valley floors.** The bigger creeks have worn themselves a floor as wide as their water and their grade allow, wider in open country and in the coves; the steep ones keep a narrow bed.
4. **Strata.** Sandstone beds stand up as cliff bands and shale wears back into benches, following the folded structure. A ledge comes and goes along its bed as it weathers. Ground steeper than about 50° can't be walked up.
   - **The big river:** it drains about 220 km² beyond the map and cuts a water gap through the ridges, entering at the south edge and flowing north past the railroad. It is about 35 m wide and over your head. Cross it at the shallow riffle fords, or swim it.
5. **Depression filling.** The terrain is filled in double precision so every cell drains off the map (priority-flood: Barnes, Lehman & Mulla 2014).
6. **Lakes and flats.** Running water leaves nothing undrained, so a dozen or so hollows (old slumps, cut-off bends) are sunk into gentle low ground for ponds (`hollowPonds`). Only small, shallow basins stay as ponds. Larger basins become sediment-filled bottomland, which is credible for unglaciated mountains.
7. **Flat resolution.** On filled flats, flow converges into one channel instead of combing into straight parallel lines.
8. **Drainage network.** Flow directions, flow accumulation and Strahler stream order.
   - **Channel heads:** a channel starts where drainage area × slope² crosses a threshold (Montgomery & Dietrich). Above that point, water moves through the soil; on sediment flats it moves as sheet flow.
   - **Springs and seeps:** they sit at the channel heads, where every creek begins, a hand's width across.
   - **Drainage density:** about 2.8 km of stream per km², typical of the region.
   - **Waterfalls:** each fall is a 6–14 m drop off a caprock lip into a plunge pool. Falls form only where a creek of at least 6 ha crosses a sandstone ledge, and never near where you wake.
     - **The fall is the ground.** No rock is placed by hand. Below the lip line the terrain (`worldgen.js` sample) is cut into an amphitheatre: a plunge pool scoured 1.6–2.6 m deep where the water lands, a floor of fallen blocks rising gently from it, and a near-vertical wall climbing back to the hillside. Above the lip the caprock is left as it lies, so the creek, the ledge and the ring of cliff round the pool are all one landform, 5–11 m high at the creek and dying out across the hollow.
     - The ordinary steep-ground rules dress it: bare rock coloured by the bed it belongs to, and cliff outcrops along the walls (`chunkWorker.js`). Spray keeps the rock and soil round the pool dark and wet, and blocks fallen from the ledge lie in the pool. Collision is the ground's and the outcrops' own.
     - Only the water is drawn separately (`waterfalls.js`): the veil, foam where it lands, and spray. Its ropes of water and the flecks in them race down from the lip; they are lit by the light about and the torch, so they don't glow at night. The veil clears the drawn cliff face, rises and widens with the creek's own flood stage and falls back in a drought, using the same rise coefficients as the water above and below it. The foam rides the pool's level and is hidden under ice.
     - The sheet is unbroken from lip to pool however little is coming over (only its edges and foot fray), thicker in the middle than at the sides, and heaps the pool up where it lands. No ledge juts through it (`chunkWorker.js` inFall).
     - **It has weight.** Under it, it beats on you, wets you to the skin, takes your wind and shoves you out in front of it (`underFall`, `player.js`). The plunge pool takes the way off the creek (`worldgen.js` plungeStill: a tenth of the reach's current in the bowl), so you can swim to it. Going over costs what the height should: water breaks a fall, better the deeper it is, but it is free only to about 4.5 m in water just over your depth and 8 m in deep water, and off the top of a 14 m fall it takes a third to a half of you (`player.js` plunged, for any fall into water).
9. **Meanders.** A creek on a gentle gradient with room on its valley floor swings from side to side. The bend wavelength is about 11 channel widths and the amplitude up to about 1.2 widths. A third harmonic makes the loops lean downstream (Kinoshita curves). Steep creeks stay in their bedrock valleys, and no stream swings further than its valley floor allows.
   - **Joins:** a creek that reaches a bigger river's floodplain joins it there, instead of running alongside it.
   - **Bend curvature:** measured at the channel's own scale, it shapes the banks. On the inside of every bend is a pale gravel point bar that pushes the water's edge out. On the outside is a steep cut bank over a deep pool.
   - **Natural levees:** along the big river, the bank is a low silt ridge with lower backswamp behind it.
   - **Bottomland meadows:** low, flat floodplain meadows and old fields, open from centuries of farming. In a big flood the water comes over the levee and spreads across them, and wading the flooded meadow soaks you.
10. **Dams.**
    - **Mill dams:** below a homestead or coal camp, a timber-crib dam with stone abutments backs up a level millpond. The water goes over by a notch in the middle of the crest (`spillway()` in `worldgen.js`: the timber, the ground dug out under it and the falling sheet are all made to that one shape), down a plank apron between two stone walls and into the creek; in a flood it runs deeper. The dam is solid: you walk along the top of it, over the notch on a two-plank footway, and climb out of the pond by the sill. No rock or tree stands within 6.5 m of it. The mill works the water: the two-storey gristmill stands on the bank right below the dam, beside the creek; its overshot wheel, as big as the dam's head allows, turns between the house and the creek with its foot in a wheel pit; a plank flume on trestles carries the pond from the dam's end down to the top of the wheel, water running in it and spilling onto the buckets; and a tailrace, a short stream of its own (so the ground carves it and its water is drawn and is water you can wade), runs from the pit back into the creek. The wheel turns faster in flood, slows in drought and stops when the race freezes.
    - **Beaver dams:** mud-and-stick dams in the beaver meadows, each with a lodge out in the pond, drowned grey snags and gnawed stumps.
    - **Ponds:** every pond floods the valley floor back to the contour where the ground rises above it. It freezes like still water, and the dam crest is a way across.
11. **Karst.** Rain sinks into the limestone uplands through swallets (sinkholes), runs through dissolved passages and comes out low on the valley wall. Caves form at creek heads in limestone:
    - The creek runs out of the cave mouth full-grown.
    - The passage floor climbs gently into the hill, with the cave stream along it.
    - The swallets that feed it sit on the bench above, along the line of the passage.
    - A talus apron of fallen rock lies below each mouth.
12. **Old roads.** Wagon roads are routed for a team: grade-limited, keeping out of the river and out of quarry pits.
    - **The bed:** the mean of a cut-everything and a fill-everything grade-limited profile (15%). Where the hill is too steep it becomes a sunken holloway.
    - **The route:** finds the ground as it will be, with the yards levelled and the roads already built, and takes an existing road rather than run a new one beside it. A ford is kept far enough from a town's yard for a road to climb between them. Where a zigzag up a hill would be too steep once its corners are rounded off, the road looks again with longer legs and takes the gentlest way it finds. Every village, farm and quarry has a road, however far off: the search knows from a flood fill of the dry ground, the fords and what can be bridged whether there is a way at all, skips what it has already bettered, and in a long search settles each cell once.
    - **The grade, last:** everywhere the bed's height is fixed (a yard, the track, a bridge deck, a ford, another road, a creek crossing) is listed, and the road runs evenly from each to the next: at a team's grade where there is room, otherwise the least that will do.
    - **Fords:** through a ford the bed drops to a shallow gravel riffle, with ramps cut down through low banks.
13. **Channel shape.** Bankfull width ≈ 4·A^0.4 m and depth ≈ 0.3·A^0.3 m (A = drainage area in km²), from eastern-US regional curves. A creek draining 1 km² is about 4 m wide; the river at the railroad is about 12 m. Boulders crowd the channel where it runs steep.
14. **Ecology inputs.** Topographic position (ridge versus cove) and a moisture field built from distance to water and accumulated flow.
15. **Site selection.** The flag stop and the place you wake come first, then the railroad between them, then everything else. A place below a big stream's flood line or in the railroad's way is passed over for the next best, so every map has its fourteen homesteads. (The counts go by the square kilometre: the country is as thick with places as it was when it was smaller.) Each site goes where it would actually be:
    - settlements on flat ground near water
    - fire lookouts on knobs
    - stills in hollows
    - quarries cut into hillsides above the valleys, dug below grade and flooded
    - shacks wherever a person could stand
    - rock overlooks on open high ground
    - springs at channel heads
    - waterfalls at sandstone ledges
    - caves in limestone
    - rock shelters under sandstone caps
    - fords at riffles on the big river
    - beaver meadows on slow, flat creek reaches, with sedge, rushes and drowned grey snags
    - sinkholes in clusters where limestone underlies gentle ground (karst)
    - landslides on steep shale hollows, old and waiting
    - heath "sods" on high wet flats

### The railroad (`terrainGen.js` features, `worldgen.js` sample, `landmarks.js` buildRailroad)

The way out is a real line, not a prop at the depot. It comes in over the map's edge and goes out over it again, in one of two ways:

- **Up the river.** From one end of the big river's valley to the other, on the flag stop's side: 5 to 6 km of it.
- **Dipping in** (`town.dip`: about half of worlds). The line has business elsewhere and only cuts a corner of this country: in by whatever hollow lets it, past a flag stop away from the river, and out by another way at least 700 m along, 1.4 to 2.6 km in all. The train is there and gone. The first arm is priced so that the second does not come back beside it. `town` is looked for first in such a world (level ground 360–960 m in from an edge, well off the river, a creek near); where there is none, the line keeps to the river after all.

- **Route:** the cheapest way an engineer could build it, from the flag stop out to the map edge near each end of the big river, or wherever along the edge a line that dips in gets out cheapest (Dijkstra over the 8 m grid, then smoothed to railway curves). Every cell is priced per metre of line: the line wants to run a few metres above the river's highest flood, falling with the river, and rising to meet the flag stop at its own ground. (One that dips in has no river to keep to: it wants the ground itself, as near as the grade lets it.) Ground above that is a cutting, dearer the deeper; past ~22 m of rock over the rails it is a tunnel, priced by its length alone, so a tunnel through a spur competes with the long way round it. Ground below is a fill, and past a dozen metres a trestle, which is dear. Crossing the big river or a lake is very dear, a creek cheap (a short bridge).
- **Grade:** a 1.8% ruling grade, on the bed the route was priced for: a few metres over the river's flood, following the ground within a few metres either way. It is never below the highest flood, and it clears every creek it crosses in the open by a bridge opening. Over a small dip the ties ride on built-up ballast; past 30 cm, on a trestle.
- **Sites above the floods:** no homeplace or camp is left standing below a big stream's flood line close by.
- **Tunnels:** wherever more than 20 m of rock would stand over the rails, carried out to where the cover falls to ~12 m. Never under the flag stop; a tunnel that runs out across the map edge has one portal. The hill over a tunnel is left as it was (trees, creeks and all). At each portal the approach cutting ends in a vertical face; the mouth is a hole in the ground mesh, framed by a dressed-stone portal with an arch ring, coping and date stone, thick enough to fill the mouth of the hill. Inside, a lined bore blackened at the crown, the track on a ballast floor, walked like a cave passage (it is underground: cool, dark). Telegraph poles stop at the portals. The map shows tunnels dashed. Most worlds need none; the router goes round where it can.
- **Ground:** the terrain is shaped into the bed: a level ballast top 5 m wide, cut slopes of 1:1 into the hillside and fills of 1.5:1 below. Near a creek or the river the shaping gives way, so the water keeps its channel.
- **Fills and gorges:** fills are built up to about ten metres. Across anything deeper the ground is left as it lies and the line crosses on a tall trestle, never a fifty-metre earth dam. Through the flag stop it is always on its fill. The line keeps off the banks of creeks it would otherwise run alongside, and crosses them on trestles. A creek's own notch is cut through a fill. Where the line runs in a cut, the cut holds right up to the creek, so its faces stay at their slope. A creek head that a cut slices through is taken by the cut's ditch: the creek rises below the line instead of standing as water over the cutting.
- **Roads beside the line** keep their own bed: the embankment's side slope doesn't spill over them.
- **Trestles:** wherever the drawn ground falls more than 30 cm below the bed, a timber trestle carries the line: stringers and guard timbers, and bents of plumb and battered posts standing on the ground with X-bracing. A low one over a creek is a culvert bridge. You can walk them.
- **Steel where it matters:**
  - Over the big river the line crosses on Pratt through trusses: panels about 6 m, verticals and diagonals, top struts with X-bracing, braced portals with a builder's plate, the floor hung between the trusses. They stand on cut-stone piers with cutwaters, in spans of up to 60 m from bank to bank. The trestle carries the approaches over the bottomland.
  - A short crossing of a creek (under about 34 m, under 10 m high) is often a pair of deck plate girders, with stiffeners and bracing between them, on stone abutments, with a pier in the middle of a long one.
- **Rails:** two unbroken strips, each length mitred to the next on the line's own grade and curve. The flag stop's yard comes up or down to the track where the line climbs through it.
- **Track:** hewn ties at irregular spacing, slightly crooked, creosote-dark or weathered grey, the odd one rotted out, on grey ballast darkened with cinders. Weeds grow in the cribs in patches; goldenrod, asters, briars and sumac grow on the shoulders. The right-of-way is kept clear of trees and rocks.
- **Telegraph** (`world/linepoles.js`): poles about every 42 m on the uphill side, with crossarms and insulators, carrying two sagging wires; a camp's street has a telephone line of its own. A pole is felled like a tree: notch the side it should fall to, go round and cut the back. Its wires come down with it, and it splits into dry sticks (`tools/poletest.mjs`).
- **The flag stop is levelled to the line.** The depot (`world/structure/depot.js`) stands on whichever side of the track is clear of the river, and faces the track: a stone plinth, a brown wainscot under buff board-and-batten, sash windows, the operator's bay looking up and down the line, one roof run out on bowed brackets over a plank platform, and the station name on boards at both gables and on the platform. It is framed like the houses and you can go in: a waiting room with its stove and ticket window, the agent's office, the freight room. With it are the train-order signal, a bench, a baggage cart, milk cans and freight, a staved and hooped water tank with its spout on a braced tower, and the town's frame houses.
- The map shows the line.

### The power line (`ruinsites.js` placePower, `world/linepoles.js`)

Where there is a company dam there is a power line: the big one, that came through past the foot of the dam and put its little powerhouse out of work. It runs from one edge of the map to another on tall poles with three wires and brown porcelain, down a strip kept cut through the woods, and it hums. It is live; the telegraph and the camp's telephone never carried enough to light a leaf.
- **Bring a pole down** (cut it; or a gale takes one, or a tree falls across the wires) and what comes of it is up to the ground. **Wet**, the wires earth: a bang, another, and the breaker opens and the line is dead for good. **Dry**, too little goes to ground to trip anything: they lie arcing for one to two and a half hours by the clock, till somebody throws the switch, and light whatever will burn (`wildfire.js` decides that, as for any spark).
- **Keep back.** Within a few metres of where a wire touches, the ground is live under your boots; touching one takes nearly all the health you have. There is a warning first.
- `tools/powertest.mjs` does all of it, on both kinds of ground (`SEED=` a world with a dam: 3, 16, 24 to 26, 28, 29, 33).

### Road bridges (`terrainGen.js` roads, `worldgen.js` bridgeAt, `landmarks.js` buildRoadBridges)

Wagon roads ford the small creeks at a riffle. The bigger ones, and some of the small, the county bridged. A road may now cross a creek up to about 22 m wide where it would build a bridge; the big river is still crossed only at its fords.
- **Where:** each place a road crosses a creek gets a span: the creek's width plus the banks, longer on a skew crossing. Its deck stands clear of a freshet, 1.7–4 m over the water by the creek's size, or at the height of the banks where the creek runs in a cut. The road comes up to the deck on a fill at a team's grade.
- **Under it** the road's shaping stops, so the creek keeps its channel and banks (`bridgeAt`).
- **What kind, by the span:**
  - logs bank to bank, planked across with wheel runners, and a log rail on some (short spans);
  - steel I-beams with a pipe rail, which the county laid where the logs rotted;
  - a timber kingpost or queenpost truss;
  - a covered bridge: a Burr arch and posts inside board siding with a daylight slot, a few windows, a roof of tin or shingle, gables and a sign over each portal; red, grey or white;
  - a steel Pratt pony truss in silver, black or rust, with a builder's plate.
- **Abutments and piers:** dry-laid stone in courses with wing walls, or log cribs filled with rock. Riprap is piled round their feet, with guard posts at the ends. A long span has a pier in the stream with cutwaters.
- **Walking:** you walk the deck, and can wade under it.

### The swinging bridge

A footbridge hung over the big river, as the hollows built them:
- a timber tower on each bank with a cap, a portal beam and knee braces;
- two main cables over the towers' tops, with backstays down to stone deadmen in the banks behind;
- wire hangers every metre and a half down to crossbeams;
- a plank deck on two stringers, with hand cables;
- a deck high enough to clear a flood, and where it stands above the bank, a log crib landing and plank steps down.

### Structures (`src/world/structure/`, `game/structures.js`, `game/debris.js`)

Every building is made of **members** (`structure.js`): a sill, a stud, a log, the daub between two logs, a course of clapboard on one wall, a course of shakes on one side of a roof, a rafter, a course of a chimney's stones, a sash, a pane, a bed. Each member keeps:
- what it is made of (log, hewn, board, paint, shake, tin, stone, brick, glass, cloth…);
- how sound it is (`cond`) and how weathered its face is (`wx`);
- whether it still stands.

**What holds it up.** What touches what (found from the members' own boxes) carries the load down to what sits on the ground. The load only goes down: a member is held by what it stands on or beside, and only a light piece nailed on below (a ceiling board, a sash) can hang. Take members out and `settle()` brings down whatever has lost its way to the ground, or has lost the end of a span it rested on.

**What you walk in comes from the same members.** The wall colliders, floors, rooms, shelters, sleeping places and doors near a building are tied to the members that make them, by where they are. They stand only while enough of those members do. Under a hole in the roof you are out in the weather (`roofedAt`).

**Built the way they were built** (`kit.js`, `dwellings.js`):
- stone piers, hewn sills, joists and floorboards;
- hewn or round log pens, notched at the corners, the daub filling every course gap;
- stud walls sheathed inside and clapboarded (lapped) or board-and-battened outside;
- windows in their casings, with two sashes, muntins and glass, sometimes shutters;
- rafters, a deck, and shakes laid in courses (or 5-V tin, or tar paper);
- gables boarded up to the underside of the deck, blocking between the rafters at the eaves;
- fieldstone chimneys with a firebox open to the room, brick flues, stovepipes;
- porches, lofts and ladders, an I-house's centre hall and stair;
- what people kept inside.

The types are the single-pen cabin, the dogtrot, the I-house, the company house, the store with a false front, the schoolhouse with its bell, the shacks, and the outbuildings. Light only gets in where something is missing: `tools/lighttight.mjs` looks out from every room and counts what shows through.

**The years** (`age.js`) are lived through, not painted on. Each year the weather works on what it reaches:
- the roofing first;
- under a hole, the deck, rafters and floors rot several times faster;
- the sills and the bottom logs rot from the damp of the ground;
- daub falls out, paint goes, glass breaks.

Whatever rots through gives way and brings down what it held. What fell lies where it fell, and most of what lay longest is gone. A ridge sags as its rafters go soft, and a house racks as its sills do. The colours of age come last. A homeplace "burned" years ago is the same house with everything that burns gone; the chimney stands. `?noage` builds everything new.

**What brings them down now:**
- **Trees** (`aftermath.js`): a falling trunk is swept against the members it passes through, breaks what it can, and lies on what holds it. Storms favour the trees over a roof, and homeplaces keep their old yard trees.
- **Floodwater** (`floodwreck.js`): the drag and the lift under the wood work members loose, the current scours piers, and floors and contents float off. A house light enough lifts off whole and drifts until it grounds and breaks up. A slide dam's outburst can take a bridge.
- **Landslides** (`slides.js`): what the toe comes up over is buried, what it strikes is shoved down the slope, and what stood over the chute goes with it.
- **Fire** (`housefire.js`): a fire built on a floor first fills the room with smoke from the ceiling down (`render/roomsmoke.js`), unless the roof over it is open. Then it heats the boards under it until they catch. Fire climbs what touches what, chars it and brings it down, still burning, onto what is under it. Bad chimneys smoke and throw sparks, and wildfire, embers and lightning take houses; bridges and fire towers burn the same way.
- **The weather** (`weathering.js`): gales strip loose shakes and tin, snow brings in a soft roof, a rotten porch drops. There is a little more rot each dawn.
- **You:** loose boards pried off for the fire, and what they held may come with them.

What falls is **debris** (`debris.js`): kinematic pieces that fall, strike, tumble, float and drift. They come to rest on the ground or on what still stands, and the big ones lie in your way. A save keeps only what has changed since the world was made (`Structures.toJSON`).

**The church** (`structure/church.js`: at the foot of a coal camp's street, or by itself up a hollow) is a frame meeting house. A white clapboard nave under a steep shake roof, with pointed windows of coloured glass; a square tower at the front with the double doors in it under a small pediment, a louvred belfry with the bell hung on its beam, and a shingled spire with an iron cross. Inside: pews either side of an aisle, a stove, a hymn board, the altar rail, the communion table under a cross on the end wall, the pulpit, and the bell rope, which still rings if the bell is up there. All of it is members like any house: the shakes go, the nave opens, and the belfry stands on four posts. One can rot out from under it; with two gone the spire and the bell come down together. What grows on houses grows on it.

**The brick works** (`ruins.js` buildFactory: about one world in four). Four or five bays of brick wall between piers, stepped gables, iron sashes under flat arches, a tin roof on timber trusses, a line shaft and pulleys, an engine bed and flywheel, a boiler and a stack. No two have come down alike: each has its own years, and its own breaches, that open in the year they are due. Brick has rules of its own (`structure.js`):
- a course is held by what is under it, and a wall over an opening by its lintel: when that goes, the brick above drops out in a ragged arch;
- a bay with less than half of itself left standing comes down to head height;
- a wall head with no roof on it takes the frost, and unravels from the top far faster than one kept dry (`age.js`).

- **What it holds in memory.** A world has some hundred and thirty thousand members. Each structure keeps their corners and colours packed end to end (`structure.js` Member: `m.view` is a member's own corners and colours in place, `m.geo` a whole geometry made on the spot), and what rotted away is dropped. The drawn mesh of a building, and of its wreck, is made when it comes near enough to be seen and let go when it is not (`farland.js` sight, `debris.js` flush), nearest first, a few milliseconds a frame. `tools/memtest.mjs` measures it. Corners, colours and the drawn water's and caves' numbers are kept in half the room (`util/packed.js`): a corner to half a millimetre in a house, a colour in a byte a channel.
- **How a world is loaded.** The range is made on its own thread, begun before anything else on the page (`main.js` begin). It then goes to the chunk workers exactly as it was made, before the main thread sets it up, so every thread works from the same ground. While the main thread puts up the buildings and lives through their years, the workers lay out the rivers and lakes between them in short runs of cross-sections (`waterlay.js`), and `water.js` makes the meshes from the parts; the title waits for them. Each cross-section is kept once and shared by the water above and below it. The nearest stream to a point (`worldgen.js` riverQuery, the thing most often asked) passes over whole stretches of stream whose circle is farther off than the best so far, with the same answer as measuring every one. The sculpted hands are welded (`util/packed.js` weld): corners alike in everything are kept once.

**Getting about in them** (`dwellings.js`, `structure.js`, `game/player.js`):
- A two-storey house has a stair up along the hall to a floor you can stand on, and a cabin with the height for it has a ladder to its loft. You stoop by yourself where the head is low.
- **A hole in a wall is a way through.** Pry enough boards off between two studs and the wall is open there: step through it, or Space to climb over what is left of the sill.
- **A roof needs something under it on more than one side.** It comes down if its weight isn't over the walls and posts still standing, or if they stand all in a line; one side of it goes where its eave runs more than 6.5 m over nothing.
- **What you can search is a thing in the room** (`structure/stash.js`, `game/aim.js`). A pie safe stands against the kitchen wall, a domed trunk at the foot of the bed, a counter in the store, a desk in the school, a pulpit in the church, shelves of jars in a root cellar.
  - **Where it goes:** each is stood on the floor, clear of the doors, the hearth, the windows it is too tall for and the rest of the furniture, with room in front of it to stand and to open it. Clothes and bedding are in the trunk, food and the rest in the kitchen.
  - **Taking hold of it:** look at any part of it from within 2.9 m and that is what you have hold of, before anything near it; just off its edge still counts. Not through a wall or a shut door.
  - **Once searched** its lid, doors or drawer stand open, and still do after a save.
  - `tools/loottest.mjs` checks every one in a world: standing on something, clear of everything, reachable on foot from outdoors, and taken hold of from everywhere you can see it.
- `tools/housetest.mjs` walks the stairs, lofts and depot, climbs through walls, and takes the walls out from under roofs; `tools/creationtest.mjs` walks the swinging bridge and checks the lean-to; `tools/creationview.mjs` photographs them.

Tools: `lighttight.mjs`, `wrecktest.mjs` (`CAUSE=tree|realtree|hit|piers|surge|slide`), `housefiretest.mjs`, `buildperf.mjs`, `destructionfilm.mjs`.

### Ruins (`src/world/ruinsites.js`, `src/world/ruins.js`, `src/game/footfall.js`, `src/game/cablecar.js`)
What the companies and the families left. None of it is certain: each has its own lowish chance, and a world may have two or three of these or none of one.
- **The company dam** (about one world in five or fewer): a stone dam 8 to 11 m high with a reservoir behind it, a spillway, a gate wheel, a powerhouse, and what the water covered: drowned snags, a road that goes down into it, a chimney. Its crest is a dry way across. (A big flood into it for several minutes brings it down: see [each creek its own flood](#each-creek-its-own-flood-srcgamehydrologyjs-rainfieldjs-srcrenderlocalwaterjs).)
- **The splash dam**: log cribs either side of the gap the last flood left, for driving timber down a creek too small to float it.
- **Bridges**: now and then a small road bridge is out, its stringers in the creek (never one on a wide river), and a swinging bridge lies fallen beside the river. The sound swinging bridge is always there as well.
- **Coal**: a tipple at some of the mines, and a bank of beehive coke ovens. **A one-room school or a church** alone up a hollow, with a graveyard and a bell. **A brick works**, fallen in. **Smaller things**: root cellars, tobacco barns, old cars laid along a creek bank to hold it, and a cable car you haul yourself across the river in.
- **Your weight counts.** Planks on the old crossings are each as sound as their luck. A soft one creaks. A rotten one snaps, sooner if you run; going over crouched will cross nearly anything. The worst of the log and timber road bridges are rotten in what holds the planks up: they groan, and can go down whole with you on them. (The one swinging bridge only ever loses planks.)
- `tools/ruintest.mjs` walks, runs and creeps over them, hauls the cable car over, cuts its cable, and brings a wall down with its vines. `tools/ruinview.mjs` photographs them (`SEED= ONLY= DIST= SEASON=`).

### Overgrowth (`src/world/overgrowth.js`)
Creeper, poison ivy, grape and greenbrier start where a wall meets the ground and feel their way up over the members themselves, over the eaves and onto the roof, and the grape hangs down again. Moss thickens on what faces the sky; ferns and seedlings root in stone, earth and rot; briars crowd the foot of the walls. Doorways are kept clear.
- **Nothing is placed by hand.** How much grows depends on how long a place has stood empty, how damp it lies and how high. The light and the water there choose the vine (grape wants sun, creeper will take the shade), which way a wall faces decides how much of it is covered, moss is thickest on the north slope of a roof, and fern or bramble has the foot of the wall by the shade. The leaf clusters, strands and moss pads are made from the world's seed.
- **The same place grows the same way every time**, whatever has been knocked down since: each vine and plant draws on its own stream of chance, over the building as the world made it. `PART=grow node tools/ruintest.mjs` checks all of this.
- Every piece holds to one member and goes when it does: bring a wall down or burn it and its ivy goes too.
- It is worked out for each building as you come near (about 1.4 ms a frame at most) and drawn with the woods' leaf shader, so it turns in autumn, drops in winter and takes the snow. `?nogrowth` leaves it off.

### The land's history (`worldgen.js` fieldAt, `chunkWorker.js`)
- **Old fields go back to woods by how long they've stood empty.** Each homeplace's or camp's age (the decay `ageFor` gives its buildings) reaches both threads (`setSiteAges`), and its fields grow back in order:
  - one let go within living memory is broomsedge and blackberry;
  - then come red cedar and clonal thickets of staghorn sumac;
  - then a crowded stand of young tulip poplar, every tree the same age.

  The orchard is down to a few gnarled apple trees. The barbed wire round the fields leans on its locust posts, whole runs down, with the stones picked off the fields heaped along it.
- **The logging is still there.** In the young stands, the big trees cut ninety years ago left stumps wider than anything growing now. They are sawn flat, with the notches for the fallers' springboards, and rotted out at the heart.
- **The chestnut ghosts.** American chestnut was a quarter of the oak woods until the blight. A few silvered dead stems still stand with their tops broken out, the roots still send up sprouts round them, and the grey trunks lie unrotted on the ground.

### Coal (`geology.js` coal, `worldgen.js` coalMines, `landmarks.js` buildMines)
- **The seam:** a metre-thick coal bed at the top of the upper shale, right under the sandstone that roofs it. Where the ground breaks to bare rock it shows as a black band at the foot of the rimrock.
- **The mines:** near each coal camp a drift mine is driven into the hill where the seam outcrops.
  - The ground is cut level into a bench with a highwall at the portal.
  - The portal is two sets of timbers under a lagging hood, a leg kicked out, rusted track out over the bench, a car tipped off the end and a grey warning board.
  - The spoil was dumped off the end of the bench as a flat-topped gob pile at the angle of repose. It is dark slate and bony coal, burnt to red dog where it smouldered, with almost nothing growing on it.
  - These are shaped in the terrain (`sample()`), not set on it.
  - The portal is open, and the workings behind it can be walked (see *Under the ground*).
- **The water:** drainage still runs out of the hill, along a ditch at the side of the bench and down the fall of the ground to the nearest creek (following the drainage grid where the ground is flat). The runnel is stained orange.
- **The stain downstream:** the creek it reaches runs iron-orange, its bed and stones coated. The stain carries on into the streams that creek joins, thinning as clean water comes in and as the iron settles out. Trout don't live in it.

### The forest changes (`src/world/aftermath.js`)
- **Storms bring trees down.** In a strong wind, every half minute to minute and a half a tree goes over somewhere near you: a dead stem most often, a big one in the open sometimes.
  - It creaks, leans, falls downwind faster and faster, and stays down, lying along the slope with its root plate torn up on edge: a shallow pan of earth with the great roots running out across its underside, forking, and sticking out past the torn rim where they snapped (`world/roots.js`; old windthrows, blowdowns, slides, logjams and the log over a creek have the same).
  - You climb over it. Its leaves brown over the next days.
- **Floods leave their mark**, each creek its own. When a creek that was well up has gone down by half, the flood leaves along it:
  - a wrack line of drift (sticks, leaves and combed-flat grass) along the highest reach of the water, found with `waterAt` at that creek's own crest;
  - logjams stranded on the bars inside the bends of the smaller streams.

  Later floods wash the oldest drift away: three to a creek.
- Both are kept in the save and laid back over each chunk as it loads, the way wildfire scars are.

### The trains (`src/game/train.js`)
Two trains a day run the whole line, one each way: a ten-wheeler, two boxcars and a coach.
- **On the timetable, there or not.** One is at the flag stop a little after ten in the morning, one about a quarter to nine at night. You hear it blow for the crossings, and the far wall of the valley give it back, long before you see its smoke. It is one more way to find the river.
- **It doesn't stop unless the flag is out.** Flag it at the depot: the board says which is next and how long. It pulls up with the coach at the platform and stands about three-quarters of a minute, a little longer if you are close by. Climbing on is the way out. Sleep on the platform and the whistle wakes you.
- **A slide on the track stops the line there.** A train from the open side comes as far as it can, to the depot or the foot of the slide, stands, and backs out; you can climb on wherever one is standing.
- Keep off the track. The engineer blows at you, and can't stop.
- `tools/traintest.mjs` steps two days of it, then flags, boards, sleeps, buries the line and stands on the track.

### The ones that hunt alone (`src/game/hunters.js`)
A few bobcats, red foxes and great horned owls, each one animal with a country of its own, living there whether you know it or not.
- **They live on the rabbits.** Each eats out of the same map the coyotes do, thins when it fails, starves in a crash, and sends its young off in autumn to country none of its kind holds. A fox finds the other half of its living in mice, and keeps clear of the pack's ground.
- **The bobcat** has nearly always seen you first: it looks at you, and is gone. A big one takes a fawn, or a thin deer in deep snow, rakes leaves over what it can't finish and comes back to it.
- **The fox** goes along at a trot, stops to listen, and comes down on a mouse with both forepaws.
- **The owl** sits up against a trunk by day, with crows going round it, and leaves without a sound. Pairs answer each other at night, most in the dead of winter.
- **What you mostly get is sign:** a line of round prints with no claws (or small neat ones with), a raked-over deer, a scream at the end of winter. Voices come from where the animal is.
- `tools/hunttest.mjs` runs eight years of them against the rabbits, then stands each in front of you.

### The beavers (`src/game/beavers.js`)
A colony lives by a small slow creek while there is young hardwood in reach of the water.
- **They build.** A dam goes up over about three days and the pond rises behind it: the ground is surveyed and flooded just as it is behind a slide. You can walk the crest.
- **They cut** the hardwoods round the shore, near and small ones first, and leave the pencil points.
- **They move.** When the wood is gone, a fire has been through, or floods have taken the dam three times, they go up or down the valley and begin again. Grown young leave in early summer to found their own (seven colonies at most).
- **What they leave** goes grey and seeps, holds till high water finds it, then goes out with its pond, as a surge down the creek.
- The beaver ponds the world is made with are part of the ground and stay; a colony may live on one or have left it. The swimmer at dusk is only on ponds with somebody home.
- `tools/beavertest.mjs` raises a dam, moves a colony, floods a grey dam and runs six years.

### The trout (`src/game/creek.js`)
Every stream is cut into reaches of about 100 m (and at every fall). Each holds a count of brook trout against what its width, pools and bends would feed: about 7,500 in seed 7.
- **Cold water.** A shaded headwater stays near the ground's own 11° all summer. The lower creek comes up with the air, and so does one whose shade has burned off. Over about 20° there is less room for trout, and over 22° they die.
- **What kills a creek:** a hot dry summer, from the bottom up; a flood, in the fry; ash off a burn, in an afternoon (see [bare ground](#bare-ground-and-the-creeks-srcgamerunoffjs)). Nothing lives in mine water. For a day or so after a kill they lie belly up along the margins.
- **How it comes back:** from the water it joins, a reach at a time, within a year. No fish goes up a fall.
- **What goes by it:** the pole and the fish traps (which take real fish out), the shapes in the pools, the evening rise, and where a heron stands.
- **The run.** From early October to the end of November (`runLevel`) they leave the pools for beds of gravel in small cold creeks, about 55 to a world, each holding some four times its usual number while the rest of the creek goes thin. They are the same fish, moved. Under a fall they pile up. Afterward they go back down.
- **What comes to it.** The beds are on the map the bears live by, for some 400 m round, and count for more in a year the acorns fail. A bear wades in, stands over the gravel, rushes, and carries what it catches out to the bank (`fauna.js` bearFish). Each is a fish out of the creek, and it moves on after five or so, or when they are thinned. With its head down over running water it knows you are there later than it would in the woods, and it may stand its ground. Raccoons take them by night, and a heron by day. A bed down in a gorge may be out of a bear's reach.
- **The ones you see** (`trout.js`): up to 48 near you, drawn from the reach's own count. The water is drawn solid, so each vertex of a fish is slid along your line of sight to the surface, where the water does not hide it and the bank still does. They dim with depth, with mud and at a low angle. They hold, rise to a hatch, dart and hide and come back, and on the run go up the riffles, leap steps, and roll and jump over the beds.
- `tools/creektest.mjs` runs a year, a hot summer, a burn and the coming back.

### The snow (`src/render/snowfield.js`)
Snow is a depth at each place, on a map of 32 m cells over the whole range, and each cell has its own weather.
- **It falls** where it is cold enough at that height: a cold rain in the valley is snow on the tops, with a line across the mountain between. Hemlocks hold a third of it up in their crowns.
- **The wind** scours it off crests that face it and lays it down in the lee.
- **It goes** by the warmth of the air, by the sun that place gets, and by rain falling on it. South slopes are brown while the north coves still lie deep.
- **The melt runs off:** a warm rain on a deep pack brings the creeks up several times what the same rain does on bare ground.
- **What it does** is by the depth where you, or it, stand: how hard the walking is, whether the ground takes a print, crust to slip on, how damp the litter lies for a fire, whether a deer flounders. Deer leave the deep ground for clear slopes, or yard under hemlock.
- `env.snowAt(x, z)` is the cover at a place (0–1), `env.snowDepth` the depth (1 is 40 cm), and `env.snowCover` the share of the range covered; setting that lays the snow as a winter would leave it. The map is saved.
- **It piles up** (`src/game/snowground.js`): the ground as drawn rises with it, to half a metre, in low waves, burying grass and brush and the feet of things. None stands in water, in a house or at a cave's mouth, little on a railroad or a trodden trail, and it is melted or kicked clear round a fire, a pack or a grave. What you would gather lies on top of it, prints are pressed into it, animals and you wade in it. The shader and the game work it out by the same sum.
- **Against buildings** (`src/game/snowdrifts.js`): each building near you has a sheet of snow of its own, its lines running along the walls. The wind banks it in the lee and scours the windward foot, by what has really blown and from where (`env.drift`, kept in the save). A common blizzard leaves some knee to waist deep; a great one up to two metres, **over the doors** on the sheltered side. A buried door won't open: E digs it clear in two or three goes, from inside or out, and the next storm fills it again, while you sleep too. None comes into a room. Roofs carry it as thick as their pitch allows, and not where the roof has gone. It is built a little each frame (about 1 ms) as you come near. `tools/snowbuildings.mjs` runs the storms over three places, checks all that and photographs it.
- **A blizzard** (`env.blizzard`, 0–1: thick snow in a hard wind) blinds you: the air goes white over the ink by distance, in sheets that go by on the gusts, some forty metres between them and ten in one. Snow streaks past along the wind, sticks to the windward side of trunks and walls, and it is slow going into the teeth of it. Winter's cold fronts last three to five hours, and come closer together than other seasons'.
- `tools/snowtest.mjs` runs a storm, a gale and a thaw by the clock. `winterrun.mjs` leaves the weather to itself for days and says how deep it gets; `blizzardview.mjs` photographs a blizzard and the morning after.

### Bare ground and the creeks (`src/game/runoff.js`)
Each stream answers the land above it. The world's own drainage (which 8 m cell drains to which) is kept, and the ground a fire has blackened or a slide has skinned is summed down it, so every point of every stream knows how much of its catchment is bare.
- **The rain** has two fast stores (`environment.js`): the woods' own, which needs soaked ground before anything runs, and the one off bare ground, which fills in under a minute on dry ground. A stream takes from each by how bare its catchment is. A burned hollow comes down in a shower its neighbour doesn't notice.
- **The water:** a narrow hollow's banks hold the stage down, so most of it goes by in speed (1.4 to 2.7 m/s in the test creek). It runs black with ash, in the drawn water and in what you drink, and that carries down into the streams it joins until clean water thins it.
- **It mends:** the summer the scar greens, the ash is nearly gone and the creek is about halfway back.
- `tools/runofftest.mjs` burns one hollow, leaves its neighbour, and puts the same shower on both.

### Blowdown (`src/game/blowdown.js`)
A big storm also lays over whole stands at once, 80 to 160 m long, all one way, anywhere on the map: on slopes that face the wind, the shoulders of ridges and soaked flats where the roots are shallow. A world begins with a few old ones.
- **As you find it:** root plates on edge upwind, trunks lying downwind, snapped stems and their logs, a tree left standing here and there, and tops to push through. The trees are the chunk's own, laid over the same way each time it loads.
- **As fuel** (`wildfire.js` `model`): the first season it is green and holds a fire back. From the next dry season on it is the heaviest fuel in the woods, open to the sun and wind: a ground fire that creeps into it comes out as a crown fire, throwing embers. Fire uses it up; left alone it rots down over four or five years.
- **As cover:** tops to browse, then briars and sprouts, and a tangle no coyote can run in, so rabbits thicken there and deer lie up in it (`population.js` `gap`).
- `tools/blowtest.mjs` lays one down, photographs it, and sets the same fire to it bare, green and cured.

### Homeplaces (`src/world/landmarks.js`)

Old homeplaces are built the way people here built them. The house faces down the hollow toward the water and is one of:
- a single-pen log cabin
- a dogtrot (two log pens with an open breezeway between them)
- a two-storey frame I-house with fieldstone chimneys at both ends
- a burned farm where only the chimney still stands (the same house, burned: world/structure/age.js)

Around a swept yard stand:
- a log barn with a loft
- a smokehouse and a slatted corn crib
- an outhouse and a chicken coop
- a springhouse over the spring, where you can drink
- split-rail worm fences

There is often a family cemetery on the rise behind, with fieldstone markers.

Shacks are board-and-batten, tar-paper, small log cabins or half collapsed, with woodpiles, clotheslines and trap stakes. Homeplaces and shacks keep an old shade tree or two in the yard, near enough to come down on the roof.

Coal camps are rows of identical company houses with a company store and a church.

Caves open under a limestone bluff: a dark mouth beneath a rock lintel, fallen blocks in front, and a passage going into the dark (see *Under the ground*).

### The wind and the hills (`src/game/terrainwind.js`)
The weather has one wind for the range. What blows on you, carries your scent and drives a fire is that wind as the country bends it, on a 32 m grid.
- **Over and round:** a flow that keeps its volume, faster over the ridges and turned along the hollows, weaker in the lee. It is solved once for each axis and added up for any direction.
- **The hills' own:** on a clear still day air goes up the slopes and the valleys, and at night it drains down them. The clock on the HUD gives the wind where you stand.
- **A fire's draught:** a big fire draws air in from all sides.
- Tools: `windtest.mjs` (no browser), `airtest.mjs`.

### Weather (`src/render/environment.js`)

- **A walk begins in the middle of the weather** (`environment.js` begin), by the world's seed. Mostly a front is on its way and showing in the sky, its rain five to fifteen minutes off; one morning in seven the last has just gone through, cold and gusty with the creeks up. The sky is kept with the save, so a front that was coming is still coming when you load it. `tools/fronttest.mjs`.

Fronts roll through on a cycle of a day or three:
1. **Fair:** high pressure, calm, clear cold nights.
2. **Prefrontal:** cloud thickens and the southwest wind rises.
3. **Warm front:** steady rain, or snow in winter.
4. **Cold front:** a squall line, with thunder in summer and snow squalls in winter.
5. **Post-frontal:** the wind swings to the northwest, cold and gusty, clearing.

Also:
- Summer afternoons can boil up a thunderstorm of their own.
- Wind comes in gusts, which roll across the forest as visible waves. Trees lean, every limb bends and swings from its own joint, and the leaves flutter.
- Clear, calm nights pool cold air and fog in the hollows, a thermal belt: mid-slope is warmer than the valley floor.
- Wind is stronger on ridges and summits and dies away in the sheltered coves. That changes your wind chill and how fast a fire runs.
- Thunderheads with anvils and rain shafts build on the horizon upwind on stormy afternoons and ahead of cold fronts. Watch for them from high ground.
- In a dry spell the small headwater creeks shrink back to their stones; big rivers barely change.
- Rain stands in the flat places, most of all in a road's ruts and a trail's tread, and holds the sky till it soaks away.
- **Lightning finds the high ground.** Of a few places in the storm's reach, the highest takes the strike, so bolts, and the fires a dry storm starts, favour ridges, knobs and summits. Strikes land at about the 87th height percentile of the ground around you.
- **Great storms** (`brew`, `weather.fury` 0–1). Most fronts are ordinary. About one in three is not, and the longer since the last the likelier (never more than seven apart). You are warned a good while before: it turns warm, then dead still, and the sky shows it. The front then builds in three steps with a breath between them, each worse than the last, and holds. In the warm half of the year that is a violent storm: twice the wind and rain, lightning every few seconds, stands of timber going over, the creeks up. In the cold it is a killing blizzard that shuts to an arm's length or two in the gusts, which shove you bodily in the open, with the real cold behind it. Be under a roof, in a snow hole, or low in the lee. In flight the Weather power has one of each; `tools/greatstorm.mjs` runs them against ordinary ones by the clock.
- A storm is named by what falls where you stand. The same cold front brings a thunderstorm to the valley and **thundersnow** to a ridge above the snow line, or heavy rain under a winter inversion.
- **Freezing rain** falls when a warm layer aloft meets ground below freezing. It glazes the woods and makes footing treacherous, and no more than that, unless it goes on.
- **Ice storms** (`src/game/icestorm.js`). In winter some great fronts come as freezing rain that does not stop, half a day of it and hardly a wind, and the ice has a weight (`env.load`, 1 is about an inch). Limbs bow; then they crack, and a second later come down, on you if you stayed under them, or through an old roof. With more on, whole trees go, across the trail as often as not, and poles, and the weakest roofs. Icicles hang along the eaves. What comes down stays down, saved with the game. Behind it there is no blizzard but a clear, still, bitter morning with the whole wood in glass, drawn in white where it is otherwise drawn in ink (`post.js` `uIce`), until it thaws. Keep to open ground or under a sound roof; listen for the crack.
- **Hail** (`src/game/hail.js`) comes in most great storms of the warm half of the year, for a minute or three: stones that bounce and lie, whiten the ground and melt in minutes. It bruises you in the open, less under a big tree, crouched or in a cap, and not at all under any roof. It is loud on tin, breaks old panes and splits rotten shakes.
- **Tornadoes** (`src/game/twister.js`) are rare: about one front in ten in spring and summer, out of the worst storms only. The sky goes green, the hail stops, and the cloud comes down to the south-west with a sound like a freight train. It keeps a line of its own, a few hundred metres off mostly and over you seldom, never over the flag stop or the place you started. In its way timber is laid flat, thrown in toward the middle, and the track stays as blowdown does; houses go from the roof down, member by member; poles snap. Caught on your feet in the open you will likely die; flat (crouched) in a low place you may well live; a house helps only while it stands; under the ground it cannot reach you. It wakes you if you are asleep. The funnel is raymarched with the smoke (`volsmoke.js` `setFunnel`). `tools/extremeweather.mjs` tries all three, from the front that brings each to what it leaves (`PART=ice|hail|twister|track`, side by side).
- **Ice** grows on still and slow water with freezing degree-time. At 4 cm and up it holds you; thinner ice creaks and can break. Fast water stays open but for a shelf along its edges, and waterfalls freeze into curtains in a long cold.
  - **How it looks** (`ICE_GLSL` in `materials.js`): a skin in patches that join by 1.5 cm, black and clear while it is thin, grey and milky as it thickens. Long cracks run over and down into it, bubbles hang in it, and the wind leaves the snow on it in drifts with swept ice between. It is a dull mirror that keeps still. A hole chopped (0.7 m about its middle) or broken through (2.2 m) is black water, and skins over as it closes. Wherever ice stops, a pale rim of frost shows it. Ponds and wide slow water far off turn grey too (`farland.js`).
  - You and the animals stand on it where it is drawn (`iceTop` in `main.js`), and out of the water you haul up onto its edge, never on under it: `tools/iceplay.mjs` plays that, `tools/icefit.mjs` measures one against the other over all the water, and `tools/iceview.mjs` photographs it on every kind of water.

### Light and the sky (`src/render/light.js`, `environment.js`, `materials.js` sunPatch)

Three things stand between a place and the sun, and all three are drawn and all three are felt (`env.sunAt(x, z)`):
- **The range itself.** Every cell of the world marches a ray over the height grid toward the light, a few rows a frame, the whole map every second or so. At dawn the hollows lie in the shadow of the ridge to the east while the west walls are lit; a north cove may not see the low winter sun all day. The shadow's edge is a penumbra, so it creeps instead of stepping.
- **The clouds.** One drifting field, in metres at its own height, moving with the wind. The sky draws it and the ground under a cloud is in its shadow, so on a fair-weather day shadows cross the far ridges and come on over you.
- **The sun a place gets in a day.** The same map keeps a running share of the day's sun for every cell (`env.sunDaily`): open south slopes against north coves the winter sun never reaches. Thin snow goes first where that is high and lies on where it is low; frost holds in the shade; litter in the light dries and burns readier.
- **What stands near you.** Trees, rocks, cabins and fences cast real shadows from a map kept round the eye (off on Low quality). Beyond its reach the shade of the canopy overhead carries on, by how thick the woods are there; leaf-off, both thin to a lattice of twigs.

The sky has its weather in it: clouds lit on their sunward side and shaded beneath, a glow where the sun went down and the earth's shadow rising opposite, stars that twinkle and a Milky Way on a dark night, the moon in its true phase rising about fifty minutes later each night and giving light by how full it is. A day ahead of a front, mares' tails comb out far up and a ring stands round the sun or moon. When rain is still in the air and the sun breaks through behind you, low, there is a rainbow. With a low sun in front of you in damp air, the light stands in the air between the trunks. Now and then a shooting star. On a pond or a slack reach a gust shows as a cat's paw, a roughened patch running downwind with the same gusts that bend the trees, and between gusts the pool lies smooth.

### The far range (`src/render/farland.js`)

Chunks draw a few hundred metres of woods tree by tree. Beyond them the rest of the world is drawn from the height grid as one mesh (and a skirt of further mountains past the world's edge, so the land never ends at a line), shaded as woods are from far off:
- **Detail goes by size on the screen, not by distance**, so the field glasses bring it out again. Single crowns are painted while a dot of the picture covers less than a few metres, then clumps of trees, then the stand's own mottling, each melting into the next;
- **trees that stand up** (`src/render/farwoods.js`): wherever a crown comes to three dots or more, a card stands in the painted canopy, round-headed or a spire. Only what lies in the view is placed, 20,000 at most, so the bare eye spends them on a wide view out to about 1.3 km and the glasses on a narrow one out to 3.8 km. Not on Low quality;
- draws and ribs, hollows and spurs shaded from the full 8 m height grid, finer than the mesh; `tools/farview.mjs` photographs the range at each power and times it;
- in the woods, hemlock dark in the north coves, pine on the dry ridges, spruce on the highest summits, each in its groves;
- meadows, balds and old fields pale between the woods; cliffs the colour of rock; rivers and ponds bright with the sky;
- the same seasons as the ground you stand on: the turn tree by tree, bare twigs with the snow showing through, the snow line across a mountainside;
- the same sun: ridge shadows and cloud shadows cross it;
- a wildfire's black scar and, at night, its line of fire seen from across the valley.

The air does the rest. A clear day's haze is thin, so ridge stands behind ridge, each paler and bluer; a humid summer afternoon takes the far ones away, and rain, fog, snow and smoke close in as before.

### Seen from far off (`src/render/beacons.js`)

With the far country there to look at, the signs of people carry across it:
- **Smoke by day.** The depot's stove at the railroad stands a column up out of the river valley, and so does any fire of yours: it is how you find your camp again from the ridge. A column leans with the wind and shears off flat on a windy day; on a still, clear dawn it stops at the inversion's lid and lies along it.
- **Light by night.** The lamp by the depot's door, the operator's window, your fire. A light carries through thin haze, goes in fog and rain, and any ridge between hides it.

### The year (`environment.js` turnYear)

The season you start in doesn't stay. Six days make a season, and the figures behind the weather (warmth, day length, how wet, how dry the fuel) are blended between the neighbouring seasons by the day, so October's days shorten and cool toward winter's instead of stepping there. The woods keep the calendar:
- **Leaf-out** over the first weeks of spring, then the dogwood's and laurel's flowering, then rhododendron in early summer.
- **The turn**, tree by tree: the first scarlet maple in a green wood, the last green in a gold one.
- **The fall of the leaf.** Each tree drops in its own week. Oaks and beeches hold a third of theirs, brown, till spring. The leaves lie where they fell: the floor of an autumn wood is scarlet, gold and russet, browning as winter comes on.
- **Bare woods**: light reaches the floor, the shadows are trunks and twigs, and you see further through the trees. The hemlocks, pines, laurel and rhododendron stay green.

### Cloud on the ridges (`src/main.js` updateMist, `src/render/post.js`)
In moist weather the cloud base comes down onto the ridgetops: ahead of a front, in the rain and for a while after. The high ground goes up into the cloud while the valleys stay clear, the opposite of the dawn fog that pools in the hollows. Standing inside it you see grey on every side, and looking out (Q) is no use until it lifts or you get below it.

### Flooding (`src/render/environment.js`)

A two-reservoir runoff model drives it:

- Rain first has to saturate the soil.
- The excess drains through a fast reservoir (about 2 minutes) and a slow one (about 20 minutes).
- Each reach responds according to its catchment size. Headwater creeks flash-flood. Big rivers crest later and stay high.
- Near its mouth a stream's water stands at the stage of what it runs into (backwater): a creek entering a lake rises with the lake, and one entering the big river rises with the river.

**Current.** Every point of water has a speed (m/s, `currentVel()`), from Manning's equation: depth and slope, with a rougher bed in the steep, bouldery reaches. Ordinary flow runs below bankfull; a flood deepens and speeds it. Wading is governed by depth × speed:

- under about 0.45 m²/s you only wade slowly;
- past that the current leans on you, drains your stamina and carries you downstream;
- past about 1.1 it takes your feet, and in a rapid it knocks you against the rocks.

The big river is too fast and deep to wade except at its fords and riffles (about 0.2 m²/s), and in flood not even there. A field note tells you where to cross.

**Shoals.** A big river doesn't fall evenly. Its fall gathers into a few ledge rapids, each a 2 m drop over about 40 m, with long slow pools behind. They sit where the bed crosses hard rock (sandstone first, then the crystalline core, then limestone ledges), never in soft shale. Over a shoal the bed is the ledge itself: shallow, broken into ribs along the strike of the beds whose crests stand out of the water as wet rock, with waist-deep slots between running white. Boulders lie in the bed. Fords are never placed on them.

**Confluences.** A tributary swings downstream and meets the bigger river at an acute angle. Where the drainage brought it in square or against the current, its last stretch is laid on a smooth curve entering at about 50° to the flow, with its level grading evenly to the river's. Two creeks of about one size meet the same way.
- **No channels side by side.** On gentle ground steepest descent can carry two flow lines down a cell apart for a hundred metres, as two channels with a sliver of land between them. Wherever two streams' flow lines come into neighbouring cells, the smaller joins the other right there, and the stream it joins carries its water from that point on.
- **Both channels cut through.** Where two streams meet at about one level, the ground is the lower of the two channels' shapes, so half of one stream's bank never stands as a bar across the other's mouth.
- **The drawn ground holds a small creek.** The terrain mesh is a lattice 1.67 m apart, wider than a small creek. Every channel is cut at least 1.2 m either side of its line, shallowing to its edges, so the drawn bank never lies over the water. Before this, the drawn ground covered the water at about 30% of points along creeks under a metre wide; now at about 2%.
- **The water runs on, unbroken** (`tools/flowaudit.mjs`). The ground along a stream's centre line used to stand over its water for about 650 m per world, so creeks vanished into dry ground and came out again as pointed slivers. It is now about 175 m, most of it where a road's fill carries over a creek on a culvert. Three causes were fixed:
  - **A lake's shore** kept the ground 0.2 m or more above the lake, burying its outlet and any creek running along it. A stream's own channel is now exempt.
  - **Below a dam,** the pond's wide reach is the next-nearest water for a long way down, and its shore height was blended over the creek. A stream lower than a pond beside it now cuts its own channel, short of the pond's water.
  - **A small creek's water** is drawn up to 12 cm proud, so the mesh lattice's interpolation across a channel narrower than itself doesn't sit just over it.
- **One water at a mouth.** Where a creek's ribbon runs on over the river it joins (`worldgen.js` insideBigger, carried on the mesh as `aMouth`), it breaks off raggedly and its streaks and white water die away, so the river is not crossed by the edge of another sheet. Ripples are laid in the world's own coordinates, so they run on from one stream to the next, and the ink draws no line between water and water.
- **No ruled shorelines.** Each cross-section of a stream's sheet keeps a vertex just inside the bank, where the drawn ground first comes up through the water, so the sheet is level right to its edge. (It used to dive from its last wet vertex to one tucked under the bank, went under the bed on the way, and left dry straight-sided corners.) What facets the 1.67 m terrain lattice still leaves are broken by stirring the water's depth a little near you, more where the bank is steep, fading out by 88 m.
- **Still water has two axes.** Ponds, lakes and quarries used to give their ripples one coordinate, so the ripples drew as parallel stripes.
- **Water is a mirror** (`post.js` sceneColor, `materials.js` water): what stands beyond open water stands in it. The far bank, the trees on it, the ridge behind and the clouds over it are found by turning the eye's ray over at the water and following it out across the picture until something is in its way (the water marks itself, and how much of a mirror it is at that angle, in the picture's alpha). It is strongest at a low angle, shivers with the ripples, and gives way to white water and ice; where the ray leaves the picture the water keeps the plain sky below. `tools/shots/mirror.mjs` photographs it.
- **Water shows the sky:** about a fifth of the sky's colour seen from straight above, most of it at a low angle (less over the shallows, where the bed shows). It is added as reflected light, not lit again by the sun, and it is what tells water from wet ground at a glance.
- **Every mouth opens into the water it joins.** A creek's line can end on its receiver's edge, with that river's bank or the gravel bar at the mouth standing between the two waters. Its line is carried on into the receiver's channel, to within 45% of the receiver's width from its centre line.
  - A creek below the water it joins is backed up to that level. A creek still above it, with no fall, cuts its last stretch down toward it at a steep creek's grade. Either change applies to the whole stretch or not at all, so water never steps uphill.
  - A creek whose mouth a millpond or beaver pond drowns (above the dam: one that joins below it runs on as it did) becomes an arm of the pond, at the pond's level, as far up its valley as the pool reaches. It can cut the pond's shore, since its water stands at the pond's own level.
  - A big river's water sheet has a vertex at 75% of its width as well, so a creek's bank at the edge no longer tucks the whole outer strip under the ground.
  - `confaudit.mjs` reports mouths where no water shows over more than 2 m on the way in. On six worlds that fell from about 150 to 9, out of some 400 mouths.
- **A shallow creek still reads as water:** a shade darker than the gravel either side, with only the last few centimetres at the edge the colour of the bed. The wind's catspaws drift across all water as light, broken lines, so still water reads as water too.

**Bottomland.** Within the reach a stream's floods spread over, the ground stands just above its normal level. A flood drowns it; ordinary water doesn't. This is baked into the height grid, so roads, the railroad and the homeplaces are planned on the ground the terrain shows.

**How the water looks.** The shading shows depth and current:

- light and warm over the gravel of the shallows, dark over deep runs and pools;
- current streaks drawn out along the flow, moving at its speed;
- white flecks over riffles, and a broken foam line along the shore;
- in a rapid, broken crests of standing waves and chevrons pointing downstream;
- a little of the sky at a low angle.

The patterns are laid out in metres along and across the stream.

**Roads and creeks.** At every creek a road actually crosses (its points either side on opposite banks, measured to the creek's segments, not its points), the bed comes to the creek's level from both sides at a team's grade: it neither passes under the creek nor flies over it on a fill. Where these demands conflict, staying above the creek wins. Where the bed still stands well above a creek, the fill is carried across and the creek runs through a culvert beneath it. A dam is never placed where its pond would stand in a homeplace's yard.

**Roads and the railroad.** A road crosses the railroad at grade where it can climb to it, and doesn't run along its corridor. Where the track stands too high on its fill, the road goes under: the fill is open there and the line crosses on a trestle, 4.8 m or more over the road, with no legs standing in it. No mine is dug where its spoil would bury a road or the track. Roads come up to a levelled homeplace at their own grade, not up a bank.

**What you see is what you wade in.** The drawn water and the game's own water query (`waterAt`) follow one rule, in `src/world/worldgen.js`:

- Each stream point has a reach: how far its water may spread, from a few hand-widths for a headwater rill to the whole bottomland for the big river.
- Inside that reach, water stands on a spot only if it can rise over every bit of ground between that spot and the channel (the bank crest). A levee holds a flood back from the low ground behind it until the flood tops it.
- A creek that ends above the water it joins cuts down to it over its last stretch: the whole drop at the mouth, less and less going up, so no part of it is cut deeper than that drop. (Held to a fixed gentle grade instead, on a steep hill it ran in a trench to its very head.)
- Water never spreads over ground that belongs to lower water: the next meander loop down, the plunge pool below a fall, the trunk river at a confluence.
- Above a fall or a dam, the water ends at the lip's line. A dam's line is the dam's own, so a millpond stops all along it even where the creek bends there.
- A river that comes in across the map edge, or out of a lake, starts square at its first point.
- Ice follows one rule, `iceOf()`, in the game and in the water shader. Slow, small water freezes. Riffles, the big river and a rising flood stay open, so ice that looks solid holds, and open-looking water doesn't.
- Every point carries flood-rise coefficients, which the water shader and `waterAt` both use.
- **A flood never stands higher than the ground at the edge of its reach.** If it did, the water would spread further, so a higher stage would be a ribbon or shelf of water standing in the air. In a narrow hollow the extra flow goes into speed, not stage: a steep rill rises a few tens of centimetres in a flash flood, not two metres. A big river still floods at least half a metre over its bottomland. The cap is taken at the highest stage play reaches and held to the lowest within about a reach's width along the stream, so the stage runs smoothly down the valley.
- **A millpond or beaver pond has a shore.** Out to its reach the ground stands just above the pond, so the level sheet never hangs over lower ground beside it.

The river ribbons are built from cross-sections with vertices close at the banks. Each vertex carries the bank crest between it and the channel, and the ground under it. When the stage is below the crest, the shader tucks the vertex under the ground.

**One sheet of water in each place.** Two water surfaces drawn over each other at the same height fight in the depth buffer and flicker. So:

- a section starts square to its own channel and swings, by the channel's edge, onto the stream's heading over about ±12 m. Sections 2 m apart with a degree or two of wobble between them would otherwise cross far out across a wide ribbon and fold it over itself;
- a creek's sections stop where they reach a bigger stream's channel at about their own level, and a stream's where it enters a lake at its level: that water is drawn once, by the bigger one;
- where two sheets still coincide, the bigger stream stands a hair higher (1.5 cm for the big river), so the same one always wins.

`tools/wateroverlap.mjs` rasterises every water triangle as drawn and measures what's left. Overlapping water fell from about 9,000–26,000 m² per world to about 1,200–1,900 m², and none of it flickers.

**The ground has no seams.** Near streams the ground is shaped by whichever reach is nearest. Where that changes (two streams at different levels, two loops of a steep creek) it used to jump by metres. Now:

- the level the banks are shaped to is a soft maximum over the stream's nearby segments;
- across the line between two different streams, the ground each would shape is blended;
- lake shores blend from bank to bed over a narrow band.

**You stand on the ground you see.** `groundAt()` is the terrain exactly as the chunk meshes draw it: a lattice of `CHUNK/SEG` with the same triangle split. The player, trees, shrubs and stones all stand on it, so feet and trunks meet the drawn ground even where `height()` has finer detail than the mesh.

**Banks rise from the water's edge.** The ground just outside a channel ramps up from the water over a hand's width, with no lip where the bed's shape meets the bank's (the steps check looks for jumps over 2 cm, so a cliff, a gorge wall or a fall's amphitheatre, steep but continuous, isn't one).

**Logs and stepping stones clear all the water** along them, whichever stream it belongs to (on a steep creek, a loop just upstream can stand higher than the reach a log was laid over).

**Fire can't burn on water.** The fuel map treats every cell with standing water at normal flow as unburnable: channels, lakes, ponds and their backwaters, quarry ponds (`wetAtRest()`).

**Nothing pops.** Plants and trees coming into view are inked in through a screen-space stipple, not grown out of the ground: ground plants over a 6 m band, shrubs over 9 m, a newly loaded chunk's trees over a second. A tree changes its detail by its own distance: where two of its models meet, for a few metres both are drawn, one through the stipple and the other through its complement, so every pixel shows exactly one of the two and nothing swaps or doubles (`materials.js` vBand, `florapool.js`; measured by `tools/popwalk.mjs`).

**Nothing passes through anything.** Plants, shrubs, thickets, sticks and stones don't grow out of a rock face (the drawn ground's own slope is tested), or on the track bed or a road; the weeds in the cribs are slender tufts that fit between the ties, clear of the rails. A tree trunk claims its ground, so fallen logs and windthrow lie clear of trunks and rocks along their whole length, and boulders don't sink into each other (`chunkWorker.js`; measured by `tools/clipaudit.mjs`).

**Trees stand on the ground, at every distance.** Each tree is set down so the foot of its trunk meets the lowest drawn ground under it, so on a slope the downhill side never stands off the ground. Its lighter model (past ~50 m) is the same tree, limb for limb, stretched to the full model's height and crown spread, and beyond ~120 m it is a picture of the full model, so trees don't shrink, grow or change shape where the detail does. In winter that picture is of its bare limbs (`flora.js`; checked by `tools/treeaudit.mjs`).

**Rocks are solid where they are drawn.** Each boulder and outcrop lump is sliced at body height (knee to above the head) as it actually stands: scaled, turned and sunk on its slope. The slice is covered with circles along its long axis, and its real top height lets you step over low ones. There are no invisible walls (`chunks.js rockColliders`; checked by `tools/rockfit.mjs`, which casts rays at the drawn rocks).

**Buildings stand on the ground.** Stone piers reach down to the drawn ground under each one, so on a slope the downhill piers stand tall. Any building that would hang in the air is underpinned automatically at its corners and along its sides.

**Nothing grows through a wall.** Once the buildings are laid out, their footprints (rooms and solid structures) go to the chunk workers, and `clearing()` keeps trees, shrubs, sticks and stones out of them, even where a mill house or a ghost-town store stands past the edge of its levelled pad.

A road passing beside a millpond or beaver pond keeps its bed above the pond's water, carried on a low causeway.

A creek's mouth keeps its own size, not the size of the river it joins, and cuts down to that river's level if it would otherwise hang above it. The big river keeps a river's gradient where it enters across the map edge, cutting a gorge into ground that hasn't been worn down to it.

**Gorges.** A waterfall retreats upstream through the caprock and leaves a slot below it: for a distance set by its drop, the creek runs between walls that stand sheer from just beyond its edge up to the ground they cut through, fading out where it rejoins its valley. Where the big river had to be cut down through ground not yet worn to it (its water gap), it runs between walls too. The strata then step the walls into ledges and the rock shading draws them (`worldgen.js` sample).

### Each creek its own flood (`src/game/hydrology.js`, `rainfield.js`, `src/render/localwater.js`)
The flood stages above are the range's as a whole. Each stream keeps how far it stands from them, so even rain leaves the range as it was, and a storm over one hollow brings up one creek.
- **Where it rains:** a thunderstorm is a few drifting cells some 700 m across (`RainField`), so one hollow has a cloudburst while the next stays dry. A front's rain falls everywhere alike. The windward side of a hill gets more of both.
- **What goes by it:** snow lying, how damp the woods are to a fire, sparks and lightning, the soil that lets a hillside go, a fish trap, the evening rise and the mill wheels all go by the rain or the creek where they are, not by where you stand or the range's average.
- **Down the valley:** streams are cut into reaches of about 45 m, each a store that empties into the next in the time the water takes to cross it. A crest passes you, goes on down, and flattens as other water joins it.
- **The same in the shader:** each point's stage goes to the water shader in a small texture, by the rule `riseAt` uses, so the water drawn is the water you wade in.
- **Behind the levee:** where the bank stands lower a little way up the stream (or down it), a flood comes in over it there and along behind. The drawn sheet (`overBank`) and the water you wade in (`waterAt`) both go by that, and it stands no higher there than the river does alongside.
- **No pond in the river's bed:** a pond the ground was left with inside the big river's own channel, standing higher or lower than the river, is the river's (`drownPonds`). A creek still runs through a pond at the pond's level.
- **In from the edge:** the big river's bed and water run on out past the edge of the map where it comes in, straight across it (`comesIn`), so no corner of it is left bare.
- Tools: `hydrotest.mjs` (no browser), `stormtest.mjs` (`PART=audit` for the drawn water), `floodtest.mjs` (no browser: the water drawn against the water there is, both ways, over several worlds and stages of a flood).

### Rivers over their banks (`src/game/freshet.js`)
A stream's own sheet stops at the edge of its reach, and its stage is capped at what the ground there will hold (above): on most of the water in a world that is 10 to 35 cm of rise, where the runoff asks for about two metres. What is held back (`hf`, `hs` on each point, less of it on rills and steep beds) goes out over the land, within about 175 m of you (110 m on the low setting).
- **The river is held up, the water does the rest:** along the channel the loose water is stood at the level the river wants to be (`shallow.js` heads). It finds its own way from there: over the levee, across the meadow, round the barn, up the road. It takes minutes to spread, and goes back into the channel as the river falls. It puts out fires, gets into houses and works on them, and is waded and swum like any water.
- **The crest of a flash flood** comes down the creek as a wall, logs and all, at 3 to 6 m/s, let go some 380 m above you when the creek you are by comes up fast under a storm. It is heard for most of a minute before it is there: that is the time you have to climb.
- **Timber:** high water carries logs, planks, brush and whole trees with the roots on. One will break a wader's ribs, stave the johnboat or stove in a wall; swimming down with it, an arm over a big one keeps you up and spares your wind. Without one, fast deep flood water rolls you under.
- **Asleep on the bottom** when the river comes up, you wake in it.
- **Not counted twice:** what flows back is already in the river's stage, so only water let go by a dam or a jam is handed on to the reaches.
- The solver takes its longest stable step, not one a frame, so a flood can stand for an hour.
- Tools: `freshettest.mjs` (`PART=spread|front|timber|storm|after`, `SHOT=dir`).

### Loose water (`src/game/shallow.js`, `loose.js`)
What a slide dam, a beaver dam, a jam or the company dam lets go within about 600 m of you runs over the ground itself. Further off, or while you sleep, it goes down the creek by reaches.
- **The solver:** the shallow-water equations in finite volumes (an HLL solver over a stepped bed), on the lattice the ground is drawn on (1.67 m), in chunk-sized squares and only where there is water. It runs on the CPU. Its bed is the ground, or a creek's own surface where that is higher, so with nothing let loose it costs nothing.
- **It goes where the ground lets it:** over the banks, round a house, into a hollow and out. You wade in it, it pushes you, and it works on buildings as any flood does. What leaves the loaded ground goes back to the creeks.
- **It moves the bed:** fast water digs, slack water lays down gravel. The change is kept in the ground (`setScour`), in the workers and in the save.
- Tools: `shallowtest.mjs` (no browser: volume kept, a pool at rest, a dam break's speed), `loosetest.mjs`.

### Jams, bars and the company dam (`src/game/jams.js`, `bedload.js`)
- **Jams:** in high water drift lodges against a road bridge and the creek ponds behind it. Then the jam goes, or the bridge does, with the pond behind it. Kind and age decide how much water a bridge holds.
- **Bars and pools:** as a flood near you goes down, the bed is worked over once: bars on the insides of bends and where the creek slackens, the outsides and the steeps dug out, by up to about a third of a metre. The next flood works over what the last one left, so a bed comes to a shape and stays there. A stream's course does not move.
- **The company dam** weeps, then fails, if a big flood goes into it for several minutes. The lake drains down the valley, the spillway runs dry, and most of its bed is dry ground after. In flight, the Flood power aimed at the dam brings it down.
- Tools: `jamtest.mjs` (`PART=bridge|dam|bed`).

### Forest (`src/world/chunkWorker.js`, `src/world/flora.js`)

- **Twelve procedurally grown species, zoned the Southern Appalachian way:**
  - cove hardwoods (tulip poplar, beech, hemlock) in sheltered moist hollows
  - oak and pitch pine on dry ridges and south faces
  - northern hardwoods (birch, beech, maple) higher up
  - red spruce and standing dead spruce on the highest summits
  - sycamore along the creeks
  - white pine, dogwood and snags throughout
- **Two growth forms per species, set by the light the tree grew up in:**
  - forest-grown: a long clear bole and a high narrow crown
  - open-grown (fields, edges, creek banks): a short trunk and low spreading limbs
- **Stand structure:** age and density shift across a few hundred metres, from crowded pole timber to open old woods. There are natural glades, open oak woods on dry ridges, and treefall gaps that fill with blackberry brambles and saplings.
- **Thickets:** rhododendron hells choke the creeks of north-facing coves, and mountain laurel heath covers dry ridges. Laurel and dogwood bloom in spring, rhododendron in early summer.
- **Elevation and floodplains:**
  - Floodplain forest (sycamore, river birch, silver maple) and dense river-cane brakes grow on the flat bottoms of the bigger streams.
  - Trees grow shorter on high, exposed ridges.
- **Herb layer:**
  - mayapple colonies and trillium (spring) in rich coves
  - fern glades of lady and cinnamon fern
  - evergreen Christmas fern that stays green through winter
  - moss, mossy cove boulders, cliff-band rock, and windthrown trees with their root plates stood on edge
- **Leaves and bark:** a procedurally drawn atlas holds lobed oak, palmate maple, tulip-tree and ovate leaves, hemlock sprays, pine tufts, spruce bottlebrush and fern fronds, plus furrowed and birch bark. The ink pass turns bark texture into hand-drawn lines.
- **A tree is one piece of wood.** Trunk and limbs are laid out first as one branching line, each limb leaving its parent along the parent's own grain and swinging out to its own; then the whole is given one continuous tapering skin, flared at the roots (`flora.js` skeleton, tube). Both levels of detail, and the bare winter tree, are skins on the same skeleton. Leaves are sprays set along the ends of the branches and lit by where they are in the crown, not by which way each card faces.
- **Boulders** are broken along their bedding and joints: a flat top, near-upright sides, the odd corner knocked off.
- **Limbs bend from where they join.** A limb wanders in a long sweep, bows under its weight and turns up at its end. In the wind it gives hardly at all in its thick butt and more and more toward its tip: the great limbs swing slowly from the trunk, the branches on them quicker from the limb, up and down as well as downwind, and the leaves ride along with the wood they grow on. Each corner of a tree carries its two joints, how far it turns about each and where it is in its swing (`flora.js` hang); the vertex shader does the turning (`materials.js` FLEX), and both levels of detail and the shadows swing together. The branches' own swing is let go by the edge of the full model and the great limbs' by the edge of the light one, where neither could be seen; the far pictures only lean. A tree's pace never changes with the wind, only how far it swings. `tools/flextest.mjs` checks, without a browser, that nothing stretches or comes apart in a gale; `tools/branchview.mjs` photographs single trees in a steady wind.
- **Branch collision:** every limb thick enough to stop a person is a capsule. Limbs at body height push you aside, limbs below the knee are stepped over, and limbs overhead stop a jump. Foliage within arm's length dissolves rather than filling the screen, and soft plants part around your legs.
- **Seasons:** foliage is tinted by season. Deciduous trees are bare in winter, but beech keeps its papery leaves. Fireflies come out on summer evenings, some flashing in unison, and leaves fall in the autumn wind.

### The food web (`src/game/ecology.js`)

The animals are not scattered around you at random. The whole map carries a population that lives somewhere, moves for reasons, eats, is eaten and leaves bodies, whether or not you are there to see it. What you meet is whichever part of it you walked into.

- **Habitat:** a coarse grid of 64 m cells, built once from what the world already knows: how much of each cell is oak and hickory, how much hemlock cove, how open it is (balds, old fields, burn scars), how thick the cover, how near water. Burn scars are read from the fire model as they happen, so last year's fire is this year's browse.
- **Mast:** every world has good and bad acorn years, fixed by the seed and the year (120 days). In a mast year deer, turkeys and bears are under the oaks from late summer on; in a failed year they are not, and the bears range wider and come to camps sooner.
- **Where each animal wants to be,** by season and hour:
  - deer feed in gaps, old fields and burns at dusk and dawn and lie up in cover by day; in deep snow they yard under hemlock, and in drought they stay near water
  - turkeys scratch under oaks and in fields and keep to the woods' edge
  - bears follow the mast, and anything dead
  - a coyote pack works its own country (a few square kilometres round its den, other packs kept out) for rabbits, and goes where the deer are weakest when it is hungry
- **The population:** deer herds, turkey flocks, bears and two or three coyote packs, each a position, a head count, this year's young and a body condition (fat, 0 starving to 1). Away from you a group climbs toward better ground a little at a time, held loosely to a home range and pushed off cells already taken; a herd that has eaten its ground out looks further, and in the end moves its whole range. Near you it becomes the animals you see, and goes back to being a number when you leave. A herd you scared off at dusk is the same herd in the next hollow at dawn.
- **Dying:** fire catches the slow, floods drown, thin animals starve (in their winter yards above all), the pack and the bears take what is easy, and age, accident and the hunters take the rest. Each death of a deer or a turkey leaves a carcass where it happened.

#### The years (`src/game/population.js`)

What lives on the map is born, eats, fattens or thins and dies by rules, so the numbers are the end of a story and not a setting. The model is pure (no scene, no world queries) and runs over the habitat map:

- **Browse** grows in each cell up to what the cell can carry (openings, edges, burns most; deep timber least), fast in spring, slower in summer and drought, hardly in autumn and not at all in winter. Deer eat it down where they feed; deep snow buries all but what the hemlock holds up. **Acorns** come down each autumn by the mast and are eaten off the same ground by deer, turkeys and bears until they are gone.
- **Rabbits** and **squirrels** are densities on the map, not groups. Rabbits want brushy edges, openings, burns and the browse the deer have left; they breed all spring and summer and die all winter. Squirrels follow last autumn's acorns, so a mast year is a squirrel year a year on.
- **Condition:** what a group ate against what the season costs it. Deer thin in winter and worse in snow; bears put on fat in autumn under the oaks and live off it in the den; a pack gets fat on a rabbit year. Thin animals starve, and are the ones caught.
- **Who eats whom:** a pack lives on mice and rabbits (caught as fast as they can be found, up to what a coyote can run down: more rabbits, more caught), squirrels, and on its country's easy deer: fawns their first summer, a thin deer, one floundering in snow, a poult, a hen off the roost. A fed pack takes only the easy ones; a hungry one runs the hard ones too. Bears quarter the openings for fawns in early summer. Everything dead feeds the crows, the vultures, the pack and the bears.
- **Born:** coyote pups in spring (more of them in a year of plenty, and they die first when it is lean); fawns at the start of summer, twins from a doe in good flesh; poults, most of which the weather, foxes and owls take; bear cubs born in the den to a sow that went in fat, and with her until their second summer.
- **Leaving:** a herd or flock grown too big splits in spring and the yearlings find empty ground; a pack's grown pups leave in winter for a country no pack holds; a sow's two-year-olds go off on their own. Ground that has lost its animals is filled by them, and when a kind has nearly gone from the map, a few come in over the ridges. A lone coyote finds a mate over the winter.
- **The years before you:** a new world is run four years (seeded, so a world has had the same past) before you wake in it, about 0.1 s. So you arrive in some year of a story: the spring after a failed mast with the bears lean and bold, a rabbit year with the pack fat and indifferent, or the year after the rabbits crashed, with it thin and coming in close.

What that makes on the walk:

- **The small game is as thick as the map says.** Rabbits and squirrels show themselves as often as they are there, a snare catches by it, and ground a pack has hunted out is thin ground.
- **The pack's hunger is its boldness.** A hungry pack shadows you sooner (while you are less hurt, and with less meat on you), comes in to try you sooner, raids a camp and robs snares more readily, and a starving one is out by day. A fed one mostly lets you be.
- **On its rounds a pack runs down a rabbit** where you can see it: one peels off after it at a dead run; in the open the rabbit is caught, and in the laurel it is gone. The rabbit is one fewer on the map, and the pack is that much fed.
- **A herd is as it is:** as many fawns at heel in summer as it has raised; turkeys with as many poults as the hens brought through. A doe with a fawn gives a bear a wide berth.
- **The hunter knows the year,** and tells you: the rabbits thick or gone, the pack fed or hungry and coming up to the house at night, the deer poor in a hard winter, the oaks bearing or failed and the bears bold.
- **Carcasses:** a body lies where it fell and goes from fresh to a day gone, turning, foul and at last bones. Warmth sets the pace: two summer days spoil what a frozen week keeps. Scavengers take meat off it the whole time.
  - vultures find it by day and turn over it, low; crows walk on it while there is meat
  - the pack comes to it at night, and a bear that smells it comes too
  - with the hatchet you can butcher a deer: meat at every cut, and the hide while it is still good. Meat off a turning carcass can make you sick, more surely the older and warmer it is
  - small game you kill with a stone lies where it dropped and is picked up whole
- **Coyotes:** the pack nearest you (two to seven, as the years have gone), abroad from dusk to dawn. They sing at dusk and after a kill, and the sound comes from where they are. They course deer and pull down the fawn, the yearling or whichever one flounders: about one hunt in six on bare ground, one in two in deep snow. They keep away from a fire and from a lit torch. A walker who is bleeding, weak or carrying meat they will shadow at the edge of the light, and a thrown stone or a rush sends them off.
- **The alarm network:** by day a predator on the move is scolded by whatever sits above it: jays, crows, a squirrel on a trunk. The scolding comes from that side and follows the animal. Deer and turkeys in earshot stop and look that way, then go back to feeding if nothing comes. You are scolded too unless you go slowly. Close to a hunting animal the small birds stop singing altogether.
- **Scent:** everything you carry has a smell (`ITEMS[k].smell`): raw meat and fish most, cooked food less, jerky little, a tin can almost none. Cooking hangs about for a couple of hours, and blood from a wound or a butchering longer. It carries downwind. Bears, coyotes and raccoons that cross it come to see.
  - a fire keeps coyotes off and most bears; a raccoon will still try
  - sleep with food and no fire and you may wake to something in the satchel, or find it lighter in the morning
  - a **bear bag** (cloth and cordage) hung from a tree with E takes the food and its smell off you. Hang it away from your bed: the animals still come to the bag, and you don't want to be under it
- **Animals answer the rest of the world:** they run ahead of a fire front and die if it surrounds them and climb out of a rising river.
- **Stones:** `game.fauna.stoneHit(pos, vel)` is asked along a thrown stone's flight. A rabbit, squirrel or turkey can be killed and leaves its body; a coyote yelps and the pack breaks off; a bear may leave, or may come for you.
- **Saved:** the groups with their young and condition, the browse, acorn, rabbit and squirrel maps (a byte a cell), the carcasses with their age, the hung bag and the blood on you all go into the save. When there are too many carcasses the one furthest from you and stalest is forgotten, never one in view.

`tools/popsim.mjs` runs the years in node for decades on a world's habitat map (`tools/ecodump.mjs` writes one): a census every season, deaths and births by cause, and over several seeds whether anything runs away or dies out. `tools/popchart.mjs` draws its census. `tools/cycleview.mjs` photographs it live: a summer herd with the fawns it raised, a hungry pack running down a rabbit.

#### Each other (`src/game/wary.js`, `fauna.js`, `hunters.js`)

Every animal with a body asks the same question every frame: what is near me that would eat me, rob me or kill me for being there? One table says how far off each notices each other, and how near before it goes; one coming at a run counts for more, one flat to the ground for less than half.

- **Fawns** in their first weeks do not run: they drop and lie still, and so can be walked past at three metres. The doe goes, unless it is a fox or a bobcat, which she will charge. A bear quarters the early-summer grass looking for them.
- **The rut:** late in autumn a buck follows a doe with his neck stretched out; two bucks in one herd lock antlers and shove until one gives. You can hear it.
- **A bear takes a kill.** It walks in on the pack's deer and eats; they ring it, and nip in behind when its head is down, and it rounds on them. A sow with cubs drives them off altogether, and the cubs go up a tree.
- **Coyotes** run foxes, bobcats and raccoons off their ground. A fox gives them the road; a bobcat goes up a trunk and waits. On the map, foxes and cats keep to ground the packs are not on.
- **Bobcats, foxes and owls hunt** where you can see it: the cat flat to the ground a few steps at a time and then all at once, the fox in a flat run, the owl off its limb after dark. Rabbits are out at night; in thick cover they are gone before they are caught. A fox cleans up what a pack has left.
- **A beaver** slaps at a coyote on the bank as it does at you, and everything within 110 m looks up.
- **Crows** walk about a little way off a carcass until the bear or the pack has finished.

`tools/wildtest.mjs` sets up each of these meetings and steps it by the clock.

`tools/ecotest.mjs` measures all of this with the clock stepped by hand (where the animals stand against what the map offers, hunts won and lost, a carcass through ten days, nights slept with and without a fire or a bag, stones, the alarm, a fire front through a herd, the save). `tools/ecoview.mjs` photographs what lies dead; the coyote and raccoon are in `tools/faunaview.mjs`.

**What you leave about is found.** Meat on a drying rack with no fire under it, fish in a trap: while you are off somewhere, or asleep, a bear pulls the rack's hanging down, a raccoon works along it strip by strip in the night, and a trap is a larder to whatever fishes the creek. You come back to the sign of who it was. A fire kept burning by the rack keeps them off it. The oaks' mast goes by the turning year: each autumn is its own.

### Birds and small life (`src/game/birds.js`)

Nothing in the air is scenery. Each of these is there because of something else in the world, and tells you so if you watch it (a field note comes the first time you see each):

- **A flush.** Small birds going up out of the trees on a far slope were put up by what walks under them: a herd on the move, a bear, the pack (the groups of `ecology.js`, wherever they are travelling within about half a kilometre, by day). They go the way it is going. A herd standing to feed puts up nothing. Walk fast through the woods yourself and they go up ahead of you, and the woods round you go quiet with them (`eco.hush`).
- **Swallows** hunt where the flies are: well up on a settled day (about 20 m), skimming the grass and the water when the front is coming (`env.syn.phase` prefront or later, or rain) and the damp has brought the flies down. Over a rising pool at evening they are on the same hatch as the trout (`render/hatch.js`). After sunset **bats** take the same air. Neither in the cold.
- **A heron** stands in water that is slow, shallow and has fish in it: ankle to knee deep, current under 0.6 m/s. It goes up with a croak at about 58 m (30 m if you are crouched) and rows off along the water away from you. None on winter water.
- **Hawks** circle without a wingbeat on the warm air off the slope the sun is most squarely on (`env.sunAt`, the slope's facing, open ground first), from mid-morning to late afternoon, higher as the lift builds. Ahead of a front, under a lid of cloud, in wind or early in the day there are none: no hawks at noon is a forecast.
- **Geese** go over in a V of thirteen in the weeks the year turns: south from mid-autumn to the start of winter, north from the end of winter into spring, following the big river's valley. Their heading is a compass and the line of the river; at night you only hear them.
- **Butterflies** work open ground that is in flower (`G.uBloom`) with the sun on it, in warm still dry air.

One instanced mesh draws every bird (44 instances, one draw; the wingbeat is in the vertex shader, with a rate, depth and dihedral for each kind), the standing heron is a second small mesh and the butterflies one set of points. A bird far off is drawn no smaller than the speck the eye would still catch (it stops shrinking at 24 to 45 wingspans off, by kind). What the eye catches is contrast: against the sky a bird is a dark shape; seen level or from above, against the hill behind it, its underwing flashes pale at every beat (soarers do not beat and do not flash). A flush is one bunch, not so many dots: twelve birds holding stations round one place and one heading, climbing 20 m clear of the tops, swinging one way and back, looser the farther off it is seen. What sets it off is ground covered over half a minute (above 0.5 m/s), so a herd that only shifts its feet puts up nothing. All three are in the scene from the start, so nothing compiles when the first one flies. Their calls (`audio.js`, the block at the end: `flutter`, `croak`, `keer`, `honk`, `twitter`) are placed where the bird is. Only the day of the next skein is saved.

`tools/birdtest.mjs` sets the season, the hour, the weather and the front by hand and counts what is up: each sign on in its conditions and off out of them, and no new shader program at the end. `tools/shots/birds.mjs` photographs them (`SHOTS=tools/shots/birds.mjs node tools/gallery.mjs`).

### Snakes (`src/game/snakes.js`)

Two snakes, and neither comes after you.

- **Timber rattlesnakes** den in steep, open ground that faces south: a few dens to the map (placed from the seed), three snakes to a den, each with its own flat stone.
  - They are cold-blooded, and what they do follows how warm the rock is, not the clock. The stone in the sun runs some 11 °C over the air: with it at 17 °C or better they lie out (a cool bright morning in spring or autumn is the time); with the air over 27 °C they are under the ledge; on a night of 18 °C or more they are abroad a few metres off; in rain they are in; from late autumn until the spring is well on they are below ground. Not every snake is out every day.
  - Coiled and still, they are hard to see. Within about 4 m one rattles (a dry buzz, placed left and right): stop, find it, go round. Crouched and slow you see it first, at 5 m, and it lets you come nearer before it minds you.
  - Step within 0.8 m, or put a hand down to anything while one lies within arm's reach, and it strikes once and is gone. A lit torch pushed at it moves it off for the day.
- **Copperheads** lie in the leaves of the low thick woods on warm evenings and nights from late spring to early autumn. No rattle, and the colour of the leaves. A torch or lantern carried shows one at 3 m and it slides off; in the dark you find it with your foot. The bite is the milder.
- **A bite** is serious and not the end. About a quarter are dry. The rest: the venom comes down over most of a day, faster lying still and with water in you, slower if you run; what it costs you is small at rest, several times that walking and most of your health if you run on it the whole way. It slows you and takes your wind while it lasts. Asleep counts as rest and will not by itself kill you. It is saved with the game.
- Field notes on the first rattle, the first bite and the first copperhead; the almanac says whether it is snake weather.

`tools/snaketest.mjs` sets the season, hour and weather by hand and asks what they are doing, then walks up to one, onto one, runs the bite out lying still and running, and tries the torch and the light (`SHOTS=dir` photographs one on its stone).

### Fire (`src/game/wildfire.js`, `src/game/firetouch.js`)

Rothermel's rate-of-spread model, the standard US one, with its published fuel constants (`src/game/rothermel.js`), on the 8 m grid, in metres and real seconds. `tools/rotest.mjs` checks it against Anderson's published rates for the standard fuels. A fire goes at the pace a real one does: a metre or two a minute through leaves under timber, a fraction of that backing into the wind, 10 to 50 m a minute in dry grass and laurel, faster in the crowns in a gale. One number, `PACE` in `wildfire.js`, speeds up or slows down all of it.

- **Fuel models from the land:**
  - grass on balds and fields
  - hardwood leaf litter
  - oak and pine litter on dry ridges
  - laurel and rhododendron thickets
  - damp hemlock coves
  - rock and water, which don't burn
- **Fuel moisture:** set by drought, recent rain, snow, night humidity, slope aspect and cove damp, and by the sun itself: litter the light is on dries through the day while a ridge's shadow keeps its damp, so a fire works round a mountain with the sun. With the leaves down nothing shades the floor, so the fire seasons are the fall and the early spring. Each fuel has a moisture of extinction above which it won't carry fire.
- **Spread:**
  - wind at flame height (two fifths of the open wind in a field, an eighth under leaf) drives fire downwind into an elongated ellipse (Anderson)
  - fire backs slowly against the wind
  - upslope spread follows Rothermel's tan² slope factor
  - each cell keeps how far the fire has got toward each of its eight neighbours; the front is the line through those, so it runs over the ground as a line and not in squares, and what stands there takes when the line gets to it
  - ground it was heating cools again (half in a minute) when the fire leaves it
  - it is worked out in half-second steps, awake or asleep, so it runs no faster while you sleep; each step is worked through over the frames before the next, so there is no limit on how much can be alight
- **Kept with the walk:** what is burning, woods and houses alike, is in the save. A house fire goes on while you sleep, and wakes you when the room fills with smoke or the boards catch. `tools/firekepttest.mjs` checks all of this, and that a fire takes hold however long the woods have been quiet.
- **Intensity:** fireline intensity sets flame length (Byram). Hot enough under them (Van Wagner), conifers torch, and with the wind for it the fire runs in the crowns and throws embers far downwind.
- **The fire's surroundings:**
  - Flames (`src/render/flames.js`) stand all along the front, as high as the model says. One shader draws every fire in the game, campfire, bush, house or hillside: sheets torn upward by noise, breaking into tongues that burn out at the tips, slower and made of more pieces the bigger they are, leaning by the wind against their own rise. The ink pass draws no line round them and lays them on by how hot they are, so they hold their colour at noon as at midnight.
  - Behind the front the ground is charred black, and an ember bed of glowing spots and cracks crawls through it. The bed is drawn only where it glows, so there are no tiles to see.
  - Smoke settles into the hollows, and ash falls downwind.
- **Smoke you breathe** (`src/game/firefight.js`): every burning cell and house trails a plume down the wind, thick close in, wider and thinner out to about 400 m, and up the hill rather than down it.
  - It takes your wind first, then your health: in thick smoke about a minute. Out of it, your breath comes back in under a minute.
  - Crouching halves it. A **kerchief** (one rag) helps a little dry and a good deal wet: drinking at a creek soaks it, for about five minutes.
  - It follows the range's wind as the hills turn it, not the draught a big fire pulls in along the ground.
  - It wakes you if it comes down on you asleep.
- **Fighting it:**
  - **Bare hands (5)**, click or hold: stamp out a low flame (up to 1.5 m), or beat it out with evergreen boughs if you carry any (up to 2.8 m). One person can put out a small fire on an ordinary dry day, not one in a drought. In thick smoke you lose your wind and then the fight: work from the side the wind comes from. Left half beaten, it comes up again.
  - **A bucket of water:** a bark bucket filled at running water (B). A click throws it: it puts out woods, burning boards or your campfire, and what it wets won't take for two minutes. Flames over 3 m are only knocked down.
  - **A firebreak:** the hatchet, looking down at open ground, rakes the leaves off an 8 m cell in about eight strokes. A fire on the ground won't cross, square or cornerwise, though embers off a big one can. It is kept in the save until the next autumn's leaves cover it. Rake round your own campfire and sparks have less to catch in.
  - **A road or a creek** stops low flames, however it lies. Flames over 2.5 m lick across a narrow one, and embers fly over any.
  - **A backfire:** the torch, from a break, a creek or a road.
  - `tools/firefighttest.mjs` checks all of this.
  - **Smoke is a volume** (`src/render/volsmoke.js`), drawn after the scene at a fraction of its resolution so it stops at the ground and trees in the depth buffer, and laid over the scene before the ink so it is hatched like everything else. The whole of a wildfire is one raymarched box, its density from a 64×64 texture of the burning ground. How hard it all burns sets how fast it climbs, how far it leans and how high it gets: a fire in the leaves smokes low through the trees, a crown run stands up a column over the ridge. The sunny side is lit, the folds are dark, the foot glows.
  - **Every lesser fire has its own plume**, the ten nearest at once, out to 320 m: a campfire, its coals, a tree going up, a house. It rises and bends over as Briggs' formula has it, widening as it draws in air. Thin and blue-grey off dry wood, thick off wet, dark off a house. Farther off they are points.
  - **What it costs** (`tools/smokeprof.mjs`, whole frames with the smoke on and off, alternated). On an Apple M4 Max at high quality (half resolution, 48 steps): inside the plume, the worst case, 0.6 ms at 720p, 0.9 ms at 1080p and 1.3 ms at 1440p; a column in view 0.2–0.6 ms; a far column under 0.3 ms. Quarter resolution with 32 steps costs about a quarter of that. A base M1/M2 or Intel Iris Xe has roughly a fifth to a tenth of this GPU's fill rate, hence the quality settings: low 0.25× and 24 steps, medium 0.35× and 36, high 0.5× and 48. (The WebGL GPU timer is coarse on Apple's tile-based GPUs, so the tool times synchronised repeats instead.)
  - Rain drowns it, and burnt ground stays charred through the winter and its first spring (when the morels come up thick in the ash).
- **What it does to what it reaches** (`firetouch.js`):
  - **Brush and ground plants:** each bush goes up on its own as the front gets to it and is left as black stalks; fern and grass are gone. Fence posts, logs and stumps are charred and stay.
  - **Trees:** bark black as high as the flames stood, leaves scorched. Most hardwoods live through a fire in the leaves; an evergreen over a hot one goes up like a torch, and so does nearly everything in a crown run. How hard each cell burned is kept in the save, so it looks the same when you come back.
  - **Buildings, bridges, trestles, fire towers, rail fences:** every wooden member takes the heat that reaches it, by how near and how high the flames are, how weathered and how wet it is, and catches when it has had enough. From there `housefire.js` has it. The yards of places left empty stand in dead weeds, which carry the fire up to the sills. Embers off tall flames come down on roofs and decks well ahead of the front, and a burning house lights the next one and the woods round it.
  - **Line poles** burn through at the foot in a hot fire and go over with their wires. A **lean-to, woodpile, drying rack or snare** in its way is lost.
  - `tools/firetouchtest.mjs` checks all of this, and the heat; `tools/fireaftertest.mjs` what a fire leaves, through a save and a second burn.
- **Heat** is in kW/m², summed at your chest from every fire there is: campfires, their coals (some minutes after the flame), the front, burning buildings, bushes and trees. Noon sun is about 1. It warms you, dries your clothes, thaws your hands and helps you sleep, going as its logarithm: a campfire is best at a metre or two, a burning house is felt 25 m off. Past 2.5 it burns you, a little more if you are wet. Indoors, walls keep out most of what is outside.
- **A summer on, the scar is green:** grass, fireweed and sprouts under the grey dead timber, brighter than the woods round it and seen as such from the far ridge. It is the best browse there is, so the deer shift onto it (`ecology.js` scars), and it will carry a fire again: a fast, light grass fire, not the litter fire that made it.

### Rendering (`src/render/post.js`)

- **The ink pass** draws the scene as a woodcut: dark outlines, cross-hatching in the shadows, and lines that boil (re-drawn 8 times a second).
- **Tone, like an eye adjusting.** Each frame the scene's brightness is measured after mist and smoke: a 64×36 grid, boiled down to its log-average and its highlights, and eased toward over about a second and a half. The eye closes down to light faster than it opens to the dark, and it snaps after a teleport.
  - Brightness is mapped in stops about that average. The average lands on a mid tone, the highlights on pale gold, and a toe below keeps shadows apart instead of crushing them.
  - Scenes that really are dark land lower: a storm a little, the night more. Below about dusk light the eye stops adapting, so a moonless wood or an unlit cave is black and the torch matters.
- **Colour.** The tone ramp runs plum-umber in the shadows to burnt orange and cream in the light, the two blocks of a print. Over it goes the world's own hue at the ink's value: green leaves, grey stone, blue sky and distance, a red-brown deer, autumn scarlet and gold.
  - The hue is white-balanced against the daylight, so the sun's warm cast doesn't turn everything orange; dusk and firelight keep theirs.
  - In the dark the colour fades back to ink, as the eye's does.
  - On a clear day the sky is blue and the far ridges go blue-grey. Aerial haze greys, cools and lifts the distance, so ridge stands behind ridge.
- **Hatching lies on the surfaces.** Strokes are projected onto the ground, trunks and walls from their own normals (rebuilt from depth) at a world spacing chosen to come out about 7 px apart on screen. Two octaves are blended, and where strokes would come closer than a few pixels they melt into the tone they make.
  - Walking doesn't slide the hatching over the world. The hand and tool are hatched in the view's own frame, and the sky keeps screen-space strokes.
  - The third, densest layer is only for real darkness, and the hatching fades to flat tone with distance.
- **What matters stands out.** Animals, things to pick up, and the hand and tool are drawn into a mask, depth-tested against the scene. The ink gives them a firm outline that doesn't break and hatches them lightly (`MASK_LAYER`).
- **Weather reads.**
  - Rain is strokes 1.6 px wide, laid along each drop's own velocity and coloured as the lit air. They show paler over dark ground and darker over a bright sky.
  - A downpour hangs a pale veil in the distance instead of blacking it out.
  - Lightning is two pulses, not four, and its strength is a setting.
- **Cold** drains the colour from the edges of the view and grows rime in from the corners; it doesn't warp the picture. Exhaustion darkens the edges. The vignette is light.
- **Long sessions:** every shader hash wraps its lattice point (`mod(p, 289.0)`) and the boil counter loops over 64 drawings. Fed an ever-growing clock, the plain hash ran out of float precision after a few minutes, and the image tore into blocks and stripes, worst in the cold.
- **Lit as the world is:** the shaders that light themselves (waterfall veils, foam and spray, the cave stream, footprints, falling leaves, campfire smoke) take the light about and the torch (`G.uAmb`, `G.uTorchP`), so nothing glows in a dark cave or at night.
- **Settings** (pause menu): ink strength, colour (sepia ↔ the world's colours), contrast, hatching, and lightning flash.
- **Valley mist:** an exponential height fog integrated along each view ray from the depth buffer, so mist pools in the hollows.
- **Snow and rain:** snow settles on up-facing surfaces where the snow map says it lies, and rain darkens surfaces.
- **Performance:**
  - Everything that grows or lies on the ground is drawn from one pool (`world/florapool.js`): an instanced mesh for each kind at each level of detail, holding only what can be seen from where you stand. The lists are gone through again when you have moved a step or turned a few degrees, in about a millisecond.
  - Each tree has the detail its own distance asks for: every limb and spray to about 50 m, a model with a fifth of the triangles to about 120 m, and beyond that a picture of itself on two triangles (`render/impostors.js`: each kind drawn once at loading, from two sides, in leaf and bare). All the far trees are one draw call. The shrubs that fill the understory (laurel, rhododendron, blueberry, bramble) have a light model past about 24 m, crossed through the same stipple.
  - Shadows are cast by the light models, and only as far out as the shadow map reaches.
  - The far range is drawn in pieces, only those in front of you; the ground past about 180 m with a quarter of the triangles; streams only as far as they show.
  - The shaders' value noise is looked up in a small texture instead of being worked out from four hashes each time.
  - A fixed pool of three point lights.
  - Every shader is compiled and used once during loading, so nothing compiles while you walk.
  - World generation and chunk streaming run in Web Workers.
  - Adaptive resolution is driven by a hardware GPU timer query.

By night the print's warm block belongs to the fire and the lamp alone: what the moon and the stars light is pulled in cold, blue-silver at the same value, so a camp's glow stands in the dark as the one warm thing (yours, or somebody else's across the valley).

The line has aerial perspective as the tone has: the near ridge is drawn hard, each range behind it lighter, and the last one against the sky is hardly more than a change of tone.

### Sound (`src/game/audio.js`)

Everything is synthesised in WebAudio; there are no samples.
- **The mix.** Three buses (ambience, effects, music) run through a 35 Hz high-pass (nothing below what speakers play), a soft cut above 7.5 kHz, a glue compressor, a limiter and a soft clip, so nothing clips however much happens at once.
- **Timing.** Every sound is scheduled on the audio clock (an `at` offset), never with timers, so calls stay tight and the engine can be rendered offline.
- **Noise and echo.** White, pink and brown noise beds are 8 s long with their ends cross-faded, so the loop has no seam. The reverb is a hollow's echo: a short gap, then a tail that loses its highs as it dies.
- **Weather.**
  - Wind is a low roar, a moving whoosh that whistles across the open, and leaves that roar in a canopy, all gusting on their own.
  - Rain is a soft pink wash rolled off below the hiss, a low drumming in a downpour, and single drops on leaves, litter or the shingles overhead.
  - Thunder is a crack when it's close, then a roll of overlapping rumbles off the ridges, arriving after the flash at the speed of sound.
- **Water** is a body, a wash and a babble of bubbles (short sines rising in pitch as they close) where it runs over stones. Drips in a cave fall into a pool.
- **Fire** is a soft roar under crackles and the odd popping knot.
- **Creatures.**
  - Birds sing shaped notes with a touch of second harmonic: chickadee, wood thrush, cardinal, vireo, warbler; at night, the whip-poor-will, barred owl and peepers.
  - Crickets chirp in their own rhythms and pitches.
  - Voices (crow, bear, frogs, coyotes, the holler) are a buzz through the formants of a throat with breath under it. No raw sawtooth or square wave reaches the speakers.
- **The banjo** is Karplus-Strong with a softer pluck, a drum-head resonance, and buffers faded at their ends (no click when a note's buffer runs out).
- `tools/audiotest.mjs` records the engine through fixed scenes (dawn woods, creek, storm, summer night, campfire, cave, music) and a catalogue of every one-off sound. It measures loudness, peak, clipped samples, clicks, and how much energy is harsh top end, and writes an mp3 and a spectrogram of each.

### Debug and simulation tooling (`src/game/debug.js`, `tools/`)

- **Forage and hands:** `tools/foragemap.mjs` counts what the worker placed of each thing to gather, the habitat it sits in and the seasons it shows, then photographs and picks one of each. `tools/handstest.mjs` throws stones (range against the vacuum arc over the same ground, skips on a pond, apples out of a tree), checks when a hatch is on and where trout rise, when the insects bite, and runs a drying rack and a fish trap through their hours.
- **F4 inspector:** live state at your feet, from every system:
  - terrain: height, slope, topographic position
  - geology: rock bed, fold
  - hydrology: nearest reach, its level, width, depth, order, response, curvature, flood stage, drought, ice
  - atmosphere: synoptic phase, temperatures with the thermal belt, wind and gusts, cloud, rain, glaze, frost, moon
  - fire: fuel model and moisture
  - fauna: states
  - your body
  - render cost
- **Map data layers:** with the map open, press
  - 1: geology
  - 2: drainage (streams by order, falls, dams, fords, crossings, caves, sinkholes)
  - 3: moisture
  - 4: fuel models
  - 5: forest density
  - 6: temperature right now
  - 7: everything revealed
- **`game.audit()`:** checks the generated world against physical and game rules and reports pass / warn / fail with coordinates:
  - rivers never flow uphill
  - drainage density stays in the regional range
  - buildings stand dry and on level ground
  - caves are in limestone, caves and mines are roofed, with walk-in mouths
  - crossings stand above the water
  - lake shores stay above lake level
  - road grades stay within 22% over 20 m, and roads stay dry away from fords
  - no trees stand in deep water
  - waterfalls are real drops
  - dams hold level pools
  - **the drawn water agrees with the game**, at normal flow and in flood. (A creek's line inside the lake or river it joins stands at that water's level, `worldgen.js` meetWaters; over a high bank it comes down as a cascade.) Every triangle of the water mesh is sampled exactly as the shader places it. A sheet standing above the ground where `waterAt` says there is no water counts as floating.
  - **the drawn ground is close to `height()`**: the p99 gap between the lattice and the continuous terrain, sampled over the whole world
  - **no sudden steps**: pairs of points 25 cm apart near streams whose heights differ by over a metre (cliff ledges count too)
  - **the game's water is drawn**, the other way round. The drawn surface is rasterised onto a 2 m grid, and every stream cross-section is walked. Anywhere `waterAt` says you'd wade deep or swim with no sheet drawn over it counts.
  - the railroad can be reached on foot from the start (a grid search over walkable slopes, crossing deep water only at fords, crossings and the bridge)
- **Map click:** with the inspector open, clicking the map takes you there.
- **`game.sim(days)`:** runs the weather and hydrology forward without rendering.
- **`window.WG`:** world queries for the console (`WG.sample`, `WG.riverAt`, `WG.waterAt`, `WG.W()`).

`tools/` holds the Playwright scripts used against a running dev server (`npx vite --port 5199`):
- `_launch.mjs`: the one browser launcher the tools share (Chrome on Metal on a Mac, the bundled Chromium on SwiftShader anywhere else; `SLOW=3` in front of any of them lets every wait on the page run three times as long, for a loaded machine)
- `gallery.mjs`: many photographs from one loaded world: `SHOTS=` a module of shots, each a camera, season, hour, weather, snow, flood and anything to run first (`tools/shots/survey.mjs` is a tour of the range in every light)
- `audit.mjs`: runs `game.audit()` across several seeds (`SEEDS="1 2 3"`)
- `simsuite.mjs`: four seasons of weather and hydrology, flagging physical nonsense (summer frost, winter thunderstorms, unbounded floods, frozen-up summers)
- `maplayers.mjs`: screenshots of the debug map layers, plus a top-down crop of any place at any flood stage (`CROP=x,z,r FLOOD=1`)
- `riverview.mjs`: sinuosity statistics and views of the tightest bend
- `damview.mjs`: views of mills and beaver ponds
- `evalpage.mjs`: load a world and evaluate any expression
- `errs.mjs`: loads a world and prints console, page and worker errors (a module worker that fails to load is otherwise silent)
- `yeartest.mjs`: a year in the life: a bot lives one whole turning year through the game's own entry points with the frame stepped by hand (about a minute a day): goes round a creek, a pond, the flower fields, bee trees, sang coves, a ridge, pine stumps, maples and the camps, puts a hand to everything in reach, throws, fishes, chops, taps, snares, makes and eats what it can, lights a fire and sleeps by the real sleep, saves and reloads once a season and checks what came back, with a fire set in the first spring so the summer greens a scar. Reports page errors, numbers that are not numbers, toasts that read wrong, what a save lost, and a line a season of what happened (`TOASTS=1` lists every toast seen)
- `walkout.mjs`: the walk out, paced: a bot walks from where you wake to the flag stop (it knows the way; this measures the pacing, not the finding) with the whole game stepped faster than real time, eating, drinking and sleeping as it must, and reports for each world how long it took, every moment and the longest quiet stretch, what the director did, the lowest each meter got, and how it ended
- `staketest.mjs`, `cliftest.mjs`, `banktest.mjs`, `stucksurvey.mjs`, `rockwalk.mjs`, `lookouttest.mjs`, `glancetest.mjs`, `flinttest.mjs`, `directortest.mjs`, `navtest.mjs`, `hearthtest.mjs`, `cruxtest.mjs`, `tellingtest.mjs`, `cracktest.mjs`, `cubtest.mjs`: one each for saving at rest, footing, the lookout, the note glance, fire without a match, the director, navigation, the hearth, the river between, the telling, a hollow's cracks and a sow with cubs (each described where its system is)
- `tooltest.mjs`: the tools as a player uses them: the hatchet on a trunk (the wood really gone where it is cut, the tree down on the side that was notched, and on you if you cut from one side and stay there), a downed tree, a limb and brush, and whether it all stays cut; the torch on dry and wet leaves, an old house and a cold fire; the lantern lighting the torch; an empty hand
- `towertest.mjs`: a fire tower: solid where it is drawn, the ladder up, down, turned back on and let go of, what is set down in the cab, and the legs struck out from under it (`OUT=dir` photographs it; `PART=save` checks the cab through a save, `PART=room` its roof, the rain and a fire in it)
- `snaketest.mjs`: snakes: when they lie out and when they do not, the rattle, the strike, the bite's course, the torch and the light
- `boattest.mjs`: the johnboat: where the boats lie, the drift against the river's own current, pole and turn, landing, the save, a bar, ice, and going over
- `slideview.mjs`: photographs the world's landslides from the head of the chute, from the toe, from below in the woods and from across the hollow (`BARE=1` hides the trees, to see the ground)
- `firetest.mjs`: a wildfire on a dry, windy fall day, run by the game's clock: how far it gets down the wind and against it, what it leaves black, that it keeps to what will burn, and the same spark in a hard rain (`OUT=dir` photographs it)
- `rotest.mjs`: the spread model alone against published rates (no browser)
- `firetouchtest.mjs`: what fire does to brush, trees, houses, bridges, fire towers, fences, poles and your own things, and what heat you get from it
- `fireaftertest.mjs`: what a fire leaves: felled and killed trees, houses side by side, roads and creeks in its way, wires, and what was alight as you saved
- `firelook.mjs`: photographs fire: `SHOT=camp|night|line|big|house|tower`
- `firefighttest.mjs`: smoke, and putting fires out: where the smoke goes and what it does to you, one person against small and large fires, breaks, buckets (`OUT=dir` photographs it)
- `milltest.mjs`: a mill's dam (`MILL=0|1|2`): the water on its planks from the pond to the creek, and that you walk on it and along it, never through it
- `jamtest.mjs`: what floods carry and break (`PART=bridge|dam|slide|bed`): a jam at a bridge, the company dam, a slide dam cut through with the ground drawn against the ground walked on and the drift left after, and the beds
- `slidetest.mjs`: forces a landslide in front of you and checks the seams: the drawn ground against `groundAt` while it goes and after the rebuild, every instance outside the slide unchanged and under the same index, nothing standing on the chute or floating on the toe, the longest frame, and a save and reload (`VIEW=below` photographs it up the fall line). `HIT=build|creek|road|rail` takes a site that comes down on one and checks that: buildings wrecked and photographed, road and track buried, a dam's pond found, filled, photographed, broken out (the surge measured downstream) and the ground checked again after
- `sliptest.mjs`: footing: runs, walks and crouches down a steep wooded slope dry, on wet autumn leaves and on glaze, and counts the falls
- `jsprof.mjs`: where the frame's JavaScript goes: every system's update timed over a short stretch of play (CPU side only)
- `rockfit.mjs`: rays from 12 m out at body height toward each rock: the gap between where they meet the drawn rock and its collider (invisible walls, or pushing into rock); `TREES=1` checks trunks
- `houses.mjs`: building floors against the drawn ground
- `lookat.mjs`: a photograph of any place from any bearing, distance and height
- `film.mjs`: a noclip film of the systems (topology, water, rapids, falls, the mill, a flood, a storm, fire, deer, homeplaces, the railroad, autumn, winter). Each shot is set up off camera, then flown on a Catmull-Rom spline with captions while the page is recorded; ffmpeg cuts out the waits and joins the shots. `GROUPS=fire` re-records only some groups. Film-only hooks: `uHideR` clears plants standing near the camera, `game.filmHaze` thins the air for aerials.
- `waterview.mjs`: a riffle-steep creek, the big river from its bank and a confluence, with trees left out of inspection shots
- `confluence.mjs`: the biggest confluences from straight above
- `confaudit.mjs`: every stream mouth walked from 40 m upstream into the water it joins. It measures the angle, the level step, and where along it the water is missing, undrawn, under the drawn ground, or stepping; it also finds streams running alongside the one they join, streams ending in nothing, and streams crossing mid-course
- `confview.mjs`: photographs stream mouths from the side and from above (`RIS=` stream indices)
- `camshot.mjs`: any camera, given as a function body returning camera and target; `AB=water` also shoots it with the water hidden, `NOAGE=1` with everything new
- `bridgesurvey.mjs`: every place a road or the railroad crosses water, with the stream's width, the bed's height over normal water and a flood, and the railroad's trestles
- `bridgeview.mjs`: every road bridge from above downstream, from the road coming to it, and from the creek bed
- `railspanview.mjs`: the railroad's trusses and plate girders, from the side
- `railview.mjs`: the railroad at the flag stop, from across the tracks, on its tallest trestle, in its deepest cut, and along a quiet stretch
- `treehouse.mjs`: visits every building and lists tree trunks standing inside a room or a structure
- `weathershot.mjs`: one view under a chosen sky (`KIND`, `TIME`, `SEASON`, `TEMP`, `TORCH`); prints the HUD line, so the label can be checked against what is falling
- `spotcheck.mjs`: drops the player at random places weighted toward stream banks, roads and homeplaces, photographs what they see, and logs where they stand relative to the drawn ground and the water
- `popwalk.mjs`: walks the camera at a walking pace through the woods and measures what is changing on screen that isn't the camera's doing (instances inking in or out, weighted by their size on screen; chunks coming in; detail builds)
- `clipaudit.mjs`: things passing through things around homeplaces, the railroad and steep ground: inside buildings, on the track or a road, out of a rock face, logs through trunks or rocks, rocks through rocks
- `wateroverlap.mjs`: every water surface rasterised as drawn, measuring where two stand within 30 cm of each other above the ground (a folded ribbon, a confluence, a lake), with the worst spots photographed
- `tunnelview.mjs`: photographs each railroad tunnel portal from its approach cutting, from inside the bore and from the hill above, and reports the least rock over the rails
- `memtest.mjs`: what the page holds, as a phone: at the title, on Fly Through and after flying to three far places (script objects, arrays, buffers on the graphics card). Fails over `LIMIT` MB: a phone's browser kills a page that holds too much and loads it again
- `maphandtest.mjs`: the folded map stays put in your hand: how often it is put by and comes back over half a minute's run, and with your speed, the run key or the water flickering
- `gamepadtest.mjs`: a made-up gamepad from the title to a walk, and what the screen calls its buttons; `padwordstest.mjs`: lines that still name a key (no browser)
- `padtest.mjs`: a tablet with a keyboard and trackpad and no pointer lock: the title, Start Walking, looking, the edge of the screen, clicks, a finger, and the menu button
- `flytest.mjs`: free flight as a phone (390×844, touch events): the title, Fly Through, a finger held off-centre (the view must turn toward it), a finger held low to dive at the ground (reports the lowest clearance), and the menu button. Then as a desktop: V, W with Shift, C straight down, Space, and V to land
- `flowaudit.mjs`: does the water run continuously? Along every stream it checks the drawn water sheet the way the shader draws it: stretches where the ground stands over the water on the centre line, and sections pinched to a point. Shoals, and spots under a bigger stream's or a lake's water, don't count. Reports by stream size with the worst spots, and photographs them from above (`OUT=`)
- `ecotest.mjs`: the food web, measured with the clock stepped by hand: where deer, turkeys and bears stand against what the map offers (by season, drought and mast year), coyote hunts won and lost on bare ground and in snow, a carcass through ten summer and winter days, a hundred nights slept with meat (no fire, a fire, a bag hung near and far), stones on a rabbit, a coyote and a bear, what the alarm does to a herd, a fire front walked through a herd, and the size of it all in a save. `ONLY=map,hunt,carcass,camp,stone,alarm,fire,save`.
- `ecoview.mjs`: a fresh carcass, bones and a stoned rabbit, photographed from whichever side has no trunk in the way.
- `ecodump.mjs`, `popsim.mjs`, `popchart.mjs`: a world's habitat map written out; the food web run on it for decades in node (`YEARS=`, `TRIALS=` seeds, `CSV=`); its census drawn as small multiples.
- `cycleview.mjs`: the food web live, photographed: a summer herd with the fawns it raised, a hungry pack by day after a rabbit (`ONLY=fawns,chase`).
- `looktest.mjs`: the look under every light: noon in the woods and the open, dusk, night with and without a moon, the torch, fog, storms by day and night, a cold storm late in a long session, a deer close by, a lightning flash. Each is photographed once the eye has adjusted, and the tool prints the frame's brightness spread (percentiles and how many of 16 value bands are used) and the adapted levels (`ONLY=`, `SEASON=`, `EVAL=` code to run first, `TAG=`)
- `faunaview.mjs`: each animal held in a pose (walk, graze, alert, flee, bedded, rearing, strut, flight, sitting up, climbing) with its own animation running, photographed up close. `CLEAN=1` turns the ink down to judge colour, `SEQ=n` takes a frame sequence of a gait, and `BIRDS=1` / `BIRDCLOSE=1` shoots the birds
- `faunascene.mjs`: several animals posed together in the game's own look (`SCENE=herd|rut|bear|strut|small|flight`)
- `faunafeet.mjs`: lets the animals loose with their own AI and measures every planted foot against the drawn ground, by animal, state and gait
- `findview.mjs`: finds placed things of any kind (`TYPES=rub,claws,oldstump`) wherever they are in the world and photographs one where it stands, framed for its size
- `aftertest.mjs`: forces a gale and photographs a tree going over (`SOLO=1` hides the other trees), then forces a flood up and down and photographs the drift and a logjam
- `reloadtest.mjs`: thins the animals, flags the train, saves and reloads the page, and checks that what comes back is what was left and not a fresh world
- `traintest.mjs`: the trains, stepped by the clock: two days against the timetable, the flag, climbing on, asleep at the stop, a slide on the line, standing on the track, the save (`OUT=` photographs one by day and by night)
- `hunttest.mjs`: the bobcats, foxes and owls: eight years against the rabbits, a crash, a cached deer, prints, how each goes when it sees you, the voices, the save (`OUT=` takes their portraits instead)
- `wildtest.mjs`: the animals and each other, each meeting set up by hand and stepped by the clock: the roost, a fox and a pack, a cat after a rabbit, a bear on the pack's kill, a fawn lying still, a doe and a fox, the rut, the beaver's warning, the den; then all of them at once in every season (`ONLY=roost,rob,..`)
- `warmtest.mjs`: that no shader is compiled as you walk: the houses most grown over, by water, the top, each season, and any program there was not at the title
- `bestiary.mjs`: every animal in every pose on contact sheets, in a bare studio with no world to load, in a few seconds (`ONLY=graze,feeding,deer,bear,turkey,dogs,small`, `OUT=`; the poses are in `bestiary.sheets.js`)
- `beavertest.mjs`: the beavers, stepped by the clock: a dam and its pond going up, the wood running out, a grey dam in high water, six years, the save (`OUT=` photographs the dams instead)
- `angletest.mjs`: the pole and line: the cast, the bite, struck too soon and too late, the line parted and the hook thrown, fish landed and counted out of the creek, dead water, a hole in the ice
- `trouttest.mjs`: the trout you can see and the run: gathering on the beds and going again with none made or lost, drawn through the water, darting and coming back, a bear and a raccoon fishing a bed
- `creektest.mjs`: the trout, stepped by the clock: a year left alone, a hot dry summer, one hollow burned and rained on, filling again below a fall and not above it, fishing, the save
- `snowtest.mjs`: a border storm, a cold storm, the wind after it, a thaw and a rain on the pack, stepped by the clock: where the snow lies after each, what the creeks do, where the deer stand (`OUT=` photographs it instead)
- `runofftest.mjs`: one hollow burned over and its neighbour not, the same shower on both: rise, speed, ash, and whether the drawn water still agrees with the water you wade in (`OUT=` photographs the two instead)
- `blowtest.mjs`: a stand laid over by a storm: how many went down, the same fire run into it bare, green and cured, the rabbits it holds, and the save
- `landview.mjs`: photographs landforms at eye height (KIND=cliff: the tallest faces, square on from across the hollow; gorge: from the gorge floor looking upstream; shoal: from the bank) and reports how steep the drawn ground stands
- `fallaudit.mjs`: every waterfall as drawn against the water and ground around it, at normal flow, in flood and in drought (veil top against the creek at the lip, foam against the pool, the veil's foot, the wet width beside the veil, the ledge's height in the ground, the pool's depth, veil inside the drawn ground), and photographs from downstream, the side and above the lip
- `treeaudit.mjs`: every canopy tree around several kinds of place, for each detail level: trunk feet standing off the ground, trunks in water or on a road or the railroad, and each species' near, mid and far models compared in height and crown
- `smokeprof.mjs`: the GPU cost of the volumetric smoke for three views (a column, inside the plume, far off) and several quality settings, by synchronised repeats and an on/off A/B of whole frames
- `wetbuildings.mjs`: every building footprint (rooms and solid structures) checked against the game's and the drawn water, at normal flow and in a moderate flood
- `buildings.mjs`: one photograph of every kind of building in a world, trees left out, so an upside-down roof or a wall in the air shows at a glance
- `floatview.mjs`: stands at eye height on the lowest ground behind the big river's banks, where water is most likely to float, and photographs it at normal flow and in flood
- `timelapse.mjs`: one fixed view through the year (seasons, a flood, a drought, snow by day and moonlight), as one contact sheet
- `trackview.mjs`: prints in the snow
- smoke tests, screenshots and walk tests
- `prof.mjs`: per-subsystem frame timing and stutter detection
- `gpusplit.mjs`: GPU cost per layer
- `slopes.mjs`: terrain slope statistics

`?seed=1234&season=winter` in the URL pins a world and a season.
