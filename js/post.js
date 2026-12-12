// Post chain: scene (MSAA + depth) -> camera motion blur (depth reprojection) -> bloom -> tonemap (OutputPass)
// -> grade (lift/gamma/gain by section, grain, vignette, chromatic aberration, anamorphic flare streak, letterbox 2.39).
import { PRINT_KEYS } from './printKeys.js';
import { CURVES } from './curves.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

class MotionBlurPass extends Pass {
  constructor(camera) {
    super();
    this.camera = camera;
    this.prevVP = new THREE.Matrix4();
    this.first = true; this.focus = 10; this.dof = true;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: null }, tDepth: { value: null },
        invVP: { value: new THREE.Matrix4() }, prevVP: { value: new THREE.Matrix4() },
        strength: { value: 0.6 }, samples: { value: 12 },
        focus: { value: 10 }, aperture: { value: 0.0 }, near: { value: 0.1 }, far: { value: 12000 }, px: { value: new THREE.Vector2(1 / 1600, 1 / 900) },
        sunUv: { value: new THREE.Vector2(0.5, 0.5) }, rays: { value: 0 }, rayCol: { value: new THREE.Color(1.0, 0.82, 0.6) },
        tVel: { value: null }, useVel: { value: 0 },
        VP: { value: new THREE.Matrix4() }, camPos: { value: new THREE.Vector3() }, wet: { value: 0.0 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
      fragmentShader: `
        uniform sampler2D tColor, tDepth, tVel; uniform float useVel; uniform mat4 invVP, prevVP; uniform float strength; uniform int samples;
        uniform float focus, aperture, near, far, rays, wet; uniform vec2 px, sunUv; uniform vec3 rayCol, camPos; uniform mat4 VP;
        varying vec2 vUv;
        float linZ(float d){ float z = d*2.-1.; return 2.*near*far/(far+near - z*(far-near)); }
        // circle of confusion in pixels (thin lens, aperture scaled by focal length from the director)
        float coc(float d){ float z = linZ(d); return clamp(aperture * abs(z - focus) / max(z, .01) , 0., 14.); }
        void main(){
          float d = texture2D(tDepth, vUv).x;
          vec4 ndc = vec4(vUv*2.-1., d*2.-1., 1.);
          vec4 w = invVP * ndc; w /= w.w;
          vec4 p = prevVP * w; p /= p.w;
          vec2 vel = (vUv - (p.xy*.5+.5)) * strength;
          float L = length(vel); if (L > .06) vel *= .06 / L;      // clamp streak length
          if (d >= 1.) vel *= .35;                                   // sky: rotation only, soften
          if (useVel > .5) { vec4 ov = texture2D(tVel, vUv); if (ov.a > .5) { vel = ov.xy * strength; float L2 = length(vel); if (L2 > .06) vel *= .06 / L2; } }   // per-object (cars)
          float c0 = coc(d);
          vec3 acc = vec3(0.); float wsum = 0.;
          for (int i = 0; i < 24; i++) { if (i >= samples) break;
            float f = float(i)/float(samples-1) - .5;
            float k = 1. - abs(f);
            // golden-angle disc for depth of field, combined with the motion streak
            float a = float(i) * 2.39996, r = sqrt((float(i)+.5)/float(samples));
            vec2 off = vel*f + vec2(cos(a), sin(a)) * r * c0 * px;
            vec2 uv2 = vUv + off;
            float cs = coc(texture2D(tDepth, uv2).x);
            float w = k * (c0 > .5 ? smoothstep(0., 1., cs + .5) : 1.);   // keep sharp foreground from bleeding into blurred bg
            acc += texture2D(tColor, uv2).rgb * w; wsum += w; }
          vec3 col = acc/max(wsum, 1e-4);
          // screen-space reflections on wet, near-horizontal surfaces (road, deck): normal from depth derivatives, linear march, depth-thickness hit test
          if (wet > .001 && d < 1.) {
            vec3 P = w.xyz; vec3 N = normalize(cross(dFdx(P), dFdy(P))); if (N.y < 0.) N = -N;
            float dist = length(P - camPos);
            if (N.y > .93 && dist < 260.) {
              vec3 V = normalize(P - camPos), Rr = reflect(V, N); vec3 hit = vec3(0.); float got = 0.;
              for (int i = 1; i <= 24; i++) { float sl = .35 * pow(float(i), 1.45); vec3 Q = P + Rr * sl; vec4 c4 = VP * vec4(Q, 1.); if (c4.w <= 0.) break;
                vec2 uq = c4.xy / c4.w * .5 + .5; if (uq.x < 0. || uq.x > 1. || uq.y < 0. || uq.y > 1.) break;
                float sd = texture2D(tDepth, uq).x; float sz = linZ(sd), qz = c4.w;
                if (sz < qz && qz - sz < 1.5 + sl * .25) { hit = texture2D(tColor, uq).rgb; got = (1. - smoothstep(.75, 1., max(abs(uq.x - .5), abs(uq.y - .5)) * 2.)); break; } }
              float fres = .04 + .96 * pow(1. - clamp(dot(-V, N), 0., 1.), 5.);
              col = mix(col, hit, got * wet * clamp(fres * 1.6, 0., .55) * (1. - smoothstep(120., 260., dist)));
            }
          }
          // god rays: march toward the sun in screen space, accumulate bright sky (depth == far) seen through the truss/buildings
          if (rays > 0.001) { vec2 dlt = (vUv - sunUv) / 28.; vec2 uv3 = vUv; float illum = 0., dec = 1.;
            for (int i = 0; i < 28; i++) { uv3 -= dlt; float sky = step(.99999, texture2D(tDepth, uv3).x);
              float l = dot(texture2D(tColor, uv3).rgb, vec3(.3333)); illum += sky * smoothstep(.6, 1.6, l) * dec; dec *= .95; }
            col += rayCol * illum / 28. * rays; }
          gl_FragColor = vec4(col, 1.);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  render(renderer, writeBuffer, readBuffer) {
    const c = this.camera, u = this.mat.uniforms;
    const vp = new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    if (this.first || this.cut) { this.prevVP.copy(vp); this.first = false; this.cut = false; }
    u.tColor.value = readBuffer.texture; u.tDepth.value = readBuffer.depthTexture; u.tVel.value = this.velTex || null; u.useVel.value = this.velTex ? 1 : 0;
    u.near.value = c.near; u.far.value = c.far; u.px.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    // aperture grows with focal length (long lens = shallow focus), as in the reference's tele shots
    const focal = 0.5 * 24 / Math.tan(THREE.MathUtils.degToRad(c.fov) / 2);   // mm on a 24 mm-high sensor
    u.VP.value.copy(vp); u.camPos.value.setFromMatrixPosition(c.matrixWorld); u.wet.value = this.wet ?? 0;
    u.rays.value = this.rays || 0; if (this.sunUv) u.sunUv.value.copy(this.sunUv);
    u.focus.value = this.focus ?? 10; u.aperture.value = this.dof ? Math.min(12, focal*focal / (150 * Math.max(1, this.focus / 4))) * readBuffer.height / 1080 : 0;
    u.invVP.value.copy(vp).invert(); u.prevVP.value.copy(this.prevVP);
    this.prevVP.copy(vp);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) },
    lift: { value: new THREE.Vector3(0.02, 0.025, 0.03) }, gamma: { value: new THREE.Vector3(1, 1, 1) },
    gain: { value: new THREE.Vector3(1.03, 1.0, 0.95) }, sat: { value: 0.78 }, grain: { value: 0.019 },   /* matched to reference noise std 1.34 */
    vignette: { value: 0.32 }, ca: { value: 0.0018 }, aspect: { value: 2.39 }, flash: { value: 0 },
    curve: { value: new Float32Array(51) },
    hud: { value: 0 }, fade: { value: 0 }, shotGain: { value: new THREE.Vector3(1, 1, 1) }, tDirt: { value: null }, barrel: { value: 0 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse, tDirt; uniform float time, sat, grain, vignette, ca, aspect, flash, hud, fade, barrel;
    uniform vec3 curve[17];
    vec3 printGrade(vec3 rgb) {
      vec3 u = clamp(rgb,0.,1.)*16.;
      ivec3 i = min(ivec3(u),ivec3(15));
      vec3 lo = vec3(curve[i.r].r, curve[i.g].g, curve[i.b].b);
      vec3 hi = vec3(curve[i.r+1].r, curve[i.g+1].g, curve[i.b+1].b);
      return mix(lo,hi,u-vec3(i));
    }
    uniform vec2 res; uniform vec3 lift, gamma, gain, shotGain; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv, c = uv - .5;
      float r2 = dot(c,c);
      uv = .5 + c * (1. + barrel * r2); c = uv - .5;   // slight barrel on wide lenses
      vec3 col;
      col.r = texture2D(tDiffuse, uv - c*ca*(1.+r2*4.)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv + c*ca*(1.+r2*4.)).b;
      // anamorphic streak from bright pixels on the same row
      vec3 st = vec3(0.);
      for (int i=-6;i<=6;i++){ vec3 s = texture2D(tDiffuse, uv + vec2(float(i)*0.012,0.)).rgb;
        st += max(s - .97, 0.) * 8. * (1. - abs(float(i))/7.); }
      col += st * vec3(.25,.45,.9) * .12 * (1. - smoothstep(.6, .9, dot(texture2D(tDiffuse, uv).rgb, vec3(.333))));
      // halation: red-orange bleed around bright edges (film emulation)
      vec3 hal = vec3(0.); for (int i = 0; i < 8; i++) { float a = float(i) * .7854; hal += max(texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * .0045).rgb - .78, 0.); }
      col += hal / 8. * vec3(1., .32, .12) * .55;
      // lens dirt lit by the frame's bright areas (coarse 3x3 average of highlights)
      float hi = 0.; for (int i = 0; i < 9; i++) { vec2 q = vec2(float(i - (i/3)*3), float(i/3)) * .33 + .17; hi += max(dot(texture2D(tDiffuse, q).rgb, vec3(.333)) - .7, 0.); }
      col += texture2D(tDirt, vUv).rgb * hi / 9. * .9;
      // lift / gamma / gain
      col = clamp(col*gain*shotGain + lift*(1.-col), 0., 1.);
      col = pow(col, 1./gamma);
      float l = dot(col, vec3(.2126,.7152,.0722));
      col = mix(vec3(l), col, sat);
      // filmic s-curve
      col = col*col*(3.-2.*col)*.35 + col*.65;
      col *= 1. - vignette * smoothstep(.15, .8, r2*1.6);
      col = printGrade(col);
      col += (h(uv*res + fract(time*61.)) - .5) * grain;
      col = mix(col, vec3(1.,.92,.8), flash);
      // green HUD lens tint
      col = mix(col, col*vec3(.35,1.2,.45) + vec3(0.,.04,.01), hud*.6);
      col *= 1. - fade;
      // letterbox
      float frameA = res.x/res.y; float bar = max(0., (1. - frameA/aspect) * .5);
      if (abs(vUv.y-.5) > .5-bar || abs(vUv.x-.5) > .5*aspect/frameA) col = vec3(0.);
      gl_FragColor = vec4(col, 1.);
    }`,
};

// Section grades measured from the clip's k-means palettes (cool steel start, warm dust mid, cold neon, warm brown end)
export const GRADES = {   // fitted to reference: neutral-cool b*, lifted blacks (p10 ~26 vs ours 18)
  start:    { lift: [0.035, 0.045, 0.06], gain: [0.97, 1.0, 1.06], sat: 0.85 },
  bridge:   { lift: [0.045, 0.045, 0.05], gain: [1.0, 1.0, 1.0], sat: 0.8 },
  avenue:   { lift: [0.045, 0.045, 0.05], gain: [1.0, 1.0, 1.02], sat: 0.75 },
  neon:     { lift: [0.04, 0.045, 0.06], gain: [1.02, 0.98, 1.04], sat: 1.0 },
  elevated: { lift: [0.05, 0.05, 0.055], gain: [1.0, 0.99, 1.0], sat: 0.72 },
  finish:   { lift: [0.05, 0.048, 0.05], gain: [1.02, 0.99, 0.98], sat: 0.72 },
};

// Per-object screen velocity for nearby cars (layer 2): each mesh stores last frame's MVP; override material outputs (ndc - prevNdc)/2 into RG, flag in A.
function makeVelocity(renderer, scene, camera, w, h) {
  const rt = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), { type: THREE.HalfFloatType, depthBuffer: true });
  const mat = new THREE.ShaderMaterial({ uniforms: { prevMVP: { value: new THREE.Matrix4() } },
    vertexShader: `uniform mat4 prevMVP; varying vec4 vC; varying vec4 vP; void main(){ vC = projectionMatrix * modelViewMatrix * vec4(position,1.); vP = prevMVP * vec4(position,1.); gl_Position = vC; }`,
    fragmentShader: `varying vec4 vC; varying vec4 vP; void main(){ vec2 a = vC.xy / vC.w, b = vP.xy / vP.w; gl_FragColor = vec4((a - b) * .5, 0., 1.); }` });
  const tracked = new Set(), _m = new THREE.Matrix4();
  function hook(mesh) { if (mesh.userData.velHooked) return; mesh.userData.velHooked = true; mesh.userData.prevMVP = null;
    const prev = mesh.onBeforeRender; mesh.onBeforeRender = function (r, s, cam, g, m, grp) { if (m === mat) { mat.uniforms.prevMVP.value.copy(this.userData.prevMVP || _m.multiplyMatrices(cam.projectionMatrix, this.modelViewMatrix)); mat.uniformsNeedUpdate = true; } prev && prev.call(this, r, s, cam, g, m, grp); }; }
  return { rt, render(meshes, cut) {
    for (const m of tracked) m.layers.disable(2); tracked.clear();
    for (const m of meshes) { hook(m); m.layers.enable(2); tracked.add(m); if (cut) m.userData.prevMVP = null; }
    const old = { mask: camera.layers.mask, ov: scene.overrideMaterial, bg: scene.background, fog: scene.fog, rt: renderer.getRenderTarget() };
    camera.layers.set(2); scene.overrideMaterial = mat; scene.background = null; scene.fog = null;
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, camera);
    camera.layers.mask = old.mask; scene.overrideMaterial = old.ov; scene.background = old.bg; scene.fog = old.fog; renderer.setRenderTarget(old.rt);
    // remember this frame's MVP for the next one
    const vp = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    for (const m of meshes) (m.userData.prevMVP ||= new THREE.Matrix4()).multiplyMatrices(vp, m.matrixWorld);
  }, setSize(W, H) { rt.setSize(Math.max(1, W >> 1), Math.max(1, H >> 1)); } };
}

export function buildPost(renderer, scene, camera, w, h, quality) {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType, samples: quality.msaa,
    depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType),
  });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(quality.pixelRatio);
  composer.setSize(w, h);
  const rp = new RenderPass(scene, camera);
  const mb = new MotionBlurPass(camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.55, 2.2);
  const out = new OutputPass();
  const grade = new ShaderPass(GradeShader);
  const identity = Array.from({length:17}, (_,i)=>[i/16,i/16,i/16]);
  let lastCurve;
  function setCurve(id,time) {
    const keys=PRINT_KEYS[id];
    if(keys){
      lastCurve=null;
      let j=0;
      while(j+1<keys.length && keys[j+1][0]<=time) j++;
      const [a,low]=keys[j], [b,high]=keys[j+1] || keys[j];
      const u=a===b?0:THREE.MathUtils.smoothstep(time,a,b);
      const target=grade.uniforms.curve.value;
      for(let i=0;i<target.length;i++) target[i]=low[i]+u*(high[i]-low[i]);
      return;
    }
    const curve = CURVES[id] || identity;
    if (curve === lastCurve) return;
    grade.uniforms.curve.value.set(curve.flat());
    lastCurve = curve;
  }
  setCurve(null);
  { const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 512, 512);
    let sd = 99; const R = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 140; i++) { const x = R() * 512, y = R() * 512, r = 4 + R() * 36, gr = g.createRadialGradient(x, y, 0, x, y, r); const a = 0.04 + R() * 0.12;
      gr.addColorStop(0, `rgba(255,240,220,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
    for (let i = 0; i < 30; i++) { g.strokeStyle = `rgba(255,255,255,${0.03 + R() * 0.05})`; g.lineWidth = 1 + R() * 2; g.beginPath(); const x = R() * 512, y = R() * 512; g.moveTo(x, y); g.quadraticCurveTo(x + R() * 80 - 40, y + R() * 80 - 40, x + R() * 120 - 60, y + R() * 120 - 60); g.stroke(); }
    grade.uniforms.tDirt.value = new THREE.CanvasTexture(c); }
  composer.addPass(rp);
  if (quality.motionBlur) composer.addPass(mb);
  // ground-contact + crevice occlusion (reference cars and girders sit in soft shadow); renders its own normal/depth
  let ao = null;
  if (quality.ao) { ao = new GTAOPass(scene, camera, w, h); ao.blendIntensity = 0.85;
    ao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.5, thickness: 1.2, scale: 1.0, samples: 12, distanceFallOff: 1.0 });
    ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    const ss = ao.setSize.bind(ao); ao.setSize = (W, H) => ss(Math.max(1, W >> 1), Math.max(1, H >> 1)); ao.setSize(w, h);   /* half-res AO */
    composer.addPass(ao); }
  composer.addPass(bloom); composer.addPass(out); composer.addPass(grade);

  const cur = { lift: new THREE.Vector3(), gain: new THREE.Vector3(), sat: 0.7 };
  function setGrade(name, k = 0.03) {
    const g = GRADES[name] || GRADES.bridge, U = grade.uniforms;
    U.lift.value.lerp(new THREE.Vector3(...g.lift), k);
    U.gain.value.lerp(new THREE.Vector3(...g.gain), k);
    U.sat.value += (g.sat - U.sat.value) * k;
  }
  return {
    composer, mb, bloom, grade, setGrade, setCurve, ao,
    resize(w, h, pr) { composer.setPixelRatio(pr); composer.setSize(w, h); grade.uniforms.res.value.set(w * pr, h * pr); this.velocity?.setSize(w * pr, h * pr); },
    cut() { mb.cut = true; },
    setFocus(f) { mb.focus = f; },
    setRays(amount, sunUv) { mb.rays = amount; mb.sunUv = sunUv; },
    setWet(w) { mb.wet = w; },
    velocity: quality.motionBlur ? makeVelocity(renderer, scene, camera, w, h) : null,
    render(t, velMeshes, cut) {
      if (this.velocity && velMeshes) { this.velocity.render(velMeshes, cut); mb.velTex = this.velocity.rt.texture; } else mb.velTex = null;
      grade.uniforms.time.value = t; composer.render(); },
  };
}
