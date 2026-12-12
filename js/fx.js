// Deterministic GPU effects (pure functions of t, so scrubbing is exact):
//  - fireballs + smoke plumes at the race's explode/smash/stomp events and reference-only blasts
//  - debris chunks thrown from every impact
//  - ambient dust motes + low dust sheets around the camera, density per section (bridge dusty, elevated heaviest)
// Each particle's state is computed in the vertex shader from (uTime - start); nothing is simulated on the CPU.
import * as THREE from 'three';
import { raceTimeline, planAt, heroS } from './vehicles.js';

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }

export function buildFX(scene, track, quality = 1, impacts = []) {
  const group = new THREE.Group(); group.name = 'fx'; scene.add(group);
  const R = rng(4711);
  // ---- blast list: race events + blasts only visible in the reference shot sheet
  const blasts = [];
  for (const e of raceTimeline) {
    if (!['explode', 'smash', 'stomp', 'crush', 'collapse', 'wreck', 'land', 'grab', 'crash', 'swipe'].includes(e.type)) continue;
    const p = planAt(e.id, e.t) || planAt('hero', e.t);
    const size = { explode: 1.6, smash: 1.1, stomp: 0.9, crush: 0.6, collapse: 0.4, wreck: 0.35, land: 1.2, grab: 0.5, crash: 0.8, swipe: 0.7 }[e.type];
    blasts.push({ t: e.t, pos: track.place(p.s, p.x, 0.8), size, fire: e.type === 'explode' || e.type === 'smash' ? 1 : e.type === 'collapse' || e.type === 'wreck' ? 0 : e.type === 'crash' ? 0.45 : 0.25 });
  }
  const extra = [[32.4, 0, 0, 0.8, 0.6], [53.4, 25, -6, 1.2, 1], [77.9, 30, 5, 1.0, 1], [92.7, 40, -5, 1.3, 1], [117.3, 30, 4, 1.0, 0.8],
    [155.8, 18, -26, .85, 1], [168.1, 20, 6, 1.0, 0.6], [184.2, 25, -4, 1.2, 0.8], [194.6, 45, 0, 2.0, 1], [229.3, -10, 3, 1.0, 0.4]];
  for (const [t, ds, x, size, fire] of extra) blasts.push({ t, pos: track.place(heroS(t) + ds, x, ds === 18 ? 26 : 0.8), size, fire });
  for (const it of impacts) { const t = typeof it === 'number' ? it : it.t; if (blasts.some(b => Math.abs(b.t - t) < 0.6)) continue;
    // measured sound with no scripted cause: a scrape/impact burst just ahead of the hero (sparks, debris, small fire)
    const x = (Math.sin(t * 7.1) > 0 ? 1 : -1) * (3 + Math.abs(Math.sin(t * 3.3)) * 4);
    blasts.push({ t, pos: track.place(heroS(t) + 14 + Math.abs(Math.sin(t)) * 10, x, 0.8), size: 0.55, fire: 0.35 }); }
  blasts.sort((a, b) => a.t - b.t);

  // ---- fireball / smoke billboards
  const PER = Math.round(26 * quality), N = blasts.length * PER;
  const quad = new THREE.PlaneGeometry(1, 1);
  const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position); g.setAttribute('uv', quad.attributes.uv);
  const aOrigin = new Float32Array(N * 3), aDir = new Float32Array(N * 3), aT0 = new Float32Array(N), aSeed = new Float32Array(N), aKind = new Float32Array(N), aSize = new Float32Array(N);
  let i = 0;
  for (const b of blasts) for (let k = 0; k < PER; k++, i++) {
    aOrigin.set([b.pos.x, b.pos.y, b.pos.z], i * 3);
    const th = R() * Math.PI * 2, up = 0.2 + R() * 0.8, sp = (k < PER * 0.45 ? 4 + R() * 7 : 1.5 + R() * 3) * b.size;
    aDir.set([Math.cos(th) * (1 - up * 0.5) * sp, up * sp * 1.3, Math.sin(th) * (1 - up * 0.5) * sp], i * 3);
    aT0[i] = b.t + R() * 0.12; aSeed[i] = R(); aKind[i] = k < PER * 0.45 * b.fire ? 0 : 1; aSize[i] = b.size * (2.5 + R() * 3);
  }
  g.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(aOrigin, 3)); g.setAttribute('aDir', new THREE.InstancedBufferAttribute(aDir, 3));
  g.setAttribute('aT0', new THREE.InstancedBufferAttribute(aT0, 1)); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
  g.setAttribute('aKind', new THREE.InstancedBufferAttribute(aKind, 1)); g.setAttribute('aSize', new THREE.InstancedBufferAttribute(aSize, 1));
  g.instanceCount = N;
  const noise = /* glsl */`
    float h3(vec3 p){ p = fract(p*.3183099+.1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f);
      return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float fbm(vec3 p){ float a=.5, s=0.; for(int i=0;i<4;i++){ s+=a*n3(p); p*=2.03; a*=.5; } return s; }`;
  const updateScrape=buildScrape(group,track,noise);
  const fireMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFog: { value: new THREE.Color(0x8d8b82) } }, transparent: true, depthWrite: false, toneMapped: true,
    vertexShader: /* glsl */`
      attribute vec3 aOrigin, aDir; attribute float aT0, aSeed, aKind, aSize; uniform float uTime;
      varying vec2 vUv; varying float vAge, vKind, vSeed, vLife; varying float vDepth;
      void main(){
        float life = aKind < .5 ? 1.6 + aSeed : 7. + aSeed*5.;
        float age = uTime - aT0; vAge = age; vKind = aKind; vSeed = aSeed; vLife = life;
        if (age < 0. || age > life) { gl_Position = vec4(2.,2.,2.,1.); return; }
        float drag = (1. - exp(-age*2.2))/2.2;
        vec3 p = aOrigin + aDir*drag + vec3(0., aKind > .5 ? age*age*.18 + age*1.2 : age*1.6, 0.);
        float sz = aSize * (aKind < .5 ? .5 + 1.1*sqrt(age/life) : .6 + 1.8*sqrt(age/life));
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        mv.xy += (uv - .5) * sz;
        vUv = uv; vDepth = -mv.z; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */`
      uniform float uTime; uniform vec3 uFog; varying vec2 vUv; varying float vAge, vKind, vSeed, vLife, vDepth;
      ${noise}
      void main(){
        vec2 c = vUv - .5; float r = length(c)*2.;
        float n = fbm(vec3(c*3.2, vSeed*10. + vAge*.6));
        float shape = smoothstep(1., .55, r + (n - .5)*1.3) * (.55 + .9*n);
        float u = vAge / vLife;
        vec3 col; float a;
        if (vKind < .5) { // fire: white-yellow core -> orange -> dark, fades into smoke
          float heat = clamp(1.2 - u*1.4 - r*.6 + (n-.5)*.6, 0., 1.);
          col = mix(vec3(.12,.04,.015), mix(vec3(1.6,.45,.08), vec3(3.2,1.6,.45), smoothstep(.7,1.,heat)), smoothstep(.05,.55,heat));
          a = shape * (1. - smoothstep(.55, 1., u));
        } else {          // smoke: dark, lit a bit from below early on
          col = mix(vec3(.05,.045,.04), uFog*.45, u*u) + vec3(.6,.25,.05) * max(0., 1. - vAge*1.3) * .6;
          a = shape * .8 * smoothstep(0., .06, u) * (1. - smoothstep(.55, 1., u));
        }
        gl_FragColor = vec4(col, a);
      }`,
  });
  const fire = new THREE.Mesh(g, fireMat); fire.frustumCulled = false; fire.renderOrder = 5; group.add(fire);
  // flash lights: a few pooled point lights moved to the most recent blasts
  const flashes = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff9040, 0, 120, 1.6); group.add(l); return l; });

  // ---- debris chunks (instanced boxes, ballistic, settle on the road height of their blast)
  const DPER = Math.round(16 * quality), ND = blasts.length * DPER;
  const deb = new THREE.InstancedMesh((() => { const gg = new THREE.IcosahedronGeometry(1, 0); gg.scale(1, 0.45, 0.7); return gg; })(), new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.8, metalness: 0.3 }), ND);
  deb.castShadow = true; deb.frustumCulled = false; group.add(deb);
  const D = []; for (const b of blasts) for (let k = 0; k < DPER; k++) { const th = R() * 6.283, sp = (6 + R() * 14) * b.size; D.push({ t0: b.t, o: b.pos, v: new THREE.Vector3(Math.cos(th) * sp * 0.6, 6 + R() * 12 * b.size, Math.sin(th) * sp * 0.6), s: 0.06 + R() * 0.22 * b.size, w: new THREE.Vector3(R(), R(), R()).multiplyScalar(10), floor: b.pos.y - 0.8 }); }
  const o3 = new THREE.Object3D();

  // ---- ambient dust: camera-relative wrapped volume of soft motes + low sheets
  const NM = Math.round(1400 * quality);
  const mg = new THREE.BufferGeometry(); const mp = new Float32Array(NM * 3), ms = new Float32Array(NM);
  for (let k = 0; k < NM; k++) { mp.set([R() * 60 - 30, R() * 18 - 3, R() * 60 - 30], k * 3); ms[k] = R(); }
  mg.setAttribute('position', new THREE.BufferAttribute(mp, 3)); mg.setAttribute('seed', new THREE.BufferAttribute(ms, 1));
  const moteMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uA: { value: 0.5 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute float seed; uniform float uTime; uniform vec3 uCam; varying float vA;
      void main(){ vec3 p = position + vec3(sin(uTime*.3+seed*20.)*2., uTime*.15*(seed-.3), cos(uTime*.25+seed*13.)*2. + uTime*1.5);
        p = mod(p - uCam + 30., vec3(60., 21., 60.)) - vec3(30., 3., 30.) + uCam;
        vec4 mv = modelViewMatrix*vec4(p,1.); gl_PointSize = (1.2 + seed*2.)*260./-mv.z; vA = smoothstep(40., 4., -mv.z) * smoothstep(.3, 2., -mv.z);
        gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uA; varying float vA; void main(){ float d = length(gl_PointCoord-.5); float a = smoothstep(.5,0.,d)*vA*uA; gl_FragColor = vec4(vec3(1.,.9,.75)*a*.35, a); }` });
  const motes = new THREE.Points(mg, moteMat); motes.frustumCulled = false; group.add(motes);
  // dust sheets: big soft quads hugging the road around the camera
  const NS = Math.round(60 * quality);
  const sg = new THREE.InstancedBufferGeometry(); sg.index = quad.index; sg.setAttribute('position', quad.attributes.position); sg.setAttribute('uv', quad.attributes.uv);
  const sOff = new Float32Array(NS * 3), sSeed = new Float32Array(NS);
  for (let k = 0; k < NS; k++) { sOff.set([R() * 120 - 60, R() * 4, R() * 120 - 60], k * 3); sSeed[k] = R(); }
  sg.setAttribute('aOff', new THREE.InstancedBufferAttribute(sOff, 3)); sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sSeed, 1)); sg.instanceCount = NS;
  const sheetMat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uGround: { value: 0 }, uA: { value: 0.3 }, uCol: { value: new THREE.Color(0x9a8e7e) } },
    transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 aOff; attribute float aSeed; uniform float uTime; uniform vec3 uCam; uniform float uGround; varying vec2 vUv; varying float vS, vF;
      void main(){ vec3 c = aOff + vec3(uTime*(1.+aSeed*2.), 0., uTime*.7);
        c.xz = mod(c.xz - uCam.xz + 60., 120.) - 60. + uCam.xz; c.y = uGround + 1.2 + aOff.y;
        vec4 mv = modelViewMatrix*vec4(c,1.); mv.xy += (uv-.5)*vec2(26., 9.)*(0.8+aSeed);
        vUv = uv; vS = aSeed; vF = smoothstep(2., 10., -mv.z) * smoothstep(90., 40., -mv.z); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime, uA; uniform vec3 uCol; varying vec2 vUv; varying float vS, vF; ${noise}
      void main(){ vec2 c = vUv-.5; float n = fbm(vec3(c*vec2(2.,4.)*2. + vS*7., uTime*.08 + vS));
        float a = smoothstep(.5, .1, length(c*vec2(1., 1.6))) * smoothstep(.35, .75, n) * uA * vF;
        gl_FragColor = vec4(uCol, a); }` });
  const sheets = new THREE.Mesh(sg, sheetMat); sheets.frustumCulled = false; sheets.renderOrder = 4; group.add(sheets);

  const DUST = { start: [0.25, 0.1], bridge: [0.55, 0.35], avenue: [0.45, 0.3], neon: [0.35, 0.5], elevated: [0.65, 0.55], finish: [0.6, 0.6] };
  function update(t, cam) {
    updateScrape(t);
    fireMat.uniforms.uTime.value = t;
    // flash lights follow the 3 most recent live blasts
    let li = 0; for (let k = blasts.length - 1; k >= 0 && li < 3; k--) { const b = blasts[k], age = t - b.t; if (age < 0 || age > 1.5) continue;
      const l = flashes[li++]; l.position.copy(b.pos).add(new THREE.Vector3(0, 3, 0)); l.intensity = 500 * b.fire * b.size * Math.exp(-age * 4); }
    for (; li < 3; li++) flashes[li].intensity = 0;
    // debris
    let n = 0;
    for (const d of D) { const a = t - d.t0; if (a < 0 || a > 9) continue;
      const tl = Math.min(a, 2.2); o3.position.copy(d.o).addScaledVector(d.v, tl * 0.9); o3.position.y = Math.max(d.floor, d.o.y + d.v.y * tl - 9.8 * 0.5 * tl * tl);
      o3.rotation.set(d.w.x * tl, d.w.y * tl, d.w.z * tl); o3.scale.setScalar(d.s); o3.updateMatrix(); deb.setMatrixAt(n++, o3.matrix); }
    deb.count = n; deb.instanceMatrix.needsUpdate = true;
    const sec = track.section(heroS(t)).name, [ma, sa] = DUST[sec] || [0.4, 0.3];
    moteMat.uniforms.uTime.value = t; moteMat.uniforms.uCam.value.copy(cam.position); moteMat.uniforms.uA.value += (ma - moteMat.uniforms.uA.value) * 0.05;
    sheetMat.uniforms.uTime.value = t; sheetMat.uniforms.uCam.value.copy(cam.position); sheetMat.uniforms.uA.value += (sa - sheetMat.uniforms.uA.value) * 0.05;
    sheetMat.uniforms.uGround.value = track.place(heroS(t), 0, 0).y;
  }
  return { group, update, blasts };
}

// Short-lived road spray and contact streaks. Sample the car at emission time,
// so the wake trails the lane change even after seeking or a dropped frame.
function buildScrape(group, track, noise) {
  const rand = rng(301), count = 680;
  const geometry = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1));
  const origins=[], velocities=[], times=[];
  for(let i=0;i<count;i++){
    const spark = i>=180;
    const t=106.36+1.62*rand(), car=planAt('hero',t), side=i%2?1:-1;
    const f=track.frameAt(car.s);
    const p=track.place(car.s-1.22,car.x+side*.79,.09);
    const v=f.tangent.clone().multiplyScalar(5+11*rand())
      .addScaledVector(f.right,side*(.4+rand()*2.2)).addScaledVector(f.normal,spark?rand()*2.5:.3+rand());
    origins.push(...p.toArray()); velocities.push(...v.toArray());
    times.push(t,rand(),spark?1:0);
  }
  for(const [name,data] of Object.entries({origin:origins,velocity:velocities,birth:times}))
    geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(data),3));
  geometry.instanceCount=count;
  const mat=new THREE.ShaderMaterial({
    uniforms:{clock:{value:0}},transparent:true,depthWrite:false,side:THREE.DoubleSide,
    vertexShader:`
      attribute vec3 origin,velocity,birth;
      uniform float clock;
      varying vec2 coord;
      varying vec3 info;
      void main(){
        float t=clock-birth.x;
        float age=t/mix(.68,.21,birth.z);
        coord=uv-.5;
        info=vec3(age,birth.yz);
        if(age<0.||age>1.){gl_Position=vec4(2.,2.,2.,1.);return;}
        vec3 p=origin+t*velocity;
        p.y-=birth.z*4.9*t*t;
        vec4 mv=modelViewMatrix*vec4(p,1.);
        if(birth.z>.5){
          mv.xyz+=mat3(modelViewMatrix)*velocity*coord.x*.014;
          mv.y+=coord.y*.009;
        }else mv.xy+=coord*vec2(1.7,.78)*(.35+age);
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader:`
      varying vec2 coord; varying vec3 info;
      ${noise}
      void main(){
        float opacity=(1.-smoothstep(.2,.51,length(coord)))*(1.-info.x);
        vec3 col=vec3(.39,.46,.54);
        if(info.z>.5) col=vec3(8.,2.3,.44);
        else opacity*=.34*fbm(vec3(coord*5.,info.y*32.+info.x));
        gl_FragColor=vec4(col,opacity);
      }`
  });
  const wake=new THREE.Mesh(geometry,mat);
  wake.frustumCulled=false; group.add(wake);
  return t=>{wake.visible=t>=106.36 && t<108.7;mat.uniforms.clock.value=t;};
}
