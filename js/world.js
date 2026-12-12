// world.js — fully procedural race environment (three@0.170.0).
// API: buildWorld(scene, renderer) -> { group, update(t, camPos), sun, hemi, collapse(s|sectionName, t), dispose(), sectionAt(pos) }
// Contract: Y-up metres; course from track.js (s = arc length). Camera far plane must be >= 12000 (sky dome r=9000).
import * as THREE from 'three';
import { buildTrack, SECTIONS, ROAD_W, TOTAL } from './track.js';

const HALF = ROAD_W / 2;
const UP = new THREE.Vector3(0, 1, 0);
const WATER_Y = -3, SHORE_Z = -1625, RIVER_X = 1800, GROUND_Y = -1.0; // track.js spline dips to -0.67 on land

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const lin = (hex) => new THREE.Color(hex);                // Color() converts sRGB hex -> linear
const g3 = (c) => `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`;
const isLand = (x, z) => z < SHORE_Z || Math.abs(x) > RIVER_X;

// ---------------------------------------------------------------- GLSL library
const GLSL = /* glsl */`
float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float h31(vec3 p3){ p3 = fract(p3*.1031); p3 += dot(p3, p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }
float vn2(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float vn3(vec3 p){ vec3 i=floor(p), f=fract(p); vec3 u=f*f*(3.-2.*f);
  float a=mix(mix(h31(i),h31(i+vec3(1,0,0)),u.x), mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),u.x),u.y);
  float b=mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),u.x), mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),u.x),u.y);
  return mix(a,b,u.z); }
float fbm2(vec2 p){ float s=0., a=.5; for(int i=0;i<5;i++){ s+=a*vn2(p); p=p*2.03+vec2(17.1,9.7); a*=.5; } return s; }
float fbm3(vec3 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vn3(p); p=p*2.03+vec3(17.1,9.7,3.3); a*=.5; } return s; }
float band(float x, float a, float b, float w){ return smoothstep(a-w,a+w,x) - smoothstep(b-w,b+w,x); }
`;
const BUMP = /* glsl */`
vec3 bumpN(vec3 n, float H, float sc){
  vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  vec3 g = sign(det) * (dFdx(H)*sc*r1 + dFdy(H)*sc*r2);
  return normalize(abs(det)*n - g);
}`;

// Patch a MeshStandardMaterial with procedural chunks. Locals gH/gR/gM/gE flow color->rough->metal->normal->emissive.
function patch(mat, o) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, o.uniforms || {});
    const vary = 'varying vec3 vWPos; varying vec3 vWNrm; varying vec3 vONrm; varying vec3 vOPos; varying vec3 vIScale;\n';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + vary + (o.vHead || ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wq = vec4(transformed, 1.0); vec3 wn = objectNormal; vIScale = vec3(1.0);
        #ifdef USE_INSTANCING
          wq = instanceMatrix * wq; wn = mat3(instanceMatrix) * wn;
          vIScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        #endif
        wq = modelMatrix * wq; vWPos = wq.xyz; vWNrm = normalize(mat3(modelMatrix) * wn);
        vONrm = objectNormal; vOPos = transformed;
        ${o.vBody || ''}`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + vary + GLSL + BUMP + (o.fHead || ''))
      .replace('#include <color_fragment>', '#include <color_fragment>\nfloat gH = 0.0; float gR = roughness; float gM = metalness; vec3 gE = vec3(0.0); float gBump = 1.0;\n' + (o.fColor || ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = gR;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = gM;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = bumpN(normal, gH, gBump);\n' + (o.fNormal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gE;');
    mat.userData.shader = sh;
  };
  mat.customProgramCacheKey = () => o.key;
  return mat;
}

// ---------------------------------------------------------------- materials
const PAL_HEX = ['#7b5a46', '#6b4436', '#8a5d4a', '#a4958e', '#8e7f72', '#b69d89', '#6d6059', '#594d46'];
function facadeMaterial(U) {
  const pal = PAL_HEX.map(lin);
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), {
    key: 'facade', uniforms: { uLitBoost: U.uLitBoost },
    vHead: 'attribute vec4 aP; attribute vec4 aQ; varying vec4 vP; varying vec4 vQ;',
    vBody: 'vP = aP; vQ = aQ;',
    fHead: `varying vec4 vP; varying vec4 vQ; uniform float uLitBoost;
      const vec3 PAL[8] = vec3[8](${pal.map(g3).join(',')});`,
    fColor: /* glsl */`
      vec3 ON = normalize(vONrm);
      float seed = vP.x; int pi = int(vP.y + 0.5); float fh = vP.z; float kind = vP.w;
      vec3 col;
      if (ON.y > 0.5) {                                   // roof: tar + gravel
        float n = fbm2(vWPos.xz*0.35 + seed*31.0);
        col = vec3(0.03,0.028,0.026)*(0.6+0.8*n); gR = 0.95; gH = n*0.05;
      } else if (ON.y < -0.5) { col = vec3(0.02); gR = 0.9; }
      else {
        bool sx = abs(ON.x) > 0.5;
        float fw = sx ? vIScale.z : vIScale.x;
        float lx = (sx ? vOPos.z : vOPos.x) * fw + fw*0.5;
        float ly = vWPos.y;
        vec3 wall = PAL[pi];
        float aa = fwidth(lx) + fwidth(ly);
        float fade = 1.0 - smoothstep(0.015, 0.05, aa);
        if (pi < 3) {                                     // brick courses
          vec2 b = vec2(lx/0.23 + 0.5*mod(floor(ly/0.077),2.0), ly/0.077);
          vec2 bf = fract(b);
          float mort = smoothstep(0.0,0.07,bf.x)*smoothstep(1.0,0.93,bf.x)*smoothstep(0.0,0.13,bf.y)*smoothstep(1.0,0.87,bf.y);
          wall *= mix(1.0, (0.72+0.5*h21(floor(b)+seed))*(0.65+0.35*mort), fade);
          gH += (mort-1.0)*0.012*fade;
        } else {                                          // ashlar stone blocks
          vec2 b = vec2(lx/1.4 + 0.5*mod(floor(ly/0.7),2.0), ly/0.7); vec2 bf = fract(b);
          float j = smoothstep(0.0,0.02,bf.x)*smoothstep(0.0,0.04,bf.y);
          wall *= mix(1.0, (0.9+0.18*h21(floor(b)+seed))*(0.85+0.15*j), fade*0.8 + 0.2);
          gH += (j-1.0)*0.01*fade;
        }
        float win = 0.0, lit = 0.0, sill = 0.0, lintel = 0.0; vec2 cell = vec2(0.0);
        if (kind < 0.5) {
          float groundH = fh*1.45;
          float nCol = max(1.0, floor(fw / vQ.z));
          float cw = fw / nCol;
          float fx = lx / cw;
          float ax = fwidth(fx)*1.2 + 1e-4;
          if (ly < groundH) {                              // storefront band
            float f = fract(fx); cell = vec2(floor(fx), -1.0);
            win = band(f, 0.06, 0.94, ax) * band(ly, 0.35, groundH-1.3, fwidth(ly)*1.2);
            sill = band(ly, groundH-1.25, groundH-0.7, fwidth(ly));      // signage fascia
            wall = mix(wall, wall*0.35, sill);
          } else {
            float fy = (ly - groundH) / fh;
            float ay = fwidth(fy)*1.2 + 1e-4;
            cell = floor(vec2(fx, fy)); vec2 f = fract(vec2(fx, fy));
            float ww = vQ.w;
            float mx = band(f.x, 0.5-ww*0.5, 0.5+ww*0.5, ax);
            win = mx * band(f.y, 0.3, 0.84, ay);
            float frame = band(f.x, 0.5-ww*0.5-0.04, 0.5+ww*0.5+0.04, ax) * band(f.y, 0.27, 0.87, ay) * (1.0 - win);
            wall = mix(wall, wall*0.45, frame);
            lintel = band(f.y, 0.70, 0.84, ay) * win;
            sill = band(f.x, 0.5-ww*0.5-0.05, 0.5+ww*0.5+0.05, ax) * band(f.y, 0.2, 0.26, ay);
            float topF = band(ly, -1.0, vIScale.y + (vWPos.y - vOPos.y*vIScale.y) - 1.2, 0.01); // drop row under cornice
            win *= topF;
            float pil = 1.0 - band(fract(fx), 0.02, 0.98, ax);
            gH += pil*0.03;
          }
          float r = h21(cell + seed*17.0);
          lit = step(1.0 - vQ.x*uLitBoost, r) * win;
          float s2 = h21(cell*1.7 + seed*3.0);
          vec3 glass = vec3(0.016,0.02,0.026)*(0.5+1.1*s2) * (1.0 - 0.6*lintel);
          // curtains / blinds: some windows lighter inside
          glass = mix(glass, vec3(0.12,0.1,0.08), step(0.82, s2)*0.6);
          // grime
          float g1 = fbm2(vec2(lx*0.08, ly*0.03) + seed*13.0);
          float streak = vn2(vec2(lx*1.7, ly*0.045 + seed*7.0));
          float dirt = clamp(g1*0.95 + streak*0.35 - 0.35, 0.0, 1.0) * vQ.y;
          wall *= 1.0 - 0.55*dirt;
          wall *= mix(0.6, 1.0, smoothstep(0.0, 9.0, ly));
          wall = mix(wall, wall*1.35 + 0.02, sill*0.6);
          col = mix(wall, glass, win);
          gR = mix(0.88, 0.03 + 0.25*fract(s2*5.3), win);
          gM = 0.0;
          gH -= win*0.06;
          vec3 warm = mix(vec3(1.0,0.55,0.22), vec3(0.75,0.85,1.0), step(0.85, fract(r*7.3)));
          gE = warm * lit * (0.5 + 1.0*fract(r*13.1)) * 0.55 * (ly < groundH ? 0.5 : 1.0);
        } else if (kind < 1.5) {                           // cornice / plain stone
          float g1 = fbm2(vec2(lx*0.2, ly*0.5) + seed*5.0);
          col = mix(wall, vec3(0.32,0.29,0.26), 0.45) * (0.65 + 0.5*g1);
          gR = 0.8;
        } else {                                          // ruin: charred, broken
          float g1 = fbm2(vec2(lx*0.3, ly*0.3) + seed*9.0);
          float burn = smoothstep(0.35, 0.75, fbm2(vec2(lx*0.07, ly*0.1)+seed));
          col = mix(vec3(0.16,0.15,0.14), vec3(0.015,0.012,0.01), burn) * (0.6+0.6*g1);
          vec2 rc = vec2(lx/2.6, ly/3.6); vec2 rf = fract(rc); float ok = step(0.45, h21(floor(rc)+seed));
          float holes = band(rf.x, 0.25, 0.75, fwidth(rc.x)) * band(rf.y, 0.25, 0.8, fwidth(rc.y)) * ok;
          float soot = smoothstep(0.2, 1.0, vn2(vec2(lx*0.4, ly*0.08)+seed)) * smoothstep(0.0, 1.0, rf.y) * ok;
          col = mix(vec3(0.15,0.14,0.13), vec3(0.04,0.035,0.03), max(burn*0.6, soot*0.7)) * (0.7+0.5*g1);
          col = mix(col, vec3(0.006), holes); gH = -holes*0.2 + g1*0.05; gR = 0.95;
        }
      }
      diffuseColor.rgb = col;`,
  });
}

function steelMaterial() {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.55 }), {
    key: 'steel',
    fColor: /* glsl */`
      float r = fbm3(vWPos*0.3);
      float rr = smoothstep(0.55, 0.8, r + 0.25*fbm3(vWPos*2.3));
      vec3 c = mix(vec3(0.05,0.052,0.05), vec3(0.22,0.11,0.05), rr);
      float dust = smoothstep(0.3, 1.0, normalize(vWNrm).y) * 0.6;
      c = mix(c, vec3(0.2,0.17,0.14), dust*vn3(vWPos*1.3));
      c *= 0.8 + 0.4*vn3(vWPos*4.0);
      diffuseColor.rgb = c; gR = mix(0.45, 0.9, max(rr, dust)); gM = mix(0.7, 0.1, rr); gH = rr*0.04;`,
  });
}

function concreteMaterial(tint = '#9a938a', key = 'concrete') {
  const c = lin(tint);
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 }), {
    key,
    fColor: /* glsl */`
      float n = fbm3(vWPos*0.22); float n2 = vn3(vWPos*3.0);
      vec3 c = ${g3(c)}*(0.7+0.45*n)*(0.9+0.2*n2);
      float stain = smoothstep(0.5, 0.8, fbm3(vWPos*vec3(0.6,0.07,0.6)));
      c *= 1.0 - 0.5*stain;
      c *= mix(0.7, 1.0, smoothstep(-3.0, 4.0, vWPos.y));
      diffuseColor.rgb = c; gR = 0.92; gH = n2*0.03;`,
  });
}

function roadMaterial(U) {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), {
    key: 'road', uniforms: { uWet: U.uWet },
    vHead: 'attribute vec3 aRoad; varying vec3 vRoad;', vBody: 'vRoad = aRoad;',
    fHead: 'varying vec3 vRoad; uniform float uWet;',
    fColor: /* glsl */`
      float x = vRoad.x, s = vRoad.y, k = vRoad.z;
      float aX = fwidth(x) + 0.003, aS = fwidth(s) + 0.003;
      vec2 q = vec2(x, s);
      // ---- asphalt
      float n1 = fbm2(q*0.35);
      float fineFade = 1.0 - smoothstep(0.01, 0.06, aX);
      float agg = h21(floor(q*30.0));
      float aggS = vn2(q*14.0); vec3 asph = vec3(0.045,0.044,0.045)*(0.72+0.5*n1)*(1.0 + (agg-0.5)*0.18*fineFade + (aggS-0.5)*0.2);
      float lx = mod(x + 11.0, 5.5);
      float wheel = exp(-pow((abs(lx-2.75)-0.95)/0.38, 2.0));
      asph *= 1.0 - 0.22*wheel;
      float oil = exp(-pow((lx-2.75)/0.55, 2.0)) * smoothstep(0.5, 0.85, fbm2(vec2(x*0.5, s*0.07)));
      asph *= 1.0 - 0.35*oil;
      float crN = fbm2(q*0.5 + 4.0);
      float crack = (1.0 - smoothstep(0.0, 0.012 + aX*0.5, abs(crN-0.5))) * smoothstep(0.45, 0.7, fbm2(q*0.08+3.0));
      float patchA = smoothstep(0.62, 0.64, fbm2(q*0.04 + 21.0));
      asph = mix(asph, asph*0.6, patchA);
      asph = mix(asph, vec3(0.01), crack*0.8);
      // markings
      float dash = band(fract(s/12.0), 0.0, 0.5, aS/12.0);
      float wP = band(x, -10.55, -10.35, aX) + band(x, 10.35, 10.55, aX)
               + (band(x, -5.58, -5.42, aX) + band(x, 5.42, 5.58, aX)) * dash;
      float yP = band(x, -0.28, -0.14, aX) + band(x, 0.14, 0.28, aX);
      float worn = smoothstep(0.2, 0.55, fbm2(vec2(x*2.0, s*0.6) + 7.0));
      vec3 cA = mix(asph, vec3(0.55,0.54,0.5), wP*worn);
      cA = mix(cA, vec3(0.5,0.33,0.04), yP*worn);
      float paint = (wP + yP)*worn;
      float wet = smoothstep(0.5, 0.72, fbm2(q*0.05 + 11.0) + uWet*0.3);
      cA *= mix(1.0, 0.55, wet);
      float rA = mix(mix(0.9, 0.62, wheel*0.5), 0.12, wet); rA = mix(rA, 0.55, paint);
      float hA = ((aggS-0.5)*0.01*fineFade - crack*0.04 + n1*0.02) * (1.0 - 0.9*wet);
      // ---- plank deck with rails (elevated)
      float px = s/0.235; float pid = floor(px); float pf = fract(px);
      float aP = fwidth(px) + 1e-3;
      float gap = 1.0 - band(pf, 0.025, 0.975, aP);
      float broken = smoothstep(4040.0, 4060.0, s) * (1.0 - smoothstep(4240.0, 4260.0, s));
      float miss = step(0.78, h21(vec2(pid, floor(x/3.0)))) * broken;
      vec3 wood = vec3(0.1,0.064,0.04)*(0.55+0.7*h21(vec2(pid,3.0)));
      wood *= 0.75 + 0.5*vn2(vec2(x*0.35, pid*7.0 + s*1.0));
      wood *= 0.85 + 0.3*vn2(vec2(x*9.0, pid*13.0)) * fineFade;
      // Long fibres, weathered edges, staggered board ends and paired spikes.
      float fibre = vn2(vec2(x*2., pf*46.+pid*71.+4.*vn2(vec2(x,pid))));
      wood *= .58 + .76*fibre;
      float joint = abs(fract((x+mod(pid,3.)*1.35)/4.)-.5)*4.;
      float stud = length(vec2(joint-.065,(pf-.5)*.235));
      wood *= .44+.56*smoothstep(.002,.016+aX,joint);
      wood += vec3(.19,.15,.11)*(1.-smoothstep(.009,.014+aX,stud));
      vec3 cP = mix(wood, vec3(0.008), max(gap*0.85, miss));
      float rail = 0.0;
      for (int i = 0; i < 2; i++) { float c0 = i==0 ? -5.0 : 5.0;
        rail += band(x, c0-0.79, c0-0.71, aX) + band(x, c0+0.71, c0+0.79, aX); }
      rail *= 1.0 - miss;
      cP = mix(cP, vec3(0.3,0.29,0.28), rail);
      float rP = mix(mix(0.8, 0.95, gap), 0.25, rail);
      float hP = -gap*0.05 - miss*0.3 + vn2(vec2(x*3.0, pid*5.0))*0.01;
      // ---- ruined asphalt (finish)
      float dirt = smoothstep(0.35, 0.7, fbm2(q*0.12 + 50.0));
      vec3 cR = mix(cA*0.8, vec3(0.13,0.1,0.075)*(0.7+0.5*n1), dirt);
      cR = mix(cR, vec3(0.006), (1.0 - smoothstep(0.0, 0.03+aX, abs(fbm2(q*0.3+9.0)-0.5)))*0.9);
      // blend by kind
      vec3 col; float rr, hh, mm = 0.0;
      if (k <= 1.0) { col = mix(cA, cP, k); rr = mix(rA, rP, k); hh = mix(hA, hP, k); mm = rail*k*0.8; }
      else { float kk = k - 1.0; col = mix(cP, cR, kk); rr = mix(rP, 0.95, kk); hh = mix(hP, hA*2.0, kk); }
      diffuseColor.rgb = col; gR = rr; gM = mm; gH = hh;`,
  });
}

function groundMaterial() {
  return patch(new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), {
    key: 'ground',
    fColor: /* glsl */`
      vec2 q = vWPos.xz;
      float n = fbm2(q*0.05); float n2 = fbm2(q*0.6);
      vec3 c = mix(vec3(0.045,0.043,0.042), vec3(0.1,0.085,0.07), smoothstep(0.4,0.7,n));
      c *= 0.75 + 0.5*n2;
      diffuseColor.rgb = c; gR = 0.95; gH = n2*0.05;`,
  });
}

function waterMaterial(U) {
  return patch(new THREE.MeshStandardMaterial({ color: 0x0b1215, roughness: 0.05, metalness: 0 }), {
    key: 'water', uniforms: { uTime: U.uTime },
    fHead: 'uniform float uTime;',
    fColor: /* glsl */`
      float dist = length(vWPos - cameraPosition);
      vec3 deep = vec3(0.006,0.018,0.031);
      diffuseColor.rgb = mix(deep, vec3(0.035,0.04,0.04), smoothstep(200.0, 2500.0, dist));
      gR = mix(0.11, 0.2, smoothstep(300.0, 3000.0, dist));`,
    fNormal: /* glsl */`
      {
        vec2 p = vWPos.xz; float t = uTime; vec2 grad = vec2(0.0);
        float dist = length(vWPos - cameraPosition);
        for (int i = 0; i < 9; i++) {
          float fi = float(i);
          float L = 38.0 * pow(0.68, fi);
          float a = fi*2.39996 + 0.4;
          vec2 d = vec2(cos(a), sin(a));
          float kk = 6.2831/L; float w = sqrt(9.8*kk);
          float A = 0.06*L/ (6.2831) ;
          float fadeL = 1.0 - smoothstep(L*100.0, L*420.0, dist);
          grad += A*kk*d*cos(dot(d,p)*kk - w*t + fi*1.7) * fadeL;
        }
        float e = 0.35; vec2 np = p*0.7 + vec2(t*0.3, t*0.17);
        float n0 = vn2(np); grad += vec2(vn2(np+vec2(e,0.))-n0, vn2(np+vec2(0.,e))-n0) * 0.37 * (1.0 - smoothstep(150.0, 1100.0, dist));
        vec3 nW = normalize(vec3(-grad.x, 1.0, -grad.y));
        normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
      }`,
  });
}

// ---------------------------------------------------------------- sky
function makeSky(U) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSunDir: U.uSunDir, uFog: U.uFogCol, uTime: U.uTime },
    vertexShader: /* glsl */`varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */`
      varying vec3 vDir; uniform vec3 uSunDir; uniform vec3 uFog; uniform float uTime;
      ${GLSL}
      void main(){
        vec3 d = normalize(vDir); float h = d.y;
        float sd = max(dot(d, uSunDir), 0.0);
        vec3 zen = vec3(0.16,0.19,0.23), hor = uFog*1.25 + vec3(0.03,0.02,0.0);
        vec3 col = mix(hor, zen, pow(clamp(h,0.0,1.0), 0.55));
        // overcast deck: two fbm layers projected on a cloud plane
        vec2 uv = d.xz / (max(h, 0.0) + 0.06);
        float c1 = fbm2(uv*1.1 + vec2(uTime*0.004, 0.0));
        float c2 = fbm2(uv*3.7 - vec2(uTime*0.007, uTime*0.002));
        float cov = smoothstep(0.32, 0.78, c1*0.75 + c2*0.35);
        float thick = smoothstep(0.45, 0.95, c1*0.7 + c2*0.4);
        vec3 cloudDark = vec3(0.1,0.1,0.105), cloudLit = vec3(0.5,0.46,0.4);
        float silver = pow(sd, 5.0) * (1.0 - thick);
        vec3 cloud = mix(cloudLit*0.75, cloudDark, thick) + vec3(1.0,0.75,0.45)*silver*1.6;
        float cloudAmt = cov * smoothstep(-0.02, 0.15, h);
        col = mix(col, cloud, cloudAmt*0.92);
        // sun: disk + glow, dimmed by cloud thickness
        float disk = smoothstep(0.99975, 0.99988, sd);
        vec3 sunC = vec3(1.0,0.82,0.6);
        col += sunC * (disk*25.0*(1.0 - thick*0.9) + pow(sd, 10.0)*0.22 + pow(sd, 120.0)*1.0) * (1.0 - cloudAmt*0.5);
        // horizon haze blends to scene fog
        col = mix(col, uFog*1.1, exp(-max(h + 0.01, 0.0)*14.0));
        if (h < 0.0) col = mix(uFog * vec3(0.26, 0.24, 0.22), uFog, exp(h * 9.0));   // dark ground hemisphere: metals reflect road, not fog
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(9000, 64, 32), mat);
  m.frustumCulled = false; m.renderOrder = -10; m.castShadow = false; m.receiveShadow = false;
  return m;
}

// ---------------------------------------------------------------- particles (steam, dust, smoke)
function particleMaterial(U, blend = THREE.NormalBlending) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uScale: U.uPxScale, uFogCol: U.uFogCol, uFogD: U.uFogD, uSunDir: U.uSunDir },
    vertexShader: /* glsl */`
      attribute vec3 aVel; attribute vec4 aB; attribute vec2 aK; // aB: birth, life, size, kind ; aK: loop, seed
      uniform float uTime, uScale, uFogD;
      varying float vA, vKind, vFog, vSeed;
      void main(){
        float age = uTime - aB.x;
        if (aK.x > 0.5) age = mod(age, aB.y);
        float u = age / aB.y;
        float kind = aB.w;
        vec3 p = position;
        if (kind < 0.5) { p += aVel*age + vec3(0.0, 0.35*age*age, 0.0); }                 // steam: accelerating rise
        else if (kind < 1.5) { p += aVel*(1.0-exp(-age*1.3))/1.3 + vec3(0.0, 0.9*age, 0.0); } // dust burst
        else { p += aVel*age + vec3(sin(age*0.3+aK.y*6.0)*age*0.6, 0.0, cos(age*0.25+aK.y*4.0)*age*0.6); } // smoke column
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float sz = aB.z * (0.35 + 1.65*sqrt(clamp(u,0.0,1.0)));
        gl_PointSize = clamp(sz * uScale / max(-mv.z, 0.1), 0.0, 900.0);
        vA = (age < 0.0 || u > 1.0) ? 0.0 : smoothstep(0.0, 0.08, u) * pow(1.0 - u, 1.4);
        vKind = kind; vSeed = aK.y;
        float fd = -mv.z; vFog = 1.0 - exp(-fd*fd*uFogD*uFogD);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uFogCol; varying float vA, vKind, vFog, vSeed;
      ${GLSL}
      void main(){
        vec2 q = gl_PointCoord - 0.5; float d = length(q);
        float n = fbm2(q*3.0 + vSeed*17.0);
        float a = smoothstep(0.5, 0.05, d + (n-0.5)*0.35) * vA;
        vec3 c = vKind < 0.5 ? vec3(0.62,0.62,0.6) : (vKind < 1.5 ? vec3(0.32,0.26,0.2) : vec3(0.05,0.045,0.04));
        c *= 0.75 + 0.5*n;
        c = mix(c, uFogCol, vFog);
        float op = vKind < 0.5 ? 0.16 : (vKind < 1.5 ? 0.45 : 0.7);
        gl_FragColor = vec4(c, a*op);
        if (gl_FragColor.a < 0.003) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: blend,
  });
}

function makeMotes(U) {
  const N = 2600, R = mulberry32(77), pos = new Float32Array(N * 3), sd = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = R() * 120; pos[i * 3 + 1] = R() * 40; pos[i * 3 + 2] = R() * 120; sd[i] = R(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const m = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime, uCam: { value: new THREE.Vector3() }, uScale: U.uPxScale, uAmt: U.uMotes },
    vertexShader: /* glsl */`
      attribute float aSeed; uniform float uTime, uScale, uAmt; uniform vec3 uCam; varying float vA;
      void main(){
        vec3 p = position + vec3(sin(uTime*0.3+aSeed*30.0)*2.0, -uTime*(0.2+aSeed*0.4), cos(uTime*0.2+aSeed*20.0)*2.0);
        vec3 box = vec3(120.0, 40.0, 120.0);
        p = uCam - box*vec3(0.5,0.3,0.5) + mod(p - uCam, box);
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((0.05 + aSeed*0.08) * uScale / max(-mv.z,0.1), 1.0, 6.0);
        vA = uAmt * smoothstep(60.0, 5.0, -mv.z) * (0.3 + 0.7*aSeed);
      }`,
    fragmentShader: /* glsl */`varying float vA; void main(){ float d = length(gl_PointCoord-0.5); gl_FragColor = vec4(vec3(0.75,0.68,0.58), vA*smoothstep(0.5,0.0,d)*0.55); }`,
    transparent: true, depthWrite: false,
  });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 5;
  return p;
}

// ---------------------------------------------------------------- instancing helper with spatial chunks (frustum culling)
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
class Inst {
  constructor(geo, mat, o = {}) {
    this.geo = geo; this.mat = mat; this.o = Object.assign({ chunk: 500, cast: true, receive: true, attrs: {} }, o);
    this.bins = new Map(); this.count = 0;
  }
  add(m, attrs, color) {
    const e = m.elements, k = Math.floor(e[12] / this.o.chunk) + ',' + Math.floor(e[14] / this.o.chunk);
    let b = this.bins.get(k); if (!b) this.bins.set(k, b = { m: [], a: {}, c: [] });
    b.m.push(...e);
    if (attrs) for (const n in attrs) (b.a[n] ||= []).push(...attrs[n]);
    if (color) b.c.push(color.r, color.g, color.b);
    this.count++;
  }
  build(parent) {
    const out = [];
    for (const b of this.bins.values()) {
      const n = b.m.length / 16; const geo = Object.keys(this.o.attrs).length ? this.geo.clone() : this.geo;
      for (const name in this.o.attrs) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(b.a[name]), this.o.attrs[name]));
      const mesh = new THREE.InstancedMesh(geo, this.mat, n);
      mesh.instanceMatrix.array.set(b.m);
      if (b.c.length) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(b.c), 3);
      mesh.castShadow = this.o.cast; mesh.receiveShadow = this.o.receive;
      mesh.computeBoundingSphere(); parent.add(mesh); out.push(mesh);
    }
    return out;
  }
}
function boxGeo(baseY = false) { const g = new THREE.BoxGeometry(1, 1, 1); if (baseY) g.translate(0, 0.5, 0); return g; }
// box from basis (ax, ay, az unit vectors) and size
function basisMatrix(c, ax, ay, az, sx, sy, sz) {
  return new THREE.Matrix4().makeBasis(ax.clone().multiplyScalar(sx), ay.clone().multiplyScalar(sy), az.clone().multiplyScalar(sz)).setPosition(c);
}
// beam between a and b: w across (perp to up hint), h along up hint
function beamMatrix(a, b, w, h, up = UP) {
  const z = new THREE.Vector3().subVectors(b, a); const len = z.length(); z.divideScalar(len || 1);
  let x = new THREE.Vector3().crossVectors(up, z); if (x.lengthSq() < 1e-6) x.crossVectors(new THREE.Vector3(1, 0, 0), z);
  x.normalize(); const y = new THREE.Vector3().crossVectors(z, x);
  return basisMatrix(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), x, y, z, w, h, len);
}

// ---------------------------------------------------------------- track frame cache + 2D spatial index
function makeFrames(T) {
  const n = TOTAL + 1, P = new Float32Array(n * 3), Rr = new Float32Array(n * 3), Nn = new Float32Array(n * 3), Tg = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const f = T.frameAt(i); f.pos.toArray(P, i * 3); f.right.toArray(Rr, i * 3); f.normal.toArray(Nn, i * 3); f.tangent.toArray(Tg, i * 3); }
  const L = (A, i, j, a, o) => o.set(A[i * 3] * (1 - a) + A[j * 3] * a, A[i * 3 + 1] * (1 - a) + A[j * 3 + 1] * a, A[i * 3 + 2] * (1 - a) + A[j * 3 + 2] * a);
  function frame(s) {
    s = Math.min(Math.max(s, 0), TOTAL); const i = Math.floor(s), j = Math.min(i + 1, TOTAL), a = s - i;
    return { pos: L(P, i, j, a, new THREE.Vector3()), right: L(Rr, i, j, a, new THREE.Vector3()).normalize(), normal: L(Nn, i, j, a, new THREE.Vector3()).normalize(), tangent: L(Tg, i, j, a, new THREE.Vector3()).normalize() };
  }
  function at(s, x = 0, h = 0) { const f = frame(s); return f.pos.addScaledVector(f.right, x).addScaledVector(f.normal, h); }
  // spatial hash for distance-to-track queries
  const cell = 40, map = new Map();
  for (let s = 0; s <= TOTAL; s += 2) { const x = P[s * 3], z = P[s * 3 + 2]; const k = Math.floor(x / cell) + ',' + Math.floor(z / cell); (map.get(k) || map.set(k, []).get(k)).push(x, z, s, P[s * 3 + 1]); }
  function nearest(x, z, R = 120) {
    const r = Math.ceil(R / cell), cx = Math.floor(x / cell), cz = Math.floor(z / cell); let best = Infinity, bs = -1, by = 0;
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const a = map.get((cx + i) + ',' + (cz + j)); if (!a) continue;
      for (let k = 0; k < a.length; k += 4) { const dx = a[k] - x, dz = a[k + 1] - z, d = dx * dx + dz * dz; if (d < best) { best = d; bs = a[k + 2]; by = a[k + 3]; } }
    }
    return { d: Math.sqrt(best), s: bs, y: by };
  }
  return { frame, at, nearest };
}

// sweep a 2D profile [[x,h],...] (CCW seen from behind = outward faces) along the track
function sweep(F, prof, s0, s1, step, closed = true, attrFn = null) {
  const segs = closed ? prof.length : prof.length - 1, rings = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const pos = [], uv = [], idx = [], extra = [];
  let plen = [0]; for (let j = 0; j < segs; j++) { const a = prof[j], b = prof[(j + 1) % prof.length]; plen.push(plen[j] + Math.hypot(b[0] - a[0], b[1] - a[1])); }
  for (let i = 0; i < rings; i++) {
    const s = s0 + (s1 - s0) * i / (rings - 1), f = F.frame(s);
    for (let j = 0; j < segs; j++) for (let e = 0; e < 2; e++) {
      const p = prof[(j + e) % prof.length];
      pos.push(f.pos.x + f.right.x * p[0] + f.normal.x * p[1], f.pos.y + f.right.y * p[0] + f.normal.y * p[1], f.pos.z + f.right.z * p[0] + f.normal.z * p[1]);
      uv.push(plen[j + e], s);
      if (attrFn) extra.push(...attrFn(s, p[0], p[1]));
    }
  }
  const W = segs * 2;
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < segs; j++) {
    const a = i * W + j * 2, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (attrFn) g.setAttribute(attrFn.name || 'aRoad', new THREE.Float32BufferAttribute(extra, attrFn.size || 3));
  g.setIndex(idx); g.computeVertexNormals(); g.computeBoundingSphere();
  return g;
}
const boxProf = (x0, x1, h0, h1) => [[x0, h0], [x1, h0], [x1, h1], [x0, h1]];
const secOf = (s) => SECTIONS.find(q => s >= q.s0 && s < q.s1) || SECTIONS[SECTIONS.length - 1];

// ================================================================= buildWorld
export function buildWorld(scene, renderer) {
  const T = buildTrack(), F = makeFrames(T), R = mulberry32(1337);
  const group = new THREE.Group(); group.name = 'world'; scene.add(group);
  const U = {
    uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0.28, 0.16, -1).normalize() },
    uFogCol: { value: lin('#8d8b82') }, uFogD: { value: 0.0004 }, uPxScale: { value: 800 },
    uWet: { value: 0.2 }, uLitBoost: { value: 1 }, uMotes: { value: 0.6 },
  };
  const disposables = [];

  // ---- lights + fog + env
  scene.fog = new THREE.FogExp2(U.uFogCol.value.clone(), U.uFogD.value);
  const sun = new THREE.DirectionalLight(0xffd6ae, 3.2);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -150, right: 150, top: 150, bottom: -150, near: 1, far: 1600 });
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05; sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0x9aa1a8, 0x3d362f, 0.75); scene.add(hemi);

  const sky = makeSky(U); group.add(sky);
  let envRT = null;
  if (renderer) {
    const pm = new THREE.PMREMGenerator(renderer); const sc = new THREE.Scene(); const s2 = new THREE.Mesh(sky.geometry, sky.material); sc.add(s2);
    envRT = pm.fromScene(sc, 0, 1, 20000); scene.environment = envRT.texture; scene.environmentIntensity = 0.9; pm.dispose();
  }

  // ---- materials
  const M = {
    facade: facadeMaterial(U), steel: steelMaterial(), concrete: concreteMaterial(), sidewalk: concreteMaterial('#7d776f', 'sidewalk'),
    road: roadMaterial(U), ground: groundMaterial(), water: waterMaterial(U),
    metal: new THREE.MeshStandardMaterial({ color: 0xb9b3a8, metalness: 0.95, roughness: 0.28 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x3a2a1f, roughness: 0.95 }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    signPanel: new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.85, metalness: 0 }),
    rubble: concreteMaterial('#5f574e', 'rubble'),
  };
  Object.values(M).forEach(m => disposables.push(m));
  // per-material env so envMapIntensity is honoured (scene.environmentIntensity overrides it otherwise)
  if (envRT) for (const m of [M.road, M.ground]) m.envMap = envRT.texture;

  const BOX = boxGeo(false), BOXB = boxGeo(true);
  const B = {
    bld: new Inst(BOXB, M.facade, { attrs: { aP: 4, aQ: 4 }, chunk: 600 }),
    steel: new Inst(BOX, M.steel, { chunk: 400 }),
    conc: new Inst(BOX, M.concrete, { chunk: 600 }),
    glow: new Inst(BOX, M.glow, { cast: false, receive: false, chunk: 600 }),
    sign: new Inst(BOX, M.signPanel, { chunk: 600 }),
    lantern: new Inst(new THREE.SphereGeometry(1, 12, 8), M.glow, { cast: false, receive: false }),
    tank: new Inst(waterTowerGeo(), M.wood, { chunk: 800 }),
    crown: new Inst(new THREE.CylinderGeometry(0.5, 0.5, 1, 8, 1).translate(0, 0.5, 0), M.metal, { chunk: 2000 }),
    cone: new Inst(new THREE.ConeGeometry(0.5, 1, 8, 1).translate(0, 0.5, 0), M.metal, { chunk: 2000 }),
    rubble: new Inst(rubbleGeo(), M.rubble, { chunk: 400 }),
    slab: new Inst(BOX, M.rubble, { chunk: 400 }),
  };
  const occ = new Set(); const OC = 5;
  const occKey = (x, z) => Math.floor(x / OC) + ',' + Math.floor(z / OC);
  function footprint(x, z, yaw, w, d, cb) { const c = Math.cos(yaw), s = Math.sin(yaw); for (let u = -w / 2; u <= w / 2 + 0.01; u += Math.min(3, w / 2)) for (let v = -d / 2; v <= d / 2 + 0.01; v += Math.min(3, d / 2)) if (cb(x + u * c + v * s, z - u * s + v * c)) return true; return false; }

  // ---- building composer
  function addBuilding(x, z, yaw, w, d, h, o = {}) {
    const seed = R(), pal = o.pal ?? Math.floor(R() * 8), fh = 3.4 + R() * 0.7, colW = 1.9 + R() * 0.9, winW = 0.42 + R() * 0.18;
    const lit = o.lit ?? 0.012 + R() * 0.03, grime = 0.5 + R() * 0.5, kind = o.ruin ? 2 : 0;
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    const tiers = [];
    if (!o.ruin && h > 75 && R() < 0.8) { const t1 = h * (0.5 + R() * 0.2), t2 = h * (0.78 + R() * 0.1); tiers.push([t1, 1], [t2, 0.78], [h, 0.56]); }
    else if (!o.ruin && h > 45 && R() < 0.4) tiers.push([h * 0.8, 1], [h, 0.75]);
    else tiers.push([h, 1]);
    let y0 = GROUND_Y;
    for (const [top, k] of tiers) {
      const ww = w * k, dd = d * k;
      _m.compose(_p.set(x, y0, z), q, _s.set(ww, top - y0, dd)); B.bld.add(_m, { aP: [seed, pal, fh, kind], aQ: [lit, grime, colW, winW] });
      if (!o.ruin) { // cornice slab
        _m.compose(_p.set(x, top - 0.9, z), q, _s.set(ww + 0.9, 0.9, dd + 0.9)); B.bld.add(_m, { aP: [seed, pal, fh, 1], aQ: [0, grime, colW, winW] });
        if (top - y0 > 20) { _m.compose(_p.set(x, y0 + fh * 1.45 - 0.35, z), q, _s.set(ww + 0.4, 0.5, dd + 0.4)); B.bld.add(_m, { aP: [seed, pal, fh, 1], aQ: [0, grime, colW, winW] }); }
      }
      y0 = top;
    }
    const topW = w * tiers[tiers.length - 1][1], topD = d * tiers[tiers.length - 1][1];
    if (!o.ruin && R() < 0.6) { const bw = 3 + R() * 4; _m.compose(_p.set(x + (R() - 0.5) * topW * 0.4, h, z + (R() - 0.5) * topD * 0.4), q, _s.set(bw, 2.5 + R() * 3, bw * 0.8)); B.bld.add(_m, { aP: [seed, pal, fh, 1], aQ: [0, grime, colW, winW] }); }
    if (!o.ruin && h < 75 && R() < 0.35 && topW > 10) { const ts = 0.9 + R() * 0.4; _m.compose(_p.set(x + (R() - 0.5) * topW * 0.5, h, z + (R() - 0.5) * topD * 0.5), q, _s.set(ts, ts, ts)); B.tank.add(_m); }
    return { seed, fh };
  }
  function addSpire(x, z, h, w) {
    const q = new THREE.Quaternion(); const seed = R(), fh = 3.8;
    const steps = [[0.42, 1], [0.6, 0.82], [0.74, 0.66], [0.84, 0.5], [0.9, 0.38]];
    let y0 = GROUND_Y;
    for (const [f, k] of steps) { const top = h * f; _m.compose(_p.set(x, y0, z), q, _s.set(w * k, top - y0, w * k)); B.bld.add(_m, { aP: [seed, 4, fh, 0], aQ: [0.12, 0.6, 2.6, 0.45] }); _m.compose(_p.set(x, top - 1, z), q, _s.set(w * k + 1.2, 1, w * k + 1.2)); B.bld.add(_m, { aP: [seed, 4, fh, 1], aQ: [0, 0.5, 2.6, 0.45] }); y0 = top; }
    let r = w * 0.36, y = h * 0.9;
    for (let i = 0; i < 6; i++) { const hh = h * 0.022; _m.compose(_p.set(x, y, z), q, _s.set(r * 2, hh, r * 2)); B.crown.add(_m); y += hh; r *= 0.8; }
    _m.compose(_p.set(x, y, z), q, _s.set(r * 2, h * 0.05, r * 2)); B.cone.add(_m); y += h * 0.05;
    _m.compose(_p.set(x, y, z), q, _s.set(1.2, h * 0.09, 1.2)); B.cone.add(_m);
    _m.compose(_p.set(x, y + h * 0.09 - 0.5, z), q, _s.set(0.3, 0.6, 0.3)); B.glow.add(_m, null, new THREE.Color(6, 0.3, 0.2));
  }

  // ================= ground, water, shores
  {
    const land = [[-7000, 7000, -12000, SHORE_Z], [-7000, -RIVER_X, SHORE_Z, 9000], [RIVER_X, 7000, SHORE_Z, 9000]];
    for (const [x0, x1, z0, z1] of land) { const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 1, 1).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, GROUND_Y, (z0 + z1) / 2); const m = new THREE.Mesh(g, M.ground); m.receiveShadow = true; group.add(m); disposables.push(g); }
    const wg = new THREE.PlaneGeometry(RIVER_X * 2, 9000 - SHORE_Z, 1, 1).rotateX(-Math.PI / 2).translate(0, WATER_Y, (9000 + SHORE_Z) / 2);
    const wm = new THREE.Mesh(wg, M.water); wm.receiveShadow = true; group.add(wm); disposables.push(wg);
    // seawalls
    B.conc.add(basisMatrix(new THREE.Vector3(0, -1.5, SHORE_Z + 1), new THREE.Vector3(1, 0, 0), UP, new THREE.Vector3(0, 0, 1), RIVER_X * 2, 3.2, 2));
    for (const sx of [-1, 1]) B.conc.add(basisMatrix(new THREE.Vector3(sx * (RIVER_X - 1), -1.5, (9000 + SHORE_Z) / 2), new THREE.Vector3(1, 0, 0), UP, new THREE.Vector3(0, 0, 1), 2, 3.2, 9000 - SHORE_Z));
    // piers / wharfs sticking into water along shores
    for (let z = 2500; z > SHORE_Z + 200; z -= 260 + R() * 200) for (const sx of [-1, 1]) {
      const L = 60 + R() * 120; B.conc.add(basisMatrix(new THREE.Vector3(sx * (RIVER_X - L / 2), -0.6, z), new THREE.Vector3(1, 0, 0), UP, new THREE.Vector3(0, 0, 1), L, 1.2, 14 + R() * 10));
      _m.compose(_p.set(sx * (RIVER_X - L / 2), 0, z), _q.identity(), _s.set(L * 0.7, 8 + R() * 6, 10)); B.bld.add(_m, { aP: [R(), 6, 4, 1], aQ: [0, 0.8, 3, 0.5] });
    }
  }

  // ================= road + edges
  const kindAt = (s) => {
    if (s < 3200) return THREE.MathUtils.smoothstep(s, 3200, 3260) * 1;
    if (s < 4440) return 1;
    return 1 + THREE.MathUtils.smoothstep(s, 4430, 4480);
  };
  const aRoad = (s, x) => [x, s, kindAt(s)]; aRoad.size = 3;
  Object.defineProperty(aRoad, 'name', { value: 'aRoad' });
  const roadG = sweep(F, [[HALF, 0.02], [5.5, 0.02], [0, 0.02], [-5.5, 0.02], [-HALF, 0.02]], 0, TOTAL, 2, false, aRoad);
  const road = new THREE.Mesh(roadG, M.road); road.receiveShadow = true; group.add(road); disposables.push(roadG);

  const groundY = (p) => (isLand(p.x, p.z) ? GROUND_Y : WATER_Y);
  const heightAbove = (s) => { const p = F.at(s); return p.y - groundY(p); };
  const meshes = [];
  const addSweep = (g, mat, cast = true) => { const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; group.add(m); disposables.push(g); meshes.push(m); return m; };
  const jersey = (sx) => [[-0.3, 0], [0.3, 0], [0.3, 0.08], [0.1, 0.32], [0.08, 0.82], [-0.08, 0.82], [-0.1, 0.32], [-0.3, 0.08]].map(([x, h]) => [sx * (HALF + 0.45) + x, h]);
  // concrete deck slab under raised parts (start, bridge, ramp down) + jersey barriers
  addSweep(sweep(F, boxProf(-HALF - 1, HALF + 1, -1.6, 0.0), 0, 1960, 4), M.concrete);
  for (const sx of [-1, 1]) addSweep(sweep(F, jersey(sx), 0, 1960, 3), M.concrete);
  // ramp up to elevated + elevated + ramp down: steel girders + deck plate + rails
  const E0 = 3160, E1 = 4560;
  addSweep(sweep(F, boxProf(-HALF - 0.5, HALF + 0.5, -0.28, 0.0), E0, E1, 3), M.steel);
  for (const gx of [-10.3, -3.6, 3.6, 10.3]) addSweep(sweep(F, boxProf(gx - 0.25, gx + 0.25, -1.5, -0.28), E0, E1, 3), M.steel);
  for (const c0 of [-5, 5]) for (const o of [-0.75, 0.75]) addSweep(sweep(F, boxProf(c0 + o - 0.04, c0 + o + 0.04, 0.02, 0.17), 3220, 4440, 2), M.steel);
  // sidewalks (avenue, neon, finish) — curb face is the box side
  const SW = { avenue: 6.5, neon: 3, finish: 7 };
  for (const sec of SECTIONS) {
    const w = SW[sec.name]; if (!w) continue;
    let a = Math.max(sec.s0, 1960), b = sec.s1; if (sec.name === 'neon') b = 3170; if (sec.name === 'finish') a = 4560;
    if (b <= a) continue;
    for (const sx of [-1, 1]) addSweep(sweep(F, sx > 0 ? boxProf(HALF, HALF + w, -1.3, 0.18) : boxProf(-HALF - w, -HALF, -1.3, 0.18), a, b, 3), M.sidewalk, false);
  }

  // ================= supports: start piers + ramp columns
  for (let s = 20; s < 1960; s += 45) {
    if (s > 290 && s < 1510) continue;                      // bridge carries itself
    const f = F.frame(s), hA = heightAbove(s); if (hA < 2.5) continue;
    const gy = groundY(f.pos);
    for (const x of [-7, 7]) { const top = F.at(s, x, -1.6); B.conc.add(basisMatrix(new THREE.Vector3(top.x, (top.y + gy) / 2 - 1, top.z), f.right, UP, f.tangent.clone().setY(0).normalize(), 3, top.y - gy + 2, 3)); }
    const cap = F.at(s, 0, -2.3); B.conc.add(basisMatrix(cap, f.right, UP, f.tangent, 2 * HALF + 2, 1.4, 3.4));
  }

  // ================= start gantry + floodlight masts
  {
    const s = 70, f = F.frame(s);
    for (const sx of [-1, 1]) B.steel.add(beamMatrix(F.at(s, sx * (HALF + 1.5), 0), F.at(s, sx * (HALF + 1.5), 11), 1.0, 1.0, f.tangent));
    B.steel.add(beamMatrix(F.at(s, -HALF - 2, 10.5), F.at(s, HALF + 2, 10.5), 1.2, 1.8, UP));
    B.sign.add(basisMatrix(F.at(s, 0, 8.6), f.right, f.normal, f.tangent, 12, 2.2, 0.5));
    for (let i = 0; i < 5; i++) { const c = F.at(s - 0.3, -4.8 + i * 2.4, 8.6); B.glow.add(basisMatrix(c, f.right, f.normal, f.tangent, 1.3, 1.3, 0.15), null, new THREE.Color(8, 0.25, 0.15)); }
    for (const ms of [30, 160, 260]) for (const sx of [-1, 1]) {
      const fb = F.frame(ms), base = F.at(ms, sx * (HALF + 3), 0), top = F.at(ms, sx * (HALF + 3), 24);
      B.steel.add(beamMatrix(base, top, 0.7, 0.7, fb.tangent));
      const head = F.at(ms, sx * (HALF + 1.5), 24.5);
      B.steel.add(basisMatrix(head, fb.right, UP, fb.tangent, 4.5, 2.6, 0.5));
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) B.glow.add(basisMatrix(F.at(ms, sx * (HALF + 0.2 + i * 1.3), 23.9 + j * 1.2).addScaledVector(fb.tangent, 0.3), fb.right, UP, fb.tangent, 1.1, 0.9, 0.1), null, new THREE.Color(9, 9.5, 10));
    }
  }

  // ================= suspension bridge
  const BR0 = 300, BR1 = 1500, TW = [520, 1280], CX = 14;
  const cableH = (s) => {
    if (s <= TW[0]) return 9 + 93 * Math.pow((s - BR0) / (TW[0] - BR0), 2);
    if (s >= TW[1]) return 9 + 93 * Math.pow((BR1 - s) / (BR1 - TW[1]), 2);
    return 9.5 + 92.5 * Math.pow((s - 900) / 380, 2);
  };
  {
    for (let s = BR0; s <= BR1; s += 10) {
      const f = F.frame(s);
      for (const sx of [-1, 1]) {
        const x = sx * (HALF + 1);
        B.steel.add(beamMatrix(F.at(s, x, -1.6), F.at(s, x, 8.8), 0.55, 0.55, f.tangent));
        if (s + 10 <= BR1) {
          B.steel.add(beamMatrix(F.at(s, x, -1.2), F.at(s + 10, x, 8.4), 0.3, 0.3, f.right));
          B.steel.add(beamMatrix(F.at(s, x, 8.4), F.at(s + 10, x, -1.2), 0.3, 0.3, f.right));
        }
      }
      B.steel.add(beamMatrix(F.at(s, -CX, 9), F.at(s, CX, 9), 0.5, 0.9, f.tangent.clone().cross(f.right).negate()));
      if (s + 10 <= BR1) {
        B.steel.add(beamMatrix(F.at(s, -HALF - 1, 9.1), F.at(s + 10, HALF + 1, 9.1), 0.28, 0.28));
        B.steel.add(beamMatrix(F.at(s, HALF + 1, 9.1), F.at(s + 10, -HALF - 1, 9.1), 0.28, 0.28));
      }
      // lattice lacing under deck
      if (s + 10 <= BR1) B.steel.add(beamMatrix(F.at(s, -HALF, -1.4), F.at(s + 10, HALF, -1.4), 0.25, 0.25));
    }
    for (const sx of [-1, 1]) {
      addSweep(sweep(F, boxProf(sx * (HALF + 1) - 0.45, sx * (HALF + 1) + 0.45, 8.6, 9.6), BR0, BR1, 5), M.steel);
      addSweep(sweep(F, boxProf(sx * (HALF + 1) - 0.45, sx * (HALF + 1) + 0.45, -2.2, -1.2), BR0, BR1, 5), M.steel);
    }
    // towers
    for (const ts of TW) {
      const f = F.frame(ts), tan = f.tangent.clone().setY(0).normalize(), deckY = f.pos.y, top = deckY + cableH(ts) + 3;
      const pier = F.at(ts, 0, 0); B.conc.add(basisMatrix(new THREE.Vector3(pier.x, (WATER_Y - 2 + 10) / 2, pier.z), f.right, UP, tan, 46, 12 + 2, 18));
      for (const sx of [-1, 1]) {
        const b = F.at(ts, sx * (CX + 1.5), 0); b.y = 10; const t = b.clone(); t.y = top;
        B.steel.add(beamMatrix(b, t, 3.6, 7.5, tan));
        // battened sub-columns for lattice look
        for (const o of [-3.4, 3.4]) { const bb = b.clone().addScaledVector(tan, o), tt = t.clone().addScaledVector(tan, o); B.steel.add(beamMatrix(bb, tt, 2.0, 1.0, tan)); }
        for (let y = 14; y < top - 4; y += 5) { const c = b.clone(); c.y = y; B.steel.add(basisMatrix(c, f.right, UP, tan, 3.0, 0.35, 9.0)); }
        const sad = F.at(ts, sx * CX, 0); sad.y = top + 1; B.steel.add(basisMatrix(sad, f.right, UP, tan, 3, 2, 6));
      }
      for (const y of [deckY + 14, deckY + 46, deckY + 78, top - 1.5]) {
        const a = F.at(ts, -CX - 1.5, 0), b = F.at(ts, CX + 1.5, 0); a.y = b.y = y; B.steel.add(beamMatrix(a, b, 6, 3, UP));
      }
      for (const [y0, y1] of [[deckY + 14, deckY + 46], [deckY + 46, deckY + 78], [deckY + 78, top - 1.5]]) for (const sx of [-1, 1]) {
        const a = F.at(ts, -sx * (CX + 1.5), 0), b = F.at(ts, sx * (CX + 1.5), 0); a.y = y0; b.y = y1; B.steel.add(beamMatrix(a, b, 1.4, 1.4, tan));
      }
    }
    // anchorages
    for (const s of [BR0 - 10, BR1 + 10]) { const f = F.frame(s), p = F.at(s, 0, 0); B.conc.add(basisMatrix(new THREE.Vector3(p.x, (p.y + WATER_Y) / 2 - 1, p.z), f.right, UP, f.tangent.clone().setY(0).normalize(), 2 * CX + 10, p.y - WATER_Y + 1, 30)); }
    // main cables (tubes) + suspenders
    for (const sx of [-1, 1]) {
      const pts = []; for (let s = BR0; s <= BR1; s += 4) pts.push(F.at(s, sx * CX, cableH(s)));
      const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 600, 0.75, 10, false); addSweepMesh(tg);
      for (let s = BR0 + 5; s < BR1; s += 5) { if (TW.some(t => Math.abs(s - t) < 4)) continue; const h = cableH(s); if (h < 10.5) continue; B.steel.add(beamMatrix(F.at(s, sx * CX, 9.4), F.at(s, sx * CX, h), 0.12, 0.12)); }
    }
    function addSweepMesh(g) { const m = new THREE.Mesh(g, M.steel); m.castShadow = true; m.receiveShadow = true; group.add(m); disposables.push(g); }
  }

  // ================= front-row buildings along the course
  const facades = [];
  const MARGIN = { avenue: 6.5, neon: 3, elevated: 9, finish: 7 };
  const HRANGE = { avenue: [40, 170], neon: [14, 42], elevated: [18, 52], finish: [6, 26] };
  for (const name of ['avenue', 'neon', 'elevated', 'finish']) {
    const sec = SECTIONS.find(q => q.name === name);
    for (const side of [-1, 1]) {
      let s = sec.s0 + R() * 6;
      while (s < sec.s1) {
        const lot = 15 + R() * 24, sc = s + lot / 2; s += lot + 0.5 + (R() < 0.15 ? 14 : 0);
        const f = F.frame(sc); if (f.pos.y > 3 && name !== 'elevated') continue;
        const depth = 16 + R() * 18, off = HALF + MARGIN[name] + depth / 2;
        const c = f.pos.clone().addScaledVector(f.right, side * off);
        if (!isLand(c.x, c.z) || c.z > SHORE_Z - 15) continue;
        const yaw = Math.atan2(-f.tangent.z, f.tangent.x);
        const need = HALF + MARGIN[name] - 0.8;
        if (footprint(c.x, c.z, yaw, lot, depth, (x, z) => F.nearest(x, z, 60).d < need || occ.has(occKey(x, z)))) continue;
        footprint(c.x, c.z, yaw, lot, depth, (x, z) => { occ.add(occKey(x, z)); return false; });
        const [h0, h1] = HRANGE[name]; let h = h0 + (h1 - h0) * Math.pow(R(), 1.3);
        const ruin = name === 'finish' || (name === 'elevated' && sc > 4150 && R() < 0.5);
        if (ruin) h = h0 + R() * (h1 - h0);
        const pal = name === 'neon' || name === 'elevated' ? Math.floor(R() * 3) + (R() < 0.3 ? 3 : 0) : undefined;
        const info = addBuilding(c.x, c.z, yaw, lot, depth, h, { pal, lit: name === 'neon' ? 0.09 : undefined, ruin });
        facades.push({ s: sc, side, name, w: lot, h, fh: info.fh, ruin, p: f.pos.clone().addScaledVector(f.right, side * (HALF + MARGIN[name])).setY(0), n: f.right.clone().setY(0).normalize().multiplyScalar(-side), t: f.tangent.clone().setY(0).normalize() });
      }
    }
  }

  // ================= city fill + skyline
  const hub = (x, z) => Math.exp(-((x + 250) ** 2 + (z + 2850) ** 2) / (850 ** 2)) + 0.6 * Math.exp(-((x - 450) ** 2 + (z + 4300) ** 2) / (700 ** 2));
  function fill(x0, x1, z0, z1, block, hMin, hMax, clearance, density = 1) {
    for (let bx = x0; bx < x1; bx += block) for (let bz = z1; bz > z0; bz -= block) {
      if (R() > density) continue;
      const inner = block - 16, nx = 1 + Math.floor(R() * 2.5), nz = 1 + Math.floor(R() * 2);
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
        const w = inner / nx - 1.5, d = inner / nz - 1.5;
        const x = bx + 8 + (i + 0.5) * inner / nx, z = bz - 8 - (j + 0.5) * inner / nz;
        if (!isLand(x - w / 2, z) || !isLand(x + w / 2, z) || !isLand(x, z + d / 2)) continue;
        const diag = Math.hypot(w, d) / 2;
        if (clearance > 0) { const cd = F.nearest(x, z, clearance + diag + 10).d; if (cd < clearance - diag) continue; if (cd < clearance + diag && footprint(x, z, 0, w, d, (px, pz) => F.nearest(px, pz, clearance + 10).d < clearance)) continue; }
        if (footprint(x, z, 0, w, d, (px, pz) => occ.has(occKey(px, pz)))) continue;
        const hb = hub(x, z); let h = hMin + (hMax - hMin) * (0.15 + 0.85 * hb) * (0.45 + 0.9 * R() ** 2);
        if (R() < 0.04 * (0.3 + hb)) h *= 1.7;
        addBuilding(x, z, 0, w, d, h);
      }
    }
  }
  fill(-1900, 1400, -5600, -1660, 74, 22, 250, HALF + 46);
  fill(-2600, -1830, -1600, 3200, 90, 18, 110, 0, 0.9);       // west shore skyline
  fill(1830, 2600, -1600, 3200, 90, 18, 110, 0, 0.9);         // east shore skyline
  fill(-3200, 2600, -7600, -5600, 140, 40, 260, 0, 0.8);      // far skyline beyond downtown
  addSpire(260, -2760, 385, 44);
  addSpire(-980, -2350, 300, 36);
  addSpire(620, -3700, 265, 34);
  addSpire(-1350, -4400, 240, 30);

  // ================= street furniture: lamps, fire escapes, neon signs, lanterns, steam
  const PUFF = []; // emitter list -> particle buffers
  for (const name of ['avenue', 'neon', 'finish']) {
    const sec = SECTIONS.find(q => q.name === name);
    for (let s = Math.max(sec.s0, 1990); s < sec.s1; s += 34) {
      const f = F.frame(s); if (f.pos.y > 2) continue; if (name === 'neon' && s > 3150) continue; if (name === 'finish' && s < 4580) continue;
      for (const sx of [-1, 1]) {
        const base = F.at(s, sx * (HALF + 1.0), 0), top = F.at(s, sx * (HALF + 1.0), 9);
        if (name === 'finish' && R() < 0.5) { B.steel.add(beamMatrix(base, top.clone().add(new THREE.Vector3(R() * 5 - 2.5, -3, R() * 5 - 2.5)), 0.22, 0.22)); continue; }
        B.steel.add(beamMatrix(base, top, 0.22, 0.22, f.tangent));
        const arm = F.at(s, sx * (HALF - 1.6), 9); B.steel.add(beamMatrix(top, arm, 0.12, 0.16));
        B.glow.add(basisMatrix(F.at(s, sx * (HALF - 1.6), 8.85), f.right, UP, f.tangent, 0.9, 0.12, 0.4), null, name === 'neon' ? new THREE.Color(2.4, 1.2, 0.45) : new THREE.Color(0.9, 0.6, 0.3));
      }
    }
  }
  const NEON = [new THREE.Color(3.0, 0.02, 0.08), new THREE.Color(0.0, 0.9, 3.0), new THREE.Color(0.05, 3.0, 0.25), new THREE.Color(3.0, 0.55, 0.0), new THREE.Color(2.4, 0.0, 2.2)];
  for (const fa of facades) {
    if (fa.ruin) continue;
    // facade point: p is on the facade line; n points toward track, so "out" toward street = +n
    const P = (u, y, o) => fa.p.clone().addScaledVector(fa.t, u).addScaledVector(fa.n, o).setY(y);
    if (fa.name !== 'finish' && fa.h < 90 && R() < 0.55) {      // fire escapes
      const u = (R() - 0.5) * (fa.w - 7), top = Math.min(fa.h - 3, 42);
      for (let y = fa.fh * 1.45 + 2; y < top; y += fa.fh) {
        B.steel.add(beamMatrix(P(u - 2.2, y, 0.75), P(u + 2.2, y, 0.75), 1.5, 0.08));
        B.steel.add(beamMatrix(P(u - 2.2, y + 1.0, 1.45), P(u + 2.2, y + 1.0, 1.45), 0.05, 0.05));
        for (const e of [-2.2, 2.2]) B.steel.add(beamMatrix(P(u + e, y, 1.45), P(u + e, y + 1.0, 1.45), 0.05, 0.05));
        if (y + fa.fh < top) B.steel.add(beamMatrix(P(u - 1.8, y, 0.75), P(u + 1.8, y + fa.fh, 0.75), 0.6, 0.12));
      }
    }
    if (fa.name === 'neon' || (fa.name === 'avenue' && R() < 0.35)) {
      const nSigns = fa.name === 'neon' ? 1 + Math.floor(R() * 3) : 1;
      for (let k = 0; k < nSigns; k++) {
        const col = NEON[Math.floor(R() * NEON.length)], u = (R() - 0.5) * (fa.w - 4);
        if (R() < 0.6) {                                        // blade sign perpendicular to street
          const hh = 3 + R() * 4, y = 5 + R() * Math.min(12, fa.h - hh - 5), proj = 1.4 + R() * 0.8;
          const c = P(u, y + hh / 2, proj / 2 + 0.2);
          B.sign.add(basisMatrix(c, fa.t, UP, fa.n, 0.3, hh, proj));
          for (const side of [-1, 1]) {
            const fc = c.clone().addScaledVector(fa.t, side * 0.17);
            B.glow.add(basisMatrix(fc.clone().setY(y + hh - 0.15), fa.t, UP, fa.n, 0.06, 0.08, proj - 0.2), null, col);
            B.glow.add(basisMatrix(fc.clone().setY(y + 0.15), fa.t, UP, fa.n, 0.06, 0.08, proj - 0.2), null, col);
            for (const e of [-1, 1]) B.glow.add(basisMatrix(fc.clone().addScaledVector(fa.n, e * (proj / 2 - 0.12)), fa.t, UP, fa.n, 0.06, hh - 0.3, 0.08), null, col);
            const bars = 2 + Math.floor(R() * 4);
            for (let b = 0; b < bars; b++) B.glow.add(basisMatrix(fc.clone().setY(y + 0.6 + (hh - 1.2) * (b + 0.5) / bars), fa.t, UP, fa.n, 0.06, 0.12, (proj - 0.6) * (0.4 + 0.6 * R())), null, col);
          }
        } else {                                                // flat sign over storefront
          const sw = 3 + R() * 5, sh = 1 + R() * 0.8, y = fa.fh * 1.45 - 0.9;
          const c = P(u, y, 0.25); B.sign.add(basisMatrix(c, fa.t, UP, fa.n, sw, sh, 0.25));
          const fc = c.clone().addScaledVector(fa.n, 0.14);
          for (const e of [-1, 1]) { B.glow.add(basisMatrix(fc.clone().setY(y + e * (sh / 2 - 0.08)), fa.t, UP, fa.n, sw - 0.2, 0.07, 0.05), null, col); B.glow.add(basisMatrix(fc.clone().addScaledVector(fa.t, e * (sw / 2 - 0.1)), fa.t, UP, fa.n, 0.07, sh - 0.2, 0.05), null, col); }
          const segs = 3 + Math.floor(R() * 5);
          for (let b = 0; b < segs; b++) { const uu = -sw / 2 + 0.5 + (sw - 1) * (b + 0.5) / segs; B.glow.add(basisMatrix(fc.clone().addScaledVector(fa.t, uu).setY(y + (R() - 0.5) * 0.2), fa.t, UP, fa.n, (sw - 1) / segs * 0.6, 0.08 + R() * 0.3, 0.05), null, col); }
        }
      }
      if (fa.name === 'neon' && R() < 0.5) {                    // awning
        B.sign.add(beamMatrix(P(-fa.w * 0.35, fa.fh * 1.45 - 1.6, 0.1), P(fa.w * 0.35, fa.fh * 1.45 - 1.6, 0.1).addScaledVector(fa.n, 0), 2.2, 0.12));
      }
    }
  }
  // lantern strings across the neon street
  for (let s = 2615; s < 3175; s += 11) {
    const y = 9 + R() * 3, sag = 0.8 + R() * 1.0, A = F.at(s, -(HALF + 3), 0).setY(y), Bp = F.at(s + (R() - 0.5) * 6, HALF + 3, 0).setY(y + (R() - 0.5));
    const pt = (u) => A.clone().lerp(Bp, u).add(new THREE.Vector3(0, -sag * 4 * u * (1 - u), 0));
    for (let i = 0; i < 8; i++) B.steel.add(beamMatrix(pt(i / 8), pt((i + 1) / 8), 0.035, 0.035));
    const n = 8 + Math.floor(R() * 5);
    for (let i = 0; i < n; i++) { const c = pt((i + 0.5) / n).add(new THREE.Vector3(0, -0.7, 0)); _m.compose(c, _q.identity(), _s.set(0.3, 0.4, 0.3)); B.lantern.add(_m, null, new THREE.Color(2.2, 0.06, 0.015).multiplyScalar(0.7 + R() * 0.6)); }
  }
  // steam emitters: manholes + vents in avenue/neon
  for (let s = 2000; s < 3180; s += 60 + R() * 80) PUFF.push({ p: F.at(s, (R() - 0.5) * 16, 0.1), kind: 0, n: 34, life: 5 + R() * 3, size: 5, vel: new THREE.Vector3((R() - 0.5) * 0.6, 1.2 + R(), (R() - 0.5) * 0.6), spread: 0.6 });
  // smoke columns over the finish + one near neon end
  for (const [s, x] of [[4380, -40], [4470, 55], [4620, -70], [4680, 30], [3150, 60], [4200, -45]]) PUFF.push({ p: F.at(s, x, 0).setY(2), kind: 2, n: 70, life: 16, size: 26, vel: new THREE.Vector3(1.2, 5 + R() * 2, 0.4), spread: 4 });

  // ================= elevated trestle + broken stretch + collapsible chunks
  const chunks = []; // {s, base:Matrix4, p0:Vector3, q0:Quaternion, sc:Vector3}
  const chunkGeo = BOX;
  {
    for (let s = E0 + 10; s < E1 - 10; s += 15) {
      const f = F.frame(s), hA = heightAbove(s); if (hA < 2) continue;
      const tan = f.tangent.clone().setY(0).normalize(), broken = s > 4050 && s < 4260;
      const colTop = (x) => F.at(s, x, -1.6), colBase = (x) => { const p = F.at(s, x, 0); p.y = GROUND_Y; return p; };
      for (const x of [-8.5, 8.5]) {
        const b = colBase(x);
        if (broken && R() < 0.4) b.addScaledVector(f.right, (R() - 0.5) * 4).addScaledVector(tan, (R() - 0.5) * 4);
        B.steel.add(beamMatrix(b, colTop(x), 0.7, 0.7, tan));
        B.conc.add(basisMatrix(b.clone().setY(GROUND_Y + 0.4), f.right, UP, tan, 1.8, 0.8, 1.8));
      }
      B.steel.add(beamMatrix(F.at(s, -HALF - 0.6, -1.9), F.at(s, HALF + 0.6, -1.9), 0.9, 1.0, tan));
      const yTop = F.at(s, 0, -2.4).y, yMid = yTop * 0.5;
      if (!(broken && R() < 0.5)) {
        const pA = colBase(-8.5), pB = colBase(8.5);
        B.steel.add(beamMatrix(pA.clone().setY(1.2), pB.clone().setY(yTop), 0.3, 0.3, tan));
        B.steel.add(beamMatrix(pB.clone().setY(1.2), pA.clone().setY(yTop), 0.3, 0.3, tan));
        B.steel.add(beamMatrix(pA.clone().setY(yMid), pB.clone().setY(yMid), 0.3, 0.45, tan));
      }
      if (s + 15 < E1 - 10) for (const x of [-8.5, 8.5]) { const a = colBase(x).setY(yMid), b = F.at(s + 15, x, 0); b.y = a.y; B.steel.add(beamMatrix(a, b, 0.25, 0.4)); }
      if (broken) for (let k = 0; k < 2; k++) {               // dangling twisted members
        const sx = R() < 0.5 ? -1 : 1, a = F.at(s + R() * 10, sx * (HALF + 0.2), -0.4);
        B.steel.add(beamMatrix(a, a.clone().add(new THREE.Vector3((R() - 0.5) * 3, -5 - R() * 5, (R() - 0.5) * 3)), 0.35, 0.5));
      }
      // collapsible chunks for this bay (rails + deck-edge slabs + kick plates)
      if (s >= 3240 && s <= 4440) for (const sx of [-1, 1]) {
        const parts = [[sx * (HALF + 0.35), 0.6, 0.12, 1.1], [sx * (HALF + 0.35), 1.15, 0.1, 0.1], [sx * (HALF - 0.5), -0.6, 2.0, 0.6]];
        for (const [x, h, w, hh] of parts) {
          const c = F.at(s + 7.5, x, h), ff = F.frame(s + 7.5);
          const m = basisMatrix(c, ff.right, ff.normal, ff.tangent, w, hh, 14.6);
          const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), sc = new THREE.Vector3(); m.decompose(p0, q0, sc);
          chunks.push({ s: s + 7.5, side: sx, right: ff.right.clone(), tan: ff.tangent.clone(), p0, q0, sc, t0: Infinity, v: new THREE.Vector3(), ax: new THREE.Vector3(), w: 0, tl: 0 });
        }
        for (let k = 0; k < 4; k++) { const a = F.at(s + k * 3.75, sx * (HALF + 0.35), 0), b = F.at(s + k * 3.75, sx * (HALF + 0.35), 1.15); B.steel.add(beamMatrix(a, b, 0.1, 0.1)); }
      }
    }
  }
  const chunkMesh = new THREE.InstancedMesh(chunkGeo, M.steel, chunks.length);
  chunks.forEach((c, i) => { _m.compose(c.p0, c.q0, c.sc); chunkMesh.setMatrixAt(i, _m); });
  chunkMesh.castShadow = chunkMesh.receiveShadow = true; chunkMesh.frustumCulled = false; group.add(chunkMesh);

  // ================= finish: ruins, rubble, finish gantry
  {
    for (let i = 0; i < 520; i++) {
      const s = 4120 + R() * 580, sx = R() < 0.5 ? -1 : 1, x = sx * (HALF + 1 + R() ** 1.5 * 40), p = F.at(s, x, 0);
      const sc = 0.4 + R() ** 2 * 3.2; _m.compose(p.setY(GROUND_Y + sc * 0.3), _q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6)), _s.set(sc * (0.8 + R() * 0.8), sc * (0.5 + R() * 0.6), sc * (0.8 + R() * 0.8))); B.rubble.add(_m);
    }
    for (let i = 0; i < 40; i++) {                            // toppled slabs + girders
      const s = 4320 + R() * 380, x = (R() < 0.5 ? -1 : 1) * (HALF + 3 + R() * 25), p = F.at(s, x, 0).setY(1.5 + R() * 3);
      _m.compose(p, _q.setFromEuler(new THREE.Euler((R() - 0.5) * 1.2, R() * 6, (R() - 0.5) * 1.2)), _s.set(4 + R() * 10, 0.5 + R() * 0.6, 2 + R() * 5)); B.slab.add(_m);
      if (R() < 0.6) { const a = p.clone(), b = p.clone().add(new THREE.Vector3((R() - 0.5) * 14, R() * 6, (R() - 0.5) * 14)); B.steel.add(beamMatrix(a, b, 0.4, 0.6)); }
    }
    const s = 4640, f = F.frame(s);
    for (const sx of [-1, 1]) B.steel.add(beamMatrix(F.at(s, sx * (HALF + 1.5), 0), F.at(s, sx * (HALF + 1.5), 12), 1.0, 1.0, f.tangent));
    B.steel.add(beamMatrix(F.at(s, -HALF - 2, 11.5), F.at(s, HALF + 2, 11.5), 1.2, 1.8, UP));
    B.sign.add(basisMatrix(F.at(s, 0, 9.4), f.right, f.normal, f.tangent, 20, 2.6, 0.4));
    for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2 === 0) B.glow.add(basisMatrix(F.at(s - 0.25, -9.4 + i * 1.25, 8.75 + j * 1.25), f.right, f.normal, f.tangent, 1.2, 1.2, 0.1), null, new THREE.Color(7, 7, 7));
  }

  // ================= build instanced meshes
  const instMeshes = [];
  for (const k in B) instMeshes.push(...B[k].build(group));
  instMeshes.forEach(m => { if (m.material === M.glow) { m.castShadow = false; } });

  // ================= particles
  const puffs = (() => {
    const loopN = PUFF.reduce((a, e) => a + e.n, 0), SHOT = 1800, N = loopN + SHOT;
    const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), b = new Float32Array(N * 4), k = new Float32Array(N * 2);
    let i = 0;
    for (const e of PUFF) for (let j = 0; j < e.n; j++, i++) {
      pos.set([e.p.x + (R() - 0.5) * e.spread, e.p.y, e.p.z + (R() - 0.5) * e.spread], i * 3);
      vel.set([e.vel.x + (R() - 0.5) * 0.5, e.vel.y * (0.8 + R() * 0.4), e.vel.z + (R() - 0.5) * 0.5], i * 3);
      b.set([-R() * e.life, e.life, e.size * (0.7 + R() * 0.6), e.kind], i * 4); k.set([1, R()], i * 2);
    }
    for (; i < N; i++) { b.set([1e9, 1, 1, 1], i * 4); k.set([0, R()], i * 2); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    g.setAttribute('aB', new THREE.BufferAttribute(b, 4)); g.setAttribute('aK', new THREE.BufferAttribute(k, 2));
    const pts = new THREE.Points(g, particleMaterial(U)); pts.frustumCulled = false; pts.renderOrder = 4; group.add(pts);
    disposables.push(g, pts.material);
    let cursor = loopN;
    function burst(p, t0, n, size = 6, spd = 6) {
      for (let j = 0; j < n; j++) {
        const id = cursor; cursor = cursor + 1 >= N ? loopN : cursor + 1;
        const a = R() * Math.PI * 2, up = R();
        pos.set([p.x + (R() - 0.5) * 2, p.y + R(), p.z + (R() - 0.5) * 2], id * 3);
        vel.set([Math.cos(a) * spd * (0.3 + R()), up * spd * 0.6, Math.sin(a) * spd * (0.3 + R())], id * 3);
        b.set([t0 + R() * 0.25, 3 + R() * 3, size * (0.6 + R() * 0.8), 1], id * 4);
      }
      g.attributes.position.needsUpdate = g.attributes.aVel.needsUpdate = g.attributes.aB.needsUpdate = true;
    }
    return { pts, burst };
  })();
  const motes = makeMotes(U); group.add(motes); disposables.push(motes.geometry, motes.material);

  // ================= section looks (fog density / colour / motes / lit windows)
  const LOOK = {
    start:    { d: 0.00032, c: lin('#8f8d86'), m: 0.25, lit: 1.0, wet: -0.25, env: 1.0 },
    bridge:   { d: 0.00045, c: lin('#8a877d'), m: 0.35, lit: 1.0, wet: 0.0, env: 0.8 },
    avenue:   { d: 0.0012,  c: lin('#7d7468'), m: 0.6,  lit: 1.0, wet: 0.2, env: 0.45 },
    neon:     { d: 0.0017,  c: lin('#4f463d'), m: 0.8,  lit: 2.4, wet: 0.9, env: 0.22 },
    elevated: { d: 0.0011,  c: lin('#857a6c'), m: 0.7,  lit: 1.2, wet: 0.0, env: 0.7 },
    finish:   { d: 0.0022,  c: lin('#7b6250'), m: 1.0,  lit: 0.6, wet: -0.3, env: 0.6 },
  };
  const tmpC = new THREE.Color();
  function lookAt(s) {
    const i = SECTIONS.findIndex(q => s >= q.s0 && s < q.s1); const idx = i < 0 ? SECTIONS.length - 1 : i, sec = SECTIONS[idx];
    const a = LOOK[sec.name]; let b = a, w = 0; const BL = 90;
    if (s - sec.s0 < BL && idx > 0) { b = LOOK[SECTIONS[idx - 1].name]; w = 0.5 * (1 - (s - sec.s0) / BL); }
    else if (sec.s1 - s < BL && idx < SECTIONS.length - 1) { b = LOOK[SECTIONS[idx + 1].name]; w = 0.5 * (1 - (sec.s1 - s) / BL); }
    return { d: THREE.MathUtils.lerp(a.d, b.d, w), c: tmpC.copy(a.c).lerp(b.c, w), m: THREE.MathUtils.lerp(a.m, b.m, w), lit: THREE.MathUtils.lerp(a.lit, b.lit, w), wet: THREE.MathUtils.lerp(a.wet, b.wet, w), env: THREE.MathUtils.lerp(a.env, b.env, w), name: sec.name };
  }

  // ================= update
  const lightQ = new THREE.Quaternion(), lightQi = new THREE.Quaternion(), _v = new THREE.Vector3(), texel = 300 / 4096;
  lightQ.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), U.uSunDir.value.clone().negate(), UP)); lightQi.copy(lightQ).invert();
  let lastS = 0, lastT = 0, chunksDirty = false;
  const G = 9.8;
  function update(t, camPos) {
    lastT = t; U.uTime.value = t;
    sky.position.copy(camPos);
    motes.material.uniforms.uCam.value.copy(camPos);
    const hpx = renderer ? renderer.domElement.height : 1080; U.uPxScale.value = hpx / (2 * Math.tan(THREE.MathUtils.degToRad(25)));
    const nr = F.nearest(camPos.x, camPos.z, 300); if (nr.s >= 0) lastS = nr.s;
    const L = lookAt(lastS);
    scene.fog.density = L.d; scene.fog.color.copy(L.c); U.uFogD.value = L.d; U.uFogCol.value.copy(L.c); U.uMotes.value = L.m; U.uLitBoost.value = L.lit; U.uWet.value = L.wet; M.road.envMapIntensity = L.env; M.ground.envMapIntensity = L.env;
    // shadow camera follows the viewer, snapped to texels in light space
    _v.copy(camPos).applyQuaternion(lightQi); _v.x = Math.round(_v.x / texel) * texel; _v.y = Math.round(_v.y / texel) * texel; _v.applyQuaternion(lightQ);
    sun.target.position.copy(_v); sun.position.copy(_v).addScaledVector(U.uSunDir.value, 700); sun.target.updateMatrixWorld();
    // debris: analytic ballistic fall so any t (seek) is exact
    if (chunksDirty) {
      for (let i = 0; i < chunks.length; i++) {
        const c = chunks[i]; if (c.t0 === Infinity) continue;
        let dt = t - c.t0;
        if (dt <= 0) { _m.compose(c.p0, c.q0, c.sc); chunkMesh.setMatrixAt(i, _m); continue; }
        dt = Math.min(dt, c.tl);
        _p.copy(c.p0).addScaledVector(c.v, dt); _p.y -= 0.5 * G * dt * dt;
        _q.setFromAxisAngle(c.ax, c.w * dt).multiply(c.q0);
        _m.compose(_p, _q, c.sc); chunkMesh.setMatrixAt(i, _m);
      }
      chunkMesh.instanceMatrix.needsUpdate = true;
    }
  }
  function collapse(sId, t = lastT) {
    let s = sId; if (typeof sId === 'string') { const q = SECTIONS.find(x => x.name === sId); s = q ? (q.s0 + q.s1) / 2 : lastS; }
    for (const c of chunks) {
      if (c.t0 !== Infinity || Math.abs(c.s - s) > 40) continue;
      c.t0 = t + Math.abs(c.s - s) * 0.012 + R() * 0.15;
      c.v.copy(c.right).multiplyScalar(c.side * (1.5 + R() * 3.5)).addScaledVector(c.tan, (R() - 0.5) * 3).add(new THREE.Vector3(0, 0.5 + R() * 3, 0));
      c.ax.set(R() - 0.5, R() - 0.5, R() - 0.5).normalize(); c.w = 0.4 + R() * 2;
      const rest = 0.4, y0 = c.p0.y - rest, vy = c.v.y; c.tl = (vy + Math.sqrt(vy * vy + 2 * G * Math.max(y0, 0))) / G;
      puffs.burst(c.p0, c.t0, 6, 7, 4);
      puffs.burst(c.p0.clone().addScaledVector(c.v, c.tl).setY(GROUND_Y + 1), c.t0 + c.tl, 14, 12, 8);
    }
    chunksDirty = true;
  }
  function sectionAt(pos) { const nr = F.nearest(pos.x, pos.z, 400); return nr.s >= 0 ? secOf(nr.s).name : null; }
  function dispose() {
    scene.remove(group, sun, sun.target, hemi);
    group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    disposables.forEach(d => d.dispose && d.dispose());
    if (envRT) { envRT.dispose(); if (scene.environment === envRT.texture) scene.environment = null; }
    scene.fog = null;
  }
  const stats = { instances: Object.fromEntries(Object.entries(B).map(([k, b]) => [k, b.count])), meshes: instMeshes.length, chunks: chunks.length };
  const probe = {sky, batches: [[M.facade,.58,true],[M.steel,.35],[M.concrete,.44],[M.glow,1],[M.signPanel,.65]].map(([mat,tint,windows])=>[instMeshes.filter(m=>m.material===mat),tint,windows])};
  return { probe, group, update, sun, hemi, collapse, dispose, sectionAt, uniforms: U, stats, burst: puffs.burst };
}

// ---------------------------------------------------------------- small procedural kits
function waterTowerGeo() {
  const parts = [];
  const tank = new THREE.CylinderGeometry(2.6, 2.6, 4.2, 14, 1).translate(0, 5.6, 0);
  const roof = new THREE.ConeGeometry(2.8, 1.8, 14, 1).translate(0, 8.6, 0);
  parts.push(tank, roof);
  for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) parts.push(new THREE.BoxGeometry(0.25, 3.6, 0.25).translate(x, 1.8, z));
  parts.push(new THREE.BoxGeometry(4.2, 0.2, 4.2).translate(0, 3.5, 0));
  const out = mergeSimple(parts); return out;
}
function rubbleGeo() {
  const g = new THREE.IcosahedronGeometry(1, 1); const p = g.attributes.position; const R = mulberry32(9);
  const map = new Map();
  for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; if (!map.has(k)) map.set(k, 0.65 + R() * 0.6); const f = map.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f); }
  g.computeVertexNormals(); return g;
}
// minimal merge (position/normal/uv, non-indexed) — avoids an extra addon import
function mergeSimple(geos) {
  const arr = geos.map(g => g.index ? g.toNonIndexed() : g);
  const n = arr.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of arr) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
