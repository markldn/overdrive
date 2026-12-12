// Camera director v2: plays js/shots.js (62 shots, 1:1 with the reference cut list).
// Inside a shot the camera blends key->key with smoothstep; rel keys are evaluated live against their
// subject at time t, so blending two rel keys gives a continuous flight that follows the action.
// Everything is a pure function of t (seek-safe). resolve(name, t) -> {pos, fwd, s, height} | null.
import * as THREE from 'three';
import { SHOTS, DURATION } from './shots.js';
export { DURATION };

const UP = new THREE.Vector3(0, 1, 0);
function noise1(x) { const i = Math.floor(x), f = x - i, h = n => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); }; const a = h(i), b = h(i + 1); return a + (b - a) * f * f * (3 - 2 * f); }
const smooth = u => u * u * (3 - 2 * u);

export class Director {
  constructor(camera, track, resolve, props) {
    this.cam = camera; this.track = track; this.resolve = resolve; this.props = props;
    this.shots = SHOTS; this.idx = -1; this.hud = 0; this.focus = 10;
  }
  shotAt(t) { let lo = 0, hi = this.shots.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.shots[m].t0 <= t) lo = m; else hi = m - 1; } return lo; }

  evalKey(k, t) {
    const T = this.track, pos = new THREE.Vector3(), look = new THREE.Vector3();
    if (k.mode === 'abs') { T.place(k.o[0], k.o[1], k.o[2], pos); T.place(k.l[0], k.l[1], k.l[2], look); return { pos, look, fov: k.fov, hud: k.hud || 0 }; }
    if (k.mode === 'ins') {
      const a = this.props?.anchor?.('signal');
      if (a) { const right = new THREE.Vector3(1, 0, 0).applyQuaternion(a.quat), x = (k.lamp - 1) * 1.75;
        look.copy(a.pos).addScaledVector(right, x).addScaledVector(a.fwd, 0.56);
        pos.copy(look).addScaledVector(a.fwd, k.dist).addScaledVector(UP, 0.05);
        return { pos, look, fov: k.fov, hud: 0 }; }
    }
    const S = this.resolve(k.subj, t) || this.resolve('hero', t);
    const F = S.fwd.clone().setY(S.fwd.y * 0.3).normalize(), Rr = new THREE.Vector3().crossVectors(F, UP).normalize();
    pos.copy(S.pos).addScaledVector(F, k.o[0]).addScaledVector(Rr, k.o[1]).addScaledVector(UP, k.o[2]);
    if (k.lt) { const L = this.resolve(k.lt, t) || S; look.copy(L.pos).addScaledVector(UP, k.l[2]); }
    else look.copy(S.pos).addScaledVector(F, k.l[0]).addScaledVector(Rr, k.l[1]).addScaledVector(UP, k.l[2]);
    return { pos, look, fov: k.fov, hud: k.hud || 0 };
  }

  update(t, energy = 0.3) {
    const i = this.shotAt(t), sh = this.shots[i]; const cut = i !== this.idx; this.idx = i;
    const K = sh.keys; let j = 0; while (j < K.length - 1 && K[j + 1].t <= t) j++;
    let e = this.evalKey(K[j], t);
    if (j < K.length - 1) { const k1 = K[j + 1], u = smooth(Math.min(1, Math.max(0, (t - K[j].t) / (k1.t - K[j].t)))); const e1 = this.evalKey(k1, t);
      e = { pos: e.pos.lerp(e1.pos, u), look: e.look.lerp(e1.look, u), fov: e.fov + (e1.fov - e.fov) * u, hud: u < 0.5 ? e.hud : e1.hud }; }
    // handheld + impact shake (pure function of t); almost none on inserts, the opening and the top-down
    const quiet = K[j].mode === 'ins' || sh.id === 59 || sh.id === 0 ? 0.15 : /Face$/.test(K[j].subj || '') ? 0.09 : 1;
    const amp = Math.min(1, energy) * quiet, n = (o, f) => noise1(t * f + o) - 0.5;
    e.pos.x += (n(1, 3.1) * 0.22 + n(5, 7) * 0.03) * amp; e.pos.y += (n(2, 2.7) * 0.18 + n(9, 6.3) * 0.025) * amp;   /* no >8 Hz terms: they alias into giant blur at 24 fps */
    e.look.x += n(3, 2.3) * 0.5 * amp; e.look.y += n(4, 2.9) * 0.35 * amp;
    // guards (pure, no state): keep the camera above the road and out of vehicles, and clear cars that block the subject
    if (this.guard && K[j].mode !== 'ins' && K[j].mode !== 'abs') this.guard(e, K[j], t);
    const cam = this.cam;
    // Keys are vertical angles on a 16:9 sensor with a scope matte.
    cam.zoom = Math.max(cam.aspect / 2.39, 1) * (16/9) / cam.aspect; cam.position.copy(e.pos);
    const dir = new THREE.Vector3().subVectors(e.look, e.pos).normalize();
    if (Math.abs(dir.y) > 0.97) { const S = this.resolve(K[j].subj || 'hero', t); cam.up.copy(S ? S.fwd : new THREE.Vector3(0, 0, -1)).setY(0).normalize(); } else cam.up.copy(UP);
    if (sh.id === 59) cam.up.negate();
    cam.lookAt(e.look);
    cam.rotateZ(n(7, 0.9) * 0.03 * amp + (sh.id===59 ? -.56 : 0)); // measured roll p90 4.6 deg/s
    if (Math.abs(cam.fov - e.fov) > 0.01) { cam.fov = e.fov; cam.updateProjectionMatrix(); }
    this.hud = e.hud;
    // focus on what the camera looks at (faces in close-ups); for look-at-other-subject keys, on that subject
    const S = K[j].lt ? this.resolve(K[j].lt, t) : null;
    this.focus = S ? S.pos.distanceTo(cam.position) : e.look.distanceTo(cam.position);
    return { cut, shot: sh, u: (t - sh.t0) / (sh.t1 - sh.t0) };
  }
}
