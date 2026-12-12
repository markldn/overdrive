// Shared contract for all modules. Y-up, metres. three@0.170.0.
// Race course = one spline. s = arc length (m). Sections are fixed ranges of s.
import * as THREE from 'three';

export const ROAD_W = 22;            // drivable width (m), 4 lanes + shoulders
export const SECTIONS = [            // name, s0, s1  (metres)
  { name: 'start',   s0: 0,    s1: 300  },  // elevated approach + start gantry, skyline across water
  { name: 'bridge',  s0: 300,  s1: 1500 },  // steel truss suspension bridge, two towers at s=520,1280
  { name: 'avenue',  s0: 1500, s1: 2600 },  // canyon of masonry high-rises, traffic, sharp turns
  { name: 'neon',    s0: 2600, s1: 3200 },  // narrow street, lanterns + neon signs, giant creature appears
  { name: 'elevated',s0: 3200, s1: 4440 },  // elevated rail track on steel trestle above streets, collapsing
  { name: 'finish',  s0: 4440, s1: 4700 },  // ruined end, dust, finish
];
export const TOTAL = 4700;

// Control points chosen so bridge is straight-ish over water (y=18 deck),
// avenue drops to y=0 with 2 right-angle-ish turns, elevated climbs to y=14.
const P = [
  [0, 18, 0], [0, 18, -300], [0, 18, -900], [0, 18, -1500],
  [20, 8, -1750], [0, 0, -2000], [-200, 0, -2250], [-450, 0, -2300],
  [-620, 0, -2450], [-650, 0, -2700], [-640, 0, -3000],
  [-560, 6, -3200], [-400, 14, -3400], [-200, 14, -3700], [-150, 14, -4000],
  [-250, 10, -4250], [-400, 4, -4450], [-500, 0, -4700],
];

let cache = null;
export function buildTrack() {
  if (cache) return cache;
  const curve = new THREE.CatmullRomCurve3(P.map(p => new THREE.Vector3(...p)), false, 'centripetal');
  const len = curve.getLength();
  const scale = TOTAL / len;          // map our nominal s onto real arc length
  const up = new THREE.Vector3(0, 1, 0);
  function frameAt(s) {                // s in [0,TOTAL]; returns world frame, no banking
    const u = THREE.MathUtils.clamp(s / scale / len, 0, 1);
    const pos = curve.getPointAt(u); if (pos.y < 0) pos.y = 0;   // spline dips <=0.67 m below ground on land
    const tangent = curve.getTangentAt(u).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    return { pos, tangent, right, normal };
  }
  // lateral offset x (m, + = right), height h above road
  function place(s, x = 0, h = 0, out = new THREE.Vector3()) {
    const f = frameAt(s); return out.copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.normal, h);
  }
  function section(s) { return SECTIONS.find(q => s >= q.s0 && s < q.s1) || SECTIONS[SECTIONS.length - 1]; }
  cache = { curve, length: TOTAL, realLength: len, frameAt, place, section, SECTIONS, ROAD_W };
  return cache;
}
