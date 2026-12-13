# Full-film review vs the reference clip

Method: for all 62 verified shots (`analysis/shots.json`), our render at the shot's mid
time (`qa/ours_v30/t*.png`, headless GPU capture of the v30 build) is compared frame-
for-frame against the reference frame at the same time (`qa/ref_v30/t*.png`). Four
reviewers each took a quarter of the shot list. This doc lists what is missing or wrong
in ours, most important first. Quarters 0-15 and 32-47 are complete; 16-31 and 48-61
are appended below as they land.

Capture caveat: seek-and-pause captures show zero per-object velocity blur by design
(the velocity buffer needs two live frames). Some "no motion blur" notes below may be
capture artefacts; confirm with a `window.__cap` stepped capture before rebuilding blur.

## Cross-cutting gaps (all quarters so far)

1. **Scale of traffic.** Reference highways carry dozens of cars, police units and a
   convoy; ours show 2-6 boxy cars or a near-empty deck (shots 4, 7, 8, 9, 13).
2. **Landmarks and skyline.** Statue of Liberty, Empire-State-like spires, flatiron and
   a dense Manhattan silhouette are the reference's identity; ours substitute open
   water, flat horizon or bare trusses (shots 0, 7, 8, 9, 13, 14, 15).
3. **FX layer.** Smoke columns, sparks, embers, green start-grid sparkles, dust bursts
   and impact debris are absent or tiny in ours; reference frames are full of them
   (0, 4, 7, 10, 13, 14, 15, 35, 37, 44).
4. **Light, grade and lens.** Reference runs warm dawn / sunset teal-orange and night
   teal with horizontal blue anamorphic streaks; ours is flat pale daylight with round
   white bloom blobs, no haze, no streaks (0, 1, 2, 3, 5, 6, 11, 12).
5. **Characters.** The cyborg/villain is a smooth goggled mannequin with ball shoulders
   and a yellow chest box; reference is a muscular bald cyborg with armour plates,
   chains, gauntlet fist and roaring face (4, 11, 12, 36, 43).
6. **Camera posture.** Ours sits high or inside cabs where the reference runs low,
   close and external, with Dutch angles and heavy motion blur on action beats
   (8, 9, 15, 32, 34, 41, 46).
7. **Set pieces dropped whole:** S-curve viaduct aerial with eruption plume (35),
   giant black explosion cloud over rooftops (44), Kong-on-train profile (33),
   wrecked neon-trim car on rubble with US flag (38), BIGFOOT-livery truck on a rebar
   pile (39), overhead gantries and hanging signals (8, 32), autumn tree bands (32, 46).

## Quarter 0-15 (opening, grid, bridge)

- **0 (3.3 s)** dawn harbour wide: missing warm sunburst + flare streak behind the
  skyline, smoke/mist columns, central burnt truss scaffold, iconic spires, water
  reflections, haze, teal-orange grade. Ours: grey noon sky, flat boxes, bloom blob.
- **1 (7.3 s)** night windshield close-up with raised fist, convoy car, red creature
  eyes, anamorphic streak: ours is a daylight sideways cabin shot. Blocking.
- **2-6 (8.2-11.0 s)** signal-head macros: missing city/crowd reflections in the dark
  lenses, horizontal flare streaks, visor hoods, ambient red/amber wash, radial
  spikes, faceted LED micro-texture, bloom haze. Notable.
- **4 (9.8 s)** cyborg on float roaring with raised arm: missing car convoy, smoke,
  lamp-sphere rig, perforated platform, flare, night grade, armour detail. Blocking.
- **7 (19.8 s)** high aerial of packed highway: dozens of cars vs our ~4; missing
  Liberty, skyline, green sparkles, lamp rows, gantry, smoke. Camera too high/axial.
- **8 (28.9 s)** ground tracking: missing bike rider with glowing wheels, red car,
  overhead bus, skyline + Liberty, lamps, blur; ours is cab-interior under trusses.
- **9 (30.4 s)** low roof shot: missing taillight-row foreground, "101" police cars,
  red trails, skyline, sun flare, smoke, blur.
- **10 (33.7 s)** crash chaos: ours calm and static; missing radial blur, dust clouds,
  tumbling fragments.
- **11-12 (36.5/36.9 s)** creature close-ups: missing foreground gauntlet fist, bare
  chest + chains, grimace/roar tilt, blue rim light, lamp rig, streaks, machinery.
- **13 (37.8 s)** monster truck front charge: missing saw blades + sparks/smoke,
  headlight glare, police cars, skyline, lamps; ours shows the flatbed from side/rear.
- **14 (40.3 s)** impact close-up: ours clean wide; missing blur, embers, dust, chaos.
- **15 (50.3 s)** rider lean + drift: missing rider/bike, yellow-black barricade row,
  blur, skyline.

Top-5 (0-15): traffic scale; landmarks/skyline; FX layer; light/grade/lens FX;
creature detail and camera posture.

## Quarter 32-47 (elevated track, Kong act)

- **32 (151.6 s)** road-level highway chase inverted to a high-angle wet-street view;
  missing overhead gantry + signals, curved viaduct right, hazy sky + skyline, autumn
  trees, lead car, blur. Blocking.
- **33 (157.1 s)** Kong profile over a train: train entirely missing, wrong pose, no
  smoke plume, no spired skyline, snow dots instead of dust. Blocking.
- **34 (162.6 s)** muscle car low rear with Kong looming: Kong not looming, no truss
  bridge right, wrong foreground car, extra truck/red car. Blocking.
- **35 (165.1 s)** S-curve arch viaduct aerial: curve, eruption plume, SILVERCUP sign,
  brick rooftops, train all absent; ours top-down straight track on grey void.
  Blocking.
- **36 (166.9 s)** villain close-up: missing disc-dish back rig, teal/gold armour,
  orange indicators, grimace; ours goggled mannequin + white frame. Blocking.
- **37 (169.0 s)** truck seen from FRONT rolling on ribbed deck with spark burst:
  ours rear-left; missing grille/headlights/plate, sparks, crushed vehicle, DELTA CITY
  sign. Blocking.
- **38 (171.6 s)** wrecked black car with red neon trim tilted on rubble: ours intact
  sedan on planks; missing damage, neon trim, fins, rubble, charred beams, smoke, US
  flag, destroyed skyline. Blocking.
- **39 (173.1 s)** BIGFOOT/Firestone truck on crushed rebar with two occupants:
  ours flatbed reuse; missing livery, rebar pile, occupants, truss, wheel smoke.
  Blocking.
- **40 (174.0 s)** tight rider + headlight flare close-up: ours medium rear, red suit
  instead of black, no flare/streak/blur. Notable.
- **41 (175.6 s)** Dutch-angled deck: missing tilted truck + rider mid-distance,
  barrier spray, tilt, blur, cranes/banner, ribbed deck. Notable.
- **42 (182.2 s)** Kong extreme close-up mouth open arm raised: ours frontal medium;
  missing framing, arm, teeth, rust girders, blown sky. Notable.
- **43 (189.1 s)** villain close-up with hex chest glow and blue machinery: repeats
  the wrong mannequin design. Blocking.
- **44 (193.0 s)** the shot's event - giant black explosion cloud over rooftops - is
  entirely missing; Kong idle in a clean street. Blocking.
- **45 (196.5 s)** cockpit HUD interior: missing HUD bars/digits/glyphs, gloved hand,
  cabin framing, blond hair, warm key. Notable.
- **46 (198.8 s)** windshield view of Kong legs striding: missing cockpit vignette +
  HUD, centred striding legs, autumn band, rails, blur. Blocking.
- **47 (203.3 s)** Kong facing camera behind roadway with drifting car: Kong turned
  away, no drift dust, no traffic light/barriers, no warm flare. Blocking.

Top-5 (32-47): viaduct aerial set-piece (35); highway chase inversion (32); explosion
cloud (44); villain design repeated wrong (36, 43); wrecked neon car (38).

## Quarter 16-31 (bridge interior, avenue)

- **16 (59.1 s)** over-shoulder racer CU: wrong helmet (full-face sphere vs retro
  open-face with clear bubble visor), missing wrecked cockpit car with driver behind,
  white blade prop, warm rim light, DOF/blur; camera too far. Blocking.
- **17 (60.1 s)** driver CU: missing roll-hoop pipe, talking mouth, soot grime, warm
  backlight, headrest silhouette; flat strand hair vs tufts; frontal vs 3/4. Notable.
- **18 (63.8 s)** bike wheel roll-by: missing green glowing wheel/fork strips, right
  smoke plume, ground-hugging camera, blur; wet mirror road vs dry matte. Notable.
- **19 (68.1 s)** HUD targeting view: stripped to a bare ring; missing AKIRA label +
  bike icon, target-lock box/data readout, cyan wheel wireframe, reticle fringes,
  dark vignette + speed streak. Ours far too bright. Notable.
- **20 (71.4 s)** low front-side bike tracking: missing police car facing us, blue
  anamorphic flare, green wheel glow + headlight glare, dynamic angle, blur, warm
  girder sun patches. Notable.
- **21 (74.9 s)** cyborg CU: missing lamp row behind head, perforated grille panel,
  grimace; teal monocle rendered orange; cool palette vs our warm dim. Notable.
- **22 (78.5 s)** cabin CU: missing three-dot light cluster on left glass, warm
  interior light, alarm expression, headrest. Notable.
- **23 (91.9 s)** night under overpass: overhead deck/pillars/ceiling lights, black
  lead car and street traffic all absent; scene reads empty. Blocking.
- **24 (103.3 s)** chase: missing "101" police cars, spark burst + smoke, blur, city
  backdrop. Notable.
- **25 (104.6 s)** impact CU: missing spark shower, dust, tight framing. Notable.
- **26 (107.2 s)** cab POV: missing sunlit hands on wheel, dark cab mood, red digital
  readout. Cosmetic.
- **27 (107.2 s side drift)** battered silver muscle car: missing battle damage,
  drift angle + wheel smoke, under-car sparks, graffiti backdrop, overcast light.
  Notable.
- **28 (114.3 s)** blurred pass-by: ours sharp, wrong colour/framing; no blur.
  Cosmetic.
- **29 (126.3 s)** sliding rider: missing dust cloud, overturned burnt wreck, slide
  pose, debris field. Notable.
- **30 (139.6 s)** night canyon at road level: ours aerial with spurious orange
  bokeh spheres; missing explosion cloud, red neon sign board, hydrant, black sedan.
  Notable.
- **31 (148.7 s)** windshield interior: missing red ember particles, mech passenger
  with glowing eyes, "220" readout, windshield reflection layer, hands on wheel.
  Notable.

Top-5 (16-31): helmet/subject redesign + wreck backdrop (16); empty night environment
(23); stripped HUD (19); aerial-instead-of-street + spurious spheres (30); green wheel
glow + smoke plume absent (18). Systemic: motion blur/speed streaks absent nearly
everywhere (18, 20, 24, 25, 28), spark/debris FX under-used (24, 25, 27), and our road
is consistently wet-mirror where the reference roads are mostly dry matte.

## Quarter 48-61 (collapse, finish)

- **48 (207.8 s)** interior CU: missing cyan hair tips, face markings, denim jacket,
  arm tattoos, tan leather seat, roll-bar hoop, skyline/haze through dusty glass,
  warm key. Notable.
- **49 (210.4 s)** lone motorcycle on elevated rail deck swapped to a street
  intersection with sedan+scooter+van; missing gantries, railing, headlight flare,
  blur, skyline. Blocking.
- **50 (212.5 s)** finish line: no crossing car, no FINISH LINE board/checkered flag,
  no lumber/barrels/cones/masts, golden canopy reads sparse; cool palette. Blocking.
- **51 (214.2 s)** over-shoulder forward view collapsed to frontal face CU; no track/
  gantry/skyline ahead, no DOF. Notable.
- **52 (216.1 s)** rear chase: wrong bike/taillight, no blur, dust plume, lumber,
  golden foliage or warm grade. Notable.
- **53 (218.3 s)** wreck corridor: missing standing figure, angled wrecked sedan,
  signal mast, brick canyon, flying planks, grey mist grade. Notable.
- **54 (219.7 s)** hero celebration is a T-pose bind pose; missing V arms, denim
  vest/jeans, wrecked smoking car with open gullwing, autumn band, skyline. Blocking.
- **55 (220.8 s)** rider face CU: missing windscreen + city reflection, strained
  face, visor goggle, signal discs, brick bg, dusk warmth. Notable.
- **56 (224.8 s)** rolling overhead reach: straight top-down instead of tilted/rolling;
  no reaching hand, facade, blur or warm grade. Notable.
- **57 (230.6 s)** gorilla: closed grin vs wide roar, no steam, no backlight sky, no
  low angle, no brow/fur detail. Notable.
- **58 (235.0 s)** aftermath collapsed to a far-wide deck with a speck; wrecked sedan,
  fallen red bike, crouching rider, steam, brick all absent. Blocking.
- **59 (239.6 s)** overhead two-shot: no lean-over interaction, cool palette, no pipe,
  too wide. Notable.
- **60 (243.5 s)** helmet lift: one-hand vs both gloved hands, red helmet vs clear
  visor, no sun flare, no brick/signage bg. Notable.
- **61 (245.5 s)** final OTS two-shot collapsed to a single low-angle face; rider head,
  helmet prop, markings, vest gone. Blocking.

Top-5 (48-61): chase environment/vehicle swap (49); aftermath speck (58); T-pose
celebration (54); finish line without car or signage (50); final two-shot collapse
(61). Cross-cutting: driver hair strawberry-blonde everywhere instead of platinum with
cyan tips (48/51/54/59/61); warm gold grade reads pink-grey (50/52/58/60); chase shots
lack motion blur and speed FX (49/52/56).

## Consolidated ranked fix list

1. Motion blur + speed streaks on all chase/action beats (verify the capture path with
   a stepped `__cap` first - paused captures show zero velocity by design).
2. Elevated-track act set pieces: viaduct aerial + plume (35), explosion cloud (44),
   Kong-on-train (33), finish signage + crossing car (50), aftermath subjects (58),
   final OTS two-shot (61), V-arm celebration pose (54).
3. Traffic density and police units in wides (4, 7, 8, 9, 13, 23, 24).
4. Landmark skyline silhouettes: Liberty, spires, flatiron (0, 7, 8, 9, 13, 14, 15).
5. Grade/lens pass: warm dawn and night teal, anamorphic streaks, dry matte road,
   remove spurious orange bokeh spheres (30), pink-grey -> gold (50/52/58/60).
6. Character pass: cyborg/villain armour + gauntlet fist; driver platinum hair with
   cyan tips, denim vest, tattoos; retro open-face bubble helmet; clear visor helmet.
7. HUD richness: AKIRA label, target-lock box, wheel wireframe, reticle fringes,
   dark vignette (19, 45, 31).
8. Prop layer: gantries + hanging signals, lumber/cones/masts, hydrant, US flag,
   SILVERCUP/DELTA CITY signs, autumn tree bands.
9. Impact FX: spark showers, dust plumes, embers, debris fields (10, 24, 25, 27, 29).
10. Camera posture per shot: low/close/external/Dutch where the reference runs them
    (8, 9, 15, 16, 32, 34, 41, 46, 51, 56).