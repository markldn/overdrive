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

Pending - appended when the reviewer reports.

## Quarter 48-61 (collapse, finish)

Pending - appended when the reviewer reports.