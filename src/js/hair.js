// Procedural hair: rigid bangs/crown locks (head-local) + long locks skinned to Verlet-simulated bone chains.
import * as THREE from 'three/webgpu';
import { vec2, vec3, float, positionGeometry, attribute, uv, mix, smoothstep, abs, sin, atan, length, max, min, dot, clamp } from 'three/tsl';
import { toonMaterial, U, rimT } from './toon.js';

const D2R = Math.PI / 180;
export const HAIR = { lit: '#5f57ae', shade: '#433b8e', deep: '#30296c', hi: '#9a93e2', outline: '#241f52' };
const CAP_C = new THREE.Vector3(0, 0.098, -0.014); // cranium centre, head-local
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
// point on a sphere around the cranium: theta = azimuth from +z (front) toward +x, phi = elevation
const sp = (thDeg, phDeg, r) => { const t = thDeg * D2R, p = phDeg * D2R; return v3(CAP_C.x + r * Math.cos(p) * Math.sin(t), CAP_C.y + r * Math.sin(p), CAP_C.z + r * Math.cos(p) * Math.cos(t)); };
// deterministic rng
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ---------------------------------------------------------------- lock geometry
// pts: control points (head-local or root-space), opts: width, thick, seg, ring, out(p)->outward dir, taper
function lockArrays(pts, o, sink) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const N = o.seg || 24, K = o.ring || 8;
  const P = curve.getSpacedPoints(N);
  const base = sink.pos.length / 3; const r = rnd();
  let prevB = null;
  for (let i = 0; i <= N; i++) {
    const s = i / N; const p = P[i];
    const T = (i < N ? P[i + 1].clone().sub(p) : p.clone().sub(P[i - 1])).normalize();
    let Nout = o.out(p, s).normalize();
    let B = new THREE.Vector3().crossVectors(T, Nout);
    if (B.lengthSq() < 1e-8) B = prevB ? prevB.clone() : v3(1, 0, 0);
    B.normalize(); if (prevB && B.dot(prevB) < 0) B.negate(); prevB = B;
    Nout = new THREE.Vector3().crossVectors(B, T).normalize();
    if (Nout.dot(o.out(p, s)) < 0) Nout.negate();
    const tw = o.twist ? o.twist(s) : 0; if (tw) { B.applyAxisAngle(T, tw); Nout.applyAxisAngle(T, tw); }
    const root = smoothstep01(0, o.rootFade ?? 0.12, s);
    const sT = o.tip ? smoothstep01(o.tip, 1, s) * 0.96 + s * 0.04 : s; // full body, tapered tip
    const w = o.width * Math.pow(Math.max(1 - sT, 0), o.taper ?? 0.7) * (0.55 + 0.45 * root) * (o.wmul ? o.wmul(s) : 1) + 0.0004;
    const th = o.thick * Math.pow(Math.max(1 - s, 0), 0.5) + 0.0006;
    for (let k = 0; k < K; k++) {
      const a = (k / K) * Math.PI * 2; const ca = Math.cos(a), sa = Math.sin(a);
      // lens section: pointed at the width ends
      const lens = Math.pow(Math.abs(sa), 0.85) * Math.sign(sa);
      const q = p.clone().addScaledVector(B, ca * w * 0.5).addScaledVector(Nout, lens * th * 0.5 + (o.bulge || 0) * w * (1 - ca * ca));
      const n = B.clone().multiplyScalar(ca * 0.75).addScaledVector(Nout, sa + 0.25).normalize();
      sink.pos.push(q.x, q.y, q.z); sink.nrm.push(n.x, n.y, n.z); sink.uv.push(k / K, s); sink.rnd.push(r);
      if (sink.onVertex) sink.onVertex(q, p, s);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const a = base + i * K + k, b = base + i * K + ((k + 1) % K), c = a + K, d = b + K;
    sink.idx.push(a, c, b, b, c, d);
  }
}
function smoothstep01(a, b, x) { const t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
const newSink = () => ({ pos: [], nrm: [], uv: [], rnd: [], idx: [] });
function sinkGeom(s, hpOffset) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(s.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(s.uv, 2));
  g.setAttribute('lockR', new THREE.Float32BufferAttribute(s.rnd, 1));
  if (s.si) { g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(s.si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(s.sw, 4)); }
  g.setIndex(s.idx); g.computeBoundingSphere(); return g;
}

// ---------------------------------------------------------------- material
// Anime hair shading: key light + a soft back key (so the back of the hair has lit areas too), lock-edge occlusion,
// strand lines along the locks, a jagged angel ring on the crown and a streaky highlight band across the upper back.
const colv = (h) => vec3(...new THREE.Color(h).toArray());
export function hairMaterial({ offset = null, strands = true, under = false, side = THREE.FrontSide } = {}) {
  const LB = new THREE.Vector3(-0.3, 0.55, -0.78).normalize();
  return toonMaterial({
    side, lit: HAIR.lit, shade: HAIR.shade, deep: HAIR.deep, threshold: -0.05, soft: 0.04,
    extra: (c, n) => {
      const hp = offset ? positionGeometry.sub(vec3(...offset)) : positionGeometry; // head-local rest position
      const d = hp.sub(vec3(CAP_C.x, CAP_C.y, CAP_C.z)); const r = length(d);
      const e = d.y.div(r); const az = atan(d.x, d.z);
      const lk = dot(n, U.lightDir), lb = dot(n, vec3(LB.x, LB.y, LB.z));
      const lr0 = strands ? attribute('lockR', 'float') : float(0.5);
      const tk = smoothstep(-0.09, -0.01, lk);
      // back key fades out down the hair; the cel edge is offset per lock so it breaks into separate clumps
      const tb = smoothstep(-0.03, 0.03, lb.sub(0.8).add(hp.y.add(0.3).mul(1.4)).add(lr0.sub(0.5).mul(0.35)));
      const t = max(tk, tb);
      let col = mix(colv(HAIR.shade), colv(HAIR.lit), t);
      col = mix(colv(HAIR.deep), col, smoothstep(-0.8, -0.35, max(lk, lb)));
      col = mix(col, colv('#9a9ee8'), rimT(n, 3).mul(0.16).mul(t.mul(0.6).add(0.4)));
      // jagged angel-ring highlight on the crown
      const e0 = float(0.62).add(sin(az.mul(21.0)).mul(0.035)).add(sin(az.mul(9.0)).mul(0.02));
      // narrower band broken into short strand-aligned streaks (reads as glossy hair, not a painted stripe)
      const brk = smoothstep(-0.3, 0.5, sin(az.mul(47.0)).add(sin(az.mul(19.0)).mul(0.6)));
      const ring = smoothstep(0.05, 0.016, abs(e.sub(e0))).mul(smoothstep(0.135, 0.105, r)).mul(t).mul(brk.mul(0.7).add(0.3));
      col = mix(col, colv(HAIR.hi), ring.mul(0.5));
      if (strands) {
        const u = uv(); const lr = attribute('lockR', 'float');
        // strand lines running along the lock (thin darker grooves at varied spacing)
        const s1 = sin(u.x.mul(6.2832 * 4).add(lr.mul(23.0))), s2 = sin(u.x.mul(6.2832 * 9).add(lr.mul(41.0)).add(u.y.mul(2.0)));
        const groove = smoothstep(0.55, 0.95, s1).mul(0.6).add(smoothstep(0.7, 0.98, s2).mul(0.4));
        col = col.mul(float(1.0).sub(groove.mul(0.12))).mul(float(0.92).add(lr.mul(0.14)));
        // lock separation: darker towards the lens edges of each tube
        if (!under) col = col.mul(float(0.88).add(smoothstep(0.0, 0.55, abs(sin(u.x.mul(6.2832)))).mul(0.12)));
        // highlight streaks across the upper back (long hair only), on the lit/back-lit side
        if (offset) {
          const y0 = float(-0.115).add(sin(az.mul(17.0).add(lr.mul(3.0))).mul(0.018)).add(sin(az.mul(6.0)).mul(0.012));
          const streak = smoothstep(0.2, 0.9, s1.mul(0.5).add(0.5).add(lr.mul(0.3)));
          const band = smoothstep(0.045, 0.012, abs(hp.y.sub(y0))).mul(streak).mul(t).mul(float(1).sub(smoothstep(0.85, 1.0, u.y)));
          col = mix(col, colv(HAIR.hi), band.mul(0.42));
        }
        // slightly bluer, lighter tips
        col = mix(col, col.mul(vec3(1.06, 1.1, 1.25)), smoothstep(0.6, 1.0, u.y).mul(0.6));
      }
      if (under) col = col.mul(0.82); // the under-sheet sits in the shadow of the locks
      return col;
    },
  });
}

// ---------------------------------------------------------------- style definition (head-local metres)
const outHead = (p) => p.clone().sub(CAP_C);
const SWEEP = 0.016;
function bangs(sink) {
  // [theta, rootPhi, endY, sweepX, width, endZ, thick, taper]: a few wide pointed clumps of uneven length, a thin parted strand
  // between the eyes, two thin strands crossing over the others, and a wide under-layer that closes the forehead gaps.
  // Eyes sit at y 0.049..0.079 for |x| 0.02..0.05, so clumps over the eyes stop above 0.083.
  const L = [
    [-84, 56, 0.004, 0.008, 0.042, -0.004], [-66, 61, 0.036, 0.012, 0.04, -0.006], [-47, 66, 0.072, 0.012, 0.038, -0.006],
    [-27, 71, 0.088, 0.006, 0.042, -0.005], [-9, 75, 0.104, 0.004, 0.03, -0.004], [11, 75, 0.084, -0.008, 0.04, -0.005],
    [30, 71, 0.1, -0.01, 0.036, -0.006], [48, 66, 0.078, -0.014, 0.04, -0.006], [66, 61, 0.03, -0.012, 0.04, -0.005],
    [84, 56, 0.0, -0.008, 0.042, -0.004],
    // under-layer (thin, wide, shorter) so no forehead shows between the clumps
    [-58, 64, 0.07, 0.006, 0.06, -0.004, 0.004, 0.7], [-36, 70, 0.09, 0.004, 0.064, -0.004, 0.004, 0.7], [-1, 76, 0.092, 0.0, 0.06, -0.004, 0.004, 0.7],
    [24, 72, 0.088, -0.004, 0.06, -0.004, 0.004, 0.7], [52, 65, 0.072, -0.006, 0.06, -0.004, 0.004, 0.7],
  ];
  for (const [th, ph, endY, sx0, w, ez, thick = 0.006, taper = 1.15] of L) {
    const sx = sx0 + SWEEP * Math.max(0, Math.cos(th * D2R)) ** 2; // side-swept toward the character's left like the reference
    const p0 = sp(th, ph + 8, 0.082), p1 = sp(th, ph - 10, 0.096), p2 = sp(th, (ph + 10) * 0.45, 0.1), p3 = sp(th, 10, 0.1);
    const front = Math.cos(th * D2R);
    const p4 = p3.clone().add(v3(sx * 0.4, (endY - p3.y) * 0.5, 0.002 * front));
    const p5 = v3(p3.x + sx, endY, p3.z + ez * front);
    if (endY > p3.y - 0.01) { p4.y = p3.y - 0.006; p5.y = Math.min(endY, p3.y - 0.014); }
    lockArrays([p0, p1, p2, p3, p4, p5], { width: w * (thick > 0.005 ? 1.22 : 1), thick, seg: 22, ring: 8, taper, out: outHead, bulge: 0.05 }, sink);
  }
  // thin strands: [theta, endY, sweepX] - the parted strand between the eyes and two that cross over neighbouring clumps
  for (const [th, endY, sx] of [[2, 0.05, -0.006], [-20, 0.088, 0.03], [21, 0.09, -0.026]]) {
    const p0 = sp(th, 82, 0.083), p1 = sp(th, 62, 0.099), p2 = sp(th, 30, 0.1035), p3 = sp(th + sx * 300, 8, 0.1035);
    const p4 = v3(p3.x + sx * 0.3, (p3.y + endY) * 0.5, p3.z - 0.001), p5 = v3(p3.x + sx * 0.45, endY, p3.z - 0.006);
    lockArrays([p0, p1, p2, p3, p4, p5], { width: 0.014, thick: 0.004, seg: 22, ring: 8, taper: 1.0, out: outHead, bulge: 0.03 }, sink);
  }
  // crown / back-of-head locks over the cap (texture + silhouette)
  for (let th = 95; th <= 265; th += 17) {
    const j = (rnd() - 0.5) * 6;
    lockArrays([sp(th + j, 86, 0.08), sp(th + j, 70, 0.095), sp(th + j, 40, 0.0985), sp(th + j, 10, 0.1), sp(th + j, -8, 0.099)],
      { width: 0.05, thick: 0.007, seg: 18, ring: 8, taper: 0.9, out: outHead, bulge: 0.03 }, sink);
  }
  for (const s of [-1, 1]) for (const th of [84, 100]) { // sides above the ears
    lockArrays([sp(s * th, 82, 0.08), sp(s * th, 60, 0.096), sp(s * th, 30, 0.1), sp(s * th, 8, 0.1), sp(s * (th + 4), -6, 0.098)],
      { width: 0.045, thick: 0.007, seg: 16, ring: 8, taper: 0.9, out: outHead, bulge: 0.03 }, sink);
  }
  // ahoge: two springy strands from the crown
  const A = [[v3(-0.012, 0.185, -0.02), v3(-0.016, 0.212, -0.012), v3(-0.02, 0.236, 0.006), v3(-0.026, 0.243, 0.03), v3(-0.036, 0.232, 0.046)],
    [v3(-0.004, 0.186, -0.026), v3(-0.002, 0.208, -0.03), v3(0.004, 0.226, -0.022), v3(0.012, 0.23, -0.006)]];
  for (const pts of A) lockArrays(pts, { width: 0.014, thick: 0.004, seg: 16, ring: 8, taper: 0.9, rootFade: 0.05, out: (p) => v3(0, 0, 1).add(outHead(p).multiplyScalar(2)) }, sink);
}

// long hair chains: each is a curve of control points; particles are spaced along it starting at the head's widest point.
// The back curtain hangs fairly straight to the elbows, then fans outward and slightly backward towards the tips.
const ASYM = 0.06; // extra +x sweep of the lower back hair (m)
function chainDefs() {
  const C = [];
  const backY = [0.02, -0.08, -0.2, -0.33, -0.46, -0.58, -0.7];
  const Wx = [0.112, 0.152, 0.188, 0.212, 0.238, 0.276, 0.314]; // half-width at theta = 90
  const Zc = [-0.112, -0.114, -0.13, -0.144, -0.152, -0.16, -0.164];
  const wrap = [0.022, 0.022, 0.02, -0.008, -0.012, -0.014, -0.016]; // forward wrap (+) / backward flare (-) at the sides
  const ths = [91, 104, 124, 145, 166, 180, 194, 215, 236, 256, 269];
  const jit = [-0.04, 0.03, -0.02, 0.04, 0.0, -0.03, 0.01, 0.035, -0.015, 0.02, -0.03];
  ths.forEach((th, i) => {
    const sd = Math.sin((th - 180) * D2R) ** 2;
    const len = 0.7 + 0.07 * sd + jit[i];
    C.push({ th, kind: 'back', len, locks: [-10, -3.5, 3.5, 10] });
  });
  for (const s of [-1, 1]) C.push({ th: 80 * s, kind: 'front', len: 0.27, locks: [-5, 4] }); // thin face-framing strands; the chest stays clear like the reference
  return { C, backY, Wx, Zc, wrap };
}
// dth: azimuth offset of the lock, lenMul: length factor, splay: extra outward spread at the tip (m)
function chainPath(def, dth, lenMul, defs, splay = 0, wave = null) {
  const th = def.th + dth; const s = Math.sin(th * D2R), c = Math.cos(th * D2R);
  if (def.kind === 'back') {
    const head = [sp(th, 52, 0.084), sp(th, 32, 0.0985), sp(th, 6, 0.1015)];
    const pts = [...head];
    const endY = -def.len * lenMul;
    const fan = (y) => smoothstep01(-0.36, -0.8, y);
    for (let i = 0; i < defs.backY.length; i++) {
      const y = defs.backY[i]; if (y < endY + 0.03) break;
      // asymmetric silhouette: the lower lengths sweep out to the character's left (+x) like the reference
      const x = s * defs.Wx[i] + Math.sign(s) * splay * fan(y) + ASYM * fan(y) * (s > 0 ? 1 : 0.35);
      const zc = defs.Zc[i] + defs.wrap[i] * Math.min((x / 0.13) ** 2, 4.5);
      const z = i === 0 ? Math.min(CAP_C.z + c * 0.1, zc) : zc;
      // soft S-wave on the lower lengths (per-lock phase) so locks clump and flow instead of hanging as parallel ribbons
      const wk = wave ? smoothstep01(-0.12, -0.5, y) : 0;
      const ph = wave ? y * 8.5 + wave : 0;
      pts.push(v3(x + Math.sign(s) * 0.013 * wk * Math.sin(ph) * (0.4 + 0.6 * Math.abs(s)), y, z + 0.009 * wk * Math.cos(ph)));
    }
    const last = pts[pts.length - 1];
    const ex = last.x + Math.sign(s) * (0.012 * Math.abs(s) + splay * 0.6) * fan(endY) + ASYM * 0.3 * (s > 0 ? 1 : 0.35);
    pts.push(v3(ex, endY, last.z - 0.006 * Math.abs(s)));
    return pts;
  }
  const side = Math.sign(s);
  const L = def.len * lenMul;
  // front side locks: over the collarbone and down in front of the shoulder, clear of the chest
  const dx = side * dth * 0.0012;
  return [sp(th, 40, 0.084), sp(th, 22, 0.099), sp(th, 2, 0.1015), v3(side * 0.092 + dx, -0.04, 0.052), v3(side * 0.097 + dx, -0.12, 0.096),
    v3(side * (0.106 + splay * 0.4) + dx, -0.22, 0.136), v3(side * (0.114 + splay) + dx, -L, 0.128)];
}

export function buildHair(headRest, bones, boneList) {
  seed = 7;
  const HR = headRest;
  // ---- rigid hair (head-local)
  const rigid = newSink(); bangs(rigid);
  const capMat = hairMaterial({ strands: false });
  const rigidMat = hairMaterial({});
  const meshes = [{ name: 'hair.rigid', geometry: sinkGeom(rigid), material: rigidMat, outline: 0.0008, skinned: false }];

  // ---- chains
  const defs = chainDefs(); const chains = []; const NP = 7;
  const long = newSink(); long.si = []; long.sw = [];
  const headIdx = boneList.indexOf(bones.head);
  defs.C.forEach((def, ci) => {
    const centre = chainPath(def, 0, 1, defs);
    const curve = new THREE.CatmullRomCurve3(centre.map((p) => p.clone().add(HR)), false, 'centripetal');
    // particle 0 at control point 2 (widest point of the head)
    const pts = curve.getSpacedPoints(200);
    let i0 = 0, best = 1e9; const target = centre[2].clone().add(HR);
    pts.forEach((p, i) => { const d = p.distanceTo(target); if (d < best) { best = d; i0 = i; } });
    const arc = [0]; for (let i = 1; i < pts.length; i++) arc.push(arc[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const a0 = arc[i0], a1 = arc[arc.length - 1];
    const rest = [];
    for (let j = 0; j < NP; j++) {
      const a = a0 + (a1 - a0) * (j / (NP - 1)) * 0.98; let k = 0; while (k < arc.length - 1 && arc[k + 1] < a) k++;
      const f = (a - arc[k]) / Math.max(arc[k + 1] - arc[k], 1e-9); rest.push(pts[k].clone().lerp(pts[k + 1], f));
    }
    const cb = [];
    for (let j = 0; j < NP; j++) {
      const b = new THREE.Bone(); b.name = `hair${ci}_${j}`; b.position.copy(rest[j]); b.userData.rest = rest[j].clone(); bones.root.parent.add(b);
      bones[b.name] = b; boneList.push(b); cb.push(b);
    }
    chains.push({ def, rest, bones: cb, idx: cb.map((b) => boneList.indexOf(b)) });
    // locks of this chain: main locks + one random filler; outer chains also get thin splayed wisps at the edges
    const side = Math.abs(Math.sin(def.th * D2R)), outer = def.kind === 'back' && side > 0.9;
    const locks = def.locks.map((dth) => ({ dth, w: 1 }));
    if (def.kind === 'back') locks.push({ dth: (rnd() - 0.5) * 10, w: 1 });
    if (outer) locks.push({ dth: -6 * Math.sign(Math.sin(def.th * D2R)), w: 0.6, wisp: 1 }, { dth: 4 * Math.sign(Math.sin(def.th * D2R)), w: 0.5, wisp: 2 });
    if (def.kind === 'front') locks.push({ dth: 10 * Math.sign(Math.sin(def.th * D2R)), w: 0.4, wisp: 1 });
    for (const L of locks) {
      const { dth } = L;
      const lm = L.wisp ? 0.97 + 0.05 * rnd() : dth === 0 ? 1 : 0.82 + rnd() * 0.2;
      const splay = def.kind === 'front' ? (L.wisp ? 0.025 : 0.008 * (rnd() - 0.3)) : side * side * (L.wisp ? 0.012 + 0.008 * L.wisp : 0.008 + 0.02 * rnd());
      const path = chainPath(def, dth, lm, defs, splay, def.kind === 'back' ? rnd() * 6.283 : null).map((p) => p.clone().add(HR));
      long.onVertex = (q, c) => {
        // weight by height along the chain (rest particles descend monotonically below particle 0)
        let si = [headIdx, 0, 0, 0], sw = [1, 0, 0, 0];
        const y = c.y;
        if (y < rest[0].y) {
          let j = 0; while (j < NP - 2 && y < rest[j + 1].y) j++;
          const f = Math.min(Math.max((rest[j].y - y) / (rest[j].y - rest[j + 1].y), 0), 1);
          const ia = chains[ci].idx[j], ib = chains[ci].idx[j + 1];
          si = [ia, ib, 0, 0]; sw = [1 - f, f, 0, 0];
        }
        long.si.push(...si); long.sw.push(...sw);
      };
      const outF = (p) => { const a = p.clone().sub(HR); const ax = v3(0, Math.min(a.y, CAP_C.y), def.kind === 'front' ? -0.01 : 0.0); const o = a.sub(ax); o.y *= 0.3; if (def.kind === 'front') o.x *= 0.6; return o.lengthSq() > 1e-8 ? o : v3(0, 0, -1); };
      lockArrays(path, { width: (def.kind === 'back' ? 0.062 : 0.04) * L.w, thick: 0.009 * (0.5 + 0.5 * L.w), seg: 34, ring: 10, tip: def.kind === 'back' && !L.wisp ? 0.55 + 0.15 * rnd() : 0, taper: L.wisp ? 0.75 : 0.5 + 0.3 * rnd(), rootFade: 0.06, out: outF, bulge: 0.04, wmul: (s) => 0.85 + 0.3 * Math.sin(Math.min(s * 2.2, 1) * Math.PI * 0.5) }, long);
    }
  });
  const longGeom = sinkGeom(long);
  meshes.push({ name: 'hair.long', geometry: longGeom, material: hairMaterial({ offset: HR.toArray() }), outline: 0.0012, skinned: true });

  // ---- continuous under-sheet between neighbouring back chains (closes gaps between locks); clumped pointed tips
  {
    const back = chains.filter((c) => c.def.kind === 'back');
    const curves = back.map((c) => new THREE.CatmullRomCurve3(chainPath(c.def, 0, 1, defs).map((p) => p.clone().add(HR)), false, 'centripetal'));
    const SUB = 6, NU = (back.length - 1) * SUB + 1, NV = 44; const inset = 0.007;
    const pos = [], uvs = [], rr = [], si = [], sw = [], idx = [];
    const chainW = (c, y) => { // [[boneIndex, w], [boneIndex, w]] along a chain by height
      if (y >= c.rest[0].y) return [[headIdx, 1], [headIdx, 0]];
      let j = 0; while (j < NP - 2 && y < c.rest[j + 1].y) j++;
      const f = Math.min(Math.max((c.rest[j].y - y) / (c.rest[j].y - c.rest[j + 1].y), 0), 1);
      return [[c.idx[j], 1 - f], [c.idx[j + 1], f]];
    };
    for (let iu = 0; iu < NU; iu++) {
      const ci = Math.min(Math.floor(iu / SUB), back.length - 2), f = iu / SUB - ci;
      // jagged bottom edge: pointed clumps of uneven length
      const tri = Math.abs(((iu + 1.5) % 4) / 2 - 1), vmax = 0.93 - 0.11 * tri * (0.6 + 0.4 * Math.sin(iu * 2.3) ** 2);
      for (let iv = 0; iv < NV; iv++) {
        const v = iv / (NV - 1); const t = 0.03 + v * (vmax - 0.03);
        const a = curves[ci].getPointAt(t), b = curves[ci + 1].getPointAt(t); const p = a.lerp(b, f);
        // push slightly inward (toward the body axis) so it sits under the locks
        const o = p.clone().sub(HR); const ax = v3(0, Math.min(o.y, CAP_C.y), 0); const out = o.sub(ax); out.y = 0; if (out.lengthSq() > 1e-8) p.addScaledVector(out.normalize(), -inset);
        pos.push(p.x, p.y, p.z); uvs.push(f, v); rr.push(((iu * 7919) % 97) / 97);
        const wa = chainW(back[ci], p.y), wb = chainW(back[ci + 1], p.y);
        si.push(wa[0][0], wa[1][0], wb[0][0], wb[1][0]); sw.push(wa[0][1] * (1 - f), wa[1][1] * (1 - f), wb[0][1] * f, wb[1][1] * f);
      }
    }
    for (let iu = 0; iu < NU - 1; iu++) for (let iv = 0; iv < NV - 1; iv++) {
      const a = iu * NV + iv, b = a + 1, c = a + NV, d = c + 1; idx.push(a, b, c, b, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('lockR', new THREE.Float32BufferAttribute(rr, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(idx); g.computeVertexNormals();
    // orient normals outward (away from the body axis)
    const n = g.attributes.normal; let flip = 0;
    for (let i = 0; i < n.count; i++) { const ox = pos[i * 3] - HR.x, oz = pos[i * 3 + 2] - HR.z; flip += Math.sign(n.getX(i) * ox + n.getZ(i) * oz); }
    if (flip < 0) { for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } g.setIndex(idx); }
    g.computeBoundingSphere();
    meshes.push({ name: 'hair.sheet', geometry: g, material: hairMaterial({ offset: HR.toArray(), under: true, side: THREE.DoubleSide }), outline: 0.0012, skinned: true });
  }

  // ---- halo: dark ring with a glowing blue inner line, floating behind the head
  const halo = new THREE.Group(); halo.name = 'halo';
  const ringM = new THREE.MeshBasicNodeMaterial({ color: 0x2a2838, side: THREE.DoubleSide });
  const glowM = new THREE.MeshBasicNodeMaterial({ color: 0x66d4ff });
  const R = 0.142;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.015, 160, 1, true), ringM);
  const rimT = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0016, 6, 160), ringM); rimT.rotation.x = Math.PI / 2; rimT.position.y = 0.0075;
  const rimB = rimT.clone(); rimB.position.y = -0.0075;
  const glow = new THREE.Mesh(new THREE.TorusGeometry(R + 0.0008, 0.0019, 8, 160), glowM); glow.rotation.x = Math.PI / 2; glow.position.y = -0.0015;
  halo.add(band, rimT, rimB, glow);
  halo.position.set(0.0, 0.29, -0.035); halo.rotation.set(0.14, 0.0, -0.04);
  for (const o of [band, rimT, rimB]) o.castShadow = true;
  bones.head.add(halo);

  return { meshes, capMat, chains, halo, sim: new HairSim(chains, bones) };
}

// ---------------------------------------------------------------- simulation
const _m = new THREE.Matrix4(), _mi = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3();
export class HairSim {
  constructor(chains, bones) {
    this.chains = chains; this.bones = bones; this.acc = 0; this.t = 0; this.wind = 0;
    for (const c of chains) {
      c.x = c.rest.map((p) => p.clone()); c.px = c.rest.map((p) => p.clone()); c.len = [];
      for (let j = 0; j < c.rest.length - 1; j++) c.len.push(c.rest[j].distanceTo(c.rest[j + 1]));
      c.restDir = []; for (let j = 0; j < c.rest.length; j++) { const a = c.rest[Math.min(j, c.rest.length - 2)], b = c.rest[Math.min(j, c.rest.length - 2) + 1]; c.restDir.push(b.clone().sub(a).normalize()); }
    }
    // collision spheres: bone, local offset (rest-space delta from bone), radius
    this.cols = [
      ['head', [0, 0.098, -0.014], 0.1], ['head', [0, 0.04, -0.03], 0.075], ['neck', [0, -0.02, -0.012], 0.05],
      ['chest', [0, 0.07, -0.01], 0.092], ['chest', [0, -0.02, -0.012], 0.092], ['spine', [0, -0.03, -0.004], 0.088],
      ['chest', [0.047, 0.048, 0.05], 0.05], ['chest', [-0.047, 0.048, 0.05], 0.05],
      ['upperarm.L', [0, -0.01, 0], 0.052], ['upperarm.R', [0, -0.01, 0], 0.052],
      ['forearm.L', [0, 0, 0], 0.04], ['forearm.L', [0.015, -0.1, 0.013], 0.035], ['hand.L', [0, -0.03, 0], 0.045],
      ['forearm.R', [0, 0, 0], 0.04], ['hand.R', [0, -0.03, 0], 0.045],
      ['hips', [0.058, -0.08, -0.045], 0.09], ['hips', [-0.058, -0.08, -0.045], 0.09], ['spine', [0, 0.08, -0.03], 0.09], ['hips', [0, 0.02, -0.01], 0.1],
    ].map(([b, o, r]) => ({ bone: bones[b], off: new THREE.Vector3(...o), r, w: new THREE.Vector3() }));
  }
  // world matrix of `bone` relative to its rest (bones have identity rest rotation): M = bone.matrixWorld * T(-rest)
  restToWorld(bone, out) { return out.copy(bone.matrixWorld).multiply(_mi.makeTranslation(-bone.userData.rest.x, -bone.userData.rest.y, -bone.userData.rest.z)); }
  reset(rootObj) {
    this._targets(rootObj);
    for (const c of this.chains) for (let j = 0; j < c.x.length; j++) { c.x[j].copy(c.tgt[j]); c.px[j].copy(c.tgt[j]); }
    this.apply(rootObj);
  }
  _targets(rootObj) {
    const H = this.restToWorld(this.bones.head, new THREE.Matrix4()), Ch = this.restToWorld(this.bones.chest, new THREE.Matrix4());
    // rest positions are in character-root space; restToWorld already includes the root transform via matrixWorld
    for (const c of this.chains) {
      c.tgt = c.tgt || c.rest.map(() => new THREE.Vector3());
      for (let j = 0; j < c.rest.length; j++) {
        const wHead = c.def.kind === 'front' ? 1 - 0.55 * (j / (c.rest.length - 1)) : 1 - 0.75 * Math.min(1, j / 3);
        const a = _v.copy(c.rest[j]).applyMatrix4(H), b = _v2.copy(c.rest[j]).applyMatrix4(Ch);
        c.tgt[j].copy(b).lerp(a, wHead);
      }
    }
    for (const s of this.cols) s.w.copy(s.off).add(s.bone.userData.rest).applyMatrix4(this.restToWorld(s.bone, _m));
    this.headQ = this.bones.head.getWorldQuaternion(this.headQ || new THREE.Quaternion());
  }
  step(dt, rootObj) {
    this._targets(rootObj);
    const h = 1 / 120; this.acc = Math.min(this.acc + dt, 0.1);
    const g = -9.8 * h * h;
    while (this.acc >= h) {
      this.acc -= h; this.t += h;
      const wind = Math.sin(this.t * 1.3) * 0.15 + Math.sin(this.t * 3.1) * 0.05;
      for (const c of this.chains) {
        const n = c.x.length;
        for (let j = 1; j < n; j++) {
          const x = c.x[j], px = c.px[j];
          const vx = (x.x - px.x) * 0.965, vy = (x.y - px.y) * 0.965, vz = (x.z - px.z) * 0.965;
          px.copy(x); x.x += vx + wind * 0.02 * h * h * j; x.y += vy + g; x.z += vz;
          const k = c.def.kind === 'front' ? 0.08 - 0.05 * (j / n) : (j === 1 ? 0.5 : 0.1 - 0.07 * (j / n));
          x.lerp(c.tgt[j], k);
        }
        c.x[0].copy(c.tgt[0]); c.px[0].copy(c.tgt[0]);
        for (let it = 0; it < 4; it++) {
          for (let j = 0; j < n - 1; j++) {
            const a = c.x[j], b = c.x[j + 1]; _v.subVectors(b, a); const d = _v.length() || 1e-6; const diff = (d - c.len[j]) / d;
            if (j === 0) b.addScaledVector(_v, -diff); else { a.addScaledVector(_v, diff * 0.5); b.addScaledVector(_v, -diff * 0.5); }
          }
          for (let j = 1; j < n; j++) for (const s of this.cols) {
            const x = c.x[j]; _v.subVectors(x, s.w); const d = _v.length(); const R = s.r + 0.018;
            if (d < R && d > 1e-6) x.addScaledVector(_v, (R - d) / d);
          }
        }
      }
    }
    this.apply(rootObj);
  }
  apply(rootObj) {
    rootObj.updateMatrixWorld();
    _mi.copy(rootObj.matrixWorld).invert(); const rq = rootObj.getWorldQuaternion(_q2).invert();
    for (const c of this.chains) {
      const n = c.x.length;
      for (let j = 0; j < n; j++) {
        const b = c.bones[j];
        const a = c.x[Math.min(j, n - 2)], bb = c.x[Math.min(j, n - 2) + 1];
        const cur = _v.subVectors(bb, a).normalize();
        const rd = _v2.copy(c.restDir[j]).applyQuaternion(this.headQ);
        _q.setFromUnitVectors(rd, cur).multiply(this.headQ);
        b.quaternion.copy(rq).multiply(_q);
        b.position.copy(c.x[j]).applyMatrix4(_mi);
      }
    }
  }
}
