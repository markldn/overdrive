// Giant primate-like beast + bipedal dinosaur. SDF sculpt -> surface nets -> bone weights -> SkinnedMesh,
// fur via shell geometry (one draw), procedural animation as a pure function of t (scrubbable).
// Original designs. Local frame: X right, Y up, -Z forward. three@0.170.0
import * as THREE from 'three';
import { raceTimeline, planAt, heroS, dinoS, curve1 } from './vehicles.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------------------------------------------------------------- SDF primitives
// prim: {type:'cap'|'ell', a:[x,y,z], b:[x,y,z] (cap), r0, r1 (cap) | c, r:[rx,ry,rz] (ell), bone, sub?:true, k?}
function sdCap(px, py, pz, p) {
  const ax = p.a[0], ay = p.a[1], az = p.a[2], bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az;
  const qx = px - ax, qy = py - ay, qz = pz - az, h = clamp((qx * bx + qy * by + qz * bz) / (bx * bx + by * by + bz * bz), 0, 1);
  return Math.hypot(qx - bx * h, qy - by * h, qz - bz * h) - lerp(p.r0, p.r1, h);
}
function sdEll(px, py, pz, p) { // bound-corrected ellipsoid approximation
  const x = (px - p.c[0]) / p.r[0], y = (py - p.c[1]) / p.r[1], z = (pz - p.c[2]) / p.r[2];
  const k0 = Math.hypot(x, y, z), k1 = Math.hypot(x / p.r[0], y / p.r[1], z / p.r[2]);
  return k1 < 1e-9 ? -Math.min(...p.r) : k0 * (k0 - 1) / k1;
}
const sdPrim = (x, y, z, p) => p.type === 'cap' ? sdCap(x, y, z, p) : sdEll(x, y, z, p);
function smin(a, b, k) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
function smax(a, b, k) { return -smin(-a, -b, k); }
function primBound(p) {
  if (p.type === 'cap') { const c = p.a.map((v, i) => (v + p.b[i]) / 2); return { c, r: Math.hypot(p.b[0] - p.a[0], p.b[1] - p.a[1], p.b[2] - p.a[2]) / 2 + Math.max(p.r0, p.r1) }; }
  return { c: p.c, r: Math.max(...p.r) };
}

// ---------------------------------------------------------------- surface nets mesher with bone weights
function meshSDF(spec) {
  const { prims, bbox, cell, k = 0.04 } = spec;
  const add = prims.filter(p => !p.sub), sub = prims.filter(p => p.sub);
  const field = (x, y, z, list = add, slist = sub) => {
    let d = 1e9; for (const p of list) d = smin(d, sdPrim(x, y, z, p), p.k ?? k);
    for (const p of slist) d = smax(d, -sdPrim(x, y, z, p), p.k ?? 0.01);
    return d;
  };
  const [x0, y0, z0] = bbox[0], nx = Math.ceil((bbox[1][0] - x0) / cell) + 1, ny = Math.ceil((bbox[1][1] - y0) / cell) + 1, nz = Math.ceil((bbox[1][2] - z0) / cell) + 1;
  const F = new Float32Array(nx * ny * nz), id = (i, j, q) => i + nx * (j + ny * q);
  // brick culling: 8^3 bricks only evaluate prims whose bound reaches them
  const B = 8, bounds = prims.map(primBound), bricks = new Map();
  for (let bq = 0; bq < nz; bq += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const cx = x0 + (bi + B / 2) * cell, cy = y0 + (bj + B / 2) * cell, cz = z0 + (bq + B / 2) * cell, rad = B * cell * 0.87 + k * 2 + cell;
    const la = [], ls = [];
    prims.forEach((p, n) => { const b = bounds[n]; if (Math.hypot(b.c[0] - cx, b.c[1] - cy, b.c[2] - cz) < b.r + rad) (p.sub ? ls : la).push(p); });
    bricks.set(bi + ',' + bj + ',' + bq, [la, ls]);
    for (let q = bq; q < Math.min(nz, bq + B); q++) for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++)
      F[id(i, j, q)] = la.length ? field(x0 + i * cell, y0 + j * cell, z0 + q * cell, la, ls) : rad;
  }
  const vIdx = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1), cid = (i, j, q) => i + (nx - 1) * (j + (ny - 1) * q);
  const P = [];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let q = 0; q < nz - 1; q++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { const v = F[id(i + (c & 1), j + ((c >> 1) & 1), q + (c >> 2))]; cv[c] = v; if (v < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) {
      if ((cv[a] < 0) === (cv[b] < 0)) continue;
      const t = cv[a] / (cv[a] - cv[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++;
    }
    vIdx[cid(i, j, q)] = P.length / 3; P.push(x0 + (i + sx / n) * cell, y0 + (j + sy / n) * cell, z0 + (q + sz / n) * cell);
  }
  const I = [];
  const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; flip ? I.push(a, d, c, a, c, b) : I.push(a, b, c, a, c, d); };
  for (let q = 1; q < nz - 1; q++) for (let j = 1; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = F[id(i, j, q)] < 0, b = F[id(i + 1, j, q)] < 0; if (a !== b) quad(vIdx[cid(i, j - 1, q - 1)], vIdx[cid(i, j, q - 1)], vIdx[cid(i, j, q)], vIdx[cid(i, j - 1, q)], b); }
  for (let q = 1; q < nz - 1; q++) for (let j = 0; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = F[id(i, j, q)] < 0, b = F[id(i, j + 1, q)] < 0; if (a !== b) quad(vIdx[cid(i - 1, j, q - 1)], vIdx[cid(i - 1, j, q)], vIdx[cid(i, j, q)], vIdx[cid(i, j, q - 1)], b); }
  for (let q = 0; q < nz - 1; q++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const a = F[id(i, j, q)] < 0, b = F[id(i, j, q + 1)] < 0; if (a !== b) quad(vIdx[cid(i - 1, j - 1, q)], vIdx[cid(i, j - 1, q)], vIdx[cid(i, j, q)], vIdx[cid(i - 1, j, q)], b); }
  // project onto surface + analytic gradient normals
  const nV = P.length / 3, N = new Float32Array(nV * 3), e = cell * 0.25;
  const local = (x, y, z) => { const f = v => Math.floor(clamp(v, 0, 1e6) / B) * B; return bricks.get(f(Math.round((x - x0) / cell)) + ',' + f(Math.round((y - y0) / cell)) + ',' + f(Math.round((z - z0) / cell))) || [add, sub]; };
  const VL = [];
  for (let v = 0; v < nV; v++) {
    let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], gx = 0, gy = 0, gz = 0;
    const [la, ls] = VL[v] = local(x, y, z), fl = (a, b, c) => field(a, b, c, la, ls);
    for (let it = 0; it < 2; it++) {
      const d = fl(x, y, z);
      gx = fl(x + e, y, z) - fl(x - e, y, z); gy = fl(x, y + e, z) - fl(x, y - e, z); gz = fl(x, y, z + e) - fl(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1; gx /= gl; gy /= gl; gz /= gl;
      const st = clamp(d, -cell, cell); x -= gx * st; y -= gy * st; z -= gz * st;
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z; N[v * 3] = gx; N[v * 3 + 1] = gy; N[v * 3 + 2] = gz;
  }
  // bone weights from primitive proximity, top 4; AO from field samples along the normal
  const SI = new Uint16Array(nV * 4), SW = new Float32Array(nV * 4), AO = new Float32Array(nV); const COL = spec.colors ? new Float32Array(nV * 3) : null;
  const wk = spec.weightK ?? 0.03;
  for (let v = 0; v < nV; v++) {
    const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], acc = new Map(), [la, ls] = VL[v];
    let dmin = 1e9; const ds = la.map(p => { const d = sdPrim(x, y, z, p); dmin = Math.min(dmin, d); return d; });
    la.forEach((p, n) => { const w = Math.exp(-(ds[n] - dmin) / wk); if (w > 1e-3) acc.set(p.bone, (acc.get(p.bone) || 0) + w); });
    const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4), tot = top.reduce((s, a) => s + a[1], 0);
    top.forEach(([b, w], n) => { SI[v * 4 + n] = b; SW[v * 4 + n] = w / tot; });
    if (spec.colors) { // per-primitive colour (clothing / skin regions): nearest primitives, soft over ~4 mm
      let r = 0, gC = 0, bC = 0, wt = 0; la.forEach((p, n) => { const w = Math.exp(-(ds[n] - dmin) / 0.004); if (w > 1e-3) { const c = p.col || [1, 1, 1]; r += c[0] * w; gC += c[1] * w; bC += c[2] * w; wt += w; } });
      COL[v * 3] = r / wt; COL[v * 3 + 1] = gC / wt; COL[v * 3 + 2] = bC / wt; }
    let ao = 0; for (let s = 1; s <= 4; s++) { const h = s * cell * 2.5; ao += Math.max(0, h - field(x + N[v * 3] * h, y + N[v * 3 + 1] * h, z + N[v * 3 + 2] * h, la, ls)) / h; }
    AO[v] = clamp(1 - ao * 0.3, 0.25, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(SI, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(SW, 4));
  g.setAttribute('ao', new THREE.BufferAttribute(AO, 1));
  if (COL) { for (let v = 0; v < nV; v++) for (let c = 0; c < 3; c++) COL[v * 3 + c] *= AO[v]; g.setAttribute('color', new THREE.BufferAttribute(COL, 3)); }
  g.setIndex(nV > 65535 ? new THREE.Uint32BufferAttribute(I, 1) : new THREE.Uint16BufferAttribute(I, 1));
  g.computeBoundingSphere();
  return g;
}
// Duplicate the base mesh into `n` shells in one geometry (attribute shell in (0,1]).
function shellGeometry(base, n) {
  const cnt = base.attributes.position.count, idx = base.index.array, out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight', 'ao']) {
    const a = base.attributes[name], arr = new a.array.constructor(a.array.length * n);
    for (let s = 0; s < n; s++) arr.set(a.array, s * a.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
  }
  const sh = new Float32Array(cnt * n); for (let s = 0; s < n; s++) sh.fill((s + 1) / n, s * cnt, (s + 1) * cnt);
  out.setAttribute('shell', new THREE.BufferAttribute(sh, 1));
  const I = new Uint32Array(idx.length * n); for (let s = 0; s < n; s++) for (let i = 0; i < idx.length; i++) I[s * idx.length + i] = idx[i] + s * cnt;
  out.setIndex(new THREE.BufferAttribute(I, 1)); out.boundingSphere = base.boundingSphere.clone(); out.boundingSphere.radius *= 1.1;
  return out;
}

// ---------------------------------------------------------------- shaders (rest-space detail, no swimming)
const NOISE = `
float h31(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=.5; } return s; }
vec2 voro(vec3 x){ vec3 i=floor(x), f=fract(x); float d1=8., d2=8.;
  for(int k=-1;k<=1;k++)for(int j=-1;j<=1;j++)for(int q=-1;q<=1;q++){ vec3 b=vec3(q,j,k); vec3 r=b-f+vec3(h31(i+b),h31(i+b+7.1),h31(i+b+3.3)); float d=dot(r,r);
    if(d<d1){d2=d1;d1=d;}else if(d<d2)d2=d; } return vec2(sqrt(d1),sqrt(d2)); }`;
// scars: few line segments in rest space (ape units)
const SCARS = `
float segd(vec3 p, vec3 a, vec3 b){ vec3 pa=p-a, ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h); }
float scar(vec3 p){ float d = segd(p, vec3(-0.18,1.05,-0.6), vec3(0.08,0.86,-0.62));
  d = min(d, segd(p, vec3(-0.12,1.0,-0.62), vec3(0.14,0.9,-0.6))); d = min(d, segd(p, vec3(0.3,0.75,-0.5), vec3(0.36,0.45,-0.52)));
  d = min(d, segd(p, vec3(-0.06,1.16,-0.74), vec3(-0.02,1.07,-0.78))); return 1.-smoothstep(0.004,0.012,d); }`;

function furMaterial(o) {
  const m = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.85, metalness: 0 });
  m.userData.u = { uFur: { value: o.furLen }, uDens: { value: o.density }, uTime: { value: 0 } };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, m.userData.u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float shell; attribute float ao; varying float vShell; varying float vAO; varying vec3 vRest; varying vec3 vRestN; uniform float uFur, uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vShell = ${o.isShell ? 'shell' : '0.0'}; vAO = ao; vRest = position; vRestN = normal;
        float wob = sin(uTime*3.0 + position.x*40.0 + position.z*30.0)*0.15;
        transformed += normal * vShell * uFur + vec3(wob*0.3, -0.6 - wob*0.2, 0.25) * vShell*vShell*uFur*0.7;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vShell; varying float vAO; varying vec3 vRest; varying vec3 vRestN; uniform float uDens; ${NOISE}${o.scars ? SCARS : 'float scar(vec3 p){return 0.;}'}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float sc = scar(vRest);
        ${o.scars ? `vec3 fq = (vRest - vec3(0.0, 1.07, -0.74)) / vec3(0.13, 0.11, 0.09); float face = 1.0 - smoothstep(0.75, 1.05, length(fq));
        vec3 cq = (vRest - vec3(0.0, 0.93, -0.55)) / vec3(0.24, 0.13, 0.12); float chestB = (1.0 - smoothstep(0.7, 1.1, length(cq))) * 0.45;
        float bare = max(face, chestB);
        vec3 sq = (vRest - vec3(0.0, 0.98, 0.0)) / vec3(0.3, 0.2, 0.36); float saddle = (1.0 - smoothstep(0.5, 1.1, length(sq))) * smoothstep(0.2, 0.7, vRestN.y);` : 'float bare = 0.0, saddle = 0.0;'}
        float clump = fbm(vRest*18.0);
        float strand = h31(floor(vRest*uDens + vec3(0.0, vShell*2.0, 0.0)*0.0));
        float lenv = 0.55 + 0.6*clump;
        // strands below a pixel: fade the hard per-strand test into continuous shell layers (no shimmer/clumps at distance)
        float fw = length(fwidth(vRest * uDens)); float sub = smoothstep(0.6, 2.5, fw);
        float strandE = mix(strand, 0.35 + 0.5 * clump, sub);
        if (vShell > 0.0) { if (sc > 0.3 || bare > 0.5 || strandE*lenv < vShell*0.95 || vShell > lenv) discard; }
        float tone = mix(0.55, 1.15, fbm(vRest*7.0)) * mix(0.35, 1.0, pow(max(vShell, 0.15), 0.7));
        diffuseColor.rgb *= tone * mix(1.0, vAO, 0.8);
        diffuseColor.rgb += vec3(0.05,0.045,0.04) * smoothstep(0.6,1.0,vShell); // lighter tips
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30,0.20,0.19), sc);   // bare scar tissue
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(2.3,2.3,2.4), saddle * 0.8); // grizzled saddle
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045,0.042,0.045) * (0.7 + 0.6*fbm(vRest*60.0)) * vAO, smoothstep(0.3, 0.7, bare)); // leathery skin
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = mix(mix(0.9, 0.55, sc), 0.42, smoothstep(0.3, 0.7, bare));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n float rimF = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0); totalEmissiveRadiance += diffuseColor.rgb * rimF * 0.9 * vec3(1.0, 0.94, 0.86);`);   /* fur rim sheen */
  };
  m.customProgramCacheKey = () => 'fur' + (o.isShell ? 's' : 'b') + (o.scars ? 'x' : '');
  return m;
}
function scaleMaterial(o) {
  const m = new THREE.MeshStandardMaterial({ color: o.color, roughness: 0.7, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nattribute float ao; varying float vAO; varying vec3 vRest; varying vec3 vRestN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n vAO = ao; vRest = position; vRestN = normal;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vAO; varying vec3 vRest; varying vec3 vRestN; ${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 v = voro(vRest * 5.5); float edge = smoothstep(0.0, 0.12, v.y - v.x);
        float big = fbm(vRest*0.6);
        vec3 top = vec3(0.055,0.05,0.037), belly = vec3(0.15,0.12,0.085);
        vec3 c = mix(belly, top, smoothstep(-0.3, 0.4, vRestN.y)) * (0.7 + 0.6*big);
        c = mix(c, vec3(0.05,0.04,0.03), smoothstep(0.55,0.75,fbm(vRest*1.5+3.0)) * smoothstep(0.0,0.5,vRestN.y)); // stripes on the back
        diffuseColor.rgb = c * mix(0.55, 1.0, edge) * vAO;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = 0.55 + 0.3*fbm(vRest*9.0);`);
  };
  m.customProgramCacheKey = () => 'scales';
  return m;
}

// ---------------------------------------------------------------- rig
function buildRig(boneDefs) { // [{name, parent, p:[x,y,z] world rest}]
  const bones = [], byName = {};
  for (const d of boneDefs) {
    const b = new THREE.Bone(); b.name = d.name; const par = d.parent ? byName[d.parent] : null;
    const pp = d.parent ? boneDefs.find(x => x.name === d.parent).p : [0, 0, 0];
    b.position.set(d.p[0] - pp[0], d.p[1] - pp[1], d.p[2] - pp[2]);
    b.userData.rest = b.position.clone();
    (par ? par.add(b) : null); bones.push(b); byName[d.name] = b;
  }
  return { bones, byName, skeleton: new THREE.Skeleton(bones), index: n => bones.indexOf(byName[n]) };
}
function creatureMesh(rigDefs, prims, meshOpts, matBase, matShell, shells) {
  const rig = buildRig(rigDefs);
  for (const p of prims) p.bone = rig.index(p.boneName);
  const geo = meshSDF({ prims, ...meshOpts });
  const root = new THREE.Group();
  const base = new THREE.SkinnedMesh(geo, matBase); base.castShadow = true; base.receiveShadow = true; base.frustumCulled = false;
  base.add(rig.bones[0]); base.bind(rig.skeleton);
  root.add(base);
  let shell = null;
  if (matShell && shells) { shell = new THREE.SkinnedMesh(shellGeometry(geo, shells), matShell); shell.frustumCulled = false; shell.bind(rig.skeleton, base.bindMatrix); root.add(shell); }
  return { root, base, shell, rig, tris: geo.index.count / 3 };
}

// ---------------------------------------------------------------- the beast (design units ~ metres of a 1.75 m primate; scaled x14)
const APE_SCALE = 14;
function apeDefs() {
  const R = [
    { name: 'root', p: [0, 0, 0] }, { name: 'hips', parent: 'root', p: [0, 0.78, 0.22] }, { name: 'spine', parent: 'hips', p: [0, 0.9, -0.05] },
    { name: 'chest', parent: 'spine', p: [0, 0.98, -0.3] }, { name: 'neck', parent: 'chest', p: [0, 1.04, -0.5] }, { name: 'head', parent: 'neck', p: [0, 1.08, -0.6] },
    { name: 'jaw', parent: 'head', p: [0, 1.04, -0.64] },
  ];
  for (const [sd, s] of [[-1, 'L'], [1, 'R']]) R.push(
    { name: 'arm' + s, parent: 'chest', p: [sd * 0.27, 1.0, -0.38] }, { name: 'fore' + s, parent: 'arm' + s, p: [sd * 0.35, 0.56, -0.45] }, { name: 'hand' + s, parent: 'fore' + s, p: [sd * 0.35, 0.12, -0.5] },
    { name: 'thigh' + s, parent: 'hips', p: [sd * 0.17, 0.74, 0.28] }, { name: 'shin' + s, parent: 'thigh' + s, p: [sd * 0.26, 0.42, 0.06] }, { name: 'foot' + s, parent: 'shin' + s, p: [sd * 0.22, 0.09, 0.3] });
  const P = [
    { type: 'ell', c: [0, 0.82, 0.05], r: [0.3, 0.27, 0.36], boneName: 'spine' }, { type: 'ell', c: [0, 0.8, 0.24], r: [0.25, 0.21, 0.2], boneName: 'hips' },
    { type: 'ell', c: [0, 0.95, -0.3], r: [0.36, 0.3, 0.29], boneName: 'chest' }, { type: 'ell', c: [0, 1.1, -0.38], r: [0.3, 0.14, 0.2], boneName: 'chest' },
    { type: 'cap', a: [0, 1.02, -0.42], b: [0, 1.07, -0.56], r0: 0.14, r1: 0.12, boneName: 'neck' },
    { type: 'ell', c: [0, 1.1, -0.63], r: [0.15, 0.155, 0.15], boneName: 'head' }, { type: 'ell', c: [0, 1.22, -0.6], r: [0.06, 0.09, 0.13], boneName: 'head' },
    { type: 'ell', c: [0, 1.135, -0.745], r: [0.15, 0.04, 0.05], boneName: 'head', k: 0.03 }, { type: 'ell', c: [0, 1.04, -0.76], r: [0.115, 0.07, 0.085], boneName: 'head', k: 0.03 },
    { type: 'ell', c: [0, 0.985, -0.72], r: [0.1, 0.05, 0.09], boneName: 'jaw', k: 0.02 },
    { type: 'ell', c: [-0.055, 1.095, -0.775], r: [0.035, 0.025, 0.03], boneName: 'head', sub: true, k: 0.015 }, { type: 'ell', c: [0.055, 1.095, -0.775], r: [0.035, 0.025, 0.03], boneName: 'head', sub: true, k: 0.015 },
    { type: 'ell', c: [0, 1.06, -0.84], r: [0.05, 0.02, 0.03], boneName: 'head', sub: true, k: 0.01 }, // nostrils groove
  ];
  for (const [sd, s] of [[-1, 'L'], [1, 'R']]) P.push(
    { type: 'ell', c: [sd * 0.26, 1.0, -0.38], r: [0.14, 0.14, 0.15], boneName: 'arm' + s },
    { type: 'cap', a: [sd * 0.27, 1.0, -0.38], b: [sd * 0.35, 0.56, -0.45], r0: 0.125, r1: 0.095, boneName: 'arm' + s },
    { type: 'cap', a: [sd * 0.35, 0.56, -0.45], b: [sd * 0.35, 0.14, -0.5], r0: 0.11, r1: 0.07, boneName: 'fore' + s },
    { type: 'cap', a: [sd * 0.35, 0.12, -0.5], b: [sd * 0.34, 0.03, -0.56], r0: 0.07, r1: 0.06, boneName: 'hand' + s, k: 0.03 },
    { type: 'ell', c: [sd * 0.34, 0.035, -0.55], r: [0.075, 0.035, 0.07], boneName: 'hand' + s, k: 0.02 },
    { type: 'cap', a: [sd * 0.17, 0.74, 0.28], b: [sd * 0.26, 0.42, 0.06], r0: 0.13, r1: 0.09, boneName: 'thigh' + s },
    { type: 'cap', a: [sd * 0.26, 0.42, 0.06], b: [sd * 0.22, 0.1, 0.3], r0: 0.085, r1: 0.06, boneName: 'shin' + s },
    { type: 'ell', c: [sd * 0.22, 0.04, 0.2], r: [0.07, 0.04, 0.13], boneName: 'foot' + s, k: 0.03 });
  return { R, P };
}

// ---------------------------------------------------------------- dinosaur (metres, ~12 m long)
function dinoDefs() {
  const R = [
    { name: 'root', p: [0, 0, 0] }, { name: 'hips', parent: 'root', p: [0, 3.6, 0] }, { name: 'spine', parent: 'hips', p: [0, 3.7, -1.2] },
    { name: 'chest', parent: 'spine', p: [0, 3.85, -2.2] }, { name: 'neck', parent: 'chest', p: [0, 4.2, -2.9] }, { name: 'head', parent: 'neck', p: [0, 4.55, -3.5] },
    { name: 'jaw', parent: 'head', p: [0, 4.35, -3.6] },
    { name: 'tail1', parent: 'hips', p: [0, 3.6, 1.0] }, { name: 'tail2', parent: 'tail1', p: [0, 3.5, 2.6] }, { name: 'tail3', parent: 'tail2', p: [0, 3.25, 4.2] }, { name: 'tail4', parent: 'tail3', p: [0, 2.9, 5.8] },
  ];
  for (const [sd, s] of [[-1, 'L'], [1, 'R']]) R.push(
    { name: 'thigh' + s, parent: 'hips', p: [sd * 0.62, 3.3, 0.1] }, { name: 'shin' + s, parent: 'thigh' + s, p: [sd * 0.8, 2.0, -0.55] },
    { name: 'meta' + s, parent: 'shin' + s, p: [sd * 0.75, 0.85, 0.45] }, { name: 'toe' + s, parent: 'meta' + s, p: [sd * 0.75, 0.18, -0.05] },
    { name: 'arm' + s, parent: 'chest', p: [sd * 0.62, 3.45, -2.35] }, { name: 'fore' + s, parent: 'arm' + s, p: [sd * 0.7, 3.0, -2.6] });
  const P = [
    { type: 'ell', c: [0, 3.5, 0.15], r: [0.95, 1.05, 1.4], boneName: 'hips' }, { type: 'ell', c: [0, 3.35, -1.1], r: [1.05, 1.15, 1.3], boneName: 'spine' },
    { type: 'ell', c: [0, 3.6, -2.1], r: [0.85, 0.95, 0.95], boneName: 'chest' }, { type: 'cap', a: [0, 3.8, -2.5], b: [0, 4.35, -3.2], r0: 0.62, r1: 0.5, boneName: 'neck' },
    { type: 'ell', c: [0, 4.65, -3.7], r: [0.52, 0.55, 0.8], boneName: 'head' }, { type: 'ell', c: [0, 4.5, -4.4], r: [0.36, 0.36, 0.62], boneName: 'head' },
    { type: 'ell', c: [0, 4.95, -3.55], r: [0.3, 0.12, 0.3], boneName: 'head', k: 0.1 }, // brow bosses
    { type: 'ell', c: [0, 4.17, -4.05], r: [0.42, 0.2, 0.85], boneName: 'jaw', k: 0.06 },
    { type: 'ell', c: [-0.38, 4.75, -3.85], r: [0.1, 0.08, 0.1], boneName: 'head', sub: true, k: 0.05 }, { type: 'ell', c: [0.38, 4.75, -3.85], r: [0.1, 0.08, 0.1], boneName: 'head', sub: true, k: 0.05 },
    { type: 'cap', a: [0, 3.6, 1.0], b: [0, 3.5, 2.6], r0: 0.82, r1: 0.6, boneName: 'tail1' }, { type: 'cap', a: [0, 3.5, 2.6], b: [0, 3.25, 4.2], r0: 0.6, r1: 0.4, boneName: 'tail2' },
    { type: 'cap', a: [0, 3.25, 4.2], b: [0, 2.9, 5.8], r0: 0.4, r1: 0.22, boneName: 'tail3' }, { type: 'cap', a: [0, 2.9, 5.8], b: [0, 2.45, 7.5], r0: 0.22, r1: 0.05, boneName: 'tail4' },
  ];
  for (const [sd, s] of [[-1, 'L'], [1, 'R']]) P.push(
    { type: 'cap', a: [sd * 0.55, 3.3, 0.1], b: [sd * 0.8, 2.0, -0.55], r0: 0.68, r1: 0.4, boneName: 'thigh' + s },
    { type: 'cap', a: [sd * 0.8, 2.0, -0.55], b: [sd * 0.75, 0.85, 0.45], r0: 0.36, r1: 0.22, boneName: 'shin' + s },
    { type: 'cap', a: [sd * 0.75, 0.85, 0.45], b: [sd * 0.75, 0.2, -0.05], r0: 0.2, r1: 0.17, boneName: 'meta' + s },
    { type: 'cap', a: [sd * 0.75, 0.15, -0.05], b: [sd * 0.75, 0.08, -0.75], r0: 0.16, r1: 0.07, boneName: 'toe' + s, k: 0.05 },
    { type: 'cap', a: [sd * 0.62, 0.12, -0.05], b: [sd * 1.05, 0.08, -0.6], r0: 0.13, r1: 0.06, boneName: 'toe' + s, k: 0.05 },
    { type: 'cap', a: [sd * 0.88, 0.12, -0.05], b: [sd * 0.45, 0.08, -0.6], r0: 0.13, r1: 0.06, boneName: 'toe' + s, k: 0.05 },
    { type: 'cap', a: [sd * 0.62, 3.45, -2.35], b: [sd * 0.7, 3.0, -2.6], r0: 0.14, r1: 0.1, boneName: 'arm' + s, k: 0.08 },
    { type: 'cap', a: [sd * 0.7, 3.0, -2.6], b: [sd * 0.62, 2.95, -3.0], r0: 0.09, r1: 0.05, boneName: 'fore' + s, k: 0.05 });
  return { R, P };
}

// ---------------------------------------------------------------- details: eyes, teeth, claws
function addEyes(rig, headName, list, color, size) {
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(...color), toneMapped: false });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x000000 });
  const eyes = [];
  for (const p of list) {
    const head = rig.byName[headName], hw = new THREE.Vector3(), tmp = new THREE.Vector3(...p);
    // bone-local: subtract head rest world position (chain of rest offsets)
    let b = head; const w = new THREE.Vector3(); while (b && b.isBone) { w.add(b.userData.rest); b = b.parent; }
    const e = new THREE.Mesh(new THREE.SphereGeometry(size, 20, 14), mat); e.position.copy(tmp.sub(w)); head.add(e);
    const pu = new THREE.Mesh(new THREE.SphereGeometry(size * 0.45, 12, 8), pupil); pu.position.set(0, 0, -size * 0.7); pu.scale.set(0.5, 1.2, 0.5); e.add(pu);
    eyes.push(e);
  }
  return eyes;
}
function addTeeth(rig, bone, list, size, mat) {
  let b = rig.byName[bone]; const w = new THREE.Vector3(); while (b && b.isBone) { w.add(b.userData.rest); b = b.parent; }
  for (const [x, y, z, dir] of list) { const t = new THREE.Mesh(new THREE.ConeGeometry(size * 0.35, size, 8), mat); t.position.set(x - w.x, y - w.y, z - w.z); t.rotation.x = dir > 0 ? 0 : Math.PI; rig.byName[bone].add(t); }
}

// ---------------------------------------------------------------- pose helpers
const BONEPOSE = (rig, name, x = 0, y = 0, z = 0) => { const b = rig.byName[name]; b.rotation.set(x, y, z); };
function resetPose(rig) { for (const b of rig.bones) { b.rotation.set(0, 0, 0); b.position.copy(b.userData.rest); } }
// pose = {bone: [x,y,z], _hipsY, _hipsZ}; blend linearly
function blendPose(a, b, w) { const o = {}; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const va = a[k] ?? (k[0] === '_' ? 0 : [0, 0, 0]), vb = b[k] ?? (k[0] === '_' ? 0 : [0, 0, 0]); o[k] = Array.isArray(va) ? va.map((v, i) => lerp(v, vb[i], w)) : lerp(va, vb, w); } return o; }
function applyPose(rig, pose) { resetPose(rig); for (const [k, v] of Object.entries(pose)) { if (k === '_hipsY') rig.byName.hips.position.y += v; else if (k === '_hipsZ') rig.byName.hips.position.z += v; else if (rig.byName[k]) rig.byName[k].rotation.set(...v); } }

const TAU = Math.PI * 2;
function apePose(mode, u, ph, side = 1) { // u = 0..1 progress in mode, ph = gait phase (cycles)
  const p = {}, s = Math.sin, c = Math.cos;
  if (mode === 'run' || mode === 'walk') {
    const A = mode === 'run' ? 1 : 0.55, w = ph * TAU;
    for (const [sd, S] of [[-1, 'L'], [1, 'R']]) {
      const o = sd > 0 ? 0.35 : 0;
      p['arm' + S] = [0.75 * A * s(w + o), 0, 0]; p['fore' + S] = [-0.6 * A * Math.max(0, s(w + o + 1.6)), 0, 0]; p['hand' + S] = [-0.4 * A * s(w + o), 0, 0];
      p['thigh' + S] = [0.7 * A * s(w + Math.PI + o), 0, 0]; p['shin' + S] = [-0.8 * A * Math.max(0, s(w + Math.PI + o + 1.6)), 0, 0]; p['foot' + S] = [0.4 * A * s(w + o), 0, 0];
    }
    p.hips = [0.08 * A * s(w * 2), 0, 0]; p.chest = [-0.06 * A * s(w * 2 + 0.6), 0.05 * s(w), 0]; p.head = [0.05 * s(w * 2 + 1), 0, 0]; p._hipsY = 0.04 * A * c(w * 2);
    p.jaw = [0.12, 0, 0];
  } else if (mode === 'perch') {
    p.hips = [-0.1, 0, 0]; p._hipsY = -0.12; p.thighL = p.thighR = [0.7, 0, 0]; p.shinL = p.shinR = [-1.0, 0, 0]; p.footL = p.footR = [0.3, 0, 0];
    p.armL = p.armR = [0.25, 0, 0]; p.foreL = p.foreR = [-0.3, 0, 0];
    p.head = [0.15 * s(u * 9), 0.6 * s(u * 5), 0]; p.neck = [0.1, 0, 0];
  } else if (mode === 'leap') {
    const k = s(u * Math.PI);
    p.hips = [lerp(-0.2, 0.3, u), 0, 0]; p.armL = [lerp(2.2, 0.6, u), 0, -0.3]; p.armR = [lerp(2.2, 0.6, u), 0, 0.3];
    p.foreL = p.foreR = [-0.4, 0, 0]; p.thighL = p.thighR = [lerp(-0.7, 0.8, u), 0, 0]; p.shinL = p.shinR = [-0.4 * k, 0, 0]; p.head = [0.3, 0, 0]; p.jaw = [0.5 * k, 0, 0];
  } else if (mode === 'land') {
    const k = Math.exp(-u * 4);
    p._hipsY = -0.18 * k; p.hips = [-0.25 * k, 0, 0]; p.thighL = p.thighR = [0.6 * k, 0, 0]; p.shinL = p.shinR = [-0.9 * k, 0, 0];
    p.armL = [0.3, 0, -0.5 * k]; p.armR = [0.3, 0, 0.5 * k]; p.foreL = p.foreR = [-0.6 * k, 0, 0]; p.head = [-0.2 * k, 0, 0];
  } else if (mode === 'roar') {
    const up = smooth(0, 0.25, u) * (1 - smooth(0.85, 1, u)), beat = s(u * 40) * smooth(0.3, 0.4, u) * (1 - smooth(0.7, 0.8, u));
    p.hips = [1.05 * up, 0, 0]; p._hipsY = 0.12 * up; p.thighL = p.thighR = [-0.9 * up, 0, 0]; p.shinL = p.shinR = [0.2 * up, 0, 0]; p.footL = p.footR = [0.2 * up, 0, 0];
    p.armL = [lerp(0, -0.2, up) + 0.6 * up, 0, -1.0 * up]; p.armR = [lerp(0, -0.2, up) + 0.6 * up, 0, 1.0 * up];
    p.foreL = [-1.3 * up - 0.35 * beat, 0, 0]; p.foreR = [-1.3 * up + 0.35 * beat, 0, 0];
    p.chest = [-0.25 * up, 0, 0]; p.neck = [-0.25 * up, 0, 0]; p.head = [0.55 * up, 0.15 * s(u * 7), 0]; p.jaw = [0.75 * smooth(0.15, 0.3, u) * (1 - smooth(0.85, 0.95, u)), 0, 0];
  } else if (mode === 'smash') { // both arms overhead then slam
    const raise = smooth(0, 0.55, u), slam = smooth(0.55, 0.68, u), rec = smooth(0.8, 1, u);
    const arm = lerp(lerp(0, 2.9, raise), 0.9, slam) * (1 - rec);
    p.hips = [lerp(0.7 * raise, -0.15, slam) * (1 - rec), 0, 0]; p.armL = [arm, 0, -0.25]; p.armR = [arm, 0, 0.25]; p.foreL = p.foreR = [-0.4 * raise * (1 - slam), 0, 0];
    p.thighL = p.thighR = [-0.5 * raise * (1 - slam) + 0.4 * slam * (1 - rec), 0, 0]; p.jaw = [0.6 * slam * (1 - rec), 0, 0]; p.head = [0.3 * raise * (1 - slam), 0, 0];
  } else if (mode === 'grab' || mode === 'swipe') { // one arm reaches out then flings
    const S = side > 0 ? 'R' : 'L', reach = smooth(0, 0.45, u), fling = smooth(0.45, 0.7, u), rec = smooth(0.8, 1, u);
    p.hips = [0.35 * reach * (1 - rec), side * 0.3 * fling, 0]; p.chest = [0, side * (0.4 * reach - 0.8 * fling) * (1 - rec), 0];
    p['arm' + S] = mode === 'grab' ? [(1.5 * reach + 1.2 * fling) * (1 - rec), 0, side * 0.6 * reach * (1 - rec)] : [0.6 * reach * (1 - rec), 0, side * (1.6 * reach - 1.3 * fling) * (1 - rec)];
    p['fore' + S] = [-0.3 * reach, 0, 0]; p.jaw = [0.5 * fling * (1 - rec), 0, 0]; p.head = [0.2 * reach, side * 0.3, 0];
  } else if (mode === 'idle') { p.head = [0.05 * s(u * 3), 0.3 * s(u * 1.3), 0]; p._hipsY = 0.01 * s(u * 4); }
  return p;
}
function dinoPose(mode, u, ph) {
  const p = {}, s = Math.sin;
  const w = ph * TAU, A = mode === 'run' ? 1 : mode === 'walk' ? 0.6 : 0;
  for (const [sd, S] of [[-1, 'L'], [1, 'R']]) {
    const o = sd > 0 ? Math.PI : 0;
    p['thigh' + S] = [0.55 * A * s(w + o), 0, 0]; p['shin' + S] = [-0.5 * A * Math.max(0, s(w + o + 1.5)), 0, 0]; p['meta' + S] = [0.4 * A * Math.max(0, s(w + o + 2.2)), 0, 0]; p['toe' + S] = [-0.3 * A * s(w + o), 0, 0];
  }
  p._hipsY = -0.12 * A * Math.abs(s(w)); p.hips = [0, 0.06 * A * s(w), 0.04 * A * s(w)];
  for (let i = 1; i <= 4; i++) p['tail' + i] = [0.03 * s(w * 2 + i * 0.6), 0.08 * A * s(w + i * 0.7) + 0.05 * s(u * 2 + i), 0];
  p.neck = [0.05 * s(w * 2), 0, 0]; p.head = [0.04 * s(w * 2 + 1), 0, 0]; p.jaw = [0.08 + 0.05 * s(u * 3), 0, 0];
  if (mode === 'roar') { const k = smooth(0, 0.2, u) * (1 - smooth(0.85, 1, u)); p.neck = [-0.25 * k, 0, 0]; p.head = [0.35 * k, 0.2 * s(u * 6) * k, 0]; p.jaw = [0.75 * k, 0, 0]; p.hips = [-0.12 * k, 0, 0]; p.chest = [-0.1 * k, 0, 0]; }
  if (mode === 'stomp') { const up = smooth(0, 0.4, u) * (1 - smooth(0.45, 0.55, u)); p.thighR = [0.9 * up, 0, 0]; p.shinR = [-0.9 * up, 0, 0]; p.hips = [-0.1 * up, 0, 0]; p.neck = [0.3 * up, 0, 0]; p.jaw = [0.5 * smooth(0.45, 0.55, u) * (1 - smooth(0.8, 1, u)), 0, 0]; }
  return p;
}

// ---------------------------------------------------------------- behaviour scripts (segments; pure in t)
// segment: {t0, t1, mode, pos: t -> {s, x, h, yaw?}, pose mode name, side}
function placeOf(id, t) { const p = planAt(id, t); return p ? { s: p.s, x: p.x, h: 0 } : null; }
function ev(id) { return raceTimeline.find(e => e.id === id && e.by === 'creature'); }
function leapSeg(t0, t1, A, B, peak) { return { t0, t1, mode: 'leap', pos: t => { const u = clamp((t - t0) / (t1 - t0), 0, 1), a = A(t0), b = B(t1); return { s: lerp(a.s, b.s, u), x: lerp(a.x, b.x, u), h: lerp(a.h, b.h, u) + Math.sin(u * Math.PI) * peak, air: true }; } }; }
function apeScript() {
  const S = [], lag = d => t => ({ s: heroS(t) - d(t), x: Math.sin(t * 0.35) * 5, h: 0 });
  const e6 = ev('r6').t, e7 = raceTimeline.find(e => e.id === 'r7').t, land = ev('r8').t, g1 = ev('r9').t, g2 = ev('racer').t;
  const perch1 = t => ({ s: placeOf('r6', e6).s + 25, x: 26, h: 30, yaw: 1.2 });
  S.push({ t0: 134, t1: 139.6, mode: 'perch', pos: perch1 });
  S.push(leapSeg(139.6, e6, perch1, () => placeOf('r6', e6), 10));
  S.push({ t0: e6, t1: e6 + 1.2, mode: 'land', pos: () => placeOf('r6', e6) });
  S.push({ t0: e6 + 1.2, t1: e6 + 3.8, mode: 'roar', pos: () => placeOf('r6', e6) });
  const runStart = placeOf('r6', e6), r7 = placeOf('r7', e7);
  S.push({ t0: e6 + 3.8, t1: e7 - 1.2, mode: 'run', pos: t => { const u = smooth(e6 + 3.8, e7 - 1.2, t); return { s: lerp(runStart.s, r7.s - 8, u), x: lerp(runStart.x, r7.x - 4, u), h: 0 }; } });
  S.push({ t0: e7 - 1.2, t1: e7 + 1, mode: 'swipe', side: 1, pos: () => ({ s: r7.s - 8, x: r7.x - 4, h: 0 }) });
  const runFrom = { s: r7.s - 8, x: r7.x - 4 };
  const chase1 = t => { const u = smooth(e7 + 1, 147.5, t), g = heroS(t) - 45; return { s: lerp(runFrom.s, g, u), x: lerp(runFrom.x, 4, u), h: 0 }; };
  S.push({ t0: e7 + 1, t1: 150, mode: 'run', pos: t => (t < 147.5 ? chase1(t) : lag(() => 45)(t)) });
  const bld = t => ({ s: heroS(156) + 10, x: -34, h: 26, yaw: -1.3 });
  S.push(leapSeg(150, 152.5, lag(() => 45), bld, 14));
  S.push({ t0: 152.5, t1: 160.4, mode: 'perch', pos: bld });
  S.push(leapSeg(160.4, land, bld, () => placeOf('r8', land), 12));
  S.push({ t0: land, t1: land + 1.3, mode: 'land', pos: () => placeOf('r8', land) });
  S.push({ t0: land + 1.3, t1: land + 4.5, mode: 'roar', pos: () => placeOf('r8', land) });
  const L8 = placeOf('r8', land), tg1 = placeOf('r9', g1);
  const chaseTo = (t0, t1, from, to, dx = 0) => ({ t0, t1, mode: 'run', pos: t => { const u = smooth(t0, t1, t), mid = heroS(t) - 30; const a = lerp(from.s, mid, smooth(t0, t0 + 3, t)); return { s: lerp(a, to.s - 7, smooth(t1 - 4, t1, t)), x: lerp(from.x, to.x + dx, u) + Math.sin(t * 0.6) * 3 * Math.sin(u * Math.PI), h: 0 }; } });
  S.push(chaseTo(land + 4.5, g1 - 1.3, L8, tg1, -5));
  S.push({ t0: g1 - 1.3, t1: g1 + 1.4, mode: 'grab', side: 1, pos: () => ({ s: tg1.s - 7, x: tg1.x - 5, h: 0 }) });
  const tg2 = placeOf('racer', g2), a1 = { s: tg1.s - 7, x: tg1.x - 5 };
  // mid-chase rooftop bounce 186-190
  S.push(chaseTo(g1 + 1.4, 186, a1, { s: heroS(186) - 30 + 7, x: 0 }));
  const roof2 = () => ({ s: heroS(189) - 10, x: 30, h: 22, yaw: 1.4 });
  S.push(leapSeg(186, 188, t => ({ s: heroS(186) - 30, x: 0, h: 0 }), roof2, 10));
  S.push({ t0: 188, t1: 189.5, mode: 'perch', pos: roof2 });
  S.push(leapSeg(189.5, 191.5, roof2, t => ({ s: heroS(191.5) - 25, x: 2, h: 0 }), 8));
  S.push({ t0: 191.5, t1: 192.3, mode: 'land', pos: () => ({ s: heroS(191.5) - 25, x: 2, h: 0 }) });
  S.push(chaseTo(192.3, g2 - 1.3, { s: heroS(191.5) - 25, x: 2 }, tg2, 5));
  S.push({ t0: g2 - 1.3, t1: g2 + 1.4, mode: 'grab', side: -1, pos: () => ({ s: tg2.s - 7, x: tg2.x + 5, h: 0 }) });
  const sm = { s: placeOf('r10', 203.3).s - 7, x: placeOf('r10', 203.3).x };   // reference: beast smashes a car ahead of the hero 203.3
  S.push(chaseTo(g2 + 1.4, 202, { s: tg2.s - 7, x: tg2.x + 5 }, { s: sm.s + 7, x: 0 }));
  S.push({ t0: 202, t1: 206.5, mode: 'smash', pos: () => ({ s: sm.s, x: 0, h: 0 }) });
  S.push({ t0: 206.5, t1: 226, mode: 'run', pos: t => ({ s: lerp(sm.s, 4300, smooth(206.5, 226, t)), x: Math.sin(t * 0.4) * 3, h: 0 }) });
  S.push({ t0: 226, t1: 234, mode: 'roar', pos: () => ({ s: 4300, x: -6, h: 0 }) });   // reference roar 228-233 over the fallen riders
  S.push({ t0: 234, t1: 246, mode: 'walk', pos: t => ({ s: 4300 - (t - 234) * 1.5, x: -6, h: 0 }) });
  return S;
}
function dinoScript() {
  const S = [], e4 = raceTimeline.find(e => e.id === 'r4').t, e5 = raceTimeline.find(e => e.id === 'r5').t;
  const p4 = placeOf('r4', e4), p5 = placeOf('r5', e5);
  S.push({ t0: 104, t1: e4 - 1.1, mode: 'walk', pos: t => { const u = smooth(104, e4 - 1.1, t); return { s: lerp(dinoS(104) - 10, p4.s - 3, u), x: lerp(36, p4.x + 1.5, u), h: 0, yaw: lerp(-1.2, 0, u) }; } });
  S.push({ t0: e4 - 1.1, t1: e4 + 1.2, mode: 'stomp', pos: () => ({ s: p4.s - 3, x: p4.x + 1.5, h: 0 }) });
  S.push({ t0: e4 + 1.2, t1: e4 + 4.5, mode: 'roar', pos: () => ({ s: p4.s - 3, x: p4.x + 1.5, h: 0 }) });
  S.push({ t0: e4 + 4.5, t1: e5 - 1.1, mode: 'run', pos: t => { const u = smooth(e4 + 4.5, e5 - 1.1, t); return { s: lerp(p4.s - 3, p5.s - 3, u), x: lerp(p4.x + 1.5, p5.x + 1.5, u), h: 0 }; } });
  S.push({ t0: e5 - 1.1, t1: e5 + 1.2, mode: 'stomp', pos: () => ({ s: p5.s - 3, x: p5.x + 1.5, h: 0 }) });
  S.push({ t0: e5 + 1.2, t1: 132, mode: 'walk', pos: t => ({ s: p5.s - 3 + (t - e5 - 1.2) * 5, x: lerp(p5.x + 1.5, -30, smooth(e5 + 1.2, 132, t)), h: 0, yaw: lerp(0, 1.0, smooth(e5 + 1.2, e5 + 4, t)) }) });
  return S;
}

// Evaluate a script at t with crossfade between consecutive segments; returns {seg, u, pos, prev}
function sample(S, t) {
  const i = S.findIndex(g => t >= g.t0 && t < g.t1);
  if (i < 0) return null;
  const g = S[i]; return { g, i, u: (t - g.t0) / (g.t1 - g.t0), pos: g.pos(t) };
}

// ---------------------------------------------------------------- actor wrapper
function makeActor(scene, track, o) {
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const inner = new THREE.Group(); inner.scale.setScalar(o.scale); group.add(inner);
  inner.add(o.mesh.root);
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let fall = 0;
  function update(t) {
    const cur = sample(o.script, t);
    if (!cur) { group.visible = false; return null; }
    group.visible = true;
    const prev = cur.i > 0 && t - cur.g.t0 < 0.4 ? o.script[cur.i - 1] : null;
    const ph = (cur.pos.s - (o.script[0].pos(o.script[0].t0).s)) / o.stride + (cur.pos.x * 0.02);
    let pose = o.pose(cur.g.mode, cur.u, ph, cur.g.side);
    if (prev) pose = blendPose(o.pose(prev.mode, 1, ph, prev.side), pose, smooth(0, 0.4, t - cur.g.t0));
    applyPose(o.mesh.rig, pose);
    // place: track frame, horizontal heading along motion, extra yaw
    const f = track.frameAt(clamp(cur.pos.s, 0, track.length));
    group.position.copy(f.pos).addScaledVector(f.right, cur.pos.x).addScaledVector(up, cur.pos.h);
    const p2 = cur.g.pos(Math.min(cur.g.t1 - 1e-3, t + 0.1)), dirS = p2.s - cur.pos.s, dirX = p2.x - cur.pos.x;
    const fw = f.tangent.clone().setY(0).normalize(), rt = new THREE.Vector3().crossVectors(fw, up).normalize();
    let yaw = cur.pos.yaw ?? (Math.hypot(dirS, dirX) > 0.05 ? -Math.atan2(dirX, Math.max(0.01, dirS)) : 0);
    _m.makeBasis(rt, up, fw.clone().negate()); _q.setFromRotationMatrix(_m);
    group.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
    if (cur.g.mode === 'leap') { const u = cur.u; group.rotateX(lerp(0.35, -0.45, u)); }
    if (o.mesh.shell) o.mesh.shell.material.userData.u.uTime.value = t;
    return { mode: cur.g.mode, u: cur.u, pos: group.position };
  }
  return { group, update, mesh: o.mesh };
}

// ---------------------------------------------------------------- public API
export function buildCreature(scene, track, opts = {}) {
  const q = opts.quality ?? 1; // 1 = full, 0.6 = lighter
  // --- beast
  const A = apeDefs();
  const furC = new THREE.Color(0x2b2826);
  const ape = creatureMesh(A.R, A.P, { bbox: [[-0.56, -0.05, -0.92], [0.56, 1.36, 0.5]], cell: q >= 1 ? 0.0095 : 0.013, k: 0.05, weightK: 0.03 },
    furMaterial({ color: furC, furLen: 0.022, density: 420, scars: true }), furMaterial({ color: furC, furLen: 0.022, density: 420, scars: true, isShell: true }), q >= 1 ? 14 : 8);
  ape.base.material.userData.u.uTime = ape.shell.material.userData.u.uTime;
  const apeEyes = addEyes(ape.rig, 'head', [[-0.055, 1.097, -0.762], [0.055, 1.097, -0.762]], [1.7, 1.15, 0.2], 0.013);
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 0.35 });
  addTeeth(ape.rig, 'head', [[-0.045, 1.0, -0.82, -1], [0.045, 1.0, -0.82, -1]], 0.035, toothMat);   /* canines */
  addTeeth(ape.rig, 'head', [-0.032, -0.02, -0.008, 0.008, 0.02, 0.032].map(x => [x, 1.005, -0.832 + Math.abs(x) * 0.3, -1]), 0.014, toothMat);
  addTeeth(ape.rig, 'jaw', [-0.03, -0.015, 0, 0.015, 0.03].map(x => [x, 0.992, -0.808 + Math.abs(x) * 0.3, 1]), 0.012, toothMat);
  addTeeth(ape.rig, 'jaw', [[-0.04, 0.99, -0.8, 1], [0.04, 0.99, -0.8, 1]], 0.03, toothMat);
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshStandardMaterial({ color: 0x160607, roughness: 0.35 }));
  mouth.position.set(0, 1.01 - 1.08, -0.74 + 0.6); mouth.scale.set(1.2, 0.6, 1.3); ape.rig.byName.head.add(mouth);
  const beast = makeActor(scene, track, { mesh: ape, scale: APE_SCALE, script: apeScript(), pose: apePose, stride: 16 });

  // --- dinosaur
  const D = dinoDefs();
  const dmesh = creatureMesh(D.R, D.P, { bbox: [[-1.7, -0.1, -5.2], [1.7, 5.4, 7.8]], cell: q >= 1 ? 0.055 : 0.08, k: 0.25, weightK: 0.2 }, scaleMaterial({ color: 0x2e2a20 }), null, 0);
  addEyes(dmesh.rig, 'head', [[-0.42, 4.74, -3.86], [0.42, 4.74, -3.86]], [2.4, 1.4, 0.2], 0.06);
  const dTeeth = []; for (let i = 0; i < 9; i++) { const z = -3.75 - i * 0.13, x = 0.3 - i * 0.012; dTeeth.push([-x, 4.3, z, -1], [x, 4.3, z, -1]); }
  addTeeth(dmesh.rig, 'head', dTeeth, 0.14, toothMat);
  const jT = []; for (let i = 0; i < 8; i++) { const z = -3.8 - i * 0.13, x = 0.28 - i * 0.012; jT.push([-x, 4.32, z, 1], [x, 4.32, z, 1]); }
  addTeeth(dmesh.rig, 'jaw', jT, 0.12, toothMat);
  const dino = makeActor(scene, track, { mesh: dmesh, scale: 1, script: dinoScript(), pose: dinoPose, stride: 9 });

  const group = new THREE.Group(); group.add(beast.group); group.add(dino.group); scene.add(group);
  const events = [
    { t: 108, type: 'dino_enter' }, { t: 112, type: 'dino_stomp' }, { t: 114, type: 'dino_roar' }, { t: 122, type: 'dino_stomp' },
    { t: 134, type: 'beast_reveal' }, { t: 141, type: 'beast_land' }, { t: 142.4, type: 'beast_roar' }, { t: 146, type: 'beast_swipe' },
    { t: 155, type: 'beast_leap' }, { t: 162, type: 'beast_land' }, { t: 163.5, type: 'beast_roar' }, { t: 177, type: 'beast_grab' },
    { t: 186, type: 'beast_leap' }, { t: 204, type: 'beast_grab' }, { t: 214.5, type: 'beast_smash' }, { t: 236, type: 'beast_roar' },
  ];
  let state = {};
  function update(t, dt) {
    state.beast = beast.update(t); state.dino = dino.update(t);
    for (const e of apeEyes) e.material.color.setRGB(1.7, 1.15, 0.2).multiplyScalar(0.85 + 0.15 * Math.sin(t * 7));
  }
  function debugPose(which, mode, u, ph = 0, side = 1) {
    const a = which === 'dino' ? dino : beast; a.group.visible = true; a.group.position.set(0, 0, 0); a.group.quaternion.identity();
    applyPose(a.mesh.rig, (which === 'dino' ? dinoPose : apePose)(mode, u, ph, side));
  }
  return { group, update, debugPose, events, beast: beast.group, dino: dino.group, state, tris: { beast: ape.tris, dino: dmesh.tris } };
}

export { meshSDF, buildRig };
