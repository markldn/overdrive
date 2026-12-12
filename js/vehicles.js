// Procedural vehicle fleet + deterministic race choreography (pure function of t, scrubbable).
// Car local frame: X right, Y up, -Z forward (nose at -Z). Metres. three@0.170.0
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------- math helpers
export function rng(seed) { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Monotone cubic (Fritsch-Carlson) through [[x,y]...]; no overshoot, clamps outside.
export function curve1(keys) {
  const n = keys.length, X = keys.map(k => k[0]), Y = keys.map(k => k[1]);
  if (n === 1) return () => Y[0];
  const d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (Y[i + 1] - Y[i]) / (X[i + 1] - X[i]);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return x => {
    if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1];
    let i = 0; while (x > X[i + 1]) i++;
    const h = X[i + 1] - X[i], t = (x - X[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

// ---------------------------------------------------------------- textures (canvas, procedural)
function canvasTex(w, h, draw, srgb = false, repeat = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat);
  t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
let TEX = null;
function textures() {
  if (TEX) return TEX;
  const R = rng(7);
  TEX = {
    brushed: canvasTex(1024, 256, (g, w, h) => {        // streaks along u (car length) -> roughness
      g.fillStyle = '#6a6a6a'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 2600; i++) { const y = R() * h, v = 80 + R() * 70 | 0; g.strokeStyle = `rgba(${v},${v},${v},${0.25 + R() * 0.4})`; g.lineWidth = 0.5 + R(); g.beginPath(); const x = R() * w; g.moveTo(x, y); g.lineTo(x + 80 + R() * 500, y + (R() - .5) * 1.2); g.stroke(); }
    }, false, [2, 3]),
    flake: canvasTex(256, 256, (g, w, h) => {           // metallic flake bump
      const im = g.createImageData(w, h); for (let i = 0; i < im.data.length; i += 4) { const v = 118 + (R() * 20 | 0); im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } g.putImageData(im, 0, 0);
    }, false, [20, 20]),
    grime: canvasTex(512, 512, (g, w, h) => {           // roughness variation, dirt low on body
      g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 900; i++) { const v = 90 + R() * 120 | 0; g.fillStyle = `rgba(${v},${v},${v},0.12)`; g.beginPath(); g.arc(R() * w, R() * h, 2 + R() * 30, 0, 7); g.fill(); }
    }, false, [1, 1]),
    tread: canvasTex(64, 512, (g, w, h) => {
      g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, w, h); g.fillStyle = '#202020';
      for (let y = 0; y < h; y += 16) { g.fillRect(0, y, w * 0.45, 5); g.fillRect(w * 0.55, y + 8, w * 0.45, 5); }
      g.fillRect(w * 0.47, 0, w * 0.06, h);
    }, false, [1, 1]),
  };
  return TEX;
}

// ---------------------------------------------------------------- materials
export function makeMaterials() {
  const T = textures();
  const paint = (hex, o = {}) => new THREE.MeshPhysicalMaterial({
    color: hex, metalness: o.metal ?? 0.45, roughness: o.rough ?? 0.32, clearcoat: 1, clearcoatRoughness: 0.035,
    bumpMap: T.flake, bumpScale: 0.004, roughnessMap: T.grime, envMapIntensity: 1.1, ...o.extra,
  });
  return {
    paint,
    steel: () => new THREE.MeshPhysicalMaterial({ color: 0xa4a8ac, metalness: 1, roughness: 0.22, roughnessMap: T.brushed,
      anisotropy: 0.85, anisotropyRotation: 0, clearcoat: 0.15, clearcoatRoughness: 0.2, envMapIntensity: 1.25 }),
    glass: () => new THREE.MeshPhysicalMaterial({ color: 0x0b0f14, metalness: 0.2, roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.02,
      envMapIntensity: 1.6, reflectivity: 0.9, transparent: true, opacity: 0.32, depthWrite: false }),   // see-through: reference shoots faces through the windshield
    rubber: new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.92, metalness: 0, bumpMap: T.tread, bumpScale: 0.01 }),
    black: new THREE.MeshStandardMaterial({ color: 0x0c0c0d, roughness: 0.6, metalness: 0.3 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.45, metalness: 0.9 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.07, metalness: 1, envMapIntensity: 1.5 }),
    rim: new THREE.MeshPhysicalMaterial({ color: 0x9a9da2, roughness: 0.22, metalness: 1, clearcoat: 0.6 }),
    caliper: new THREE.MeshStandardMaterial({ color: 0xb01818, roughness: 0.35, metalness: 0.3 }),
    head: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e0, emissiveIntensity: 6, roughness: 0.1 }),
    headBlue: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xbfe2ff, emissiveIntensity: 7, roughness: 0.1 }),
    tail: new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff1010, emissiveIntensity: 5, roughness: 0.2 }),
    amber: new THREE.MeshStandardMaterial({ color: 0x402000, emissive: 0xff8a10, emissiveIntensity: 3, roughness: 0.2 }),
    neonBlue: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 0.75, 3.2), toneMapped: false }),
    neonGreen: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.35, 3.4, 0.6), toneMapped: false }),
    neonRed: new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 0.2, 0.15), toneMapped: false }),
    glowBlueAdd: new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.45, 1.6), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    suit: new THREE.MeshPhysicalMaterial({ color: 0x1c1d22, roughness: 0.5, metalness: 0.1, sheen: 1, sheenColor: 0x444455, sheenRoughness: 0.5 }),
    suitRed: new THREE.MeshPhysicalMaterial({ color: 0x8a0d12, roughness: 0.45, clearcoat: 0.6 }),
    visor: new THREE.MeshPhysicalMaterial({ color: 0x050505, roughness: 0.02, metalness: 0.8, clearcoat: 1 }),
  };
}

// ---------------------------------------------------------------- loft body generator
// Body cross-sections along u (0 = nose, 1 = tail). Each ring: upper superellipse from belt to top
// (narrowed by `taper`), lower superellipse from belt down to bottom (tucked by `tuck`). Wheel arches raise bottom.
// spec: {L, z0 (centre offset), N, M, top, belt, bot, hw, taper, tuck, n, nLow, arches:[{z,y,r}], caps}
function evalK(v, u) { return typeof v === 'function' ? v(u) : (Array.isArray(v) ? (v._f || (v._f = curve1(v)))(u) : v); }
export function loft(spec) {
  const N = spec.N ?? 140, M = spec.M ?? 56, L = spec.L, z0 = spec.z0 ?? 0;
  const pos = new Float32Array((N + 1) * (M + 1) * 3), uv = new Float32Array((N + 1) * (M + 1) * 2);
  const ringMaxX = new Float32Array(N + 1), rows = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, z = z0 - L / 2 + u * L;
    const top = evalK(spec.top, u), belt = evalK(spec.belt, u), hw = evalK(spec.hw, u);
    let bot = evalK(spec.bot, u);
    for (const a of spec.arches || []) { const dz = z - a.z; if (Math.abs(dz) < a.r) bot = Math.max(bot, a.y + Math.sqrt(a.r * a.r - dz * dz)); }
    bot = Math.min(bot, belt - 0.02);
    const taper = evalK(spec.taper ?? 1, u), tuck = evalK(spec.tuck ?? 0.92, u), n = evalK(spec.n ?? 5, u), nl = evalK(spec.nLow ?? n, u);
    rows.push({ top, belt, bot, hw });
    let mx = 0;
    for (let j = 0; j <= M; j++) {
      const th = -Math.PI / 2 + (j / M) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      const up = s >= 0, e = 2 / (up ? n : nl);
      const px = Math.sign(c) * Math.pow(Math.abs(c), e), py = Math.sign(s) * Math.pow(Math.abs(s), e);
      let x, y;
      if (up) { y = belt + (top - belt) * py; x = hw * px * lerp(1, taper, Math.pow(py, 1.4)); }
      else { y = belt + (belt - bot) * py; x = hw * px * lerp(1, tuck, -py); }
      const k = (i * (M + 1) + j) * 3; pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      uv[(i * (M + 1) + j) * 2] = u * L * 0.5; uv[(i * (M + 1) + j) * 2 + 1] = j / M * 3;
      mx = Math.max(mx, Math.abs(x));
    }
    ringMaxX[i] = mx;
  }
  const idx = [], idx2 = [];
  const pick = spec.classify; // optional (i,j,center,normal)->0|1 material
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), Dv = new THREE.Vector3(), nrm = new THREE.Vector3(), cen = new THREE.Vector3();
  const P = (i, j, v) => v.fromArray(pos, (i * (M + 1) + j) * 3);
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * (M + 1) + j, b = a + M + 1, c = b + 1, d = a + 1;
    let g = 0;
    if (pick) {
      P(i, j, A); P(i + 1, j, B); P(i + 1, j + 1, C); P(i, j + 1, Dv);
      cen.copy(A).add(B).add(C).add(Dv).multiplyScalar(0.25);
      nrm.subVectors(C, A).cross(new THREE.Vector3().subVectors(B, Dv)).normalize();
      g = pick({ u: (i + 0.5) / N, v: (j + 0.5) / M, c: cen, n: nrm, maxX: (ringMaxX[i] + ringMaxX[i + 1]) / 2, row: rows[i] });
    }
    (g ? idx2 : idx).push(a, d, b, b, d, c);
  }
  // caps: fan to ring centroid at both ends
  const extra = [], cap = (i, flip) => {
    const cx = 0, base = (N + 1) * (M + 1) + extra.length / 3; let cy = 0, cz = 0;
    for (let j = 0; j < M; j++) { cy += pos[(i * (M + 1) + j) * 3 + 1]; cz = pos[(i * (M + 1) + j) * 3 + 2]; }
    extra.push(cx, cy / M, cz);
    for (let j = 0; j < M; j++) { const a = i * (M + 1) + j, b = a + 1; flip ? idx.push(base, a, b) : idx.push(base, b, a); }
  };
  if (spec.caps !== false) { cap(0, false); cap(N, true); }
  const all = new Float32Array(pos.length + extra.length); all.set(pos); all.set(extra, pos.length);
  const uvAll = new Float32Array(all.length / 3 * 2); uvAll.set(uv);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(all, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvAll, 2));
  geo.setIndex([...idx, ...idx2]);
  geo.addGroup(0, idx.length, 0); geo.addGroup(idx.length, idx2.length, 1);
  geo.computeVertexNormals();
  addLengthTangents(geo);
  geo.userData.rows = rows; geo.userData.N = N; geo.userData.M = M;
  return geo;
}
// tangent = car length axis projected on the surface (brush direction for anisotropy)
function addLengthTangents(geo) {
  const n = geo.attributes.normal, cnt = n.count, t = new Float32Array(cnt * 4), v = new THREE.Vector3(), N = new THREE.Vector3();
  for (let i = 0; i < cnt; i++) {
    N.fromBufferAttribute(n, i); v.set(0, 0, 1).addScaledVector(N, -N.z);
    if (v.lengthSq() < 1e-4) v.set(1, 0, 0).addScaledVector(N, -N.x);
    v.normalize(); t[i * 4] = v.x; t[i * 4 + 1] = v.y; t[i * 4 + 2] = v.z; t[i * 4 + 3] = 1;
  }
  geo.setAttribute('tangent', new THREE.BufferAttribute(t, 4));
}
// glass classifier for a cabin loft: roof + pillars = body (0), windows = glass (1)
function glassClassifier(o = {}) {
  const u0 = o.u0 ?? 0.16, u1 = o.u1 ?? 0.86, bpil = o.bPillar ?? 0.5;
  return ({ u, c, n, maxX, row }) => {
    if (n.y > (o.roofNy ?? 0.82)) return 0;
    if (Math.abs(n.x) > 0.55) {
      if (u < u0 || u > u1 || Math.abs(u - bpil) < 0.025) return 0;
      return c.y > row.belt + 0.05 && c.y < row.top - 0.06 ? 1 : 0;
    }
    return Math.abs(c.x) < maxX * (o.frame ?? 0.8) && c.y > row.belt + 0.03 ? 1 : 0;
  };
}

// ---------------------------------------------------------------- wheels
function tyreGeo(r, w, rimR, lugs = 0) {
  const pts = [], sh = Math.min(0.06, w * 0.18);
  const prof = [[rimR, -w / 2 + 0.01], [r - sh * 1.6, -w / 2], [r - sh * 0.5, -w / 2 + sh * 0.25], [r, -w / 2 + sh],
    [r, -w * 0.18], [r - 0.012, -w * 0.15], [r - 0.012, -w * 0.11], [r, -w * 0.08], [r, w * 0.08], [r - 0.012, w * 0.11], [r - 0.012, w * 0.15], [r, w * 0.18],
    [r, w / 2 - sh], [r - sh * 0.5, w / 2 - sh * 0.25], [r - sh * 1.6, w / 2], [rimR, w / 2 - 0.01]];
  for (const [a, b] of prof) pts.push(new THREE.Vector2(a, b));
  const g = new THREE.LatheGeometry(pts, lugs ? 128 : 72);
  if (lugs) { // chevron lugs: push tread verts out in blocks
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const rr = Math.hypot(v.x, v.z);
      if (rr > r - 0.02) { const ang = Math.atan2(v.z, v.x), ph = (ang / (Math.PI * 2)) * lugs + Math.abs(v.y) / w * 1.2; const on = (ph - Math.floor(ph)) < 0.5 ? 1 : 0; const s = (rr + on * 0.05) / rr; p.setXYZ(i, v.x * s, v.y, v.z * s); }
    }
    g.computeVertexNormals();
  }
  g.rotateZ(Math.PI / 2); // lathe axis Y -> X
  return g;
}
function makeWheel(M, o) {
  const { r, w, style = 'spoke', spokes = 5, rimMat = M.rim } = o;
  const rimR = o.rimR ?? r * 0.68;
  const g = new THREE.Group(), spin = new THREE.Group(); g.add(spin);
  const tyre = new THREE.Mesh(tyreGeo(r, w, rimR, o.lugs || 0), M.rubber); tyre.castShadow = true; spin.add(tyre);
  const side = o.side ?? 1; // +1 wheel on right (face +X)
  if (style !== 'none') {
    // barrel + dished face
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(rimR, rimR, w * 0.9, 48, 1, true), M.darkMetal); barrel.rotation.z = Math.PI / 2; spin.add(barrel);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(rimR, 0.012, 8, 64), rimMat); lip.rotation.y = Math.PI / 2; lip.position.x = side * w * 0.42; spin.add(lip);
    const face = new THREE.Group(); face.position.x = side * w * 0.3; spin.add(face);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.22, rimR * 0.26, 0.06, 24), rimMat); hub.rotation.z = Math.PI / 2; face.add(hub);
    if (style === 'fins') {
      cyl(M.darkMetal,rimR*.97,rimR*.97,.025,-side*.027,0,0,face,'x',56);
      for(let i=0;i<32;i++){
        const fin=box(rimMat,.03,rimR*.73,.009,0,0,0,face);
        fin.geometry.translate(0,rimR*.605,0);
        fin.rotation.x=i*Math.PI/16;
      }
      cyl(M.darkMetal,.041,.041,.014,side*.031,0,0,face,'x');
    } else if (style === 'spoke' || style === 'turbo') {
      const n = style === 'turbo' ? 12 : spokes;
      for (let k = 0; k < n; k++) {
        const sp = new THREE.Mesh(new THREE.BoxGeometry(0.035, rimR * 0.82, style === 'turbo' ? 0.05 : 0.08), rimMat);
        sp.geometry.translate(0, rimR * 0.5, 0); sp.rotation.x = (k / n) * Math.PI * 2; if (style === 'turbo') sp.rotation.y = 0.35;
        face.add(sp);
      }
    } else if (style === 'disc') {
      const d = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.98, rimR * 0.98, 0.03, 48), rimMat); d.rotation.z = Math.PI / 2; face.add(d);
      for (let k = 0; k < 8; k++) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 12), M.black); h.rotation.z = Math.PI / 2; h.position.set(side * 0.01, Math.cos(k * 0.785) * rimR * 0.62, Math.sin(k * 0.785) * rimR * 0.62); face.add(h); }
    }
    const studs=style==='fins'?4:5;
    for (let k = 0; k < studs; k++) { const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6), M.chrome); nut.rotation.z = Math.PI / 2; nut.position.set(side * 0.03, Math.cos(k * Math.PI*2/studs) * rimR * 0.15, Math.sin(k * Math.PI*2/studs) * rimR * 0.15); face.add(nut); }
    // brake disc + caliper (not spinning)
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(rimR * 0.85, rimR * 0.85, 0.025, 40), M.darkMetal); disc.rotation.z = Math.PI / 2; disc.position.x = -side * 0.02; spin.add(disc);
    if (!o.noCaliper) { const cal = new THREE.Mesh(new THREE.BoxGeometry(0.07, rimR * 0.5, 0.12), M.caliper); cal.position.set(-side * 0.0, rimR * 0.62, -rimR * 0.3); cal.rotation.x = -0.5; g.add(cal); }
  }
  g.userData = { r, spin };
  return g;
}

// ---------------------------------------------------------------- small parts
function limb(m, r, a, b, p) { const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A); const c = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, d.length()), 6, 14), m); c.position.copy(A).add(B).multiplyScalar(0.5); c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); p.add(c); return c; }
const box = (m, w, h, d, x = 0, y = 0, z = 0, p) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; (p && p.add(b)); return b; };
const cyl = (m, r1, r2, h, x = 0, y = 0, z = 0, p, axis = 'y', seg = 24) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m); if (axis === 'z') c.rotation.x = Math.PI / 2; if (axis === 'x') c.rotation.z = Math.PI / 2; c.position.set(x, y, z); c.castShadow = true; p && p.add(c); return c; };
function rbox(m, w, h, d, r, x, y, z, p) { // rounded box via loft of superellipse rings
  const geo = loft({ L: d, N: 8, M: 24, top: h, belt: h / 2, bot: 0, hw: w / 2, n: 8, taper: 1, tuck: 1 });
  const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y - h / 2, z); p && p.add(mesh); return mesh;
}
function mirror(M, mat, x, y, z, p) { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); box(mat, 0.05, 0.03, 0.08, -Math.sign(x) * 0.04, -0.02, 0, g); const h = rbox(mat, 0.16, 0.1, 0.07, 0, Math.sign(x) * 0.06, 0.02, 0, g); const gl = box(M.chrome, 0.13, 0.075, 0.01, Math.sign(x) * 0.06, 0.02, 0.036, g); return g; }
let GLOWTEX = null;
function underGlow(mat, w, l, y, p) {
  GLOWTEX ??= canvasTex(128, 256, (g, W, H) => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.filter = 'blur(18px)'; g.fillStyle = '#fff'; g.fillRect(30, 40, W - 60, H - 80); }, true);
  mat.map = GLOWTEX; mat.color.multiplyScalar(1); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), mat); m.rotation.x = -Math.PI / 2; m.position.y = y; m.renderOrder = 2; p.add(m); return m; }

// ---------------------------------------------------------------- vehicle builders
// Every builder returns {root, body, wheels:[{g, front, side}], lights:{}, glow:[], dims:{L,W,H}, crumple: [mesh]}
// Merge static meshes by material (draw-call budget). keep = meshes/groups that must stay separate.
function bake(group, keep = new Set()) {
  group.updateMatrixWorld(true); const inv = group.matrixWorld.clone().invert(), buckets = new Map(), rm = [];
  const walk = o => { for (const ch of [...o.children]) { if (keep.has(ch)) continue; if (ch.isMesh && !Array.isArray(ch.material)) { (buckets.get(ch.material) || buckets.set(ch.material, []).get(ch.material)).push(ch); rm.push(ch); } walk(ch); } };
  walk(group);
  for (const [mat, list] of buckets) {
    if (list.length < 2) continue;
    const geos = list.map(m => { let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld)); return g; });
    const merged = mergeGeometries(geos); if (mat.anisotropy) addLengthTangents(merged);
    const mesh = new THREE.Mesh(merged, mat); mesh.castShadow = mesh.receiveShadow = true; group.add(mesh);
    for (const m of list) m.parent.remove(m);
  }
}
function finish(o) {
  const keep = new Set([...(o.crumple || []), ...(o.glow || []), ...(o.rider ? [o.rider] : []), ...(o.doorsG || [])]);
  bake(o.body, keep); for (const w of o.wheels) bake(w.g.userData.spin); o.root.traverse(m => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } }); return o; }

  // dark cabin interior so in-car shots read like the reference (headliner, dash with indicator lights, wheel, seats, door cards)
function buildCabin(B,doors) {
    const dk = new THREE.MeshStandardMaterial({ color: 0x141312, roughness: 0.8, side: THREE.DoubleSide });
    const add = (g, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); B.add(o); return o; };
    add(new THREE.PlaneGeometry(.38, .84), dk, 0, 1.107, .22, Math.PI / 2);                  // headliner
    add(new THREE.BoxGeometry(1.45, 0.22, 0.2), dk, 0, 0.74, -0.74);                           // dash (shallow so face cameras sit behind it)
    const fill = new THREE.PointLight(0xe4eeff, 0.265, 1.4, 2); fill.position.set(-0.09, 1.03, -0.20); B.add(fill);   // window light on the driver's face
    for (let i = 0; i < 12; i++) { const c = [0xff2010, 0x20ff60, 0xffa010][i % 3]; add(new THREE.BoxGeometry(0.028, 0.016, 0.01), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2.2), toneMapped: false }), 0.08 + (i % 6) * 0.05, 0.8 + Math.floor(i / 6) * 0.03, -0.635); }
    add(new THREE.TorusGeometry(0.16, 0.018, 8, 32), dk, -0.36, 0.74, -0.297, -0.42);           // steering wheel
    add(new THREE.CylinderGeometry(.052,.049,.12,24),dk,-.36,.74,-.31,Math.PI/2-.42);
    for(const angle of [0,Math.PI,Math.PI*1.5]){
      const x=.079*Math.cos(angle),y=.079*Math.sin(angle);
      add(new THREE.BoxGeometry(.151,.028,.022),dk,-.36+x,.74+y*.91,-.297-y*.408,-.42,0,angle);
    }
    for (const x of [-.36,.36]) {
      const pad=add(new THREE.SphereGeometry(1,24,16),dk,x,.918,.406);
      pad.scale.set(.18,.12,.08);
    }
    const trim=new THREE.MeshStandardMaterial({color:0x393631,metalness:.65,roughness:.36});
    for(const side of [-1,1]){
      const door=doors[side<0?'l':'r'];
      const firstPart=B.children.length;
      add(new THREE.BoxGeometry(.424,.022,.799),dk,side*.41,1.108,.219);
      add(new THREE.BoxGeometry(.094,.052,.21),trim,side*.43,1.073,.23);
      add(new THREE.BoxGeometry(.038,.033,1.26),trim,side*.697,.777,.05);
      add(new THREE.BoxGeometry(.033,.32,.034),dk,side*.663,.92,.19);
      add(new THREE.BoxGeometry(.031,.029,.87),dk,side*.653,1.008,-.23);
      add(new THREE.BoxGeometry(.031,.32,.035),dk,side*.65,.896,-.726,.68);
      add(new THREE.BoxGeometry(.046,.27,.038),dk,side*.65,.89,-.061);
      add(new THREE.BoxGeometry(.044,.032,.24),trim,side*.672,.691,.045);
      add(new THREE.PlaneGeometry(1.3,.42),dk,side*.7,.55,.05,0,Math.PI/2);
      if(door) for(const piece of B.children.slice(firstPart)) door.attach(piece);
    }
    add(new THREE.BoxGeometry(.23,.26,1.02),dk,0,.359,-.057);
    add(new THREE.BoxGeometry(.19,.035,.29),trim,0,.51,-.26);
    add(new THREE.CylinderGeometry(.013,.015,.15,12),trim,0,.586,-.28);
    add(new THREE.SphereGeometry(.037,16,12),dk,0,.67,-.28);
    add(new THREE.BoxGeometry(1.49,.72,.066),dk,0,.59,.63);
    for(const x of [-.36,.36]){
      for(let j=0;j<6;j++) add(new THREE.BoxGeometry(.374,.016,.028),trim,x,.47+j*.069,.304+j*.014,-.2);
      for(const s of [-1,1]){
        const bolster=add(new THREE.SphereGeometry(1,16,12),dk,x+.202*s,.63,.319,-.2);
        bolster.scale.set(.062,.253,.088);
      }
    }
    for (const x of [-0.36, 0.36]) { add(new THREE.BoxGeometry(0.5, 0.55, 0.12), dk, x, 0.62, 0.42, -0.2); add(new THREE.BoxGeometry(0.5, 0.12, 0.5), dk, x, 0.32, 0.18); }
    return fill;
  }

function buildDeLorean(M, o = {}) { // hero: DeLorean DMC-12 stainless wedge, L4.25 W1.86 H1.14, gullwing doors hinged at the roof
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const fz = -1.26, rz = 1.16, steel = M.steel();
  // panel gaps: door / hood / deck-lid seams as thin dark grooves in body space (shader, no extra geometry)
  steel.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBodyP;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvBodyP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBodyP;\nfloat seam(float v, float c){ return 1. - smoothstep(.0025, .006, abs(v - c)); }')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float g = 0.;
        g += seam(vBodyP.z, -0.62) * step(.28, vBodyP.y) * step(vBodyP.y, .86) * step(.5, abs(vBodyP.x));   // door front
        g += seam(vBodyP.z, 0.70) * step(.28, vBodyP.y) * step(vBodyP.y, .86) * step(.5, abs(vBodyP.x));    // door rear
        g += seam(vBodyP.z, -1.05) * step(.5, vBodyP.y) * step(abs(vBodyP.x), .75);                        // hood
        g += seam(vBodyP.z, 1.30) * step(.6, vBodyP.y) * step(abs(vBodyP.x), .75);                          // deck lid
        diffuseColor.rgb *= 1. - .82 * clamp(g, 0., 1.);
        // Road film and stone chips follow the brushed panels in local space.
        vec2 panelUV = vec2(vBodyP.z+vBodyP.x*.42,vBodyP.y);
        float dust = 1.-smoothstep(.26,.65,vBodyP.y);
        vec2 cell = floor(panelUV*vec2(71.,140.));
        float grit = fract(sin(dot(cell,vec2(41.47,23.13)))*13758.54);
        float wear = dust*(.12+.3*grit)+.3*step(.982,grit);
        diffuseColor.rgb *= 1.-.6*wear;`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor = min(1.,roughnessFactor+.29*wear);`);
  };
  steel.customProgramCacheKey = () => 'heroSteelSeams';
  // Dimensions in metres, origin at the road under the body centre.
  // Axles -1.26 / +1.16, tyre radii .309 / .334, shoulders .92, roof 1.14.
  // Separate fenders, door skins and glazing allow a real open cabin.
  steel.side=THREE.DoubleSide;
  const glass=M.glass(); glass.side=THREE.DoubleSide; glass.opacity=.45;
  const graphite=new THREE.MeshStandardMaterial({color:0x303338,metalness:.43,roughness:.43,side:THREE.DoubleSide});
  const black=M.black, wire=new THREE.MeshStandardMaterial({color:0x895033,metalness:.68,roughness:.42});
  const tube=(parent,mat,r,points)=>{
    const path=new THREE.CatmullRomCurve3(points.map(p=>new THREE.Vector3(...p)));
    const mesh=new THREE.Mesh(new THREE.TubeGeometry(path,points.length*5,r,7,false),mat);
    parent.add(mesh); return mesh;
  };
  // Each panel is one or more ruled strips with physical UVs and hard creases.
  function skin(parent,mat,rows) {
    const pos=[],uv=[],idx=[];
    for(const row of rows) for(const [x,y,z] of row) {pos.push(x,y,z);uv.push(z,x+y);}
    const n=rows[0].length;
    for(let i=1;i<rows.length;i++)for(let j=1;j<n;j++){
      const k=i*n+j; idx.push(k-n-1,k-n,k,k-n-1,k,k-1);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
    geo.setIndex(idx);geo.computeVertexNormals();addLengthTangents(geo);
    const mesh=new THREE.Mesh(geo,mat);parent.add(mesh);return mesh;
  }
  const quad=(p,m,a,b,c,d)=>skin(p,m,[[a,b],[d,c]]);
  const shoulder=curve1([[-2.08,.592],[-1.28,.701],[-.76,.736],[.65,.79],[1.28,.816],[2.075,.792]]);
  const width=curve1([[-2.08,.868],[-1.68,.923],[-.71,.918],[.7,.922],[1.55,.93],[2.075,.885]]);
  const tires=[{z:fz,r:.309,w:.195},{z:rz,r:.334,w:.235}];
  const doors={},doorsG=[],wheels=[],heads=[],seqLamps=[];
  const shellParts=[];
  for(const s of [-1,1]){
    const pt=(x,y,z)=>[x*s,y,z];
    const section=(z,bottom)=>{
      const w=width(z),h=shoulder(z);
      return [pt(w-.095,bottom,z),pt(w-.021,bottom+.062,z),pt(w,bottom+.47*(h-bottom),z),
        pt(w-.009,h-.044,z),pt(w-.038,h-.008,z),pt(w-.1,h,z)];
    };
    for(const {z,r,w} of tires){
      const front=z<0, radius=r+.048;
      const start=front?-2.08:.675,end=front?-.694:2.075;
      const arch=[],liner=[];
      for(let j=0;j<=96;j++){
        const a=Math.PI*j/96, zz=z-radius*Math.cos(a),y=r+radius*Math.sin(a);
        const outer=width(zz), high=shoulder(zz);
        arch.push([pt(outer-.017,y,zz),pt(outer+.004,y+.012,zz),
          pt(outer-.006,high-.018,zz),pt(outer-.032,high-.003,zz),pt(outer-.1,high,zz)]);
        liner.push([pt(outer-.016,y,zz),pt(.62,y,zz)]);
      }
      shellParts.push(skin(body,steel,arch));skin(body,graphite,liner);
      for(const [a,b] of [[start,z-radius],[z+radius,end]]){
        const rows=[];
        for(let i=0;i<=12;i++)rows.push(section(lerp(a,b,i/12),.192));
        shellParts.push(skin(body,steel,rows));
        box(black,.027,.063,b-a,s*(width((a+b)/2)+.002),.46,(a+b)/2,body);
      }
      const wheel=makeWheel(M,{r,w,style:'fins',rimR:front?.183:.199,side:s});
      wheel.position.set(s*(.898-w/2),r,z);root.add(wheel);
      wheels.push({g:wheel,front,side:s});
      // Conduits follow each arch and terminate at the sill.
      for(let k=0;k<2;k++){
        const line=[];
        for(let i=0;i<=14;i++){
          const a=Math.PI*i/14;
          line.push(pt(.938+.013*k,r+(radius+.012)*Math.sin(a),z-(radius+.009)*Math.cos(a)));
        }
        tube(body,k?graphite:M.rim,.011,line);
      }
      for(const a of [.33,1.22,2.1,2.82]){
        const clamp=box(black,.047,.049,.028,s*.943,r+radius*Math.sin(a),z-radius*Math.cos(a),body);
        clamp.rotation.x=a;
      }
    }
    box(graphite,.15,.106,1.61,s*.818,.186,.018,body);
    box(black,.042,.034,1.59,s*.904,.194,.018,body);
    for(let k=0;k<3;k++) tube(body,k===1?wire:black,.012,
      [pt(.938,.325,-.896),pt(.953,.222,-.768),pt(.935,.191+k*.024,-.48),
       pt(.935,.191+k*.024,.57),pt(.945,.31,.781)]);
    // Build in body coordinates, then move the entire assembly into hinge space.
    const hinge=new THREE.Group(),door=new THREE.Group();
    hinge.position.set(.196*s,1.137,.07);door.position.copy(hinge.position).negate();
    hinge.add(door);body.add(hinge);doorsG.push(hinge);doors[s>0?'r':'l']=hinge;
    const rows=[];
    for(let j=0;j<=30;j++)rows.push(section(lerp(-.689,.67,j/30),.242));
    skin(door,steel,rows);
    box(black,.026,.067,1.356,.931*s,.46,-.01,door);
    box(graphite,.029,.015,.159,.943*s,.485,.512,door);
    box(black,.043,.446,1.31,.799*s,.503,0,door);
    const a=pt(.834,.743,-.793),b=pt(.619,1.118,-.193),c=pt(.632,1.119,.643),d=pt(.828,.791,.672);
    quad(door,glass,a,b,c,d);
    for(const [from,to] of [[a,b],[b,c],[c,d],[d,a]])limb(black,.021,from,to,door);
    limb(black,.013,pt(.64,1.105,.439),pt(.823,.79,.446),door);
    // Small inset sliding window.
    tube(door,black,.008,[pt(.829,.752,-.52),pt(.742,.906,-.39),
      pt(.739,.934,-.30),pt(.753,.944,.328),pt(.781,.921,.398),pt(.827,.795,.43)]);
    quad(door,steel,b,pt(.2,1.14,-.2),pt(.2,1.14,.65),c);
    limb(steel,.026,b,a,door);limb(steel,.026,b,c,door);
    mirror(M,graphite,s*.926,.795,-.554,door);
    // Fixed rear sail, triangular quarter window and buttress.
    quad(body,steel,pt(.633,1.127,.65),pt(.767,.86,1.59),pt(.838,.79,1.59),pt(.835,.79,.679));
    quad(body,glass,pt(.672,1.079,.718),pt(.79,.854,1.34),pt(.82,.823,1.34),pt(.82,.814,.714));
    limb(black,.022,pt(.638,1.119,.66),pt(.818,.789,.68),body);
    tube(body,graphite,.034,[pt(.636,1.135,.66),pt(.752,.978,1.16),pt(.815,.855,1.66),pt(.86,.814,2.03)]);
    bake(door);
  }
  for(const s of [-1,1]){
    box(graphite,.69,.084,.32,s*.49,.242,-1.903,body);
    box(graphite,.69,.084,.42,s*.49,.242,1.83,body);
  }
  box(black,1.47,.085,3.54,0,.175,0,body);
  box(steel,.39,.038,.864,0,1.119,.223,body);
  // Shallow crown on bonnet, dark rubber seal around the windscreen.
  const bonnet=[];
  for(let i=0;i<=32;i++){
    const z=lerp(-2.08,-.78,i/32),h=shoulder(z),w=width(z)-.098;
    bonnet.push([[-w,h,z],[-.65,h+.006,z],[0,h+.015,z],[.65,h+.006,z],[w,h,z]]);
  }
  shellParts.push(skin(body,steel,bonnet));
  quad(body,glass,[-.828,.748,-.799],[-.617,1.12,-.2],[.617,1.12,-.2],[.828,.748,-.799]);
  for(const s of [-1,1]){
    limb(black,.016,[s*.82,.746,-.794],[s*.616,1.12,-.2],body);
    limb(black,.007,[s*.61,.755,-.792],[s*.05,.79,-.755],body);
    limb(graphite,.004,[s*.69,.61,-2.05],[s*.69,.75,-.81],body);
  }
  box(black,1.24,.037,.03,0,1.114,-.196,body);
  box(black,1.59,.046,.069,0,.741,-.782,body);
  // Urethane fascias, paired sealed beams and a chasing centre light.
  rbox(graphite,1.776,.37,.172,0,0,.406,-2.059,body);
  rbox(black,1.795,.09,.183,0,0,.387,-2.073,body);
  box(black,1.632,.14,.026,0,.507,-2.148,body);
  for(let i=0;i<6;i++)box(graphite,.716,.008,.024,0,.45+.022*i,-2.165,body);
  for(let i=0;i<7;i++){
    const m=M.tail.clone();
    box(m,.039,.023,.011,(i-3)*.052,.5,-2.185,body);
    seqLamps.push({m,k:i});
  }
  box(black,1.06,.086,.036,0,.287,-2.14,body);
  for(let j=0;j<20;j++)box(graphite,.012,.075,.025,(j-9.5)*.05,.29,-2.158,body);
  rbox(graphite,1.798,.542,.157,0,0,.514,2.045,body);
  box(black,1.82,.113,.19,0,.431,2.062,body);
  box(black,1.704,.197,.025,0,.622,2.125,body);
  box(M.rim,.306,.152,.035,0,.62,2.133,body);
  box(black,1.62,.054,.14,0,.229,2.045,body);
  const exhaust=[];
  const tail=M.tail.clone();tail.emissiveIntensity=.9;
  for(const s of [-1,1]){
    for(const x of [.488,.704]){
      box(M.rim,.203,.124,.022,s*x,.503,-2.166,body);
      heads.push(box(M.headBlue,.178,.098,.021,s*x,.503,-2.18,body));
      for(let j=-4;j<=4;j++)box(graphite,.002,.095,.006,s*x+.019*j,.503,-2.192,body);
    }
    box(M.amber,.142,.042,.022,.705*s,.315,-2.15,body);
    box(M.amber,.022,.04,.098,.897*s,.45,-1.92,body);
    for(let i=0;i<10;i++)for(let j=0;j<3;j++)
      box(i>=8?M.amber:i<2&&j===0?M.rim:tail,.055,.048,.018,s*(.236+i*.062),.565+j*.057,2.145,body);
    cyl(M.chrome,.048,.048,.176,s*.69,.234,2.096,body,'z');
    cyl(black,.039,.039,.003,s*.69,.234,2.186,body,'z');
    exhaust.push(new THREE.Vector3(s*.69,.234,2.19));
  }
  // Sloped rear screen, exposed power equipment, paired cooling stacks.
  box(graphite,1.64,.15,1.43,0,.727,1.38,body);
  for(let k=0;k<8;k++){
    const l=box(black,1.22,.024,.094,0,1.119-k*.033,.699+k*.071,body);
    l.rotation.x=.24;
  }
  for(const s of [-1,1]){
    const x=s*.48;
    const vent=box(graphite,.412,.322,.52,x,1.015,1.765,body);vent.rotation.x=-.24;
    box(black,.378,.265,.042,x,1.063,2.03,body).rotation.x=-.24;
    for(let i=0;i<7;i++){
      const blade=box(M.darkMetal,.375,.013,.105,x,.95+.038*i,2.065-.009*i,body);
      blade.rotation.x=.16;
    }
    for(let k=0;k<3;k++){
      cyl(M.rim,.048,.053,.29,s*(.322+.119*k),.929,1.352,body);
      cyl(black,.055,.055,.027,s*(.322+.119*k),1.04,1.352,body);
      tube(body,k===0?wire:black,.017,[[s*(.33+.12*k),1.07,1.36],[s*.54,1.105,1.26+k*.04],
        [s*.762,.982,1.22+k*.074],[s*.916,.821,1.06+k*.094],[s*.954,.665,.962+k*.041]]);
    }
    for(let i=0;i<5;i++)box(M.rim,.022,.096,.029,s*.779,.864,1.59+i*.087,body);
    tube(body,M.rim,.021,[[s*.94,.515,1.52],[s*.91,.72,1.83],[s*.827,.846,2.046],[s*.314,.838,2.099]]);
  }
  cyl(graphite,.244,.25,.112,0,.857,1.644,body);
  for(let i=0;i<6;i++)cyl(i%2?M.rim:black,.19,.19,.02,0,.92+i*.023,1.644,body);
  cyl(M.rim,.129,.15,.186,0,1.102,1.644,body);
  cyl(black,.153,.149,.032,0,1.202,1.644,body);
  const cabinLight=buildCabin(body,doors);
  const glow=underGlow(M.glowBlueAdd,2.27,4.6,.035,body);
  return finish({root,body,wheels,glow:[glow],lights:{heads,tail},exhaust,
    dims:{L:4.36,W:1.88,H:1.22},crumple:shellParts,paint:[steel],cabinLight,reflective:[steel,glass],doorsG,doors,seqLamps});
}

function buildSedan(M, o) { // generic param car: coupe/sedan/hatch/SUV/muscle
  const p = { L: 4.6, W: 1.84, H: 1.42, wb: 2.75, ry: 0.33, belt: 0.86, hood: 0.82, deck: 0.9, cabinL: 2.3, cabinZ: 0.15, roofW: 0.72, n: 5, color: 0x6a6f74, metal: 0.5, rough: 0.33, style: 'disc', round: false, ...o };
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const paint = M.paint(p.color, { metal: p.metal, rough: p.rough });
  const hw = p.W / 2, fz = -p.wb / 2 - (p.wbOff || 0), rz = p.wb / 2 - (p.wbOff || 0);
  const shell = loft({
    L: p.L, N: 150, M: 56,
    top: [[0, p.hood - 0.22], [0.03, p.hood - 0.04], [0.08, p.hood], [0.3, p.hood + 0.03], [0.75, p.deck], [0.96, p.deck - 0.03], [1, p.deck - 0.2]],
    belt: [[0, p.hood - 0.28], [0.1, p.belt - 0.1], [0.5, p.belt - 0.06], [1, p.deck - 0.24]], bot: [[0, 0.3], [0.06, 0.2], [0.9, 0.22], [1, 0.32]],
    hw: [[0, hw * (p.round ? 0.74 : 0.86)], [0.06, hw * 0.96], [0.4, hw], [0.9, hw * 0.98], [1, hw * (p.round ? 0.8 : 0.9)]], n: p.n, nLow: 3.5, taper: 0.88, tuck: 0.84,
    arches: [{ z: fz, y: p.ry, r: p.ry + 0.09 }, { z: rz, y: p.ry, r: p.ry + 0.09 }],
  });
  const sm = new THREE.Mesh(shell, paint); body.add(sm);
  const H = p.H;
  const cabin = loft({
    L: p.cabinL, z0: p.cabinZ, N: 80, M: 56,
    top: [[0, p.hood - 0.02], [0.3, H - 0.02], [0.4, H], [0.72, H - 0.01], [p.fastback ? 0.95 : 0.88, p.fastback ? p.deck + 0.05 : H - 0.1], [1, p.deck - 0.02]],
    belt: [[0, p.hood - 0.03], [1, p.deck - 0.03]], bot: p.hood - 0.15, hw: [[0, hw * 0.88], [0.5, hw * 0.86], [1, hw * 0.84]], taper: p.roofW, n: 4.5, tuck: 1,
    classify: glassClassifier({ u0: 0.3, u1: p.fastback ? 0.9 : 0.82, bPillar: 0.58 }),
  });
  const cm = new THREE.Mesh(cabin, [paint, M.glass()]); body.add(cm);
  const zf = -p.L / 2, zr = p.L / 2;
  // bumpers (chrome on muscle), grille, lights
  const bm = p.chromeBumper ? M.chrome : M.black;
  rbox(bm, p.W * 0.9, 0.12, 0.12, 0, 0, 0.36, zf + 0.08, body); rbox(bm, p.W * 0.9, 0.12, 0.12, 0, 0, 0.4, zr - 0.08, body);
  box(M.black, p.W * 0.5, 0.16, 0.04, 0, p.hood - 0.22, zf + 0.03, body);
  const heads = [];
  for (const s of [-1, 1]) {
    if (p.round) { for (const dx of [0.36, 0.6]) { const h = cyl(M.head, 0.075, 0.075, 0.03, s * hw * dx * 1.5 / 1.2, p.hood - 0.18, zf + 0.02, body, 'z', 20); heads.push(h); cyl(M.chrome, 0.09, 0.09, 0.02, s * hw * dx * 1.5 / 1.2, p.hood - 0.18, zf + 0.035, body, 'z', 20); } }
    else heads.push(box(M.head, hw * 0.42, 0.08, 0.03, s * hw * 0.66, p.hood - 0.16, zf + 0.06, body));
    box(M.tail, hw * 0.45, 0.09, 0.03, s * hw * 0.65, p.deck - 0.16, zr - 0.02, body);
    mirror(M, paint, s * (hw + 0.02), p.hood + 0.14, p.cabinZ - p.cabinL * 0.27, body);
    box(M.black, 0.006, 0.36, 0.006, s * (hw + 0.002), p.belt - 0.2, p.cabinZ - 0.35, body);
  }
  const tail = body.children.filter(c => c.material === M.tail);
  box(M.black, p.W * 0.8, 0.08, p.L * 0.72, 0, 0.2, 0, body);
  if (p.scoop) { const sc = rbox(M.black, 0.6, 0.12, 0.8, 0, 0, p.hood + 0.08, zf + 1.1, body); }
  if (p.spoiler) { box(M.black, p.W * 0.86, 0.025, 0.25, 0, p.deck + 0.22, zr - 0.2, body); for (const s of [-1, 1]) box(M.black, 0.03, 0.22, 0.12, s * p.W * 0.35, p.deck + 0.1, zr - 0.2, body); }
  const wheels = [];
  for (const [z, f] of [[fz, 1], [rz, 0]]) for (const s of [-1, 1]) {
    const w = makeWheel(M, { r: p.ry, w: p.tyreW || 0.22, style: p.style, side: s, rimMat: p.rimMat ? M[p.rimMat] : M.rim }); w.position.set(s * (hw - 0.12), p.ry, z); root.add(w); wheels.push({ g: w, front: !!f, side: s });
  }
  // 70s field props: police light bar, taxi roof sign + checker, sequential red light strips
  const seqLamps = [];
  if (p.lightBar) {
    box(M.black, p.W * 0.72, 0.05, 0.24, 0, H + 0.05, p.cabinZ, body);
    for (const s of [-1, 1]) { const m = M.tail.clone(); box(m, p.W * 0.32, 0.12, 0.2, s * p.W * 0.2, H + 0.11, p.cabinZ, body); seqLamps.push({ m, k: -1 }); }
    const gm = M.tail.clone(); box(gm, p.W * 0.5, 0.05, 0.03, 0, p.hood - 0.2, zf - 0.03, body); seqLamps.push({ m: gm, k: -1 });
  }
  if (p.taxi) {
    box(M.black, 0.52, 0.15, 0.26, 0, H + 0.08, p.cabinZ, body);
    box(new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.4 }), 0.48, 0.11, 0.22, 0, H + 0.09, p.cabinZ, body);
    for (const s of [-1, 1]) for (let k = 0; k < 8; k++) box(k % 2 ? M.black : M.chrome, 0.012, 0.09, 0.16, s * (hw + 0.005), p.belt - 0.12, -1.2 + k * 0.3, body);
  }
  if (p.seq) {
    for (let k = 0; k < 8; k++) {
      const m = M.tail.clone();
      box(m, 0.12, 0.06, 0.03, -0.63 + k * 0.18, p.deck - 0.14, zr - 0.02, body);
      box(m, 0.12, 0.06, 0.03, -0.63 + k * 0.18, p.hood - 0.26, zf - 0.03, body);
      seqLamps.push({ m, k });
    }
  }
  return finish({ root, body, wheels, glow: [], lights: { heads, tail }, exhaust: [new THREE.Vector3(0.4, 0.25, zr + 0.05)], dims: { L: p.L, W: p.W, H }, crumple: [sm, cm], paint: [paint], seqLamps });
}

function buildBike(M, o = {}) { // Art3mis-style red/maroon fully-faired sport bike, cast wheels. L 2.6, H 1.35
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const red = M.paint(0x8a0d12, { metal: 0.3, rough: 0.22 });
  const fz = -0.88, rz = 0.88, r = 0.34;
  const shell = loft({
    L: 2.6, N: 140, M: 48,
    top: [[0, 0.6], [0.06, 0.88], [0.16, 1.0], [0.3, 0.9], [0.45, 0.78], [0.6, 0.84], [0.78, 0.82], [0.92, 0.72], [1, 0.6]],
    belt: [[0, 0.5], [0.2, 0.66], [0.6, 0.6], [1, 0.6]], bot: [[0, 0.44], [0.15, 0.28], [0.5, 0.24], [0.85, 0.28], [1, 0.44]],
    hw: [[0, 0.1], [0.12, 0.26], [0.35, 0.24], [0.55, 0.2], [0.8, 0.22], [1, 0.09]], n: 3.2, nLow: 2.6, taper: 0.6, tuck: 0.7,
    arches: [{ z: fz, y: r, r: 0.4 }, { z: rz, y: r, r: 0.4 }],
  });
  const sm = new THREE.Mesh(shell, red); body.add(sm);
  // front fairing: headlight cowl + windscreen
  rbox(red, 0.3, 0.26, 0.26, 0, 0, 0.88, -1.16, body);
  box(M.black, 0.2, 0.1, 0.06, 0, 0.86, -1.3, body);
  const head = box(M.head, 0.16, 0.06, 0.03, 0, 0.86, -1.34, body);
  const ws = new THREE.Mesh(new THREE.SphereGeometry(0.26, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2.6), M.glass()); ws.scale.set(0.8, 0.95, 1.3); ws.position.set(0, 1.02, -0.86); ws.rotation.x = -0.5; body.add(ws);
  // Fork legs, rear swingarms, hand grips and tail support.
  for(const side of [-1,1]){
    limb(M.rim,.029,[side*.113,r,fz],[side*.113,.94,-.64],body);
    limb(M.darkMetal,.043,[side*.116,r,rz],[side*.154,.426,.16],body);
    limb(M.rubber,.022,[side*.21,1.032,-.68],[side*.345,1.032,-.68],body);
    cyl(M.rim,.058,.058,.035,side*.135,r,rz,body,'x');
    limb(M.black,.014,[side*.157,.984,-.86],[side*.19,1.026,-.66],body);
  }
  const saddle=new THREE.Mesh(new THREE.SphereGeometry(1,24,16),M.rubber);
  saddle.position.set(0,.84,.229);saddle.scale.set(.18,.056,.344);body.add(saddle);
  rbox(red,.278,.131,.478,0,0,.795,1.073,body);
  // tank shrouds
  for (const s of [-1, 1]) rbox(red, 0.16, 0.22, 0.7, 0, s * 0.2, 0.82, -0.25, body);
  // decals: white & black stripes on fairing sides (abstract, no logos)
  for (const s of [-1, 1]) { const st = box(M.black, 0.005, 0.05, 1.1, s * 0.26, 0.68, -0.2, body); const st2 = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.03, 0.8), new THREE.MeshStandardMaterial({ color: 0xe8e8e8, roughness: 0.4 })); st2.position.set(s * 0.265, 0.75, -0.3); body.add(st2); }
  const tail = box(M.tail, 0.16, 0.03, 0.03, 0, 0.84, 1.31, body);
  // rider: suit, red-striped jacket, helmet with visor, crouched
  const rider = new THREE.Group(); rider.position.set(0, 0.85, 0.1); body.add(rider);
  const cap = (m, rad, len, x, y, z, rx, rz = 0, p = rider) => { const c = new THREE.Mesh(new THREE.CapsuleGeometry(rad, len, 6, 14), m); c.position.set(x, y, z); c.rotation.set(rx, 0, rz); p.add(c); return c; };
  cap(M.suitRed, 0.17, 0.36, 0, 0.32, -0.05, -1.05);       // torso leaning forward
  for (const sd of [-1, 1]) {
    limb(M.suit, 0.065, [sd * 0.17, 0.44, -0.3], [sd * 0.24, 0.3, -0.55], rider); limb(M.suit, 0.055, [sd * 0.24, 0.3, -0.55], [sd * 0.25, 0.2, -0.78], rider); // arms to bars
    limb(M.suit, 0.095, [sd * 0.14, 0.12, 0.12], [sd * 0.24, 0.0, -0.28], rider); limb(M.suit, 0.075, [sd * 0.24, 0.0, -0.28], [sd * 0.2, -0.38, 0.18], rider); // thigh, shin
    limb(M.black, 0.05, [sd * 0.2, -0.4, 0.16], [sd * 0.2, -0.42, 0.34], rider); // boot
  }
  box(M.darkMetal, 0.7, 0.03, 0.03, 0, 1.03, -0.68, body); // handlebar
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 20), M.paint(0xe8e6e0, { metal: 0.1, rough: 0.2 })); helm.scale.set(1, 1.05, 1.15); helm.position.set(0, 0.55, -0.42); rider.add(helm);
  const vis = new THREE.Mesh(new THREE.SphereGeometry(0.152, 24, 12, -1.1, 2.2, 1.0, 0.8), M.visor); vis.scale.copy(helm.scale); vis.position.copy(helm.position); vis.rotation.y = Math.PI; rider.add(vis);
  const wheels = [];
  for (const [z, f] of [[fz, 1], [rz, 0]]) {
    const w = makeWheel(M, { r, w: 0.17, rimR: r * 0.7, style: 'spoke', spokes: 9, side: 1, rimMat: M.darkMetal, noCaliper: !f });
    for(const side of [-1,1]){
      const ring=new THREE.Mesh(new THREE.TorusGeometry(.244,.009,8,64),M.neonGreen);
      ring.rotation.y=Math.PI/2;ring.position.x=side*.09;w.add(ring);
    }
    w.position.set(0, r, z); root.add(w); wheels.push({ g: w, front: !!f, side: 0 });
  }
  return finish({ root, body, wheels, glow: [], lights: { heads: [head], tail: [tail] }, exhaust: [new THREE.Vector3(0, 0.42, 1.3)], dims: { L: 2.6, W: 0.72, H: 1.35 }, crumple: [sm], paint: [red], bike: true, rider });
}

function buildMonsterTruck(M, o = {}) { // lifted pickup on 1.66 m tyres. L 5.6 W 3.7 H 3.6
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const paint = M.paint(o.color ?? 0x1d4f6e, { metal: 0.6, rough: 0.3 });
  const r = 0.83, lift = 1.75, fz = -1.75, rz = 1.75;
  const cab = new THREE.Group(); cab.position.y = lift; body.add(cab);
  // period-correct flat-nose conventional 70s cab: vertical grille face, flat roof,
  // windshield plane at the nose (glasshouse hidden by people.js so the brute reads)
  const shell = loft({
    L: 5.3, N: 120, M: 48, top: [[0, 0.8], [0.03, 0.95], [0.12, 1.0], [0.6, 1.02], [1, 1.06]], belt: [[0, 0.5], [1, 0.7]], bot: 0.05,
    hw: [[0, 1.05], [0.05, 1.14], [1, 1.14]], n: 7, nLow: 6, taper: 0.96, tuck: 0.98,
  });
  cab.add(new THREE.Mesh(shell, paint));
  const cabin = loft({ L: 2.2, z0: -1.6, N: 60, M: 48, top: [[0, 0.98], [0.15, 1.5], [0.8, 1.55], [1, 1.5]], belt: [[0, 0.96], [1, 1.0]], bot: 0.9, hw: 1.02, taper: 0.9, n: 6, tuck: 1, classify: glassClassifier({ u0: 0.15, u1: 0.9, bPillar: 0.62 }) });
  cab.add(new THREE.Mesh(cabin, [paint, M.glass()]));
  // flat-nose face: chrome grille with vertical slats, round quad headlights, chrome bumper
  box(M.chrome, 1.9, 0.5, 0.06, 0, 0.78, -2.66, cab);
  for (let k = 0; k < 9; k++) box(M.black, 0.05, 0.46, 0.02, -0.8 + k * 0.2, 0.78, -2.7, cab);
  const heads = [];
  for (const s of [-1, 1]) for (const dx of [0.62, 0.86]) { heads.push(cyl(M.head, 0.09, 0.09, 0.04, s * dx, 1.06, -2.68, cab, 'z', 20)); cyl(M.chrome, 0.11, 0.11, 0.03, s * dx, 1.06, -2.66, cab, 'z', 20); }
  rbox(M.chrome, 2.2, 0.16, 0.14, 0, 0, 0.34, -2.74, cab);
  // vertical exhaust stacks behind the cab
  for (const s of [-1, 1]) cyl(M.chrome, 0.07, 0.07, 1.5, s * 1.05, 1.5, -0.35, cab, 'y', 16);
  // bed box opening (dark), roll bar, lights bar, bull bar
  box(M.black, 2.0, 0.05, 1.9, 0, 0.94, 1.55, cab);
  const bar = new THREE.Group(); cab.add(bar); for (const s of [-1, 1]) cyl(M.chrome, 0.05, 0.05, 0.8, s * 0.9, 1.35, 0.95, bar); cyl(M.chrome, 0.05, 0.05, 1.8, 0, 1.75, 0.95, bar, 'x');
  for (let k = 0; k < 5; k++) { heads.push(cyl(M.head, 0.08, 0.08, 0.06, -0.6 + k * 0.3, 1.66, -1.05, cab, 'z', 16)); }
  for (const s of [-1, 1]) { heads.push(box(M.head, 0.3, 0.12, 0.03, s * 0.75, 0.62, -2.66, cab)); }
  const tail = [-1, 1].map(s => box(M.tail, 0.12, 0.35, 0.03, s * 1.02, 0.65, 2.66, cab));
  const bull = new THREE.Group(); cab.add(bull); cyl(M.chrome, 0.06, 0.06, 2.1, 0, 0.3, -2.8, bull, 'x'); cyl(M.chrome, 0.06, 0.06, 2.1, 0, 0.7, -2.8, bull, 'x'); for (const s of [-1, 0, 1]) cyl(M.chrome, 0.05, 0.05, 0.5, s * 0.6, 0.5, -2.8, bull);
  // flames-ish livery stripe (abstract)
  for (const s of [-1, 1]) box(M.paint(0xd8a020, { metal: 0.3 }), 0.01, 0.12, 3.6, s * 1.125, 0.5, -0.3, cab);
  // chassis: rails, axles, 4-link, coilovers
  for (const s of [-1, 1]) box(M.darkMetal, 0.14, 0.22, 4.8, s * 0.55, lift - 0.15, 0, body);
  for (const z of [fz, rz]) {
    cyl(M.darkMetal, 0.12, 0.12, 2.6, 0, r, z, body, 'x'); box(M.darkMetal, 0.5, 0.45, 0.45, 0, r, z, body);
    for (const s of [-1, 1]) { const sh = cyl(M.chrome, 0.07, 0.07, 1.1, s * 0.9, r + 0.5, z + 0.25, body); sh.rotation.x = 0.2; cyl(M.caliper, 0.11, 0.11, 0.5, s * 0.9, r + 0.75, z + 0.3, body); }
    for (const s of [-1, 1]) { const l = box(M.darkMetal, 0.08, 0.08, 1.3, s * 0.4, r + 0.2, z * 0.7, body); l.rotation.x = Math.sign(z) * 0.3; }
  }
  const wheels = [];
  for (const [z, f] of [[fz, 1], [rz, 0]]) for (const s of [-1, 1]) {
    const w = makeWheel(M, { r, w: 0.95, rimR: 0.42, style: 'disc', side: s, lugs: 22, noCaliper: true, rimMat: M.chrome }); w.position.set(s * 1.35, r, z); root.add(w); wheels.push({ g: w, front: !!f, side: s });
  }
  return finish({ root, body, wheels, glow: [], lights: { heads, tail }, exhaust: [new THREE.Vector3(1.1, 2.6, 0.8), new THREE.Vector3(-1.1, 2.6, 0.8)], dims: { L: 5.8, W: 3.6, H: 3.7 }, crumple: [cab.children[0], cab.children[1]], paint: [paint], truck: true });
}

function buildOpenWheel(M, o = {}) { // single-seater: L 4.9 W 1.9 H 0.95
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const paint = M.paint(o.color ?? 0xe8e4dc, { metal: 0.3, rough: 0.25 }), accent = M.paint(o.accent ?? 0x1a3a8a, { metal: 0.4 });
  const fz = -1.55, rz = 1.45, rf = 0.33, rr = 0.36;
  const tub = loft({ L: 4.4, z0: 0.1, N: 140, M: 40, top: [[0, 0.28], [0.12, 0.42], [0.38, 0.62], [0.45, 0.66], [0.55, 0.84], [0.72, 0.72], [1, 0.5]], belt: [[0, 0.24], [0.4, 0.4], [1, 0.34]],
    bot: 0.1, hw: [[0, 0.1], [0.3, 0.22], [0.5, 0.32], [0.65, 0.42], [0.85, 0.3], [1, 0.2]], n: 3, nLow: 4, taper: 0.55, tuck: 0.9 });
  body.add(new THREE.Mesh(tub, paint));
  for (const s of [-1, 1]) { const pod = loft({ L: 1.6, z0: 0.5, N: 50, M: 32, top: [[0, 0.36], [0.3, 0.52], [1, 0.4]], belt: 0.33, bot: 0.12, hw: [[0, 0.16], [0.3, 0.22], [1, 0.16]], n: 4 }); const pm = new THREE.Mesh(pod, accent); pm.position.x = s * 0.48; body.add(pm); }
  const fw = box(accent, 1.85, 0.03, 0.42, 0, 0.12, -2.25, body); for (const s of [-1, 1]) box(accent, 0.03, 0.22, 0.5, s * 0.93, 0.2, -2.25, body);
  box(accent, 1.0, 0.04, 0.32, 0, 0.95, 2.15, body); box(accent, 1.0, 0.03, 0.22, 0, 0.84, 2.18, body); for (const s of [-1, 1]) box(accent, 0.03, 0.55, 0.55, s * 0.5, 0.75, 2.15, body);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 16), M.paint(0xffd020)); helm.position.set(0, 0.8, 0.05); body.add(helm);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 32, Math.PI), M.darkMetal); halo.position.set(0, 0.8, -0.05); halo.rotation.x = -Math.PI / 2 - 0.15; body.add(halo);
  const tail = [box(M.tail, 0.12, 0.08, 0.03, 0, 0.32, 2.35, body)];
  const wheels = [];
  for (const [z, f] of [[fz, 1], [rz, 0]]) for (const s of [-1, 1]) {
    const r = f ? rf : rr; const w = makeWheel(M, { r, w: f ? 0.3 : 0.38, rimR: 0.23, style: 'spoke', spokes: 10, side: s, rimMat: M.darkMetal }); w.position.set(s * 0.82, r, z); root.add(w); wheels.push({ g: w, front: !!f, side: s });
    // suspension wishbones
    for (const dy of [-0.06, 0.08]) { const wb = box(M.darkMetal, 0.62, 0.025, 0.04, s * 0.48, r + dy, z, body); wb.rotation.z = s * 0.1; }
  }
  return finish({ root, body, wheels, glow: [], lights: { heads: [], tail }, exhaust: [new THREE.Vector3(0, 0.5, 2.3)], dims: { L: 4.9, W: 1.9, H: 1.0 }, crumple: [body.children[0]], paint: [paint, accent] });
}

function buildArmoredVan(M, o = {}) { // armoured van with spikes: L 5.6 W 2.2 H 2.45
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const paint = M.paint(o.color ?? 0x3b3a33, { metal: 0.5, rough: 0.55 });
  const fz = -1.8, rz = 1.7, r = 0.42;
  const shell = loft({ L: 5.6, N: 120, M: 48, top: [[0, 1.1], [0.06, 1.45], [0.2, 2.2], [0.26, 2.38], [1, 2.42]], belt: [[0, 0.95], [0.25, 1.25], [1, 1.25]], bot: 0.35,
    hw: [[0, 1.0], [0.06, 1.08], [1, 1.1]], n: 9, nLow: 8, taper: 0.93, tuck: 0.98, arches: [{ z: fz, y: r, r: 0.52 }, { z: rz, y: r, r: 0.52 }],
    classify: ({ u, c, n }) => (u > 0.12 && u < 0.24 && c.y > 1.55 && c.y < 2.2 && Math.abs(c.x) < 0.88 && n.y < 0.9) ? 1 : 0 });
  const sm = new THREE.Mesh(shell, [paint, M.glass()]); body.add(sm);
  // armour plates (rivets), slit windows grilles, spikes
  const R = rng(11);
  for (const s of [-1, 1]) for (let k = 0; k < 5; k++) { const pl = box(M.darkMetal, 0.04, 0.6, 0.85, s * 1.12, 1.0 + (k % 2) * 0.08, -1.4 + k * 0.82, body); pl.rotation.y = (R() - 0.5) * 0.04; for (let q = 0; q < 4; q++) cyl(M.chrome, 0.018, 0.018, 0.02, s * 1.145, 0.75 + (q % 2) * 0.5 + (k % 2) * 0.08, -1.75 + k * 0.82 + (q > 1 ? 0.7 : 0), body, 'x', 8); }
  for (let k = 0; k < 7; k++) box(M.black, 1.7, 0.03, 0.03, 0, 1.6 + k * 0.08, -2.2, body).rotation.x = 0.6;
  const spikeG = new THREE.ConeGeometry(0.05, 0.38, 10); spikeG.rotateX(-Math.PI / 2);
  box(M.darkMetal, 2.25, 0.4, 0.2, 0, 0.6, -2.85, body);
  for (let k = 0; k < 9; k++) { const sp = new THREE.Mesh(spikeG, M.chrome); sp.position.set(-1.0 + k * 0.25, 0.6 + (k % 2) * 0.12, -3.1); body.add(sp); }
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const sp = new THREE.Mesh(spikeG, M.chrome); sp.rotation.y = -s * Math.PI / 2; sp.position.set(s * 1.3, 0.72, -1.6 + k * 0.62); body.add(sp); }
  const heads = [-1, 1].map(s => box(M.head, 0.25, 0.12, 0.03, s * 0.72, 0.95, -2.82, body));
  const tail = [-1, 1].map(s => box(M.tail, 0.1, 0.3, 0.03, s * 0.95, 1.2, 2.81, body));
  const roof = new THREE.Group(); body.add(roof); for (let k = 0; k < 4; k++) heads.push(cyl(M.amber, 0.07, 0.07, 0.07, -0.45 + k * 0.3, 2.5, -1.3, roof, 'z', 12));
  const wheels = [];
  for (const [z, f] of [[fz, 1], [rz, 0]]) for (const s of [-1, 1]) {
    const w = makeWheel(M, { r, w: 0.3, style: 'disc', side: s, rimMat: M.darkMetal, noCaliper: true }); w.position.set(s * 0.92, r, z); root.add(w); wheels.push({ g: w, front: !!f, side: s });
  }
  return finish({ root, body, wheels, glow: [], lights: { heads, tail }, exhaust: [new THREE.Vector3(0.6, 0.35, 2.85)], dims: { L: 5.9, W: 2.4, H: 2.5 }, crumple: [sm], paint: [paint] });
}

// ---------------------------------------------------------------- particles (smoke + sparks/fire)
const PVS = `attribute float size; attribute vec4 col; varying vec4 vC; uniform float uScale;
void main(){ vC = col; vec4 mv = modelViewMatrix * vec4(position,1.); gl_Position = projectionMatrix * mv; gl_PointSize = size * uScale / max(0.1,-mv.z); }`;
const PFS_SMOKE = `varying vec4 vC; void main(){ vec2 p = gl_PointCoord*2.-1.; float r = dot(p,p); if(r>1.) discard;
  float a = (1.-r); a*=a; float n = fract(sin(dot(floor(gl_PointCoord*6.), vec2(12.9,78.2)))*43758.5); gl_FragColor = vec4(vC.rgb*(0.85+0.3*n), vC.a*a); }`;
const PFS_ADD = `varying vec4 vC; void main(){ vec2 p = gl_PointCoord*2.-1.; float r = dot(p,p); if(r>1.) discard; float a = exp(-r*3.5); gl_FragColor = vec4(vC.rgb*a*vC.a, 1.); }`;
class Particles {
  constructor(scene, n, frag, blending) {
    this.n = n; this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grow = new Float32Array(n); this.base = new Float32Array(n * 4); this.drag = new Float32Array(n); this.grav = new Float32Array(n); this.i = 0;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('col', new THREE.BufferAttribute(this.col, 4)); g.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({ vertexShader: PVS, fragmentShader: frag, uniforms: { uScale: { value: 600 } }, transparent: true, depthWrite: false, blending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; scene.add(this.points);
  }
  emit(p, v, c, size, life, grow = 1, drag = 0.5, grav = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    this.pos.set([p.x, p.y, p.z], i * 3); this.vel.set([v.x, v.y, v.z], i * 3); this.base.set(c, i * 4); this.size[i] = size; this.life[i] = life; this.max[i] = life; this.grow[i] = grow; this.drag[i] = drag; this.grav[i] = grav;
  }
  clear() { this.life.fill(0); this.col.fill(0); this.points.geometry.attributes.col.needsUpdate = true; }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt; const k = i * 3, d = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= d; this.vel[k + 1] = this.vel[k + 1] * d - this.grav[i] * dt; this.vel[k + 2] *= d;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] += this.grow[i] * dt; const f = clamp(this.life[i] / this.max[i], 0, 1), q = i * 4;
      this.col[q] = this.base[q]; this.col[q + 1] = this.base[q + 1]; this.col[q + 2] = this.base[q + 2]; this.col[q + 3] = this.base[q + 3] * f * Math.min(1, (1 - f) * 8 + 0.2);
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = g.attributes.col.needsUpdate = g.attributes.size.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- choreography (pure functions of t)
// Coordinator timing (measured from the reference): grid 0-15, bridge 15-105, avenue 105-130, neon 130-150,
// elevated 150-230, finish 230-244.
export const START = 16.5;   // reference: green light 10.7 s, hologram burst + launch ~16.5 s
// Hero arc length keyed to reference beats (analysis/shots.json): off bridge 81, under elevated 90-108, avenue 108-132,
// lantern street 132-150, up onto the elevated track 151-153, beast smashes rival r10 at 203.3, hero hits the collapse 216.3, then on foot.
export const HERO_KEYS = [[0, 270], [16.5, 272], [18.5, 285], [23, 370], [28, 470], [37, 650], [42, 740], [58.5, 1020], [67, 1170], [81, 1420],
  [85, 1520], [90, 1640], [100, 1860], [103, 1930], [108, 2040], [120.6, 2330], [132, 2600], [140, 2780], [147, 2930], [151, 3060], [153, 3200],
  [161, 3380], [166, 3460], [176.5, 3640], [188, 3820], [195.8, 3950], [200.3, 4030], [203.3, 4085], [206.2, 4125], [209.4, 4180], [211.4, 4210], [213.6, 4245], [216.2, 4282], [217.2, 4286], [246, 4287]];
export const heroS = curve1(HERO_KEYS);
const LANES = [-8.25, -2.75, 2.75, 8.25];
// The dinosaur cannot keep pace with the race: it holds a slow-moving patch of the avenue.
export const dinoS = t => 2380 + clamp(t - 120, -10, 10) * 8;   // reference: dino stands in the avenue ahead of the hero ~120
export const raceTimeline = [
  { t: 16.5, type: 'start', id: 'all' },
  { t: 22, type: 'overtake', id: 'bike', target: 'hero' },
  { t: 27, type: 'overtake', id: 'racer', target: 'hero' },
  { t: 37.8, type: 'crush', id: 'r1', by: 'truck' },
  { t: 40.3, type: 'crush', id: 'r2', by: 'truck' },
  { t: 48, type: 'crash', id: 'r3', by: 'truck' },
  { t: 55.7, type: 'explode', id: 'r11' },
  { t: 87.2, type: 'explode', id: 'r12' },
  { t: 121.5, type: 'stomp', id: 'r4', by: 'dino' },
  { t: 126.3, type: 'stomp', id: 'r5', by: 'dino' },
  { t: 141, type: 'smash', id: 'r6', by: 'creature' },
  { t: 146, type: 'swipe', id: 'r7', by: 'creature' },
  { t: 161.5, type: 'land', id: 'r8', by: 'creature' },
  { t: 172.5, type: 'crash', id: 'muscle' },
  { t: 177, type: 'grab', id: 'r9', by: 'creature' },
  { t: 198, type: 'grab', id: 'racer', by: 'creature' },
  { t: 203.3, type: 'smash', id: 'r10', by: 'creature' },
  { t: 216.3, type: 'wreck', id: 'hero', by: 'trestle' },
  { t: 216, type: 'collapse', id: 'van', by: 'trestle' },
  { t: 221.92, type: 'eject', id: 'bike' },
  { t: 244, type: 'finish', id: 'hero' },
];
const crashOf = id => raceTimeline.find(e => e.id === id && ['crush', 'crash', 'explode', 'stomp', 'smash', 'swipe', 'land', 'grab', 'collapse', 'eject'].includes(e.type));

// Fleet spec: kind, builder options, grid slot (ds behind hero's start, lane), relative plan keys.
// plan.ds = [[t, metres ahead(+)/behind(-) of hero]], plan.x = [[t, lateral]]. Generated rivals get seeded wandering.
function fleetSpec() {
  const R = rng(1234);
  const pal = [0x7a1414, 0x1b1d22, 0x8c8a84, 0x2f4a3a, 0xb8860b, 0x23324a, 0x5b5f66, 0xd4d0c8, 0x6e2a5a, 0x9a5a18, 0x2b2b2b, 0x3d5a6c,
    0xd9a400, 0xeeeeea, 0x0d0d0f, 0xa31818, 0x2a6f73, 0xeeeeea, 0x101012];   // + taxi yellow, police white/black, classic red, teal
  const F = [
    { id: 'hero', kind: 'hero', grid: [0, 1] },
    { id: 'bike', kind: 'bike', grid: [0, 2],   // gap to the hero keyed to reference framings (bike beside the hero 58-74, 120-137, 173-188, 209-221)
      ds: [[16.5, 8], [19, 4], [22, 2], [25, 6], [40, 12], [50, 8], [58, 5], [64, 6], [70, 3], [74, 4], [80, 10], [93, 12], [99, 8], [110, 15], [120, 8], [130, 6], [137, 5], [150, 10], [175, 6], [188, 10], [205, 8], [211, 5], [216, 6], [219, 16], [221.92, 23.8]],
      x: [[0, 2.75], [19, 0.5], [22, -1], [30, 3], [60, 3.2], [78, 3.2], [86, -4.5], [110, -4.5], [118, 4], [160, 3.5], [175, 3.5], [190, -4], [200, 3.5], [216, 2.3], [219, 2.5], [221.92, 1.6]] },
    { id: 'truck', kind: 'truck', grid: [-2, 2] },
    { id: 'muscle', kind: 'muscle', grid: [-1, 0], ds: [[16.5, -8], [30, -14], [60, 18], [100, -10], [130, 12], [160, -6], [190, 10], [210, 14]], x: [[0, -8.25], [40, -6], [80, 6], [120, -6], [160, 4], [200, -3]] },
    { id: 'racer', kind: 'racer', grid: [-1, 3], ds: [[16.5, -8], [27, 3], [35, 30], [70, 50], [110, 26], [150, 34], [180, 16], [204, 12]], x: [[0, 8.25], [25, 3], [60, -2], [100, 2], [150, -4], [190, 2]] },
    { id: 'van', kind: 'van', grid: [-3, 0], ds: [[16.5, -24], [40, -30], [80, -16], [120, -22], [160, -12], [200, -5], [216, 4]], x: [[0, -8.25], [50, -6], [100, -2], [150, 5], [200, 3]] },
  ];
  const kinds = [
    { L: 5.3, H: 1.45, W: 1.98, cabinL: 2.6, chromeBumper: true, style: 'spoke', n: 6 },   // 70s full-size sedan
    { L: 4.6, H: 1.35, round: true, chromeBumper: true, style: 'spoke' },                 // vintage round-light car
    { L: 4.9, H: 1.42, cabinL: 2.5, taxi: true },                                         // taxi body
    { L: 5.0, H: 1.32, round: true, spoiler: true, style: 'turbo', chromeBumper: true },  // muscle-ish
    { L: 4.4, H: 1.25, fastback: true, style: 'turbo' },
    { L: 4.7, H: 1.42, cabinL: 2.2, cabinZ: 0.3, style: 'disc', chromeBumper: true },
    { L: 4.3, H: 1.35, style: 'disc' },
  ];
  for (let i = 1; i <= 30; i++) {   // reference packs ~40 cars around the hero
    const k = { ...kinds[(i * 7) % kinds.length] }; k.color = pal[(i * 5) % pal.length]; k.metal = 0.3 + R() * 0.5; k.rough = 0.25 + R() * 0.25;
    if (i % 6 === 2) { k.lightBar = true; k.color = i % 12 === 2 ? 0x0d0d0f : 0xeeeeea; }   // police-like full-size sedan
    if (i % 9 === 4) { k.taxi = true; k.color = 0xd9a400; }
    const row = Math.floor((i + 5) / 4), lane = (i + 5) % 4;
    const ds = [], x = [];
    let d = -row * 9 - 4, ln = lane;
    for (let t = 16.5; t <= 244; t += 9 + R() * 6) { ds.push([t, d]); x.push([t, LANES[ln] + (R() - 0.5) * 1.2]); d = clamp(d + (R() - 0.5) * 30, -70, 45); if (R() < 0.35) ln = clamp(ln + (R() < 0.5 ? -1 : 1), 0, 3); }
    F.push({ id: 'r' + i, kind: 'rival', opts: k, grid: [-row, lane], ds, x });
  }
  // Victims must be in view near the hero when they get hit: pin their plan near the crash time.
  for (const f of F) {
    const e = crashOf(f.id); if (!e || !f.ds || e.type === 'eject') continue;
    const target = e.by === 'dino' ? dinoS(e.t) - heroS(e.t) : e.by === 'creature' ? 25 : e.by === 'trestle' ? 18 : 14 + (f.id.charCodeAt(1) % 3) * 6;
    f.ds = f.ds.filter(k => k[0] < e.t - 8); f.ds.push([e.t - 5, target + (e.by === 'dino' ? 60 : 6)], [e.t, target]);
    f.x = f.x.filter(k => k[0] < e.t - 8); const lx = LANES[(f.id.length + e.t | 0) % 4]; f.x.push([e.t - 5, lx], [e.t, lx]);
  }
  // A police-like sedan shadows the hero through the bridge/avenue beats (reference 71.4)
  const pol = F.find(f => f.id === 'r14');
  pol.ds = [[16.5, -26], [40, -14], [60, 8], [71.4, 12], [82, 10], [100, -6], [130, 6], [160, -4], [200, 8]];
  pol.x = [[0, -2.75], [60, -1], [71, -0.5], [82, 1], [120, -2], [160, 2], [200, 0]];
  // Truck rams its victims: copy victim (ds,x) at crush times, approach from behind.
  const truck = F.find(f => f.id === 'truck'); truck.ds = [[16.5, -18], [28, -10]]; truck.x = [[0, 2.75], [26, 0]];
  for (const id of ['r1', 'r2', 'r3']) {
    const v = F.find(f => f.id === id), e = crashOf(id), vd = curve1(v.ds)(e.t), vx = curve1(v.x)(e.t);
    truck.ds.push([e.t - 3, vd - 9], [e.t, vd + 0.5]); truck.x.push([e.t - 3, vx * 0.6], [e.t, vx]);
  }
  truck.ds.push([60, 10], [66, -4], [71, -9], [100, -12], [130, 6], [150, -10], [170, 10], [177, 22]); truck.x.push([60, 7.6], [69, 6.7], [79, 6.5], [100, -4], [140, 3], [170, -4], [177, -6]);
  return F;
}

let SPEC = null;
const HERO_X = curve1([[0, -2.75], [16.5, -2.75], [24, -1], [33, 2.5], [44, -4], [55, 3], [70, 0], [90, -3.5], [105, 1], [118, 3], [130, 0], [141, -3], [150, 0], [162, 3], [177, -2], [190, 2.5], [204, -1], [216, 2], [226, 4], [235, 0], [244, -2]]);
// Pure lane plan of any fleet member at time t (no meshes needed): {s, x, h}. Used by creature.js to find victims.
export function planAt(id, t) {
  if (!SPEC) { SPEC = {}; for (const f of fleetSpec()) SPEC[f.id] = { grid: f.grid, sx: f.ds ? curve1(f.ds) : null, xx: f.x ? curve1(f.x) : null }; }
  const hs = heroS(t);
  if (id === 'hero') return { s: hs, x: HERO_X(t), h: 0 };
  const c = SPEC[id]; if (!c) return null;
  const gridS = 272 + c.grid[0] * 9, gridX = LANES[c.grid[1]];
  if (t <= START) return { s: gridS, x: gridX, h: 0 };
  const launch = smooth(START, START + 7, t);
  let gap = c.sx ? c.sx(t) : c.grid[0]*9;
  let lane = c.xx ? c.xx(t) : gridX;
  // Keep the crossing lanes clear of the pipe carrier and the truck landing.
  const beat=(a,b)=>smooth(a-3,a,t)*(1-smooth(b,b+3,t));
  if(id==='r14') {
    gap-=10*beat(48,52)+11*beat(105,109)+6*beat(161,164);
  } else if(id==='muscle'){
    lane=lerp(lane,-7.6,beat(105,109));
    lane=lerp(lane,7.9,beat(160,164));
  } else if(id==='truck') gap-=7*beat(105,109);
  else if(id==='r26') lane=lerp(lane,-7.5,beat(160,164));
  return {s:hs+lerp(gridS-272,gap,launch),x:lerp(gridX,lane,launch),h:0};
}

// ---------------------------------------------------------------- crash physics (seekable: re-simulated from crash time)
const G = 9.81, _UP = new THREE.Vector3(0, 1, 0);
function crashInit(car, ev, t0State, R) {
  const strong = { crush: 0.15, crash: 0.7, explode: 1.25, stomp: 1.1, smash: 1.35, swipe: 1.2, land: 0.6, grab: 1.6, collapse: 0.9, eject: 0.8 }[ev.type] ?? 0.8;
  const side = (R() < 0.5 ? -1 : 1);
  const v = t0State.vel.clone();
  v.addScaledVector(t0State.right, side * (3 + 7 * strong)); v.y += ev.type === 'crush' ? 0 : 3 + 10 * strong;
  if (ev.type === 'collapse') { v.y = -2; v.multiplyScalar(0.6); }
  if (ev.type === 'grab') { v.y = 22; v.multiplyScalar(0.5); v.addScaledVector(t0State.right, side * 14); }
  const w = new THREE.Vector3((R() - 0.5) * 6, (R() - 0.5) * 4, (R() - 0.5) * 6).multiplyScalar(strong);
  return { p: t0State.pos.clone(), q: t0State.quat.clone(), v, w, s: t0State.s, squash: ev.type === 'crush' ? 0.42 : ev.type === 'land' ? 0.55 : 1, strong, groundOff: ev.type === 'collapse' ? -14 : 0, fallAt: ev.type === 'collapse' ? 0 : null };
}
function crashStep(st, dt, track, halfH) {
  st.v.y -= G * dt; st.p.addScaledVector(st.v, dt);
  const q = new THREE.Quaternion().setFromAxisAngle(st.w.clone().normalize(), st.w.length() * dt); if (st.w.lengthSq() > 1e-8) st.q.premultiply(q).normalize();
  const f = track.frameAt(st.s); st.s += st.v.dot(f.tangent) * dt; st.s = clamp(st.s, 0, track.length);
  const ground = f.pos.y + st.groundOff;
  // lowest point of the oriented box (approx by local up axis extent)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(st.q); const ext = halfH * Math.abs(up.y) + 0.9 * Math.sqrt(Math.max(0, 1 - up.y * up.y));
  if (st.p.y - ext < ground) {
    st.p.y = ground + ext;
    if (st.v.y < 0) st.v.y *= -0.28;
    st.v.x *= 0.9; st.v.z *= 0.9; st.w.multiplyScalar(0.82);
    if (st.v.length() < 2.5) { // settle to a stable face: wheels, side or roof
      const target = Math.abs(up.y) > 0.5 ? (up.y > 0 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, -1, 0)) : null;
      if (target) { const fix = new THREE.Quaternion().setFromUnitVectors(up, target); st.q.premultiply(new THREE.Quaternion().slerp(fix, Math.min(1, dt * 3))); }
      st.w.multiplyScalar(0.9);
    }
  }
}

// ---------------------------------------------------------------- crumple + scorch
function crumple(car, R, amount) {
  for (const m of car.crumple) {
    const g = m.geometry; if (!g.userData.orig) g.userData.orig = g.attributes.position.array.slice();
    const p = g.attributes.position, o = g.userData.orig, cz = (R() < 0.6 ? -1 : 1) * car.dims.L * 0.45, cx = (R() - 0.5) * car.dims.W, cy = car.dims.H * (0.3 + R() * 0.6);
    for (let i = 0; i < p.count; i++) {
      const x = o[i * 3], y = o[i * 3 + 1], z = o[i * 3 + 2];
      const d = Math.hypot(x - cx, (y - cy) * 1.4, z - cz), k = Math.exp(-d * d / (1.2 * amount + 0.3)) * amount;
      const n = Math.sin(x * 13.1 + z * 7.3) * Math.sin(y * 11.7 + z * 5.1);
      p.setXYZ(i, x - (x - cx) * 0.18 * k + n * 0.05 * k, y - 0.25 * k * (y / car.dims.H) + n * 0.03 * k, z - Math.sign(z - cz + 1e-6) * 0.0 - (z - cz) * 0.25 * k);
    }
    p.needsUpdate = true; g.computeVertexNormals();
  }
  for (const m of car.paint) { m.userData.c0 = m.userData.c0 || m.color.clone(); m.color.copy(m.userData.c0).multiplyScalar(0.55).lerp(new THREE.Color(0x1a1612), 0.25); m.roughness = Math.min(0.75, (m.userData.r0 ??= m.roughness) + 0.3); m.clearcoat = 0.3; }
}
function uncrumple(car) {
  for (const m of car.crumple) { const g = m.geometry; if (g.userData.orig) { g.attributes.position.array.set(g.userData.orig); g.attributes.position.needsUpdate = true; g.computeVertexNormals(); } }
  for (const m of car.paint) { if (m.userData.c0) { m.color.copy(m.userData.c0); m.roughness = m.userData.r0; m.clearcoat = 1; } }
}

// ---------------------------------------------------------------- main
export function buildVehicles(scene, track) {
  const M = makeMaterials();
  const spec = fleetSpec();
  const smoke = new Particles(scene, 5000, PFS_SMOKE, THREE.NormalBlending);
  const sparks = new Particles(scene, 4000, PFS_ADD, THREE.AdditiveBlending);
  const cars = [];
  for (const f of spec) {
    let v;
    if (f.kind === 'hero') v = buildDeLorean(M);
    else if (f.kind === 'bike') v = buildBike(M);
    else if (f.kind === 'truck') v = buildMonsterTruck(M);
    else if (f.kind === 'racer') v = buildOpenWheel(M);
    else if (f.kind === 'van') v = buildArmoredVan(M);
    else if (f.kind === 'muscle') v = buildSedan(M, { L: 5.1, W: 1.95, H: 1.33, wb: 2.95, color: 0x0a0a0c, metal: 0.25, rough: 0.2, hood: 0.88, deck: 0.92, belt: 0.86, cabinL: 2.2, cabinZ: 0.35, round: true, chromeBumper: true, scoop: true, style: 'spoke', tyreW: 0.27, ry: 0.36, seq: true });
    else v = buildSedan(M, f.opts);
    scene.add(v.root);
    const sx = f.ds ? curve1(f.ds) : null, xx = f.x ? curve1(f.x) : null;
    const car = { id: f.id, kind: f.kind, mesh: v.root, v, dims: v.dims, s: 0, x: 0, speed: 0, crash: crashOf(f.id), grid: f.grid, sx, xx,
      crumple: v.crumple, paint: v.paint, phys: null, physT: -1, crumpled: false };
    cars.push(car);
  }
  const updateContacts=contactShadows(scene,cars,track);
  const byId = Object.fromEntries(cars.map(c => [c.id, c]));
  const plan = (c, t) => planAt(c.id, t);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler();
  // full kinematic pose from plan (+ separation), returns world pos/quat/vel
  function kinematic(c, t, out = {}) {
    const p = plan(c, t), p2 = plan(c, t + 0.05), p0 = plan(c, t - 0.05);
    // lateral separation from other un-crashed cars near the same s (deterministic: depends only on t)
    let push = 0;
    for (const o of cars) { if (o === c || (o.crash && t > o.crash.t)) continue; const q = plan(o, t); const ds = q.s - p.s, dx = p.x - q.x; const minX = (c.dims.W + o.dims.W) * 0.55 + 0.3, minS = (c.dims.L + o.dims.L) * 0.55 + 1; if (Math.abs(ds) < minS && Math.abs(dx) < minX) push += Math.sign(dx || (c.id < o.id ? 1 : -1)) * (minX - Math.abs(dx)) * 0.5 * (1 - Math.abs(ds) / minS); }
    const x = clamp(p.x + push, -track.ROAD_W / 2 + c.dims.W * 0.6, track.ROAD_W / 2 - c.dims.W * 0.6);
    const f = track.frameAt(p.s);
    const speed = (p2.s - p0.s) / 0.1, vx = (p2.x - p0.x) / 0.1;
    const slip = c.id==='hero' ? smooth(106.39,107.1,t)*(1-smooth(107.34,108.28,t)) : 0;
    const yaw = -Math.atan2(vx, Math.max(2, speed)) + slip*.37;
    _m.makeBasis(f.right, f.normal, f.tangent.clone().negate()); _q.setFromRotationMatrix(_m);
    const qy = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    out.quat = (out.quat || new THREE.Quaternion()).copy(_q).multiply(qy);
    out.pos = (out.pos || new THREE.Vector3()).copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.normal, p.h);
    const fa = track.frameAt(p2.s), fb = track.frameAt(p0.s);
    _a.copy(fa.pos).addScaledVector(fa.right, p2.x); _b.copy(fb.pos).addScaledVector(fb.right, p0.x);
    out.vel = (out.vel || new THREE.Vector3()).subVectors(_a, _b).divideScalar(0.1);
    out.right = f.right; out.s = p.s; out.x = x; out.speed = speed; out.yaw = yaw;
    // lateral accel -> body roll; accel -> pitch
    const vxa = (plan(c, t + 0.1).x - p.x) / 0.1, vxb = (p.x - plan(c, t - 0.1).x) / 0.1; out.latAcc = (vxa - vxb) / 0.1;
    const sa = (plan(c, t + 0.1).s - p.s) / 0.1, sb = (p.s - plan(c, t - 0.1).s) / 0.1; out.acc = (sa - sb) / 0.1;
    return out;
  }

  const R = rng(99);
  let lastT = -1, wheelAng = new Map();
  const tmp = {};
  function poseCar(c, t, dt, live) {
    const v = c.v;
    if (c.crash && t >= c.crash.t) {
      // physics from crash time to t (cached forward; re-sim on backwards seek)
      if (!c.phys || t < c.physT - 1e-6) {
        const k0 = kinematic(c, c.crash.t, {}); const r = rng(c.id.length * 77 + c.crash.t * 13 | 0);
        c.phys = crashInit(c, c.crash, k0, r); c.physT = c.crash.t;
        if (!c.crumpled) { crumple(c, r, c.crash.type === 'crush' ? 1.6 : 1.0 * c.phys.strong + 0.3); c.crumpled = true; damage(c, true); }
        if (live) burst(c, k0.pos, c.crash);
      }
      while (c.physT + 1 / 120 <= t) { crashStep(c.phys, 1 / 120, track, c.dims.H * 0.5); c.physT += 1 / 120; }
      c.mesh.position.copy(c.phys.p); c.mesh.quaternion.copy(c.phys.q);
      v.body.scale.y = lerp(v.body.scale.y, c.phys.squash, 0.5); v.body.position.y = 0;
      c.s = c.phys.s; c.speed = c.phys.v.length(); c.x = 0;
      if (live && R() < dt * 25) smoke.emit(c.phys.p.clone().add(new THREE.Vector3(0, c.dims.H * 0.6, 0)), new THREE.Vector3((R() - .5), 2 + R() * 2, (R() - .5)), [0.08, 0.075, 0.07, 0.55], 2.5, 6, 2.2, 0.3, -0.4);
      if (live && t - c.crash.t < 6 && R() < dt * 30) sparks.emit(c.phys.p.clone().add(new THREE.Vector3((R() - .5) * 1.5, c.dims.H * 0.5, (R() - .5) * 2)), new THREE.Vector3((R() - .5) * 2, 2 + R() * 3, (R() - .5) * 2), [4, 1.4, 0.3, 1], 1.4, 0.8, -0.8, 0.5, -1);
      for (const w of v.wheels) w.g.userData.spin.rotation.x += c.speed * dt * 0.2;
      return;
    }
    if (c.crumpled) { uncrumple(c); c.crumpled = false; c.phys = null; v.body.scale.y = 1; damage(c, false); }
    const k = kinematic(c, t, tmp);
    c.s = k.s; c.x = k.x; c.speed = k.speed;
    c.mesh.position.copy(k.pos); c.mesh.quaternion.copy(k.quat);
    // eject: bike rider thrown off at the bike's crash handled by crash; pre-race idle shake
    const idle = t < START ? Math.sin(t * 40 + c.id.length) * 0.004 : 0;
    const roll = v.bike ? clamp(-k.latAcc * 0.2, -1.0, 1.0) : clamp(k.latAcc * 0.012, -0.06, 0.06);
    const pitch = clamp(-k.acc * 0.004, -0.05, 0.05) + (v.truck ? Math.sin(t * 2.3) * 0.015 : 0);
    const bob = Math.sin(t * 9.1 + c.id.length * 2) * 0.008 * Math.min(1, k.speed / 20) + idle;
    if (v.bike) { c.mesh.quaternion.multiply(_q.setFromEuler(_e.set(0, 0, roll))); }
    else { v.body.rotation.set(pitch, 0, roll); v.body.position.y = bob; }
    // hero wreck (reference ~216.3, trestle collapse): it skids to a stop crumpled and smoking; driver continues on foot
    if (c.id === 'hero') {
      const w = smooth(216.3, 217.0, t);
      if (w > 0) {
        if (!c.heroWreck) { crumple(c, rng(4242), 1.1); c.heroWreck = true; }
        v.body.scale.y = lerp(1, 0.8, w); v.body.rotation.set(pitch - 0.05 * w, 0, roll + 0.09 * w);
        c.mesh.position.addScaledVector(_UP, Math.sin(clamp((t - 216.3) / 0.7, 0, 1) * Math.PI) * 0.8);
        if (live && R() < dt * 30) smoke.emit(c.mesh.position.clone().add(new THREE.Vector3(0, 1.1, 0)), new THREE.Vector3((R() - .5), 2 + R() * 2, (R() - .5)), [0.1, 0.095, 0.09, 0.5], 2.5, 6, 2.2, 0.3, -0.4);
      } else if (c.heroWreck) { uncrumple(c); c.heroWreck = false; v.body.scale.y = 1; }
    }
    // truck crush: bounce up over the victim
    if (c.id === 'truck') for (const id of ['r1', 'r2']) { const e = byId[id].crash; const d = t - e.t; if (d > -0.6 && d < 0.9) c.mesh.position.addScaledVector(_UP, Math.sin(clamp((d + 0.6) / 1.5, 0, 1) * Math.PI) * 1.3); }
    // wheels: spin by distance (pure function of s), steer by yaw rate
    const steer = clamp(k.yaw * 3, -0.5, 0.5);
    for (const w of v.wheels) { w.g.userData.spin.rotation.x = -(c.s / w.g.userData.r) % (Math.PI * 2); if (w.front) w.g.rotation.y = steer; }
    if (c.blurMat) c.blurMat.opacity = THREE.MathUtils.smoothstep(k.speed, 8, 28) * 0.6;
    // effects
    if (live && t > START) {
      const sp = k.speed;
      if (t < 17.5 || Math.abs(k.latAcc) > 6) { for (const w of v.wheels) if (!w.front && R() < dt * 40) { const wp = w.g.getWorldPosition(new THREE.Vector3()); wp.y -= w.g.userData.r * 0.8; smoke.emit(wp, new THREE.Vector3((R() - .5) * 2, 0.8 + R(), (R() - .5) * 2), [0.62, 0.6, 0.58, 0.35], 1.2, 2.5, 2.5, 0.8, -0.3); } }
      if (v.glow?.length) { const pulse = 1 + 0.15 * Math.sin(t * 13); v.glow[0].material.opacity = 0.7 * pulse; }
      if (sp > 25 && R() < dt * 10) for (const e of v.exhaust) { const wp = e.clone().applyMatrix4(c.mesh.matrixWorld); sparks.emit(wp, k.vel.clone().multiplyScalar(0.85), [0.3, 0.6, 2.2, 0.6], 0.5, 0.12, 2, 0.5, 0); }
    }
  }
  // 4.4 damage: scorched/scraped paint after a crash (restored on backward seek)
  function damage(c, on) {
    for (const m of c.v.paint || []) { if (!m.userData.orig) m.userData.orig = { col: m.color.clone(), rough: m.roughness, cc: m.clearcoat ?? 0 };
      const o = m.userData.orig; if (on) { m.color.copy(o.col).lerp(new THREE.Color(0x1c1814), 0.5); m.roughness = Math.min(1, o.rough + 0.35); if ('clearcoat' in m) m.clearcoat = 0.1; }
      else { m.color.copy(o.col); m.roughness = o.rough; if ('clearcoat' in m) m.clearcoat = o.cc; } }
  }
  // 4.5 wheel speed-blur discs: radial-gradient discs over each wheel face, opacity by speed
  const blurTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); const gr = g.createRadialGradient(64, 64, 8, 64, 64, 62);
    gr.addColorStop(0, 'rgba(38,38,40,0.55)'); gr.addColorStop(0.5, 'rgba(70,71,74,0.35)'); gr.addColorStop(0.62, 'rgba(18,18,18,0.75)'); gr.addColorStop(0.95, 'rgba(12,12,12,0.7)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(cv); })();
  function addWheelBlur(c) { const mat = new THREE.MeshBasicMaterial({ map: blurTex, transparent: true, opacity: 0, depthWrite: false }); c.blurMat = mat;
    for (const w of c.v.wheels) { const r = w.g.userData.r || 0.35; for (const sd of [-1, 1]) { const d = new THREE.Mesh(new THREE.CircleGeometry(r * 0.98, 24), mat); d.rotation.y = sd * Math.PI / 2; d.position.x = sd * r * 0.42; w.g.add(d); } } }
  for (const c of cars) if (!c.v.bike) addWheelBlur(c);
  function burst(c, p, ev) { // impact: sparks + fireball + dust
    const n = ev.type === 'explode' ? 260 : 140;
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3(R() - .5, R() * 0.9, R() - .5).normalize();
      sparks.emit(p.clone().add(new THREE.Vector3(0, 0.6, 0)), d.clone().multiplyScalar(6 + R() * 18), [5, 2.2 + R(), 0.6, 1], 0.6 + R() * 0.6, 0.6 + R() * 0.9, -0.3, 0.4, 9);
      if (ev.type === 'explode' || ev.type === 'smash' || ev.type === 'stomp' || i % 3 === 0) sparks.emit(p.clone().add(d.clone().multiplyScalar(R() * 2)), d.clone().multiplyScalar(2 + R() * 5), [3.5, 1.1, 0.25, 1], 4 + R() * 6, 0.6 + R() * 0.8, 6, 1.5, -2);
      if (i % 2 === 0) smoke.emit(p.clone().add(d.clone().multiplyScalar(R() * 2)), d.clone().multiplyScalar(2 + R() * 6), [0.32, 0.29, 0.26, 0.6], 3 + R() * 4, 4 + R() * 4, 3, 0.9, -0.2);
    }
  }
  function impact(id, type = 'crash') { // external trigger (e.g. director); schedules a crash now
    const c = byId[id]; if (!c || (c.crash && lastT >= c.crash.t)) return;
    c.crash = { t: Math.max(0, lastT), type, id }; c.phys = null;
  }
  function update(t, dt = 1 / 60) {
    const live = t >= lastT && t - lastT < 0.5;   // only spawn particles during normal playback
    if (!live) { smoke.clear(); sparks.clear(); }
    for (const c of cars) poseCar(c, t, Math.max(dt, 0), live);
    updateContacts();
    // gullwing doors pop open after the hero wreck (so the driver can exit on foot); sequential strips chase with t
    for (const c of cars) {
      const v = c.v;
      if (v.cabinLight) {
        const sunlight = smooth(59.3,59.95,t)*(1-smooth(60.4,61,t)) + smooth(77.8,78.4,t)*(1-smooth(78.9,79.48,t));
        v.cabinLight.intensity=.265+.57*sunlight;
        v.cabinLight.position.x=-.09-.52*sunlight;
        v.cabinLight.color.setRGB(.78+.22*sunlight,.855,1-.28*sunlight);
      }
      if (v.doors) { const a = 1.32 * smooth(216.8, 218.6, t); v.doors.r.rotation.z = a; v.doors.l.rotation.z = -a; }
      if (v.seqLamps) for (const L of v.seqLamps) L.m.emissiveIntensity = L.k < 0 ? 7 : (((t * 7 + L.k * 0.7) % 4) < 2 ? 6 : 0.5);
    }
    if (live) { smoke.update(dt); sparks.update(dt); }
    lastT = t;
  }
  const getCar = kind => cars.find(c => c.kind === kind || c.id === kind);
  return { cars, update, impact, getCar, byId, raceTimeline, heroS, plan: (id, t) => plan(byId[id], t), kinematic: (id, t) => kinematic(byId[id], t, {}), particles: { smoke, sparks }, materials: M };
}

// One transparent batch for the occlusion beneath the chassis and wheel patches.
// Project onto the local road tangent so jumping vehicles leave their shadows behind.
function contactShadows(scene,cars,track) {
  const geo=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2);
  const material=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2,
    vertexShader:`
      varying vec2 localXZ;
      varying float weight;
      void main(){
        localXZ=position.xz*3.;
        weight=instanceColor.r;
        gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 localXZ;
      varying float weight;
      void main(){
        vec2 p=abs(localXZ);
        vec2 edge=max(p-vec2(.65,.62),0.);
        float base=exp(-dot(edge,edge)*7.);
        vec2 tireDelta=(p-vec2(.84,.56))*vec2(4.,6.);
        gl_FragColor=vec4(.003,.003,.005,weight*(.67*base+.31*exp(-dot(tireDelta,tireDelta))));
      }`
  });
  const batch=new THREE.InstancedMesh(geo,material,cars.length);
  batch.visible=false; // The garage never runs the road simulation.
  batch.frustumCulled=false;
  scene.add(batch);
  const _m=new THREE.Matrix4(),obj=new THREE.Object3D(),delta=new THREE.Vector3(),color=new THREE.Color();
  return ()=>{
    let i=0;
    for(const c of cars){
      if(!c.mesh.visible) continue;
      const frame=track.frameAt(c.s);
      const h=delta.subVectors(c.mesh.position,frame.pos).dot(frame.normal);
      if(h<-.2 || h>3) continue;
      obj.position.copy(c.mesh.position).addScaledVector(frame.normal,.018-h);
      obj.quaternion.copy(c.mesh.quaternion);
      if(c.phys || c.v.bike) obj.quaternion.setFromRotationMatrix(_m.makeBasis(frame.right,frame.normal,frame.tangent.clone().negate()));
      obj.scale.set(c.dims.W*1.5,1,c.dims.L*1.5);
      obj.updateMatrix();
      batch.setMatrixAt(i,obj.matrix);
      batch.setColorAt(i++,color.setScalar(1/(1+Math.max(0,h)*2)));
    }
    batch.count=i;
    batch.visible=i>0;
    batch.instanceMatrix.needsUpdate=true;
    if(i) batch.instanceColor.needsUpdate=true;
  };
}
