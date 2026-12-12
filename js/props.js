// Set pieces measured from the reference shot sheet (analysis/shotsheet):
//  - giant start signal (inserts #2-#6: red 8.0, amber 8.34, green 10.38-10.71, full green 10.71)
//  - green hologram burst + light pillars over the grid at launch (oner #7, ~16.5-21 s)
//  - finish: park gate with autumn trees at the end of the elevated track (#44 195.7, #50 212.5)
//  - grid filler: ~40 extra racers so the start is as packed as the reference (#0 6.5 s, #7 19.8 s)
// All animation is a pure function of t.
import * as THREE from 'three';
import { planAt } from './vehicles.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

export const SIGNAL_S = 330, GATE_S = 4420, GRID_S0 = 120, GRID_S1 = 285;

function ledTexture() { // dense LED dot matrix inside a lens (reference close-ups)
  const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512); g.fillStyle = '#7a7a7a'; g.beginPath(); g.arc(256, 256, 240, 0, 7); g.fill();   // lens body glows too
  for (let y = 12; y < 512; y += 22) for (let x = 12 + ((y / 22) % 2) * 11; x < 512; x += 22) {
    const d = Math.hypot(x - 256, y - 256); if (d > 236) continue;
    const gr = g.createRadialGradient(x, y, 0, x, y, 10); gr.addColorStop(0, '#fff'); gr.addColorStop(0.5, '#bbb'); gr.addColorStop(1, '#000');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function buildProps(scene, track, quality = 1) {
  const group = new THREE.Group(); group.name = 'props'; scene.add(group);
  const R = rng(777);
  const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.4, metalness: 0.7 });
  const frame = (s) => track.frameAt(s);
  const orient = (obj, s, x, h, yaw = 0) => {
    const f = frame(s); obj.position.copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.normal, h);
    const m = new THREE.Matrix4().makeBasis(f.right, f.normal, f.tangent.clone().negate()); obj.quaternion.setFromRotationMatrix(m);
    if (yaw) obj.rotateY(yaw);
  };

  // ---------------------------------------------------------------- start signal
  const signal = new THREE.Group(); group.add(signal);
  const led = ledTexture();
  const housing = new THREE.Mesh(new THREE.BoxGeometry(5.4, 2.0, 1.1), dark); signal.add(housing);
  const lamps = [];
  const cols = [new THREE.Color(1.0, 0.06, 0.12), new THREE.Color(1.0, 0.5, 0.05), new THREE.Color(0.03, 1.0, 0.18)];
  cols.forEach((c, i) => {
    const x = (i - 1) * 1.75;
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.7, 40, 1, true, -Math.PI * 0.95, Math.PI * 1.9), dark); hood.rotation.x = Math.PI / 2; hood.rotation.y = Math.PI; hood.position.set(x, 0, 0.75); signal.add(hood);
    const mat = new THREE.MeshBasicMaterial({ map: led, color: c.clone().multiplyScalar(0.05), toneMapped: false });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.72, 48), mat); lens.position.set(x, 0, 0.56); signal.add(lens);
    const light = new THREE.PointLight(c, 0, 18, 2); light.position.set(x, 0, 1.6); signal.add(light);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(.736,.035,12,80),dark);
    bezel.position.set(x,0,.59); signal.add(bezel);
    const cover = new THREE.Mesh(new THREE.SphereGeometry(.73,64,32), new THREE.MeshPhysicalMaterial({
      color:c, transparent:true, opacity:.21, roughness:.17, metalness:.65, clearcoat:1, depthWrite:false
    }));
    cover.position.set(x,0,.56); cover.scale.z=.18; signal.add(cover);
    lamps.push({ mat, c, light, x });
  });
  // signal faces the grid (back along the track), hung from the gantry
  orient(signal, SIGNAL_S, 0, 9.5, 0);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(24, 0.5, 0.5), dark); orient(pole, SIGNAL_S, 0, 10.8); group.add(pole);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 11, 0.5), dark); orient(p, SIGNAL_S, s * 11.8, 5.5); group.add(p); }
  function signalState(t) { return [t < 8.34 ? 1 : 0, t >= 8.34 && t < 10.38 ? 1 : 0, t >= 10.38 ? 0.012 + 0.988 * smooth(10.60, 10.78, t) : 0]; }

  // ---------------------------------------------------------------- hologram launch burst
  const holo = new THREE.Group(); group.add(holo);
  const holoMat = new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `uniform float uT, uA; varying vec2 vUv;
      void main(){ vec2 p = (vUv-.5)*vec2(30.,180.);
        vec2 g = abs(fract(p/2.)-.5); float grid = smoothstep(.47,.5,max(g.x,g.y));
        float d = length(p*vec2(1.,.18)); float wave = exp(-pow((d - uT*22.)*.35,2.)) ;
        float fill = smoothstep(uT*22., uT*22.-30., d) * .25;
        float a = (grid*(.35+wave*2.) + wave*.6 + fill*grid) * uA;
        gl_FragColor = vec4(vec3(.15,1.,.45)*a*2.2, a); }` });
  const holoPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), holoMat); holoPlane.rotation.x = -Math.PI / 2; holoPlane.scale.set(30, 180, 1);
  orient(holo, (GRID_S0 + GRID_S1) / 2, 0, 0.15); holo.add(holoPlane);
  // light pillars along both rails
  const pillarMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 1.4, 0.55), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const pillarGeo = new THREE.CylinderGeometry(0.25, 0.6, 26, 10, 1, true); pillarGeo.translate(0, 13, 0);
  const pillars = new THREE.InstancedMesh(pillarGeo, pillarMat, 36); const pm = new THREE.Object3D();
  for (let i = 0; i < 36; i++) { const s = 60 + (i >> 1) * 28, x = (i & 1 ? 1 : -1) * 13; orient(pm, s, x, 0); pm.updateMatrix(); pillars.setMatrixAt(i, pm.matrix); }
  group.add(pillars);
  // sparkle points
  const NP = 1500, spPos = new Float32Array(NP * 3), spSeed = new Float32Array(NP);
  for (let i = 0; i < NP; i++) { const s = GRID_S0 + R() * (GRID_S1 - GRID_S0 + 60), x = (R() - 0.5) * 30; const p = track.place(s, x, R() * 4); spPos.set([p.x, p.y, p.z], i * 3); spSeed[i] = R(); }
  const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3)); spGeo.setAttribute('seed', new THREE.BufferAttribute(spSeed, 1));
  const spMat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uA: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: `attribute float seed; uniform float uT; varying float vA; void main(){ vec3 p = position + vec3(0., uT*(2.+seed*8.), 0.); vec4 mv = modelViewMatrix*vec4(p,1.); gl_PointSize = min(8.,(2.+seed*3.)*40./max(1.,-mv.z)); vA = fract(seed*13.+uT*.7); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,0.,d)*uA*(.4+.6*vA); gl_FragColor = vec4(vec3(.3,1.,.55)*a*3., a); }` });
  group.add(new THREE.Points(spGeo, spMat));

  // ---------------------------------------------------------------- finish gate + autumn park
  const gate = new THREE.Group(); group.add(gate);
  const stone = new THREE.MeshStandardMaterial({ color: 0x6b6258, roughness: 0.9 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 0.5, metalness: 0.8 });
  for (const s of [-1, 1]) {
    const pil = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8, 1.6), stone); pil.position.set(s * 8, 4, 0); pil.castShadow = true; gate.add(pil);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 2.0), stone); cap.position.set(s * 8, 8.25, 0); gate.add(cap);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.55, 20, 14), stone); ball.position.set(s * 8, 9.0, 0); gate.add(ball);
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(7.2, 0.14, 8, 64, Math.PI), iron); arch.position.set(0, 7.5, 0); gate.add(arch);
  const arch2 = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.1, 8, 64, Math.PI), iron); arch2.position.set(0, 7.5, 0); gate.add(arch2);
  for (let i = 0; i < 19; i++) { const a = i / 18 * Math.PI; const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.06), iron); bar.position.set(Math.cos(a) * 6.8, 7.5 + Math.sin(a) * 6.8, 0); bar.rotation.z = a - Math.PI / 2; gate.add(bar); }
  // chequered flag emblem at the crown
  { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#ddd'; g.fillRect(x * 8, y * 8, 8, 8); }
    const t = new THREE.CanvasTexture(c); t.magFilter = THREE.NearestFilter; const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.4, 8, 4), new THREE.MeshStandardMaterial({ map: t, side: THREE.DoubleSide, roughness: 0.7 }));
    flag.position.set(0, 15.2, 0); gate.add(flag); }
  // open iron gates swung inward
  for (const s of [-1, 1]) { const leaf = new THREE.Group(); leaf.position.set(s * 7.1, 0, 0); gate.add(leaf); leaf.rotation.y = s * 1.1;
    for (let i = 0; i < 10; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 6, 0.06), iron); b.position.set(-s * (0.3 + i * 0.68), 3, 0); leaf.add(b); }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.1, 0.08), iron); rail.position.set(-s * 3.4, 5.6, 0); leaf.add(rail); }
  orient(gate, GATE_S, 0, 0);
  // autumn trees: instanced foliage clumps + trunks on both sides and beyond the gate
  const NT = Math.round(260 * quality);
  const fol = new THREE.IcosahedronGeometry(1, 3); { const p = fol.attributes.position, col = []; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i); const n = Math.sin(v.x * 9.1) * Math.sin(v.y * 7.3 + v.z * 8.7) + 0.5 * Math.sin(v.x * 23 + v.z * 19); v.multiplyScalar(1 + 0.16 * n); p.setXYZ(i, v.x, v.y, v.z); const b = 0.55 + 0.45 * (0.5 + 0.5 * n) * (0.6 + 0.4 * Math.max(0, v.y)); col.push(b, b * (0.92 + 0.08 * n), b * 0.85); } fol.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); fol.computeVertexNormals(); }
  const folMat = new THREE.MeshStandardMaterial({ roughness: 0.92, vertexColors: true });
  const folIM = new THREE.InstancedMesh(fol, folMat, NT * 16); const trunkIM = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.45, 1, 8), new THREE.MeshStandardMaterial({ color: 0x2a1f18, roughness: 0.9 }), NT);
  const palette = [0xd2691e, 0xe08a2a, 0xb8401a, 0xf0a830, 0x9a3a12, 0xc8781c, 0x7a5a20];
  const o3 = new THREE.Object3D(); let fi = 0;
  for (let i = 0; i < NT; i++) {
    const s = GATE_S - 160 + R() * 420, side = R() < 0.5 ? -1 : 1; let x = side * (16 + R() * 90);
    if (s > GATE_S + 25) x = (R() < 0.5 ? -1 : 1) * (6 + R() * 110);
    const base = track.place(Math.min(s, 4690), x, 0); base.y = -1.0;   // trees stand on the ground; canopies reach deck level (reference #50)
    const hgt = 9 + R() * 11; o3.position.copy(base).setY(base.y + hgt / 2); o3.scale.set(1, hgt, 1); o3.rotation.set(0, 0, 0); o3.updateMatrix(); trunkIM.setMatrixAt(i, o3.matrix);
    const n = 16; for (let j = 0; j < n; j++) { const r = 1.3 + R() * 1.7; o3.position.set(base.x + (R() - 0.5) * 7, base.y + hgt * (0.6 + R() * 0.55), base.z + (R() - 0.5) * 7); o3.scale.set(r, r * (0.75 + R() * 0.3), r); o3.rotation.set(R() * 3, R() * 3, 0); o3.updateMatrix(); folIM.setMatrixAt(fi, o3.matrix); folIM.setColorAt(fi, new THREE.Color(palette[(R() * palette.length) | 0]).multiplyScalar(0.8 + R() * 0.4)); fi++; }
  }
  folIM.count = fi; folIM.castShadow = trunkIM.castShadow = true; folIM.receiveShadow = true; group.add(folIM, trunkIM);

  // ---------------------------------------------------------------- grid filler racers (instanced, launch then fade back)
  const NF = Math.round(44 * Math.max(0.5, quality));
  const body = new THREE.BoxGeometry(1.9, 0.75, 4.4); body.translate(0, 0.62, 0);
  const cabin = new THREE.BoxGeometry(1.55, 0.5, 2.2); cabin.translate(0, 1.22, 0.25);
  const wheelsG = new THREE.CylinderGeometry(0.34, 0.34, 2.0, 12); wheelsG.rotateZ(Math.PI / 2);
  const w1 = wheelsG.clone().translate(0, 0.34, -1.35), w2 = wheelsG.clone().translate(0, 0.34, 1.35);
  const fillerBody = new THREE.InstancedMesh(body, new THREE.MeshPhysicalMaterial({ roughness: 0.3, metalness: 0.5, clearcoat: 0.8 }), NF);
  const fillerCab = new THREE.InstancedMesh(cabin, new THREE.MeshPhysicalMaterial({ color: 0x0b0d10, roughness: 0.08, metalness: 0.3, clearcoat: 1 }), NF);
  const fillerW1 = new THREE.InstancedMesh(w1, new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8 }), NF), fillerW2 = new THREE.InstancedMesh(w2, fillerW1.material, NF);
  const lightsG = new THREE.BoxGeometry(1.5, 0.12, 0.05); lightsG.translate(0, 0.8, 2.21);
  const fillerTail = new THREE.InstancedMesh(lightsG, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.1), toneMapped: false }), NF);
  const fcol = [0xd9d6d0, 0x1c1d22, 0x9a1a1a, 0x3a3d44, 0xc9b27a, 0x2b4a6a, 0x777b80, 0xe8e2d0, 0x5a2a1a];
  const F = [];
  for (let i = 0; i < NF; i++) {
    const row = Math.floor(i / 5), lane = i % 5;
    F.push({ s0: GRID_S1 - 30 - row * 7.5 - R() * 1.5, x: (lane - 2) * 4.2 + (R() - 0.5) * 0.8, v: 28 + R() * 22, react: 0.2 + R() * 1.4, fade: 28 + R() * 30, wob: R() * 6 });
    fillerBody.setColorAt(i, new THREE.Color(fcol[(R() * fcol.length) | 0]));
  }
  for (const m of [fillerBody, fillerCab, fillerW1, fillerW2]) { m.castShadow = true; m.frustumCulled = false; group.add(m); }
  fillerTail.frustumCulled = false; group.add(fillerTail);
  const START = 16.5;
  function fillerUpdate(t) {
    const show = t < 40;
    for (const m of [fillerBody, fillerCab, fillerW1, fillerW2, fillerTail]) m.visible = show;
    if (!show) return;
    for (let i = 0; i < NF; i++) {
      const f = F[i]; const tt = Math.max(0, t - START - f.react);
      const s = f.s0 + 0.5 * Math.min(tt, 4) * f.v / 4 * Math.min(tt, 4) + Math.max(0, tt - 4) * f.v * 0.75;
      const x = f.x + Math.sin(t * 0.3 + f.wob) * 0.6 * smooth(START, START + 3, t);
      orient(o3, Math.min(s, 1490), x, 0); o3.scale.setScalar(1); o3.updateMatrix();
      for (const m of [fillerBody, fillerCab, fillerW1, fillerW2, fillerTail]) m.setMatrixAt(i, o3.matrix);
    }
    for (const m of [fillerBody, fillerCab, fillerW1, fillerW2, fillerTail]) m.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- elevated viaduct over the avenue (reference 90-110 s: driving under the el)
  const steel = new THREE.MeshStandardMaterial({ color: 0x2a2723, roughness: 0.55, metalness: 0.75 });
  const boxG = new THREE.BoxGeometry(1, 1, 1);
  const VIA0 = 1600, VIA1 = 2090, VH = 8.6, nSeg = Math.ceil((VIA1 - VIA0) / 6);
  const via = new THREE.InstancedMesh(boxG, steel, nSeg * 6 + 200); let vi = 0;
  const putBox = (s, x, h, w, hh, len, yaw = 0) => { orient(o3, s, x, h, yaw); o3.scale.set(w, hh, len); o3.updateMatrix(); via.setMatrixAt(vi++, o3.matrix); };
  for (let k = 0; k < nSeg; k++) {
    const s = VIA0 + k * 6 + 3;
    putBox(s, 0, VH + 0.5, 26, 0.35, 6.05);                 // deck plate
    for (const gx of [-9, -3, 3, 9]) putBox(s, gx, VH - 0.4, 0.5, 1.4, 6.05);   // longitudinal girders
    if (k % 3 === 0) { putBox(s, 0, VH - 1.0, 25, 0.5, 0.4);                    // cross beam
      for (const cx of [-12.4, 12.4]) putBox(s, cx, VH / 2 - 0.5, 0.7, VH + 1, 0.7); }  // columns outside the kerbs
  }
  via.count = vi; via.castShadow = true; via.receiveShadow = true; group.add(via);

  // ---------------------------------------------------------------- pipe trailer the hero drives under (reference 102.8-105.4 s)
  const trailer = new THREE.Group(); group.add(trailer);
  const red = new THREE.MeshStandardMaterial({ color: 0x5a1c16, roughness: 0.5, metalness: 0.6 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x121212, roughness: 0.85 });
  const bed = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.25, 13.5), steel); bed.position.set(0, 1.55, 6.75); trailer.add(bed);
  for (const sx of [-1, 1]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.45, 13.5), red); rail.position.set(sx * 1.4, 1.35, 6.75); trailer.add(rail); }
  const pipeG = new THREE.CylinderGeometry(0.32, 0.32, 13.2, 18, 1, true); pipeG.rotateX(Math.PI / 2);
  const pipeM = new THREE.MeshStandardMaterial({ color: 0x6f6a62, roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide });
  [[-0.9, 0], [-0.3, 0], [0.3, 0], [0.9, 0], [-0.6, 0.55], [0, 0.55], [0.6, 0.55], [-0.3, 1.1], [0.3, 1.1]].forEach(([x, y]) => { const p = new THREE.Mesh(pipeG, pipeM); p.position.set(x, 2.0 + y, 6.75); p.castShadow = true; trailer.add(p); });
  const wheelG = new THREE.CylinderGeometry(0.5, 0.5, 0.32, 20); wheelG.rotateZ(Math.PI / 2);
  for (const z of [11.2, 12.4]) for (const sx of [-1, 1]) { const w = new THREE.Mesh(wheelG, tyre); w.position.set(sx * 1.38, 0.5, z); trailer.add(w); }
  const tractor = new THREE.Group(); trailer.add(tractor); tractor.position.z = -1.5;
  { const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 2.6), red); cab.position.set(0, 2.1, -1.4); tractor.add(cab);
    const hood = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.4, 2.0), red); hood.position.set(0, 1.5, -3.6); tractor.add(hood);
    for (const z of [-3.8, 0.6, 1.8]) for (const sx of [-1, 1]) { const w = new THREE.Mesh(wheelG, tyre); w.position.set(sx * 1.2, 0.5, z); tractor.add(w); } }
  trailer.traverse(o => { if (o.isMesh) o.castShadow = true; });
  function trailerUpdate(t) {
    trailer.visible = t > 97 && t < 112; if (!trailer.visible) return;
    if (t >= 106.41) {
      // A second crossing carrier. Its open span passes over the sliding coupe.
      const h=planAt('hero',t);
      orient(trailer,h.s+1.4-(t-107.25)*3.2,h.x+4.25+(t-107.25)*1.1,0,-Math.PI/2);
      return;
    }
    const h = planAt('hero', 103.2) || { s: 1930, x: 0 };
    const s = h.s + (t - 103.2) * 12;        // rear of the bed meets the hero at 103.2, hero exits the front ~104.6
    orient(trailer, s, h.x, 0); trailer.rotateY(Math.PI);   // bed extends forward (+s) from its rear
  }

  // ---------------------------------------------------------------- freeway exit (reference 84 s): green overhead signs + loop ramp
  {
    const signTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 96; const g = c.getContext('2d');
      g.fillStyle = '#1d6b3a'; g.fillRect(0, 0, 256, 96); g.strokeStyle = '#e8f0e8'; g.lineWidth = 4; g.strokeRect(6, 6, 244, 84);
      g.fillStyle = '#e8f0e8'; for (let i = 0; i < 3; i++) g.fillRect(24, 22 + i * 22, 120 + (i * 37) % 80, 9);   // text-like bars, no words
      g.beginPath(); g.moveTo(210, 30); g.lineTo(232, 48); g.lineTo(210, 66); g.fill(); return new THREE.CanvasTexture(c); })();
    const signM = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.6 });
    for (const sS of [1470, 1560]) {
      const gan = new THREE.Group(); group.add(gan); orient(gan, sS, 0, 0);
      const beam = new THREE.Mesh(new THREE.BoxGeometry(26, 0.6, 0.6), steel); beam.position.y = 7.6; gan.add(beam);
      for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 7.6, 0.5), steel); p.position.set(sx * 12.6, 3.8, 0); gan.add(p); }
      for (const [x, w] of [[-6, 7], [2, 6], [8.5, 5]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, w * 0.38, 0.15), [steel, steel, steel, steel, signM, steel]); b.position.set(x, 9.0, 0.2); b.rotation.y = Math.PI; gan.add(b); }
    }
    // loop-the-loop ramp beside the exit: flat ribbon swept along a vertical loop with lateral drift
    const C = new THREE.Curve(); C.getPoint = (u, out = new THREE.Vector3()) => { const a = u * Math.PI * 2.4 - 0.2 * Math.PI, r = 18;
      return out.set(u * 14, r - Math.cos(a) * r, Math.sin(a) * r + u * 60); };
    const N = 160, W = 9, pos = [], idx = [];
    for (let i = 0; i <= N; i++) { const u = i / N, p = C.getPoint(u), p2 = C.getPoint(Math.min(1, u + 1e-3)), tng = p2.clone().sub(p).normalize();
      const side = new THREE.Vector3(1, 0, 0); const nrm = new THREE.Vector3().crossVectors(tng, side).normalize(); const sd = new THREE.Vector3().crossVectors(nrm, tng).normalize();
      pos.push(...p.clone().addScaledVector(sd, -W / 2).toArray(), ...p.clone().addScaledVector(sd, W / 2).toArray());
      if (i < N) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); } }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); lg.setIndex(idx); lg.computeVertexNormals();
    const loop = new THREE.Mesh(lg, new THREE.MeshStandardMaterial({ color: 0x3a3836, roughness: 0.8, metalness: 0.3, side: THREE.DoubleSide })); loop.castShadow = true;
    const lgrp = new THREE.Group(); lgrp.add(loop); orient(lgrp, 1500, 40, 0, -Math.PI / 2); group.add(lgrp);
    for (let i = 0; i < 10; i++) { const p = C.getPoint(i / 9); if (p.y < 3) continue; const col = new THREE.Mesh(boxG, steel); col.scale.set(0.8, p.y, 0.8); col.position.set(p.x, p.y / 2, p.z); lgrp.add(col); }
  }

  // ---------------------------------------------------------------- avenue/lantern street dressing (reference 105-150 s): parked cars, wreck piles, blue chevron barriers
  {
    const parkBody = new THREE.InstancedMesh(body, new THREE.MeshPhysicalMaterial({ roughness: 0.45, metalness: 0.4, clearcoat: 0.5 }), 160);
    const parkCab = new THREE.InstancedMesh(cabin, fillerCab.material, 160), parkW1 = new THREE.InstancedMesh(w1, fillerW1.material, 160), parkW2 = new THREE.InstancedMesh(w2, fillerW1.material, 160);
    let n = 0; const pcol = [0x2b2b2b, 0x5b5f66, 0x7a1414, 0xd9a400, 0x23324a, 0x8c8a84, 0x1b1d22, 0x3d5a6c];
    for (let s0 = 1620; s0 < 3150 && n < 160; s0 += 6 + R() * 12) {
      if (s0 > 2580 && s0 < 2650) continue;
      const side = R() < 0.5 ? -1 : 1, dmg = R() < 0.25;
      orient(o3, s0, side * 10.7, 0, (R() - 0.5) * 0.08 + (dmg ? (R() - 0.5) * 0.8 : 0)); if (dmg) o3.rotateZ((R() - 0.5) * 0.25);
      o3.scale.set(1, dmg ? 0.82 : 1, 1); o3.updateMatrix();
      for (const m of [parkBody, parkCab, parkW1, parkW2]) m.setMatrixAt(n, o3.matrix);
      parkBody.setColorAt(n, new THREE.Color(pcol[(R() * pcol.length) | 0]).multiplyScalar(dmg ? 0.45 : 1)); n++;
    }
    for (const m of [parkBody, parkCab, parkW1, parkW2]) { m.count = n; m.castShadow = true; m.receiveShadow = true; group.add(m); }
    // wreck piles: crushed panels + beams at the kerb
    const wreck = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x2c2824, roughness: 0.85, metalness: 0.5 }), 240); let wn = 0;
    for (const sP of [1700, 1880, 2050, 2240, 2410, 2760, 2990, 3480, 3760, 4050]) for (let k = 0; k < 24 && wn < 240; k++) {
      const side = sP % 2 ? 1 : -1; orient(o3, sP + (R() - 0.5) * 8, side * (11 + R() * 2.5), R() * 1.4, R() * 3);
      o3.rotation.x += (R() - 0.5) * 1.2; o3.rotation.z += (R() - 0.5) * 1.2; o3.scale.set(0.4 + R() * 2.2, 0.08 + R() * 0.5, 0.4 + R() * 2.6); o3.updateMatrix(); wreck.setMatrixAt(wn++, o3.matrix); }
    wreck.count = wn; wreck.castShadow = true; group.add(wreck);
    // blue neon chevron barriers lining the lantern street entrance
    const chev = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d'); g.fillStyle = '#07090c'; g.fillRect(0, 0, 256, 64);
      g.strokeStyle = '#7fd8ff'; g.lineWidth = 9; g.shadowColor = '#4ab8ff'; g.shadowBlur = 12;
      for (let i = 0; i < 4; i++) { const x = 30 + i * 60; g.beginPath(); g.moveTo(x, 10); g.lineTo(x + 26, 32); g.lineTo(x, 54); g.stroke(); } return new THREE.CanvasTexture(c); })();
    const chevM = new THREE.MeshBasicMaterial({ map: chev, color: new THREE.Color(1.6, 1.6, 1.6), toneMapped: false });
    const board = new THREE.InstancedMesh(new THREE.BoxGeometry(2.4, 0.9, 0.12), [steel, steel, steel, steel, chevM, chevM], 80); let bn = 0;
    for (let s0 = 2604; s0 < 2760; s0 += 4.2) for (const side of [-1, 1]) { orient(o3, s0, side * 10.2, 0.9, side * Math.PI / 2); o3.scale.set(1, 1, 1); o3.updateMatrix(); if (bn < 80) board.setMatrixAt(bn++, o3.matrix); }
    board.count = bn; group.add(board);
  }

  const updateDeck = brokenDeck(group, track);
  function update(t) {
    trailerUpdate(t);
    updateDeck(t);
    const st = signalState(t);
    lamps.forEach((l, i) => { l.mat.color.copy(l.c).multiplyScalar(0.012 + st[i] * (i === 2 ? 1.24 : 2.4)); /* green stays below ACES white-out */ l.light.intensity = st[i] * 7; });
    signal.visible = t < 40;
    const u = clamp((t - 16.2) / 6, 0, 1);
    const a = smooth(16.2, 16.8, t) * (1 - smooth(21, 26, t));
    holoMat.uniforms.uT.value = u * 6; holoMat.uniforms.uA.value = a; spMat.uniforms.uT.value = Math.max(0, t - 16.2); spMat.uniforms.uA.value = a;
    pillarMat.opacity = smooth(14.5, 16.5, t) * (1 - smooth(22, 28, t)) * 0.55;
    holo.visible = pillars.visible = a > 0.001 || pillarMat.opacity > 0.001;
    fillerUpdate(t);
  }
  // director anchors for inserts
  function anchor(name) {
    if (name === 'signal') { const p = new THREE.Vector3(); signal.getWorldPosition(p); const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(signal.quaternion); return { pos: p, fwd, lamps: lamps.map(l => l.x), quat: signal.quaternion.clone() }; }
    if (name === 'gate') { const p = new THREE.Vector3(); gate.getWorldPosition(p); return { pos: p, fwd: frame(GATE_S).tangent.clone(), s: GATE_S }; }
    return null;
  }
  return { group, update, anchor };
}

// Buckling ties and ruptured stringers. Rotate about the broken ends so the
// timbers remain attached as the deck fails. Time is absolute for scrubbing.
function brokenDeck(group,track) {
  const rand=rng(7845), pieces=[], obj=new THREE.Object3D();
  const mesh=new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1).translate(.5,0,0),
    new THREE.MeshStandardMaterial({roughness:.71}),540);
  mesh.castShadow=mesh.receiveShadow=true;
  mesh.frustumCulled=false;
  group.add(mesh);
  for(let i=0;i<mesh.count;i++){
    const side=rand()<.5?-1:1, beam=i%7===0;
    const s=i<360?4263+rand()*53:4324+rand()*21;
    const x=side*(3.7+rand()*7.2), frame=track.frameAt(s);
    const q=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
      frame.right,frame.normal,frame.tangent.clone().negate()));
    const length=.32+rand()**2*(beam?5.8:3.4);
    const angle=(side===1?0:Math.PI)+(rand()-.5)*2.8;
    pieces.push({p:track.place(s,x,.035),q,length,angle,tilt:rand()**2*1.14,
      roll:rand()*.6, size:beam?.19:.075, start:215.7+(s-4263)*.035+rand()*.42});
    mesh.setColorAt(i,new THREE.Color(beam?0x4e4541:0x805337).multiplyScalar(.32+rand()));
  }
  let settled=false;
  return t=>{
    mesh.visible=t>215.7;
    if(!mesh.visible || (settled && t>=221)) return;
    settled=t>=221;
    pieces.forEach((v,i)=>{
      const u=smooth(v.start,v.start+.63,t);
      obj.position.copy(v.p); obj.position.y-=.3*(1-u);
      obj.quaternion.copy(v.q);
      obj.rotateY(v.angle); obj.rotateZ(v.tilt*(u+.55*Math.sin(u*Math.PI))); obj.rotateX(v.roll);
      obj.scale.set(v.length,v.size,.19);
      obj.updateMatrix(); mesh.setMatrixAt(i,obj.matrix);
    });
    mesh.instanceMatrix.needsUpdate=true;
  };
}
