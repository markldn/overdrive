// Procedural people (original, stylised): hero driver, bike rider, brute. Rigid jointed bodies (lathe/capsule
// segments) posed by joint angles; every placement and pose is a pure function of t (scrubbable).
// Local frame: Y up, figure faces -Z (same as the vehicles). Limbs hang along -Y from their joint;
// rotation.x > 0 swings a hanging limb forward (-Z), knee/elbow bend = rotation.x of the child joint.
import * as THREE from 'three';
import { heroS, planAt, raceTimeline } from './vehicles.js';
import { meshSDF, buildRig } from './creature.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, u) => a + (b - a) * u;

// tapered segment along -Y: radius r0 at the joint, r1 at the end, length L; slight bulge in the middle
function seg(r0, r1, L, bulge = 0.12, n = 18) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n, r = lerp(r0, r1, u) * (1 + bulge * Math.sin(u * Math.PI));
    const cap = i === 0 ? 0 : i === n ? 0 : 1;
    pts.push(new THREE.Vector2(r * (cap ? 1 : 0.0001), -u * L));
  }
  // rounded ends
  const g = new THREE.LatheGeometry(pts, 20);
  const top = new THREE.SphereGeometry(r0 * 1.0, 16, 10); const bot = new THREE.SphereGeometry(r1 * 1.0, 16, 10); bot.translate(0, -L, 0);
  return [g, top, bot];
}
function addSeg(parent, mat, r0, r1, L, opts = {}) {
  const grp = new THREE.Group();
  for (const g of seg(r0, r1, L, opts.bulge ?? 0.12)) { const m = new THREE.Mesh(g, mat); m.castShadow = true; if (opts.sx) m.scale.x = opts.sx; if (opts.sz) m.scale.z = opts.sz; grp.add(m); }
  parent.add(grp); return grp;
}
function joint(parent, x, y, z) { const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j); return j; }

function noiseTex(c1, c2, scale = 64, seed = 1) {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
  g.fillStyle = c1; g.fillRect(0, 0, 256, 256); let s = seed;
  const R = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 2600; i++) { g.fillStyle = c2; g.globalAlpha = R() * 0.25; g.fillRect(R() * 256, R() * 256, 1 + R() * 3, 1 + R() * 3); }
  g.globalAlpha = 1; const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(scale / 64, scale / 64); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ------------------------------------------------------------------ body builder
export function makeHuman(o) {
  const H = o.height || 1.78, k = H / 1.78, bulk = o.bulk || 1;
  const M = o.mats;
  const root = new THREE.Group(); root.name = o.name || 'human';
  const J = {};
  J.pelvis = joint(root, 0, 0.95 * k, 0);
  // hips block
  { const g = new THREE.SphereGeometry(0.16 * k * bulk, 20, 14); const m = new THREE.Mesh(g, M.legs); m.scale.set(1.12, 0.75, 0.8); m.castShadow = true; J.pelvis.add(m); }
  J.spine = joint(J.pelvis, 0, 0.05 * k, 0);
  // torso: lathe chest->waist, elliptic
  {
    const prof = [[0.135, 0], [0.13, 0.08], [0.15, 0.2], [0.175, 0.32], [0.18, 0.4], [0.15, 0.47], [0.07, 0.52]].map(([r, y]) => new THREE.Vector2(r * k * bulk, y * k));
    const g = new THREE.LatheGeometry(prof, 24); const m = new THREE.Mesh(g, M.torso); m.scale.set(1.18, 1, 0.72); m.castShadow = true; J.spine.add(m);
    if (o.jacketCollar) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.075 * k, 0.025 * k, 8, 20), M.torso); c.rotation.x = Math.PI / 2; c.position.y = 0.5 * k; J.spine.add(c); }
    if (o.armor) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.42 * k * bulk, 0.22 * k, 0.26 * k * bulk), o.armor); a.position.set(0, 0.36 * k, -0.02); a.castShadow = true; J.spine.add(a); }
  }
  J.neck = joint(J.spine, 0, 0.5 * k, 0);
  addSeg(J.neck, M.skin, 0.052 * k * bulk, 0.05 * k * bulk, 0.09 * k, { bulge: 0 }).rotation.x = Math.PI; // points up
  J.head = joint(J.neck, 0, 0.1 * k, 0);
  {
    const hg = new THREE.SphereGeometry(0.1 * k, 32, 24);
    // jaw / cheek shaping: narrow the lower half, push face forward
    const p = hg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      if (y < 0) { x *= 1 - (-y / 0.1 / k) * 0.25 * (o.jaw ? 0.4 : 1); z *= 1 - (-y / 0.1 / k) * 0.15; }
      if (z < 0) z *= 1.08; // face forward (-Z)
      p.setXYZ(i, x, y, z);
    }
    hg.computeVertexNormals();
    const head = new THREE.Mesh(hg, M.skin); head.scale.set(0.86 * (o.jaw ? 1.15 : 1), 1.12, 0.98); head.position.y = 0.1 * k; head.castShadow = true; J.head.add(head);
    // nose, brow, ears
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.014 * k, 0.04 * k, 10), M.skin); nose.rotation.x = -Math.PI / 2 - 0.35; nose.position.set(0, 0.095 * k, -0.105 * k); J.head.add(nose);
    for (const s of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.022 * k, 10, 8), M.skin); ear.scale.set(0.45, 1, 0.8); ear.position.set(s * 0.088 * k, 0.1 * k, 0.005); J.head.add(ear);
      const scl = new THREE.Mesh(new THREE.SphereGeometry(0.0125 * k, 16, 12), M.sclera); scl.position.set(s * 0.033 * k, 0.117 * k, -0.084 * k); J.head.add(scl);
      const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0062 * k, 16), M.eye); iris.position.set(s * 0.033 * k, 0.117 * k, -0.0967 * k); iris.rotation.y = Math.PI; J.head.add(iris);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0135 * k, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), M.skin); lid.position.copy(scl.position); lid.rotation.x = -0.35; J.head.add(lid);
      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.036 * k, 0.008 * k, 0.012 * k), M.hair || M.skin); brow.position.set(s * 0.035 * k, 0.138 * k, -0.092 * k); brow.rotation.z = s * -0.12; J.head.add(brow);
    }
    { const lip = new THREE.Mesh(new THREE.CapsuleGeometry(0.005 * k, 0.03 * k, 4, 8), M.lip || M.skin); lip.rotation.z = Math.PI / 2; lip.position.set(0, 0.052 * k, -0.092 * k); J.head.add(lip); }
    if (o.hair) { // swept tufts: displaced half-sphere shell + fringe
      const g = new THREE.SphereGeometry(0.108 * k, 40, 24, 0, Math.PI * 2, 0, Math.PI * 0.5);
      const p2 = g.attributes.position; for (let i = 0; i < p2.count; i++) { const x = p2.getX(i), y = p2.getY(i), z = p2.getZ(i); const n = 1 + 0.08 * Math.sin(x * 160 + z * 90) * Math.sin(y * 120) + (z < 0 && y > 0.03 ? 0.06 : 0); p2.setXYZ(i, x * n * 1.02, y * n + 0.006, z * n * 1.06); }
      g.computeVertexNormals(); const hm = new THREE.Mesh(g, M.hair); hm.scale.set(0.9, 1.12, 1.0); /* tilt: front edge on the forehead, back covers the nape */ hm.position.set(0, 0.112 * k, 0.012 * k); hm.rotation.x = 0.45; hm.castShadow = true; J.head.add(hm);
      const fg = new THREE.SphereGeometry(0.07 * k, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.5); const fringe = new THREE.Mesh(fg, M.hair); fringe.scale.set(1.2, 0.55, 0.9); fringe.position.set(-0.02 * k, 0.168 * k, -0.06 * k); fringe.rotation.set(-0.9, 0.2, -0.35); J.head.add(fringe);
    }
  if (o.goggles) for (const s of [-1, 1]) { const gg = new THREE.Mesh(new THREE.CylinderGeometry(0.016 * k, 0.018 * k, 0.022 * k, 16), o.goggles); gg.rotation.x = Math.PI / 2; gg.position.set(s * 0.034 * k, 0.122 * k, -0.1 * k); J.head.add(gg); }
    if (o.helmet) {
      const hel = new THREE.Group(); hel.name = 'helmet';
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.128 * k, 40, 28), o.helmet); sh.scale.set(0.92, 1.0, 1.08); sh.castShadow = true; hel.add(sh);
      const vis = new THREE.Mesh(new THREE.SphereGeometry(0.131 * k, 40, 20, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.3, Math.PI * 0.36), M.visor); vis.rotation.y = Math.PI; vis.scale.set(0.93, 1.0, 1.09); hel.add(vis);
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.135 * k, 0.008 * k, 6, 40, Math.PI), o.helmetStripe || o.helmet); stripe.rotation.set(0, Math.PI / 2, 0); stripe.scale.set(1.08, 1, 0.92); hel.add(stripe);
      hel.position.y = 0.1 * k; J.head.add(hel); J.helmet = hel; J.helmetHome = { parent: J.head, pos: hel.position.clone() };
    }
  }
  // arms
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'l' : 'r';
    const sh = J[S + 'Sh'] = joint(J.spine, s * 0.19 * k * bulk, 0.44 * k, 0);
    { const d = new THREE.Mesh(new THREE.SphereGeometry(0.05 * k * bulk, 16, 12), M.torso); d.castShadow = true; sh.add(d); }
    addSeg(sh, M.arms, 0.055 * k * bulk, 0.045 * k * bulk, 0.29 * k);
    const el = J[S + 'El'] = joint(sh, 0, -0.29 * k, 0);
    addSeg(el, M.arms, 0.045 * k * bulk, 0.035 * k * bulk, 0.25 * k);
    const hd = J[S + 'Hand'] = joint(el, 0, -0.25 * k, 0);
    { const g = new THREE.BoxGeometry(0.07 * k * bulk, 0.1 * k, 0.035 * k * bulk); g.translate(0, -0.045 * k, 0); const m = new THREE.Mesh(g, M.hands || M.skin); m.castShadow = true; hd.add(m);
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.012 * k, 0.04 * k, 4, 8), M.hands || M.skin); th.position.set(-s * 0.03 * k, -0.03 * k, -0.02 * k); th.rotation.z = s * 0.6; hd.add(th); }
  }
  // legs
  for (const s of [-1, 1]) {
    const S = s < 0 ? 'l' : 'r';
    const hip = J[S + 'Hip'] = joint(J.pelvis, s * 0.095 * k * bulk, -0.03 * k, 0);
    addSeg(hip, M.legs, 0.085 * k * bulk, 0.06 * k * bulk, 0.43 * k, { bulge: 0.1 });
    const kn = J[S + 'Knee'] = joint(hip, 0, -0.43 * k, 0);
    addSeg(kn, M.legs, 0.058 * k * bulk, 0.042 * k * bulk, 0.42 * k, { bulge: 0.15 });
    const ft = J[S + 'Foot'] = joint(kn, 0, -0.42 * k, 0);
    { const g = new THREE.BoxGeometry(0.1 * k, 0.08 * k, 0.26 * k); g.translate(0, -0.04 * k, -0.06 * k); const m = new THREE.Mesh(g, M.boots); m.castShadow = true; ft.add(m); }
  }
  const rest = {}; for (const n in J) if (J[n].isObject3D) rest[n] = J[n].position.clone();
  return { root, J, k, H, rest };
}

// ------------------------------------------------------------------ smooth SDF bodies (surface nets + skin weights, shared with creature.js)
// Bones carry the same names as the jointed rig so every pose below drives both. Units: metres for a 1.78 m figure, facing -Z.
const ARM_A = 0.6, LEG_B = 0.07;   // mesh in an A-pose so limbs don't fuse with the torso; poses add these back as rest offsets
const _arm = (sx) => { const sh = [sx * 0.19, 1.44, 0], d = [sx * Math.sin(ARM_A), -Math.cos(ARM_A)];
  const el = [sh[0] + d[0] * 0.29, sh[1] + d[1] * 0.29, 0], ha = [el[0] + d[0] * 0.25, el[1] + d[1] * 0.25, -0.005]; return { sh, el, ha, d }; };
const _leg = (sx) => { const hp = [sx * 0.095, 0.92, 0], d = [sx * Math.sin(LEG_B), -Math.cos(LEG_B)];
  const kn = [hp[0] + d[0] * 0.43, hp[1] + d[1] * 0.43, 0], ft = [kn[0] + d[0] * 0.42, kn[1] + d[1] * 0.42, 0.01]; return { hp, kn, ft, d }; };
const AL = _arm(-1), AR = _arm(1), LL = _leg(-1), LR = _leg(1);
const RIG = [
  ['pelvis', null, [0, 0.95, 0]], ['spine', 'pelvis', [0, 1.0, 0]], ['neck', 'spine', [0, 1.45, 0]], ['head', 'neck', [0, 1.55, 0]],
  ['lSh', 'spine', AL.sh], ['lEl', 'lSh', AL.el], ['lHand', 'lEl', AL.ha],
  ['rSh', 'spine', AR.sh], ['rEl', 'rSh', AR.el], ['rHand', 'rEl', AR.ha],
  ['lHip', 'pelvis', LL.hp], ['lKnee', 'lHip', LL.kn], ['lFoot', 'lKnee', LL.ft],
  ['rHip', 'pelvis', LR.hp], ['rKnee', 'rHip', LR.kn], ['rFoot', 'rKnee', LR.ft],
];
export const REST_OFF = { lSh: ARM_A, rSh: -ARM_A, lHip: LEG_B, rHip: -LEG_B };
function bodyPrims(d) {
  // d: { skin, top, sleeve, legs, boots, hair, hairStyle, bulk, female, jacketOpen }
  const P = [], B = d.bulk || 1, F = d.female ? 0.9 : 1;
  const E = (c, r, bone, col, x = {}) => P.push({ type: 'ell', c, r: r.map((v, i) => i === 1 ? v : v * (x.nb ? 1 : B)), boneName: bone, col, ...x });
  const C = (a, b, r0, r1, bone, col, x = {}) => P.push({ type: 'cap', a, b, r0: r0 * B, r1: r1 * B, boneName: bone, col, ...x });
  // torso
  E([0, 0.95, 0.005], [0.16 * F + (d.female ? 0.01 : 0), 0.12, 0.105], 'pelvis', d.legs);
  E([0, 1.13, 0], [0.15 * F, 0.15, 0.1], 'spine', d.top);
  E([0, 1.31, -0.005], [0.19 * F, 0.15, 0.115], 'spine', d.top);
  if (d.female) E([0, 1.3, -0.06], [0.11, 0.05, 0.05], 'spine', d.top, { k: 0.05 });
  if (d.jacketOpen) E([0, 1.22, -0.1], [0.055, 0.2, 0.02], 'spine', d.shirt, { k: 0.04 });   // open vest: dark shirt strip down the front
  E([0, 1.445, 0.012], [0.13 * F, 0.062, 0.085], 'spine', d.top, { k: 0.05 });         // trapezius
  C([0, 1.42, 0], [0, 1.56, -0.01], 0.055, 0.05, 'neck', d.skin);
  // head (skull, jaw, cheekbones, nose, brow, ears, eye sockets, lips)
  E([0, 1.665, 0.005], [0.083, 0.105, 0.098], 'head', d.skin, { nb: 1 });
  E([0, 1.6, -0.03], [0.066 * (d.jaw ? 1.25 : 1), 0.055, 0.07], 'head', d.skin, { nb: 1, k: 0.03 });
  for (const sx of [-1, 1]) {
    E([sx * 0.045, 1.635, -0.07], [0.032, 0.033, 0.022], 'head', d.skin, { nb: 1, k: 0.02 });          // cheekbone
    E([sx * 0.086, 1.66, 0.005], [0.013, 0.027, 0.02], 'head', d.skin, { nb: 1, k: 0.006 });          // ear
    E([sx * 0.032, 1.668, -0.093], [0.016, 0.009, 0.014], 'head', d.skin, { nb: 1, sub: true, k: 0.008 });   // socket
  }
  E([0, 1.69, -0.088], [0.068, 0.014, 0.018], 'head', d.skin, { nb: 1, k: 0.015 });                   // brow ridge
  P.push({ type: 'cap', a: [0, 1.66, -0.095], b: [0, 1.635, -0.107], r0: 0.008, r1: 0.012, boneName: 'head', col: d.skin, k: 0.01 });   // nose (not bulk-scaled)
  E([0, 1.6, -0.093], [0.022, 0.0075, 0.01], 'head', d.lip || d.skin, { nb: 1, k: 0.006 });          // lips
  // hair: crown cap + seeded tufts (swept: long fringe falling across the forehead, like the reference hero)
  if (d.hair && d.hairStyle !== 'none') {
    E([0, 1.73, 0.012], [0.09, 0.054, 0.098], 'head', d.hair, { nb: 1, k: 0.015 });
    E([0, 1.67, 0.062], [0.082, 0.08, 0.04], 'head', d.hair, { nb: 1, k: 0.015 });
    let sd = d.hairStyle === 'swept' ? 7 : 3; const R = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 22; i++) { const a = R() * Math.PI * 2, el = 0.15 + R() * 1.0, rr = 0.093;
      const c = [Math.cos(a) * Math.cos(el) * rr * 0.95, 1.67 + Math.sin(el) * 0.075, Math.sin(a) * Math.cos(el) * rr * 1.05 + 0.01];
      if (c[2] < -0.06 && c[1] < 1.72) continue;
      E(c, [0.02 + R() * 0.016, 0.012 + R() * 0.01, 0.034 + R() * 0.026], 'head', d.hair, { nb: 1, k: 0.008 }); }
    if (d.hairStyle === 'swept') { E([0.01, 1.71, -0.082], [0.066, 0.022, 0.026], 'head', d.hair, { nb: 1, k: 0.01 }); E([-0.04, 1.685, -0.092], [0.026, 0.038, 0.014], 'head', d.hair, { nb: 1, k: 0.008 }); E([0.05, 1.692, -0.088], [0.02, 0.03, 0.014], 'head', d.hair, { nb: 1, k: 0.008 }); for (const sx of [-1, 1]) E([sx * 0.082, 1.665, -0.01], [0.016, 0.05, 0.035], 'head', d.hair, { nb: 1, k: 0.008 }); }
  }
  for (const sx of [-1, 1]) E([sx * 0.032, 1.677, -0.091], [0.017, 0.006, 0.012], 'head', d.skin, { nb: 1, k: 0.004 });   // upper lids
  // arms + hands (A-pose; small blend radius so they crease instead of fusing)
  for (const [sx, S, A] of [[-1, 'l', AL], [1, 'r', AR]]) {
    const ka = { k: 0.012 };
    E([A.sh[0] + sx * 0.012, A.sh[1] - 0.025, 0], [0.046, 0.052, 0.05], S + 'Sh', d.top, { k: 0.03 });   // deltoid gives the shoulder line
    C(A.sh, A.el, 0.05 * F, 0.042 * F, S + 'Sh', d.sleeve || d.top, ka);
    C(A.el, [A.ha[0] - A.d[0] * 0.03, A.ha[1] - A.d[1] * 0.03, A.ha[2]], 0.04 * F, 0.03 * F, S + 'El', d.sleeve || d.top, ka);
    E([A.ha[0] + A.d[0] * 0.05, A.ha[1] + A.d[1] * 0.05, A.ha[2]], [0.03, 0.055, 0.038], S + 'Hand', d.hands || d.skin, { k: 0.012 });
    C([A.ha[0], A.ha[1], -0.03], [A.ha[0] + A.d[0] * 0.04 - sx * 0.01, A.ha[1] + A.d[1] * 0.04, -0.05], 0.011, 0.009, S + 'Hand', d.hands || d.skin, { k: 0.006 });
  }
  // legs + boots
  for (const [sx, S, L] of [[-1, 'l', LL], [1, 'r', LR]]) {
    const kl = { k: 0.014 };
    C(L.hp, L.kn, 0.08 * F, 0.055, S + 'Hip', d.legs, kl);
    C(L.kn, [L.ft[0], L.ft[1] + 0.04, L.ft[2]], 0.054, 0.04, S + 'Knee', d.legs, kl);
    E([L.ft[0], 0.055, -0.04], [0.048, 0.055, 0.125], S + 'Foot', d.boots, { k: 0.02 });
  }
  return P;
}
const DESIGNS = new Map();
function sdfHuman(o) {
  const H = o.height || 1.78, k = H / 1.78;
  let geo = DESIGNS.get(o.design);
  if (!geo) {
    const rig0 = buildRig(RIG.map(([name, parent, p]) => ({ name, parent, p })));
    const prims = bodyPrims(o.look); for (const p of prims) p.bone = rig0.index(p.boneName);
    geo = meshSDF({ prims, bbox: [[-0.5, 0, -0.3], [0.5, 1.85, 0.3]], cell: o.cell || 0.0065, k: 0.035, weightK: 0.02, colors: true });
    DESIGNS.set(o.design, geo);
  }
  const rig = buildRig(RIG.map(([name, parent, p]) => ({ name, parent, p })));
  const mesh = new THREE.SkinnedMesh(geo, o.mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  mesh.add(rig.bones[0]); mesh.bind(rig.skeleton);
  const root = new THREE.Group(); root.name = o.name; root.add(mesh); root.scale.setScalar(k);
  const J = {}; for (const [name] of RIG) J[name] = rig.byName[name];
  const eyes=[];
  // eyes: sclera + iris on the head bone (bone frame = rest world offset from head joint)
  const hp = RIG.find(r => r[0] === 'head')[2];
  for (const sx of [-1, 1]) {
    const scl = new THREE.Mesh(new THREE.SphereGeometry(0.0094, 24, 16), o.mats.sclera); scl.position.set(sx * 0.032, 1.668 - hp[1], -0.0835); J.head.add(scl);
    const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0058, 24), o.mats.eye); iris.position.set(sx * 0.032, 1.667 - hp[1], -0.0935); iris.rotation.y = Math.PI; J.head.add(iris);
    eyes.push({scl,iris});
  }
  const expression=o.design==="hero"?expressionRig(J.head,hp,eyes):null;
  addPortraitDetail(J, hp, o);
  if(o.design==='hero'){
    const fabric=new THREE.MeshStandardMaterial({color:0x262b34,roughness:.77});
    const leather=new THREE.MeshStandardMaterial({color:0x493227,roughness:.43});
    const collar=new THREE.Mesh(new THREE.TorusGeometry(.098,.033,10,36),fabric);
    collar.rotation.x=Math.PI/2; collar.position.set(0,.46,.012); J.spine.add(collar);
    for(const sign of [-1,1]){
      const strap=new THREE.Mesh(new THREE.BoxGeometry(.051,.33,.021),leather);
      strap.position.set(.131*sign,.305,-.104); strap.rotation.z=-sign*.19;
      J.spine.add(strap);
      const buckle=new THREE.Mesh(new THREE.BoxGeometry(.058,.024,.024),new THREE.MeshStandardMaterial({color:0x82766a,metalness:.8}));
      buckle.position.set(.136*sign,.359,-.11); J.spine.add(buckle);
      const pad=new THREE.Mesh(new THREE.SphereGeometry(.077,20,12),fabric);
      pad.scale.set(1,.86,1.2); J[sign<0?'lSh':'rSh'].add(pad);
    }
  }
  if (o.goggles) for (const sx of [-1, 1]) { const gg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.025, 18), o.goggles); gg.rotation.x = Math.PI / 2; gg.position.set(sx * 0.034, 1.67 - hp[1], -0.1); J.head.add(gg); }
  if (o.armor) { const a = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.28), o.armor); a.position.set(0, 1.33 - 1.0, -0.005); a.castShadow = true; J.spine.add(a);
    for (const sx of [-1, 1]) { const pad = new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), o.armor); pad.position.set(0, 0.02, 0); pad.rotation.z = -sx * 0.4; J[sx < 0 ? 'lSh' : 'rSh'].add(pad); } }
  if (o.helmet) {
    const hel = new THREE.Group(); hel.name = 'helmet';
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.135, 40, 28), o.helmet); sh.scale.set(0.9, 1.0, 1.05); sh.castShadow = true; hel.add(sh);
    const vis = new THREE.Mesh(new THREE.SphereGeometry(0.138, 40, 20, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.3, Math.PI * 0.36), o.mats.visor); vis.rotation.y = Math.PI; vis.scale.set(0.91, 1.0, 1.06); hel.add(vis);
    // Visor seal, locking pivots, chin guard and neck gasket.
    const trim = new THREE.MeshStandardMaterial({color:0x171820,roughness:.34,metalness:.45});
    const steel = new THREE.MeshStandardMaterial({color:0x9ca5b0,roughness:.3,metalness:.84});
    const part = (geo,mat,x,y,z) => {
      const m = new THREE.Mesh(geo,mat); m.position.set(x,y,z); hel.add(m); return m;
    };
    for(const side of [-1,1]){
      for(const [rad,offset,mat] of [[.031,.118,trim],[.022,.123,steel],[.013,.126,trim]]){
        part(new THREE.CylinderGeometry(rad,rad,.008,24),mat,side*offset,.008,-.019).rotation.z=Math.PI/2;
      }
    }
    for(const y of [.077,-.064]){
      const seal = part(new THREE.TorusGeometry(.117,.004,6,56,2.52),trim,0,y,0);
      seal.rotation.set(-Math.PI/2,0,.31); seal.scale.set(.91,1.08,1);
    }
    const chin=part(new THREE.SphereGeometry(.11,32,14),o.helmet,0,-.078,-.045);
    chin.scale.set(.96,.44,1.05);
    for(let i=0;i<3;i++) part(new THREE.BoxGeometry(.058,.004,.005),trim,0,-.077-i*.008,-.154+i*.002);
    part(new THREE.CylinderGeometry(.098,.084,.085,32),trim,0,-.14,.015);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.132, 0.008, 6, 40, Math.PI), o.helmetStripe || o.helmet); stripe.rotation.set(0, Math.PI / 2, 0); stripe.scale.set(1.05, 1, 0.9); hel.add(stripe);
    hel.position.set(0, 1.665 - hp[1], 0.005); J.head.add(hel); J.helmet = hel; J.helmetHome = { parent: J.head, pos: hel.position.clone() };
  }
  // pelvis position for applyPose: k = 1 inside the scaled root
  if (o.armor) {
    const dark=new THREE.MeshStandardMaterial({color:0x1d2128,metalness:.64,roughness:.41});
    for(const side of [-1,1]){
      const strap=new THREE.Mesh(new THREE.BoxGeometry(.066,.36,.055),dark);
      strap.position.set(.146*side,.31,-.149); strap.rotation.z=-side*.22; J.spine.add(strap);
      const rim=new THREE.Mesh(new THREE.TorusGeometry(.022,.0038,8,32),o.armor);
      rim.position.set(side*.034,.12,-.114); J.head.add(rim);
      const plate=new THREE.Mesh(new THREE.SphereGeometry(.12,24,16),dark);
      plate.scale.set(1,.72,1.15); J[side<0?'lSh':'rSh'].add(plate);
    }
    for(let i=0;i<6;i++){
      const vent=new THREE.Mesh(new THREE.BoxGeometry(.13,.009,.012),dark);
      vent.position.set(0,.27+i*.019,-.149); J.spine.add(vent);
    }
  }
  const rest = { pelvis: J.pelvis.position.clone() };
  return { root, J, k: 1, H, rest, mesh, expression, restOff: REST_OFF };
}

// ------------------------------------------------------------------ poses (joint euler x,y,z)
const Z3 = [0, 0, 0];
function applyPose(h, P) {
  for (const n of ['pelvis', 'spine', 'neck', 'head', 'lSh', 'lEl', 'lHand', 'rSh', 'rEl', 'rHand', 'lHip', 'lKnee', 'lFoot', 'rHip', 'rKnee', 'rFoot']) {
    const v = P[n] || Z3, off = h.restOff?.[n] || 0; h.J[n].rotation.set(v[0], v[1], v[2] + off);
  }
  h.J.pelvis.position.copy(h.rest.pelvis); if (P.pelvisY !== undefined) h.J.pelvis.position.y = P.pelvisY * h.k; if (P.pelvisZ) h.J.pelvis.position.z = P.pelvisZ * h.k;
}
const POSE = {
  seated: (t, steer = 0) => ({ pelvisY: 0.0, spine: [0.09, 0, 0], neck: [-0.08, 0, 0], head: [-0.025, steer * 0.3, 0],
    lHip: [1.45, 0.08, -0.08], rHip: [1.45, -0.08, 0.08], lKnee: [-1.25, 0, 0], rKnee: [-1.25, 0, 0], lFoot: [0.2, 0, 0], rFoot: [0.2, 0, 0],
    lSh: [1.05 + steer * 0.2, 0, -0.25], rSh: [1.05 - steer * 0.2, 0, 0.25], lEl: [0.75, 0, 0], rEl: [0.75, 0, 0], lHand: [0.2, 0, 0], rHand: [0.2, 0, 0] }),
  run: (ph, armsOut = 0) => { const a = Math.sin(ph), b = Math.sin(ph + Math.PI); const knee = q => -0.25 - 1.1 * Math.max(0, Math.sin(q - 0.9));
    return { pelvisY: 0.93 + 0.035 * Math.abs(Math.cos(ph)), spine: [-0.22, 0.12 * a, 0], neck: [0.15, -0.1 * a, 0], head: [-0.05, 0, 0],
      lHip: [0.75 * a + 0.1, 0, -0.04], rHip: [0.75 * b + 0.1, 0, 0.04], lKnee: [knee(ph), 0, 0], rKnee: [knee(ph + Math.PI), 0, 0], lFoot: [0.2, 0, 0], rFoot: [0.2, 0, 0],
      lSh: [lerp(0.7 * b, 0.1, armsOut), 0, lerp(-0.12, -1.35, armsOut)], rSh: [lerp(0.7 * a, 0.1, armsOut), 0, lerp(0.12, 1.35, armsOut)],
      lEl: [lerp(1.3, 0.25, armsOut), 0, 0], rEl: [lerp(1.3, 0.25, armsOut), 0, 0] }; },
  lieBack: (t, lift = 0) => ({ pelvisY: 0.1, spine: [-lift * 0.32, 0, 0], neck: [-0.15 - 0.14 * lift, 0, 0], head: [-0.1 - lift * 0.24, 0.3 * Math.sin(t * 0.7) * (1 - lift), 0],
    lHip: [0.15, 0, -0.2], rHip: [0.45, 0, 0.12], lKnee: [-0.15, 0, 0], rKnee: [-0.9, 0, 0], lFoot: [0.5, 0, 0], rFoot: [0.5, 0, 0],
    lSh: [0.3, 0, -0.9], rSh: [.39, 0, .56], lEl: [0.4, 0, 0], rEl: [.23, 0, 0] }),
  kneel: (t) => ({ pelvisY: .44, spine: [-.85, 0, 0], neck: [-0.25, 0, 0], head: [-0.3, 0, 0], lHip: [1.6, 0, -0.1], rHip: [0.1, 0, 0.1], lKnee: [-1.7, 0, 0], rKnee: [-2.3, 0, 0],
    lSh: [.69, 0, -.13], rSh: [.68, 0, .13], lEl: [.21, 0, 0], rEl: [.25, 0, 0] }),
  tumble: (u) => ({ pelvisY: 0.95, spine: [0.6 * Math.sin(u * 9), 0, 0.4 * Math.sin(u * 7)], lHip: [1.2 * Math.sin(u * 8), 0, -0.4], rHip: [-0.8 * Math.sin(u * 8), 0, 0.4], lKnee: [-1, 0, 0], rKnee: [-0.6, 0, 0],
    lSh: [2.2, 0, -0.9], rSh: [1.8, 0, 1.1], lEl: [0.6, 0, 0], rEl: [0.9, 0, 0] }),
  helmetOff: (u) => { const up = smooth(0, 0.4, u) * (1 - smooth(0.75, 1, u)); const out = smooth(0.4, 0.75, u);
    return { pelvisY: 0.95, spine: [-0.05 - 0.15 * out, 0, 0], neck: [-0.25 * out, 0, 0], head: [-0.2 * out, 0.15 * out, 0],
      lSh: [lerp(0.1, 2.5, up) + 0.2 * out, 0, -0.35 - 0.3 * out], rSh: [lerp(0.1, 2.5, up) + 0.6 * out, 0, 0.35 + 0.2 * out], lEl: [lerp(0.1, 1.9, up), 0, 0], rEl: [lerp(0.1, 1.9, up) + 0.6 * out, 0, 0],
      lHip: [0.05, 0, -0.05], rHip: [-0.05, 0, 0.05] }; },
  ride: (t) => ({ pelvisY: 0, spine: [-0.94, 0, 0], neck: [0.67, 0, 0], head: [0.27, 0.1 * Math.sin(t * 0.6), 0],
    lHip: [1.35, 0, -0.2], rHip: [1.35, 0, 0.2], lKnee: [-1.9, 0, 0], rKnee: [-1.9, 0, 0], lFoot: [0.5, 0, 0], rFoot: [0.5, 0, 0],
    lSh: [1.82, 0, -0.12], rSh: [1.82, 0, 0.12], lEl: [0.35, 0, 0], rEl: [0.35, 0, 0] }),
  brute: (t) => ({ pelvisY: 0.0, spine: [-0.05, 0.12 * Math.sin(t * 0.7), 0], neck: [0.05, 0.25 * Math.sin(t * 0.5), 0], head: [0, 0, 0],
    lHip: [1.4, 0.1, -0.12], rHip: [1.4, -0.1, 0.12], lKnee: [-1.3, 0, 0], rKnee: [-1.3, 0, 0],
    lSh: [1.0, 0, -0.3], rSh: [1.0, 0, 0.3], lEl: [0.9, 0, 0], rEl: [0.9, 0, 0] }),
};

// ------------------------------------------------------------------ cast + direction
export function buildPeople(scene, track, veh) {
  const std = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
  const skinA = new THREE.MeshPhysicalMaterial({ color: 0xd8b8a6, roughness: 0.5, sheen: 0.4, sheenColor: new THREE.Color(0xff9a80), sheenRoughness: 0.6 });
  const skinB = new THREE.MeshPhysicalMaterial({ color: 0x5d5a5e, roughness: 0.45, sheen: 0.3, sheenColor: new THREE.Color(0xb0a0a0) });
  const eye = new THREE.MeshPhysicalMaterial({ color: 0x132229, roughness: 0.1, clearcoat: 1 });
  const sclera = new THREE.MeshPhysicalMaterial({ color: 0x89766d, roughness: 0.2, clearcoat: 1 });
  const lip = new THREE.MeshStandardMaterial({ color: 0xa86a62, roughness: 0.5 });
  const leather = new THREE.MeshPhysicalMaterial({ color: 0x8a94a6, roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.6, map: noiseTex('#5a606a', '#20242a', 128, 3) });
  const denim = std(0x2c3544, 0.85); denim.map = noiseTex('#46526a', '#1d2330', 192, 5);
  const red = new THREE.MeshPhysicalMaterial({ color: 0x9e1418, roughness: 0.35, clearcoat: 0.6 });
  const blackSuit = std(0x1d1e24, 0.7);
  const boots = std(0x1a1715, 0.6);
  const hairSilver = std(0xc9ccd4, 0.55); const hairRed = std(0xa8321c, 0.6);
  const helmetW = new THREE.MeshPhysicalMaterial({ color: 0x771921, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x0a0c10, roughness: 0.05, metalness: 0.6, clearcoat: 1 });
  const gog = new THREE.MeshPhysicalMaterial({ color: 0x40260a, roughness: 0.1, metalness: 0.8, clearcoat: 1 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x5a4628, roughness: 0.38, metalness: 0.85 });

  const bodyMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x8a7a70) });
  const C = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
  const heroLook = { skin: C(0xc9a690), lip: C(0xa06a5e), top: C(0x4e5c70), sleeve: C(0x24272d), shirt: C(0x1c1d21), jacketOpen: true, legs: C(0x34405a), boots: C(0x2a211a), hair: C(0x392c28), hairStyle: 'swept', hands: C(0x40444c) };
  const riderLook = { skin: C(0xd7b3a0), lip: C(0xb0606a), top: C(0x9e1418), sleeve: C(0x1d1e24), legs: C(0x1d1e24), boots: C(0x141416), hair: C(0xa8321c), hairStyle: 'short', hands: C(0x1d1e24), female: true };
  const bruteLook = { skin: C(0x5d5a5e), lip: C(0x4a3a3a), top: C(0x5d5a5e), legs: C(0x3b3226), boots: C(0x1a1715), hairStyle: 'none', jaw: true, bulk: 1.35, hands: C(0x5d5a5e) };
  const mats = { sclera, eye, visor };
  const hero = sdfHuman({ name: 'hero', design: 'hero', look: heroLook, mat: bodyMat, mats, height: 1.78 });
  const heroDriver = sdfHuman({ name: 'heroDriver', design: 'hero', look: heroLook, mat: bodyMat, mats, height: 1.78 * 0.93 });
  const rider = sdfHuman({ name: 'rider', design: 'rider', look: riderLook, mat: bodyMat, mats, height: 1.68, helmet: helmetW, helmetStripe: red });
  const brute = sdfHuman({ name: 'brute', design: 'brute', look: bruteLook, mat: bodyMat, mats, height: 2.15, goggles: gog, armor, cell: 0.011 });
  scene.add(hero.root); hero.root.visible = false; scene.add(rider.root);
  const car = id => veh?.getCar?.(id);
  const heroCar = car('hero'), truck = car('truck'), bike = car('bike');
  // drivers ride inside their vehicle's body group so crumple/roll carry them
  if (heroCar) { heroCar.v.body.add(heroDriver.root); heroDriver.root.position.set(-0.36, 0.285, 0.10); }
  if (truck) { truck.v.body.add(brute.root); brute.root.position.set(-0.45, 2.45, 0.55);
    // reference: the brute rides exposed behind a roll bar -> drop the truck's closed cabin shell (keep the lower body)
    truck.v.body.traverse(o => { if (o.isMesh && Array.isArray(o.material) && o.material.length === 2 && o.parent?.position?.y > 1.5) o.visible = false; }); }
  // bike: replace the built-in placeholder rider with the full rider figure, crouched over the tank
  if (bike?.v?.rider) { bike.v.rider.visible = false; bike.v.body.add(rider.root); rider.root.position.set(0, 0.78, 0.22); }
  const ON_FOOT = 217.2, RIDER_EJECT = raceTimeline.find(e=>e.type==="eject").t, RIDER_LAND = 226.65;
  const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

  function placeOnTrack(h, s, x, yaw = 0, lift = 0) {
    const f = track.frameAt(s); _p.copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.normal, lift);
    _m.makeBasis(f.right, f.normal, f.tangent.clone().negate()); _q.setFromRotationMatrix(_m);
    h.root.position.copy(_p); h.root.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
  }
  const riderLandS = 4335;
  const heroFootS = t => t < 219.2 ? 4287 + smooth(ON_FOOT,219.2,t)*2 :
    Math.min(4335,4289+(t-219.2)*6.18);
  const grip = new THREE.Vector3();
  // Both bodies move about the same wrist contact. Rebuild transforms from
  // the poses at t, including when seeking straight into the slow-motion beat.
  function catchPair(t) {
    const u = clamp((t-RIDER_EJECT)/(RIDER_LAND-RIDER_EJECT),0,1);
    const reach = smooth(0,.145,u), release = smooth(.81,1,u);
    const arc = 4*u*(1-u);
    track.place(4308.5+26.5*u,1.3-.6*u,lerp(1.33,.41,u)+2.35*arc,grip);
    const turn = smooth(.33,.86,u)*2.6;
    for(const h of [hero,rider]){
      const driver=h===hero, sign=driver?1:-1;
      const pose = driver?POSE.run((t-ON_FOOT)*9.5):POSE.ride(t);
      const stretched = {
        pelvisY:0, spine:[-.06,0,0], neck:[.53,0,0], head:[.56,0,.1*sign],
        rSh:[2.98,0,.06], rEl:[.19,0,0],
        lSh:[1.23+.6*arc,0,-1.23], lEl:[.36,0,0],
        lHip:[.26,0,-.17], rHip:[-.15,0,.14],
        lKnee:[-.64*arc,0,0], rKnee:[-.24,0,0]
      };
      const ground=driver?POSE.lieBack(t):POSE.kneel(t);
      const blend={};
      for(const key of new Set([...Object.keys(pose),...Object.keys(stretched),...Object.keys(ground)])){
        const mix=(a,b,c)=>lerp(lerp(a,b,reach),c,release);
        blend[key]=key==='pelvisY'?mix(pose[key],0,ground[key]):
          Z3.map((_,i)=>mix(pose[key]?.[i]||0,stretched[key]?.[i]||0,ground[key]?.[i]||0));
      }
      applyPose(h,blend);
      placeOnTrack(h,4308.5+26.5*u,0,(driver?0:Math.PI)+turn);
      h.root.rotateX(-Math.PI/2+.24*sign*Math.sin(u*6));
      const hand=new THREE.Vector3(0,-.029,0);
      h.J.rHand.localToWorld(hand);
      h.root.position.add(grip).sub(hand);
      const destP=h.root.position.clone(), destQ=h.root.quaternion.clone();
      if(reach<1){
        if(driver) placeOnTrack(h,heroFootS(t),1.2);
        else {
          const start=planAt('bike',RIDER_EJECT);
          placeOnTrack(h,start.s-.2,start.x,0,.78);
        }
        h.root.position.lerp(destP,reach);
        h.root.quaternion.slerp(destQ,reach);
      } else if(release>0){
        grounded(h,t);
        h.root.position.lerp(destP,1-release);
        h.root.quaternion.slerp(destQ,1-release);
      }
    }
  }
  function grounded(h,t) {
    if(h===hero) {
      placeOnTrack(h,4335,1.02,.05,.17);
      h.root.rotateX(Math.PI/2);
    } else {
      const down=smooth(228.2,229.3,t);
      placeOnTrack(h,4335-.22*(1-down),.69-.29*down,-.08+2.72*(1-down),.17*down);
      h.root.rotateX(Math.PI/2*down);
    }
  }

  function update(t) {
    // hero: in car until he climbs out after the crash
    heroDriver.root.visible = t < ON_FOOT;
    if (heroDriver.root.visible) applyPose(heroDriver, POSE.seated(t, Math.sin(t * 0.8) * 0.3));
    // Look across the passenger seat, then turn back to the road.
    const glance = smooth(205.92,206.3,t)*(1-smooth(208.36,209.15,t))
      + smooth(213.35,213.74,t)*(1-smooth(214.18,214.85,t));
    if (glance>0) {
      heroDriver.J.neck.rotation.y = -.48*glance;
      heroDriver.J.head.rotation.y = -.79*glance;
      heroDriver.J.head.rotation.z = -.1*glance;
    }
    hero.root.visible = t >= ON_FOOT;
    (hero.root.visible ? hero : heroDriver).expression(t);
    const turn=smooth(59.3,59.95,t)*(1-smooth(60.39,61,t));
    if(turn>0) heroDriver.J.head.rotation.y+=.41*turn;
    if (hero.root.visible && t<RIDER_EJECT) {
      applyPose(hero,POSE.run((t-ON_FOOT)*9.5,smooth(219.2,219.6,t)*(1-smooth(220.6,221.4,t))));
      placeOnTrack(hero,heroFootS(t),1.2);
    } else if(t>=RIDER_LAND) {
      applyPose(hero,POSE.lieBack(t,smooth(244.6,245.4,t)*.5));
      grounded(hero,t);
    }
    // rider: on the bike (vehicles.js draws her) until the ejection, then thrown, lying, standing, helmet off
    const onBike = t < RIDER_EJECT;
    if (bike?.v?.rider) bike.v.rider.visible = false;
    rider.root.visible = true;
    if (onBike) { if (rider.root.parent !== bike?.v?.body && bike) { bike.v.body.add(rider.root); } if (bike) { rider.root.position.set(0, 0.78, 0.22); rider.root.quaternion.identity(); } applyPose(rider, POSE.ride(t)); }
    else { if (rider.root.parent !== scene) scene.add(rider.root); }
    if (!onBike) {
      if (t<RIDER_LAND) catchPair(t);
      else if(t<241.9) {
        const pose=POSE.kneel(t), lying=POSE.lieBack(t,0), down=smooth(228.2,229.3,t);
        for(const k in lying) pose[k]=k==='pelvisY'?lerp(pose[k],lying[k],down):
          lying[k].map((v,i)=>lerp(pose[k]?.[i]||0,v,down));
        applyPose(rider,pose); grounded(rider,t);
      }
      else { const u = (t - 241.9) / 3.2; applyPose(rider, POSE.helmetOff(clamp(u, 0, 1))); placeOnTrack(rider, riderLandS + 0.8, 0.9, 2.6);
        // helmet travels with the right hand once it is lifted off
        const hel = rider.J.helmet; if (hel) { if (u > 0.45 && hel.parent !== rider.J.rHand) { rider.J.rHand.add(hel); hel.position.set(0, -0.16, -0.05); } if (u <= 0.45 && hel.parent !== rider.J.helmetHome.parent) { rider.J.helmetHome.parent.add(hel); hel.position.copy(rider.J.helmetHome.pos); } }
      }
    } else if (rider.J.helmet && rider.J.helmet.parent !== rider.J.helmetHome.parent) { rider.J.helmetHome.parent.add(rider.J.helmet); rider.J.helmet.position.copy(rider.J.helmetHome.pos); }
    if (t < 241.9 && rider.J.helmet.parent !== rider.J.head) {
      rider.J.head.add(rider.J.helmet);
      rider.J.helmet.position.copy(rider.J.helmetHome.pos);
    }
    if (truck) {
      const pose = POSE.brute(t);
      const fist = smooth(8.9,9.65,t) * (1-smooth(13.9,15.2,t));
      pose.rSh = [1 + fist, 0, .3 + .55*fist];
      pose.rEl = [.9 + .55*fist,0,0];
      pose.head = [.06*Math.sin(t*5),.18*Math.sin(t*1.6),-.08*fist];
      applyPose(brute,pose);
    }
  }
  // director targets: {pos, fwd, s, height}
  function target(name, t) {
    if(name==='catch') {
      const s=4308.5+26.5*clamp((t-RIDER_EJECT)/(RIDER_LAND-RIDER_EJECT),0,1);
      const pos=t<RIDER_EJECT?track.place(s,1.3,1.33):t<RIDER_LAND?grip.clone():track.place(s,.7,.41);
      return {pos,s,fwd:track.frameAt(s).tangent,height:1};
    }
    if (name.endsWith('Face')) { // head-bone world position (face centre) + the figure's own facing
      const h = name === 'heroFace' ? (heroDriver.root.visible ? heroDriver : hero) : name === 'riderFace' ? rider : brute;
      if (!h.root.visible && name !== 'bruteFace') return null;
      h.J.head.updateWorldMatrix(true, false);   /* bones' matrixWorld is last frame's until render: refresh or the camera lags the car by a frame */
      const pos = new THREE.Vector3(0, 0.11, -0.03).applyMatrix4(h.J.head.matrixWorld);
      let fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(h.root.getWorldQuaternion(new THREE.Quaternion())).setY(0);
      fwd = fwd.lengthSq() > 0.04 ? fwd.normalize() : track.frameAt(heroS(t)).tangent.clone();   /* lying on the back: facing is vertical */
      return { pos, fwd, s: heroS(t), height: 0.25 };
    }
    const h = name === 'heroFoot' ? hero : name === 'rider' ? rider : name === 'brute' ? brute : name === 'heroDriver' ? heroDriver : null;
    if (!h || !h.root.visible && name !== 'brute' && name !== 'heroDriver') return null;
    const pos = h.root.getWorldPosition(new THREE.Vector3());
    const s = name === 'heroFoot' ? heroFootS(t) : name === 'rider' ? (t < RIDER_LAND ? heroS(t) : riderLandS) : heroS(t);
    return { pos, fwd: track.frameAt(s).tangent.clone(), s, height: h.H };
  }
  return { update, target, hero, rider, brute, heroDriver };
}

// Tapered locks and facial lines in head-local space. One indexed batch per
// portrait keeps the individual strands inexpensive in tracking shots.
function addPortraitDetail(J, hp, o) {
  const pos=[], rgb=[], indices=[];
  let seed=341;
  const rand=()=> (seed=Math.imul(seed,16807)>>>0)/4294967296;
  function stroke(a,b,c,width,color) {
    const curve=new THREE.QuadraticBezierCurve3(...[a,b,c].map(p=>new THREE.Vector3(...p)));
    const tint=new THREE.Color(color);
    for(let i=0;i<=8;i++){
      const u=i/8, p=curve.getPoint(u), dir=curve.getTangent(u);
      const side=new THREE.Vector3(dir.y,-dir.x,0).normalize();
      const depth=new THREE.Vector3().crossVectors(dir,side);
      const radius=width*(.03+Math.pow(Math.sin(Math.PI*u),.52))*(1-.5*u);
      const k=pos.length/3;
      for(let j=0;j<4;j++){
        const point=p.clone().addScaledVector(side,radius*Math.cos(j*Math.PI/2))
          .addScaledVector(depth,.65*radius*Math.sin(j*Math.PI/2));
        pos.push(point.x,point.y-hp[1],point.z);
        rgb.push(tint.r,tint.g,tint.b);
        const l=k+j,m=k+(j+1)%4;
        if(i) indices.push(l-4,m-4,l,l,m-4,m);
      }
    }
  }
  for(const s of [-1,1]){
    stroke([s*.012,1.681,-.106],[s*.036,1.695,-.113],[s*.062,1.682,-.093],.005,0x281b19);
    stroke([s*.019,1.667,-.092],[s*.032,1.679,-.099],[s*.046,1.666,-.091],.0025,0x311a18);
    stroke([s*.004,1.629,-.116],[s*.009,1.632,-.118],[s*.012,1.631,-.112],.0018,0x512d26);
  }
  if(o.design!=="hero") stroke([-.026,1.601,-.099],[0,1.604,-.109],[.026,1.601,-.099],.0035,0x331716);
  if(o.look.hairStyle==='swept'){
    for(let i=0;i<330;i++){
      const a=rand()*Math.PI*1.13-.20, x=Math.cos(a), z=Math.sin(a);
      stroke([.062*x,1.739,.065*z],[.124*x,1.73,.131*z],
        [.086*x,1.59+.077*rand(),.089*z],.005+.009*rand(),i%3?0x382820:0x56443b);
    }
    for(let i=0;i<180;i++){
      const a=rand()*Math.PI, x=Math.cos(a), z=Math.sin(a);
      stroke([.012*x,1.783,.02*z],[.126*x,1.784,.14*z],
        [.10*x,1.647+.055*rand(),.101*z],.007+.005*rand(),i%3?0x2a211e:0x493a30);
    }
    for(let i=0;i<460;i++){
      const x=rand()*2-1, s=Math.sign(x+.33), edge=Math.abs(x);
      const shade=[0x201818,0x42322b,0x654e40,0x322427,0x887568][i%5];
      stroke([-.032+.055*x,1.762+rand()*.018,-.015-rand()*.042],
        [.086*x,1.762+rand()*.05,-.147+.045*edge],
        [.079*x+.024*s,1.721-rand()*.042-.055*edge**4,-.115+.073*edge**3],
        .001+rand()*.005,shade);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
  geo.setIndex(indices); geo.computeVertexNormals();
  const details=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:.84}));
  J.head.add(details);
}

// Anchor the lips to the curved muzzle. Width, aperture and gaze are evaluated
// from film time, including on reverse seeks and when switching to the stunt rig.
function expressionRig(head,hp,eyes) {
  const mouth = new THREE.Group();
  head.add(mouth);
  mouth.position.set(0,1.602-hp[1],0);
  const lip = new THREE.MeshStandardMaterial({color:0x553836,roughness:.91});
  const opening = new THREE.MeshBasicMaterial({color:0x210e10});
  const parts=[];
  for(const band of [-1,0,1]){
    const g=new THREE.PlaneGeometry(1,1,24,1);
    const m=band?lip:opening;
    m.side=THREE.DoubleSide;
    const strip=new THREE.Mesh(g,m);
    strip.frustumCulled=false;
    mouth.add(strip);
    parts.push({band,g});
  }
  for(const {iris} of eyes){
    const pupil=new THREE.Mesh(new THREE.CircleGeometry(.0034,20),new THREE.MeshBasicMaterial({color:0x08070b}));
    pupil.position.z=.00015;
    iris.add(pupil);
    const glint=new THREE.Mesh(new THREE.CircleGeometry(.00085,10),new THREE.MeshBasicMaterial({color:new THREE.Color(1.15,1.25,1.4)}));
    glint.position.set(.0019,.002,.0003);
    iris.add(glint);
  }
  const blinkTimes=[7.72,59.72,78.91,148.32,196.84,208.42,214.32,223.16,245.82];
  return t=>{
    const pulse=(center,width)=>Math.exp(-(((t-center)/width)**2));
    const blink=Math.max(...blinkTimes.map(b=>pulse(b,.059)),pulse(3.9,.052));
    const gasp=pulse(78.55,.47)+pulse(60.12,.34)+pulse(223.54,.56);
    const open=.001+.0015*(1+Math.sin(7*t))+.009*gasp+.006*pulse(207.87,.6)+.005*pulse(245.43,.6);
    const gaze=.0024*pulse(60,.7)-.0018*pulse(207.6,.6)+.00085*Math.tanh(5*Math.sin(t*3));
    for(const {scl,iris} of eyes){
      iris.position.x=scl.position.x+gaze;
      iris.position.y=scl.position.y-.0008+.0012*pulse(245.5,1);
      iris.scale.y=scl.scale.y=(.84+.15*gasp)*(1-.97*blink);
    }
    for(const {band,g} of parts){
      const p=g.attributes.position;
      for(let j=0;j<p.count;j++){
        const x=(j%25)/12-1, arch=Math.sqrt(1-x*x);
        const side=j<25?1:-1;
        const edge=band?band*(open*.5+.0018+side*band*.0018):side*open*.5;
        const y=arch*(edge-open*.34)+.001*x-.001*Math.exp(-x*x*32);
        p.setXYZ(j,x*(.022-.005*gasp),y,-.107+.008*x*x+(band?0:.0003));
      }
      p.needsUpdate=true;
      g.computeVertexNormals();
    }
  };
}

