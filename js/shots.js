// Explicit shot list, 1:1 with the reference cuts (analysis/shots.json, verified by verify_cuts.py + eye).
// Each shot = camera keys; inside a shot the camera interpolates key->key (smoothstep), which reproduces the
// reference's long virtual-camera "oners" (#7, #15, #23, #28-30, #42, #56).
// Key forms:
//   R(t, subj, o, l, fov, x)  camera at subject + fwd*o0 + right*o1 + up*o2, looks at subject + fwd*l0 + right*l1 + up*l2
//                             x.lt = other subject to look at (l then offsets that subject), x.hud = 1 for the scope lens
//   A(t, [s,x,h], [s,x,h], fov) camera and look in absolute track coords (s along course, x lateral, h height)
//   I(t, anchor, lamp, dist, fov) insert on a prop (start signal lamps)
// Subjects: hero bike truck muscle racer van r1..r12 grid creature dino heroFoot rider
// Driver seats (vehicle local): hero driver face ~ (f -0.3, r -0.36, up 0.98); brute face ~ (f -0.6, r -0.45, up 3.1)
const R = (t, subj, o, l, fov = 45, x = {}) => ({ t, subj, mode: 'rel', o, l, fov, ...x });
const A = (t, o, l, fov = 45, x = {}) => ({ t, mode: 'abs', o, l, fov, ...x });
const I = (t, anchor, lamp, dist, fov = 40) => ({ t, mode: 'ins', anchor, lamp, dist, fov });
const HF = [0.3, -0.33, 1.02], HFL = [-0.3, -0.36, 0.98];       // hero face, camera inside the cabin (shell is back-face culled)
const BF = [0.45, -0.5, 2.98], BFL = [-0.6, -0.45, 2.92];         // brute face (open-top truck)

export const SHOTS = [
  { id: 0, t0: 0, t1: 6.57, beat: 'dawn skyline over water, push in and tilt down to the start grid', keys: [A(0, [-420, -230, 28], [1800, -60, 110], 19), A(3.6, [-145, -117, 41], [1640, -32, 90], 22), A(6.5, [70, -4, 26], [240, 0, 0], 42)] },
  { id: 1, t0: 6.57, t1: 8.01, beat: 'hero in cockpit, side window, blue rim light', keys: [R(6.57, 'heroFace', [0.42, 0.38, 0.06], [0, 0, 0], 40), R(8.0, 'heroFace', [0.4, 0.34, 0.06], [0, 0, 0], 40)] },
  { id: 2, t0: 8.01, t1: 8.34, beat: 'signal close: red', keys: [I(8.01, 'signal', 0.85, 2.45, 50)] },
  { id: 3, t0: 8.34, t1: 9.14, beat: 'signal close: amber', keys: [I(8.34, 'signal', 1.0, 2.4, 50), I(9.14, 'signal', 1.0, 2.2, 50)] },
  { id: 4, t0: 9.14, t1: 10.38, beat: 'brute in truck raises fist, grid behind', keys: [R(9.14, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 38), R(10.38, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 38)] },
  { id: 5, t0: 10.38, t1: 10.71, beat: 'signal: green coming on', keys: [I(10.38, 'signal', 1.75, 2.32, 50)] },
  { id: 6, t0: 10.71, t1: 11.31, beat: 'signal: full green, push in', keys: [I(10.71, 'signal', 2.0, 1.06, 52), I(11.31, 'signal', 2.0, 0.71, 52)] },
  { id: 7, t0: 11.31, t1: 28.23, beat: 'ONER: skyline aerial -> over grid (green burst at launch) -> down into the pack beside bike', keys: [
    A(11.31, [-160, 70, 55], [1400, -260, 80], 40), A(14.3, [20, 45, 62], [330, 0, 0], 42), A(17.0, [150, 0, 50], [340, 0, 0], 48),
    R(19.8, 'hero', [-51, 5, 23], [32, -4, 1], 40), R(22.6, 'bike', [-3, 3.6, 0.9], [5, -1, 0.8], 52), R(25.4, 'bike', [-7, 1.2, 1.2], [10, 0, 0.9], 50), R(28.2, 'hero', [-6, 2.2, 1.0], [12, 0, 1.0], 50)] },
  { id: 8, t0: 28.23, t1: 29.6, beat: 'over hero shoulder in car, bike and red car ahead right', keys: [R(28.23, 'heroFace', [-0.05, 0.6, 0.06], [2.0, -0.6, -0.15], 62), R(29.6, 'heroFace', [-0.05, 0.58, 0.06], [2.0, -0.5, -0.15], 62)] },
  { id: 9, t0: 29.6, t1: 31.27, beat: 'hero driving -> POV over dash at pack', keys: [R(29.6, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 50), R(30.4, 'heroFace', [0.08, 0, 0.02], [30, 0, -0.4], 62), R(31.27, 'heroFace', [0.08, 0, 0.02], [30, 1, -0.4], 62)] },
  { id: 10, t0: 31.27, t1: 36.1, beat: 'bike between racers (front low) -> dust -> truck grille', keys: [R(31.27, 'bike', [6, -1, 0.6], [0, 0, 0.8], 40), R(33.7, 'bike', [3, 2, 0.8], [0, 0, 0.8], 50), R(36.1, 'truck', [9, 1, 2.2], [0, 0, 2.2], 42)] },
  { id: 11, t0: 36.1, t1: 36.87, beat: 'brute close, low angle', keys: [R(36.1, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 48)] },
  { id: 12, t0: 36.87, t1: 37.0, beat: 'brute close, blue flare', keys: [R(36.87, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 46)] },
  { id: 13, t0: 37.0, t1: 38.57, beat: 'truck lands on racer car (crush 37.8)', keys: [R(37.0, 'truck', [11, -6, 1.4], [0, 0, 1.6], 34), R(38.57, 'truck', [6, -3.5, 1.0], [0, 0, 1.6], 38)] },
  { id: 14, t0: 38.57, t1: 41.94, beat: 'wreck pile behind truck (crush 40.3), pull back', keys: [R(38.57, 'truck', [-12, -4, 1.2], [10, 0, 1.0], 40), R(41.94, 'truck', [-26, -2, 1.8], [10, 0, 1.5], 44)] },
  { id: 15, t0: 41.94, t1: 58.56, beat: 'ONER bridge: deck centre -> truck smash -> side over water -> truss tunnel -> explosion -> rider front', keys: [
    R(41.94, 'hero', [-40, 0, 2.2], [60, 0, 2.5], 44), R(44.8, 'truck', [-8, -3, 2.0], [6, 0, 1.5], 48), R(47.5, 'truck', [0, -14, 1.6], [0, 0, 1.6], 36),
    R(50.3, 'hero', [2, -5, 1.2], [0, 0, 1.0], 44), R(53.0, 'hero', [-8, 0, 2.0], [20, 0, 1.0], 50), R(55.7, 'bike', [-6, 1, 1.5], [10, 0, 1.0], 52), R(58.5, 'bike', [2.6, 0, 1.3], [0, 0, 1.2], 44)] },
  { id: 16, t0: 58.56, t1: 59.69, beat: 'rider helmet close, side', keys: [R(58.56, 'riderFace', [0.32, -0.68, 0.015], [0, 0.0, -0.035], 38)] },
  { id: 17, t0: 59.69, t1: 60.56, beat: 'hero face close', keys: [R(59.69, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 34)] },
  { id: 18, t0: 60.56, t1: 67.13, beat: 'hero side -> bike rear wheel tracking -> brute reaching', keys: [R(60.56, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 46), R(63.8, 'bike', [-1.9, .74, .29], [-.91, 0, .35], 54), R(67.1, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 40)] },
  { id: 19, t0: 67.13, t1: 69.04, beat: 'brute scope HUD locking onto bike', keys: [R(67.13, 'bike', [-5.6, 1.2, 1.58], [0, .35, .97], 22, { hud: 1 }), R(69.0, 'bike', [-4.6, .85, 1.44], [0, .18, .99], 21, { hud: 1 })] },
  { id: 20, t0: 69.04, t1: 73.74, beat: 'low past bike wheel at hero -> behind both -> rider front', keys: [R(69.04, 'bike', [-1.5, 1.4, 0.5], [-8, 0, 0.6], 55), R(71.4, 'bike', [-4.6, -1.35, 1.17], [0, -.62, .83], 39), R(73.7, 'bike', [1.9, 0, 1.25], [0, 0, 1.2], 42)] },
  { id: 21, t0: 73.74, t1: 76.04, beat: 'brute close', keys: [R(73.74, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 40), R(76.0, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 40)] },
  { id: 22, t0: 76.04, t1: 80.91, beat: 'hero face close, dark', keys: [R(76.04, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 30), R(80.9, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 30)] },
  { id: 23, t0: 80.91, t1: 102.8, beat: 'ONER freeway: low behind cars -> skyline + signs -> explosion overhead -> under elevated -> bike slide', keys: [
    R(80.91, 'hero', [-5, -2, 0.8], [15, 2, 1.0], 52), R(84.1, 'hero', [-16, -3, 9], [55, 4, 6], 56), R(87.2, 'hero', [-10, 8, 10], [15, 0, 0], 52),
    R(90.3, 'hero', [3, 6, 1.0], [-5, 0, 1.0], 48), R(93.4, 'bike', [-12, 0, 1.5], [5, 0, 1.0], 48), R(96.5, 'bike', [-6, -1, 0.8], [8, 0, 0.8], 50),
    R(99.6, 'bike', [1.6, 2.2, 0.6], [0, 0, 0.5], 46), R(102.7, 'hero', [8, -3, 1.2], [0, 0, 1.0], 44)] },
  { id: 24, t0: 102.8, t1: 103.74, beat: 'under trailer, rival scraped, sparks', keys: [R(102.8, 'hero', [-6, -6, 1.0], [3, 0, 1.0], 42)] },
  { id: 25, t0: 103.74, t1: 105.41, beat: 'hero emerges under trailer toward camera', keys: [R(103.74, 'hero', [10, 0, 0.6], [0, 0, 0.8], 40), R(105.4, 'hero', [4, 0, 0.6], [0, 0, 0.8], 44)] },
  { id: 26, t0: 105.41, t1: 106.41, beat: 'cockpit POV: hands, dash', keys: [R(105.41, 'heroFace', [0.06, 0.05, 0.0], [1.2, 0.05, -0.55], 66)] },
  { id: 27, t0: 106.41, t1: 107.97, beat: 'slide beneath the pipe carrier, pull back into the spray', keys: [
    R(106.41,'hero',[-1.3,-1.56,.23],[1.24,0,.53],53),
    R(106.92,'hero',[-2.8,-3.55,.18],[.5,0,.48],39),
    R(107.24,'hero',[-3.4,-5.25,.62],[.06,0,.84],34),
    R(107.97,'hero',[-1.6,-7.1,1.1],[0,0,.8],31)] },
  { id: 28, t0: 107.97, t1: 120.65, beat: 'ONER avenue: low front -> side panel -> behind -> street wide -> dino ahead', keys: [
    R(107.97, 'hero', [3, -3, 0.5], [0, 0, 0.6], 44), R(110.6, 'hero', [-0.5, -1.4, 0.7], [-2, 0, 0.7], 50), R(113.1, 'hero', [-3, -2, 1.0], [8, 0, 1.0], 52),
    R(114.35, 'hero', [-4.8, -2.6, .79], [0, 0, .65], 40), R(115.6, 'hero', [10, -6, 2.0], [0, 0, 1.0], 46), R(118.1, 'hero', [-10, 0, 2.0], [20, 0, 3.0], 48), R(120.6, 'hero', [-14, 2, 1.5], [20, 0, 6], 46)] },
  { id: 29, t0: 120.65, t1: 132.03, beat: 'avenue: low front pack -> behind bike -> bike by stomp -> hero drift -> cockpit', keys: [
    R(120.65, 'hero', [6, -2, 0.5], [0, 0, 0.8], 44), R(123.5, 'bike', [-5, 1, 1.0], [8, 0, 1.0], 48), R(126.3, 'bike', [6, 3, 1.0], [0, 0, 1.0], 44),
    R(129.1, 'hero', [2, -5, 1.2], [0, 0, 0.8], 42), R(132.0, 'heroFace', [0.08, 0, 0.02], [10, 0.3, -0.3], 62)] },
  { id: 30, t0: 132.03, t1: 147.18, beat: 'ONER lantern street: chevron fog -> low side -> rider -> wide, beast lands -> over cars -> headlights', keys: [
    R(132.03, 'hero', [-6, -6, 1.0], [10, -8, 1.0], 50), R(134.6, 'bike', [1, 3, 0.6], [0, 0, 0.8], 46), R(137.1, 'bike', [3, 0, 1.3], [0, 0, 1.2], 44),
    R(139.6, 'hero', [-25, 0, 6], [30, 0, 8], 46), R(142.1, 'hero', [-8, 2, 2], [10, 0, 2], 50), R(144.6, 'hero', [15, 3, 2], [0, 0, 6], 46), R(147.1, 'hero', [12, 0, 1.0], [0, 0, 2], 44)] },
  { id: 31, t0: 147.18, t1: 150.15, beat: 'hero face through windshield, lanterns reflected', keys: [R(147.18, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 44), R(150.1, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 36)] },
  { id: 32, t0: 150.15, t1: 153.02, beat: 'beast leaping between towers -> ramp onto elevated track', keys: [R(150.15, 'hero', [-5, -3, 1.0], [0, 0, 22], 50, { lt: 'creature' }), R(151.6, 'hero', [-30, 10, 15], [20, 0, 5], 48), R(153.0, 'hero', [0, 0, 1.0], [0, 0, 15], 44, { lt: 'creature' })] },
  { id: 33, t0: 153.02, t1: 161.19, beat: 'beast on rooftop, explosion, low angle from track', keys: [R(153.02, 'hero', [-6, -3, 0.8], [0, 0, 15], 50, { lt: 'creature' }), R(157, 'creatureHead', [15, -3, -4], [0, 0, -1], 46), R(161.1, 'hero', [-3, -2, 0.8], [0, 0, 18], 46, { lt: 'creature' })] },
  { id: 34, t0: 161.19, t1: 164.0, beat: 'beast lands, hero car toward camera', keys: [R(161.19, 'hero', [12, 2, 1.0], [0, 0, 6], 42, { lt: 'creature' }), R(162.6, 'hero', [9, 1, 0.8], [0, 0, 0.9], 40), R(164.0, 'hero', [5, -1.5, 0.8], [0, 0, 0.9], 42)] },
  { id: 35, t0: 164.0, t1: 166.23, beat: 'wide aerial: elevated track through rooftops, beast dust', keys: [R(164.0, 'hero', [-60, 30, 115], [40, 0, 0], 44), R(166.2, 'hero', [-50, 25, 106], [50, 0, 0], 44)] },
  { id: 36, t0: 166.23, t1: 167.67, beat: 'brute in truck close', keys: [R(166.23, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 40)] },
  { id: 37, t0: 167.67, t1: 170.37, beat: 'truck from behind low -> front grille', keys: [R(167.67, 'truck', [-9, 1.5, 2.2], [5, 0, 2.5], 50), R(169, 'truck', [7.6, -4.7, 1.12], [0,0,2.1], 35), R(170.3, 'truck', [6, 1, 1.5], [0, 0, 2], 44)] },
  { id: 38, t0: 170.37, t1: 172.81, beat: 'black muscle car side, beast arm sweeps', keys: [R(170.37, 'muscle', [0, -6, 1.0], [0, 0, 0.8], 34), R(172.8, 'muscle', [-1, -5, 1.2], [0, 0, 1.0], 38)] },
  { id: 39, t0: 172.81, t1: 173.34, beat: 'truck jumping debris', keys: [R(172.81, 'truck', [8, -3, 1.0], [0, 0, 2], 40)] },
  { id: 40, t0: 173.34, t1: 174.67, beat: 'rider close front, leaning', keys: [R(173.34, 'riderFace', [0.87, 0.43, -0.12], [0, 0.12, -0.08], 44)] },
  { id: 41, t0: 174.67, t1: 176.48, beat: 'low behind bike, rails streaking', keys: [R(174.67, 'bike', [-1, 1, 0.4], [10, 0, 0.5], 70), R(176.4, 'bike', [-1.5, 1.6, 0.6], [10, -2, 0.6], 64)] },
  { id: 42, t0: 176.48, t1: 188.02, beat: 'ONER: wide track with beast -> bike rim + beast -> beast close -> swing -> low bike', keys: [
    R(176.48, 'bike', [-25, -8, 4], [10, 0, 6], 46), R(179.4, 'bike', [-1.5, 1.5, 0.6], [0, 0, 10], 60, { lt: 'creature' }), R(182.2, 'hero', [-5, 4, 5], [0, 0, 18], 44, { lt: 'creature' }),
    R(185.1, 'bike', [3, -4, 2], [0, 0, 15], 50, { lt: 'creature' }), R(187.9, 'bike', [-4, 2, 0.8], [6, 0, 0.8], 54)] },
  { id: 43, t0: 188.02, t1: 190.16, beat: 'brute close, push in', keys: [R(188.02, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 42), R(190.1, 'bruteFace', [0.91, -0.4, -0.18], [0, 0, -0.085], 42)] },
  { id: 44, t0: 190.16, t1: 195.83, beat: 'hero side blur -> beast fist -> finish gate in autumn park ahead', keys: [R(190.16, 'hero', [0, -2, 1.1], [0, 0, 1.0], 50), R(193.0, 'hero', [-4, 3, 2], [0, 0, 18], 50, { lt: 'creature' }), R(195.7, 'hero', [2, 0, 1.5], [200, 0, 5], 30)] },
  { id: 45, t0: 195.83, t1: 197.23, beat: 'hero face close', keys: [R(195.83, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 34)] },
  { id: 46, t0: 197.23, t1: 200.33, beat: 'POV down the track to the gate, beast arm crosses -> hero face', keys: [R(197.23, 'hero', [1, 0, 1.3], [150, 0, 4], 40), R(199.3, 'hero', [1, 0, 1.3], [150, 0, 4], 40), R(200.3, 'heroFace', [0.53, 0.145, -0.015], [0, 0, -0.012], 34)] },
  { id: 47, t0: 200.33, t1: 206.24, beat: 'behind hero low on track -> beast smashes car ahead (203.3) -> wreck', keys: [R(200.33, 'hero', [-8, -2, 0.8], [10, 0, 1.0], 48), R(203.3, 'hero', [-15, 4, 3], [0, 0, 8], 48, { lt: 'creature' }), R(206.2, 'r10', [6, -5, 1.2], [0, 0, 0.6], 40)] },
  { id: 48, t0: 206.24, t1: 209.38, beat: 'passenger-side reaction and turn to road', keys: [
    R(206.24,'heroFace',[.19,.79,.002],[.21,0,-.045],38),
    R(209.38,'heroFace',[.14,.685,-.012],[.17,0,-.047],35)] },
  { id: 49, t0: 209.38, t1: 211.44, beat: 'bike ahead on rails -> rider close', keys: [R(209.38, 'bike', [-12, 0, 1.2], [0, 0, 1.0], 40), R(211.4, 'bike', [1, 0.8, 1.2], [0, 0, 1.1], 46)] },
  { id: 50, t0: 211.44, t1: 213.61, beat: 'track POV -> finish gate with wrecks', keys: [R(211.44, 'hero', [1, 0, 1.3], [100, 0, 3], 50), A(212.5, [4395, 6, 3], [4425, 0, 5], 46), A(213.6, [4398, 6, 3], [4425, 0, 5], 46)] },
  { id: 51, t0: 213.61, t1: 214.85, beat: 'passenger-side reaction and turn to road', keys: [
    R(213.61,'heroFace',[.19,.79,.002],[.21,0,-.045],38),
    R(214.85,'heroFace',[.14,.685,-.012],[.17,0,-.047],35)] },
  { id: 52, t0: 214.85, t1: 217.38, beat: 'rider close -> behind bike -> low side, track collapsing ahead', keys: [R(214.85, 'bike', [1.5, 0.6, 1.2], [0, 0, 1.1], 44), R(216.1, 'bike', [-3.6, .95, 1.03], [0, .58, .92], 42), R(217.3, 'bike', [-1, 1.5, 0.6], [10, 0, 0.6], 56)] },
  { id: 53, t0: 217.38, t1: 219.22, beat: 'wide of the collapsed track and hero wreck', keys: [A(217.38, [4262, 10, 7], [4290, 0, 0], 46), A(219.2, [4263, 10, 7], [4290, 0, 0], 46)] },
  { id: 54, t0: 219.22, t1: 220.25, beat: 'hero running toward camera, arms out', keys: [R(219.22, 'heroFoot', [3.1, 0, 1.5], [0, 0, 1.3], 36), R(220.2, 'heroFoot', [2.2, 0.38, 1.4], [0, 0, 1.3], 38)] },
  { id: 55, t0: 220.25, t1: 221.35, beat: 'rider close on bike', keys: [R(220.25, 'riderFace', [0.76, 0.32, -.05], [0, 0, -.045], 46)] },
  { id: 56, t0: 221.35, t1: 228.26, beat: 'run, dive, wrist catch, rolling landing', keys: [
    R(221.35,'heroFoot',[-3.4,0,.65],[0,0,1.05],43),
    R(221.92,'heroFoot',[-2.65,-.65,.85],[1,0,1.15],45),
    R(222.53,'catch',[0,-2.4,-.37],[0,0,0],44),
    R(223.48,'catch',[.04,-1.34,-.18],[0,0,.03],35),
    R(224.8,'catch',[.55,-1.47,1.18],[0,0,0],39),
    R(225.62,'catch',[1.68,.7,.14],[0,0,0],46),
    R(226.47,'catch',[.25,2.46,.06],[0,0,0],42),
    R(227.6,'catch',[-.27,2.58,-.16],[-.24,0,.02],39),
    R(228.26,'catch',[-.52,2.48,-.18],[-.12,0,.14],38)] },
  { id: 57, t0: 228.26, t1: 232.93, beat: 'low wide with wreck -> beast roars into lens', keys: [R(228.26, 'heroFoot', [-10, -6, 0.6], [0, 0, 2], 46), R(230.6, 'creatureHead', [11, 3, 3], [0, 0, 0.5], 40), R(232.9, 'creatureHead', [8, 1.5, 2.5], [0, 0, 0.5], 40)] },
  { id: 58, t0: 232.93, t1: 237.14, beat: 'wide of the wrecks on the track', keys: [R(232.93, 'heroFoot', [-20, -8, 4], [0, 0, 0], 44), R(237.1, 'heroFoot', [-16, -7, 3.5], [0, 0, 0], 44)] },
  { id: 59, t0: 237.14, t1: 241.97, beat: 'top-down: both lying on the planks', keys: [R(237.14, 'rider', [-.06,.32,3.32], [-.05,.32,.18], 44), R(241.9, 'rider', [-.06,.32,3.12], [-.05,.32,.18], 44)] },
  { id: 60, t0: 241.97, t1: 245.04, beat: 'rider stands and lifts off her helmet, low angle', keys: [R(241.97, 'riderFace', [1.6, 0.8, -1.0], [0, 0, -0.2], 38), R(245.0, 'riderFace', [1.4, 0.7, -0.9], [0, 0, -0.15], 38)] },
  { id: 61, t0: 245.04, t1: 245.9, beat: 'hero close, lying, looks up', keys: [R(245.04, 'heroFace', [.32, -.18, .66], [0, -.14, 0], 38)] },
];
export const DURATION = 245.9;
