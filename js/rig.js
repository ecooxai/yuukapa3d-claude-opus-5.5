// Procedural animation: walk cycle with heel-toe foot roll, two-bone IK, raised right hand, pillow pendulum, blink, breathing.
import * as THREE from 'three/webgpu';
import { U } from './toon.js';

const D = Math.PI / 180;
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _m = new THREE.Matrix4();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const sstep = (a, b, x) => { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// quaternion of an orthonormal frame built from a primary axis x and a secondary hint y
function frameQ(x, y, out) {
  const a = _v.copy(x).normalize(); const b = _v2.copy(y).addScaledVector(a, -a.dot(y)).normalize(); const c = _v3.crossVectors(a, b);
  _m.makeBasis(a, b, c); return out.setFromRotationMatrix(_m);
}
function setWorldQ(bone, Qw) {
  bone.parent.getWorldQuaternion(_q3); bone.quaternion.copy(_q3.invert().multiply(Qw));
}
// rotate a bone (identity rest) so that rest axis r goes to world dir d, rest hint f goes toward world hint p
function aim(bone, r, f, d, p) {
  const Qr = frameQ(r, f, new THREE.Quaternion()); const Qt = frameQ(d, p, new THREE.Quaternion());
  setWorldQ(bone, Qt.multiply(Qr.invert()));
  bone.updateMatrixWorld(true);
}
const wpos = (o, out = new THREE.Vector3()) => o.getWorldPosition(out);

export function twoBoneIK(a, b, c, target, pole, restHint, soft = 0) {
  const Pa = wpos(a); const l1 = b.position.length(), l2 = c.position.length();
  const dv = target.clone().sub(Pa); let d = dv.length();
  // soft IK: ease into full extension instead of snapping straight (no knee pop)
  if (soft > 0) { const L = l1 + l2, da = L * (1 - soft); if (d > da) d = da + (L - da) * (1 - Math.exp(-(d - da) / (L - da))); }
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.9995);
  const dir = dv.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d); const h = Math.sqrt(Math.max(l1 * l1 - x * x, 0));
  const pp = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const K = Pa.clone().addScaledVector(dir, x).addScaledVector(pp, h);
  aim(a, b.position.clone().normalize(), restHint, K.clone().sub(Pa), pp);
  const T = Pa.clone().addScaledVector(dir, d);
  aim(b, c.position.clone().normalize(), restHint, T.sub(K), pp);
  return K;
}

export class Rig {
  constructor(ch) {
    this.ch = ch; this.b = ch.bones; this.root = ch.root;
    this.t = 0; this.walkW = 1; this.walking = true; this.phase = 0;
    this.T = 1.14; this.speed = 0.7; this.stance = 0.6; this.posePhase = 0.13;
    this.blinkT = 2.0; this.blinkV = 0;
    this.foot = { H: new THREE.Vector3(0, -0.072, -0.052), B: new THREE.Vector3(0, -0.068, 0.088) };
    this.footBack = 0.05; // shifts the stance track back so the ankle path is centred under the hip joint
    this.legLen = this.b['shin.L'].position.length() + this.b['foot.L'].position.length();
    this.restPos = {}; for (const [n, bn] of Object.entries(this.b)) this.restPos[n] = bn.position.clone();
    const P = ch.meta.meta.PW, Q = ch.meta.meta.PH; this.pillowScale = 0.9;
    this.pillowLen = Math.hypot(P, Q) * this.pillowScale * 0.92;
    this.pil = { x: null, px: null };
    // pillow mesh offset: grip corner at pivot origin
    for (const o of ch.pillowPivot.children) o.position.set(-P * 0.9, -Q * 0.9, 0);
    ch.pillowPivot.scale.setScalar(this.pillowScale);
  }
  reset() { for (const [n, bn] of Object.entries(this.b)) { if (n.startsWith('hair')) continue; bn.position.copy(this.restPos[n]); bn.quaternion.identity(); } }

  // foot ankle target (root space) + pitch for a phase u in [0,1)
  footAt(u, side) {
    const S = this.speed * this.T * this.stance; const st = this.stance; const { H, B } = this.foot;
    const xo = 0.083 * side; const out = { pos: new THREE.Vector3(), pitch: 0 };
    const ankleFrom = (contact, local, pitch) => { const r = local.clone().applyAxisAngle(X, -pitch); return contact.clone().sub(r); };
    if (u < st) {
      const anchor = new THREE.Vector3(xo, 0, S / 2 - (S * u) / st - this.footBack); // heel ground point when flat
      if (u < 0.09) { const a = 14 * D * (1 - sstep(0, 0.09, u)); out.pitch = a; out.pos.copy(ankleFrom(anchor, H, a)); }
      else if (u < 0.36) { out.pos.copy(ankleFrom(anchor, H, 0)); }
      else { const a = -38 * D * Math.pow(sstep(0.36, st, u), 1.3); const ball = anchor.clone().add(B).sub(H); ball.y = 0; out.pitch = a; out.pos.copy(ankleFrom(ball, B, a)); }
      return out;
    }
    const w = (u - st) / (1 - st);
    const a0 = this.footAt(st - 1e-6, side), a1 = this.footAt(0, side);
    const Tsw = (1 - st) * this.T; const v = this.speed;
    const h00 = 2 * w ** 3 - 3 * w * w + 1, h10 = w ** 3 - 2 * w * w + w, h01 = -2 * w ** 3 + 3 * w * w, h11 = w ** 3 - w * w;
    const z = h00 * a0.pos.z + h10 * (-v * Tsw * 0.35) + h01 * a1.pos.z + h11 * (-v * Tsw * 0.12);
    // knee-driven clearance: ankle peaks early in swing, then the foot skims forward and settles onto the heel
    const lift = 0.072 * Math.pow(Math.sin(Math.PI * Math.pow(w, 0.6)), 1.6);
    out.pos.set(xo, lerp(a0.pos.y, a1.pos.y, sstep(0, 0.6, w)) + lift, z);
    out.pitch = lerp(a0.pitch, a1.pitch, sstep(0.0, 0.8, w)) + 8 * D * Math.sin(Math.PI * w) * (1 - w);
    return out;
  }

  update(dt) {
    const b = this.b; this.t += dt;
    this.walkW += ((this.walking ? 1 : 0) - this.walkW) * Math.min(dt * 3, 1);
    if (this.walking) this.phase = (this.phase + dt / this.T) % 1;
    else this.phase += (((this.posePhase - this.phase + 1.5) % 1) - 0.5) * Math.min(dt * 3, 1);
    const uL = ((this.phase % 1) + 1) % 1, uR = (uL + 0.5) % 1;
    const c2 = Math.cos(2 * Math.PI * uL), s2 = Math.sin(2 * Math.PI * uL);
    const breath = Math.sin(this.t * 2 * Math.PI / 4.2);
    this.reset();

    // --- pelvis: height follows what the legs can reach (compass gait bob: low at double support, high at midstance)
    const fL = this.footAt(uL, 1), fR = this.footAt(uR, -1);
    const hx = 0.02 * Math.sin(2 * Math.PI * (uL - 0.06));
    _q.setFromEuler(new THREE.Euler(5 * D + 1.2 * D * Math.cos(4 * Math.PI * uL), -6 * D * c2, 2.6 * D * Math.sin(2 * Math.PI * (uL - 0.05)), 'YXZ'));
    b.hips.quaternion.copy(_q);
    // hip joints (root space, hips at y=0) -> lift needed so each leg is at `ext` of full length; soft-min of both
    const ext = this.legLen * 0.996;
    const lift = (f, S) => {
      const j = _v.copy(b['thigh.' + S].position).applyQuaternion(_q); j.x += hx;
      const dx = f.pos.x - j.x, dz = f.pos.z - j.z; return f.pos.y + Math.sqrt(Math.max(ext * ext - dx * dx - dz * dz, 0)) - j.y;
    };
    const a1 = lift(fL, 'L'), a2 = lift(fR, 'R'), sm = 0.01;
    const hy = Math.min(a1, a2) - sm * Math.log(Math.exp(-Math.abs(a1 - a2) / sm) + 1);
    b.hips.position.set(hx, hy, 0.0);
    // --- spine / chest counter-rotation, sleepy slouch
    b.spine.quaternion.setFromEuler(new THREE.Euler(-1 * D, 3 * D * c2, -1.4 * D * s2, 'YXZ'));
    b.chest.quaternion.setFromEuler(new THREE.Euler(-3 * D + breath * 0.6 * D, 5.5 * D * c2, -1.2 * D * s2 + 2 * D, 'YXZ'));
    b.neck.quaternion.setFromEuler(new THREE.Euler(2 * D, -2 * D * c2, -2 * D, 'YXZ'));
    b.head.quaternion.setFromEuler(new THREE.Euler(4 * D + 1.2 * D * Math.cos(4 * Math.PI * uL + 0.6), -3 * D * c2 + 4 * D, 7 * D + 0.8 * D * s2, 'YXZ'));
    b['shoulder.R'].quaternion.setFromAxisAngle(Z, -9 * D);
    b['shoulder.L'].quaternion.setFromAxisAngle(Z, -3 * D);
    this.root.updateMatrixWorld(true);

    // --- legs
    const rootQ = this.root.getWorldQuaternion(new THREE.Quaternion());
    for (const [side, S, u] of [[1, 'L', uL], [-1, 'R', uR]]) {
      const f = side > 0 ? fL : fR;
      const tgt = this.root.localToWorld(f.pos.clone());
      const pole = Z.clone().applyQuaternion(rootQ).add(_v.set(0.12 * side, 0, 0).applyQuaternion(rootQ));
      twoBoneIK(b['thigh.' + S], b['shin.' + S], b['foot.' + S], tgt, pole, Z, 0.008);
      const Qf = rootQ.clone().multiply(_q.setFromAxisAngle(Y, 4 * D * side)).multiply(_q2.setFromAxisAngle(X, -f.pitch));
      setWorldQ(b['foot.' + S], Qf);
      if (f.pitch < 0) b['toe.' + S].quaternion.setFromAxisAngle(X, f.pitch * 0.8);
    }
    this.root.updateMatrixWorld(true);

    // --- right arm: hand raised into the hair at the side of the head
    const head = b.head;
    const wristR = head.localToWorld(new THREE.Vector3(-0.128, 0.072, 0.012));
    const poleR = new THREE.Vector3(-1, -0.55, -0.35).applyQuaternion(rootQ);
    twoBoneIK(b['upperarm.R'], b['forearm.R'], b['hand.R'], wristR, poleR, new THREE.Vector3(0, 0, -1));
    {
      const hq = head.getWorldQuaternion(new THREE.Quaternion());
      const fx = new THREE.Vector3(0.12, 1, -0.28).applyQuaternion(hq), by = new THREE.Vector3(-1, 0.1, -0.05).applyQuaternion(hq);
      const Qr = frameQ(new THREE.Vector3(-0.643, -0.766, 0), new THREE.Vector3(-0.766, 0.643, 0), new THREE.Quaternion());
      const Qt = frameQ(fx, by, new THREE.Quaternion());
      setWorldQ(b['hand.R'], Qt.multiply(Qr.invert()));
    }
    // --- left arm: hangs, holding the pillow, gentle swing opposite to the left leg
    const sw = -c2 * this.walkW;
    const wristL = this.root.localToWorld(new THREE.Vector3(0.215 + 0.008 * s2, 0.79 + 0.006 * Math.abs(sw), -0.05 + 0.04 * sw));
    const poleL = new THREE.Vector3(0.25, -0.1, -1).applyQuaternion(rootQ);
    twoBoneIK(b['upperarm.L'], b['forearm.L'], b['hand.L'], wristL, poleL, new THREE.Vector3(0, 0, -1));
    {
      const fx = new THREE.Vector3(0.12, -1, 0.1 + 0.15 * sw).applyQuaternion(rootQ), by = new THREE.Vector3(1, 0.05, -0.25).applyQuaternion(rootQ);
      const Qr = frameQ(new THREE.Vector3(0.643, -0.766, 0), new THREE.Vector3(0.766, 0.643, 0), new THREE.Quaternion());
      setWorldQ(b['hand.L'], frameQ(fx, by, new THREE.Quaternion()).multiply(Qr.invert()));
    }
    // --- fingers
    this.curl('L', [62, 70, 74, 78], [55, 60, 62, 64], 0.55);
    this.curl('R', [24, 30, 36, 44], [26, 30, 34, 38], 0.25);
    this.root.updateMatrixWorld(true);

    // --- pillow pendulum (world space)
    this.pillow(dt, rootQ);
    // --- blink
    this.blinkT -= dt;
    if (this.blinkT < 0) { this.blinkV = 1; this.blinkT = 2.2 + Math.random() * 3.0; }
    U.blink.value = this.blinkV > 0.5 ? 1 : 0; this.blinkV = Math.max(0, this.blinkV - dt / 0.14);
    // chin shadow follows the head
    U.headPos.value.copy(head.localToWorld(new THREE.Vector3(0, 0.05, 0.005)));
  }

  curl(S, a1, a2, thumb) {
    const s = S === 'L' ? 1 : -1; const ax = new THREE.Vector3(0, 0, -s);
    ['index', 'middle', 'ring', 'pinky'].forEach((f, i) => {
      this.b[`${f}1.${S}`].quaternion.setFromAxisAngle(ax, a1[i] * D);
      this.b[`${f}2.${S}`].quaternion.setFromAxisAngle(ax, a2[i] * D);
      this.b[`${f}3.${S}`].quaternion.setFromAxisAngle(ax, a2[i] * 0.7 * D);
    });
    const tAx = new THREE.Vector3(0.643 * s, -0.766, 0).cross(new THREE.Vector3(0, 0, 1)).normalize().multiplyScalar(-s);
    for (let i = 1; i <= 3; i++) this.b[`thumb${i}.${S}`].quaternion.setFromAxisAngle(_v.copy(tAx).add(new THREE.Vector3(0, 0, 0.3)).normalize(), thumb * (i === 1 ? 0.4 : 0.6));
  }

  pillow(dt, rootQ) {
    const hand = this.b['hand.L']; const pv = this.ch.pillowPivot; const M = this.ch.meta.meta, PW = M.PW, PH = M.PH, sc = this.pillowScale;
    // grip point in hand-local coords (between fingers and thumb)
    pv.position.set(0.062, -0.012, 0.012).applyMatrix3(new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeBasis(new THREE.Vector3(0.643, -0.766, 0), new THREE.Vector3(0.766, 0.643, 0), Z)));
    hand.updateMatrixWorld(true);
    const G = pv.getWorldPosition(new THREE.Vector3());
    const L = this.pillowLen;
    // hangs slightly back and in: the body of the pillow trails behind the left leg (as in the reference)
    const rest = G.clone().add(_v.set(-0.04, -1, -0.3).applyQuaternion(rootQ).normalize().multiplyScalar(L));
    const P = this.pil;
    if (!P.x || dt === 0 || dt > 0.25) { P.x = rest.clone(); P.px = rest.clone(); }
    if (dt > 0) {
      const h = Math.min(dt, 1 / 30), k = h * 60;
      const vel = P.x.clone().sub(P.px).multiplyScalar(Math.pow(0.93, k));
      P.px.copy(P.x); P.x.add(vel).add(_v.set(0, -9.8 * h * h, 0));
      P.x.lerp(rest, 1 - Math.pow(1 - 0.05, k));
    }
    const dv = new THREE.Vector3();
    const diag = new THREE.Vector3(-PW, -PH, 0).normalize(), Qr = frameQ(diag, Z, new THREE.Quaternion()).invert();
    const nrmH = new THREE.Vector3(-0.3, 0, 1).applyQuaternion(rootQ);
    const orient = () => { dv.copy(P.x).sub(G).setLength(L); P.x.copy(G).add(dv); setWorldQ(pv, frameQ(dv, nrmH, new THREE.Quaternion()).multiply(Qr)); pv.updateMatrixWorld(true); };
    // legs as sphere samples (bone, local offset toward child, radius)
    const pts = this._legPts || (this._legPts = []);
    pts.length = 0;
    for (const S of ['L', 'R']) {
      const th = this.b['thigh.' + S], sh = this.b['shin.' + S], ft = this.b['foot.' + S];
      for (const [bn, ch, rr] of [[th, sh, [0, 0.062, 0.055, 0.05]], [sh, ft, [0.047, 0.045, 0.04, 0.04]], [ft, this.b['toe.' + S], [0.055, 0.055]]]) {
        rr.forEach((r, i) => { if (!r) return; const t = (i + 1) / rr.length; pts.push([bn.localToWorld(ch.position.clone().multiplyScalar(t * (bn === ft ? 1.4 : 1))), r]); });
      }
    }
    // keep the legs on the front side of the pillow: push its centre back, scaled by lever arm
    const loc = new THREE.Vector3(), corr = new THREE.Vector3();
    for (let it = 0; it < 3; it++) {
      orient();
      const n = _v2.set(0, 0, 1).applyQuaternion(pv.getWorldQuaternion(_q2)); corr.set(0, 0, 0); let hit = false;
      for (const [p, r] of pts) {
        pv.worldToLocal(loc.copy(p)); const rl = r / sc;
        const mx = loc.x + PW * 0.9, my = loc.y + PH * 0.9; // pillow mesh coords
        const ax = Math.abs(mx) / PW, ay = Math.abs(my) / PH; if (ax > 1 + rl / PW || ay > 1 + rl / PH) continue;
        const prof = Math.pow(Math.max(0, 1 - Math.pow(Math.min(ax, 1), 2.4)), 0.42) * Math.pow(Math.max(0, 1 - Math.pow(Math.min(ay, 1), 2.4)), 0.42);
        const pen = 0.112 * prof + 0.012 + rl - loc.z; if (pen <= 0 || loc.z < -0.04 / sc) continue; // only legs on the front side
        const arm = p.distanceTo(G); if (arm < 0.2) continue; // can't lever around points next to the grip
        const m = pen * sc * Math.min(L / arm, 1.3); if (m > corr.length()) corr.copy(n).multiplyScalar(-m); hit = true;
      }
      if (!hit) break;
      P.x.add(corr); P.px.addScaledVector(corr, 0.9);
    }
    orient();
  }
}
