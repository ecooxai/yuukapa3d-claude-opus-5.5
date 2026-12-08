// Builds the procedural character meshes (SDF -> surface nets -> skin weights) into src/assets/char.{json,bin}.
// Units: metres, +y up, character faces +z, +x = character's LEFT (viewer's right in a front view).
import fs from 'node:fs';
import { V, clamp, smoothstep, smin, smax, sphere, ellipsoid, roundCone, capsule, segT, roundBox, fbm, mesh } from './lib/sdf.mjs';

const T0 = Date.now();
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const Q = Number(process.env.Q || 1); // quality scale for cell sizes (>1 = coarser)

// ---------------------------------------------------------------- skeleton (rest pose, identity bone orientations)
const bones = [];
const B = {};
function bone(name, parent, pos) { B[name] = { name, parent, pos }; bones.push(B[name]); return pos; }
bone('root', null, [0, 0, 0]);
bone('hips', 'root', [0, 0.80, 0]);
bone('spine', 'hips', [0, 0.93, -0.005]);
bone('chest', 'spine', [0, 1.07, -0.008]);
bone('neck', 'chest', [0, 1.262, -0.014]);
bone('head', 'neck', [0, 1.345, -0.006]);
const ARM = V.norm([0.643, -0.766, 0]);
const UA = 0.245, FA = 0.215;
const HAND = {}; // per side frames
for (const s of [1, -1]) {
  const S = s > 0 ? 'L' : 'R';
  bone('shoulder.' + S, 'chest', [0.03 * s, 1.232, -0.014]);
  const ua = bone('upperarm.' + S, 'shoulder.' + S, [0.132 * s, 1.24, -0.016]);
  const dir = [ARM[0] * s, ARM[1], 0];
  const el = bone('forearm.' + S, 'upperarm.' + S, V.add(ua, V.mul(dir, UA)));
  const wr = bone('hand.' + S, 'forearm.' + S, V.add(el, V.mul(dir, FA)));
  // hand frame: X along fingers, Y back of hand (outward), Z thumb side (forward). Mirrored for R.
  const X = dir, Y = [0.766 * s, 0.643, 0], Z = [0, 0, 1];
  const W = (l) => [wr[0] + X[0] * l[0] + Y[0] * l[1] + Z[0] * l[2], wr[1] + X[1] * l[0] + Y[1] * l[1] + Z[1] * l[2], wr[2] + X[2] * l[0] + Y[2] * l[1] + Z[2] * l[2]];
  HAND[S] = { W, X, Y, Z, wr };
  // fingers: [name, knuckle lz, length, radius]
  const F = [['index', 0.021, 0.07, 0.0074], ['middle', 0.0065, 0.077, 0.0076], ['ring', -0.008, 0.072, 0.0072], ['pinky', -0.0215, 0.058, 0.0064]];
  HAND[S].fingers = [];
  for (const [fn, lz, len, r] of F) {
    const kx = 0.074 - Math.abs(lz - 0.004) * 0.25; // knuckle arc
    const segs = [0.46, 0.3, 0.24];
    let x = kx; const joints = [];
    for (let i = 0; i < 3; i++) { joints.push(W([x, -0.001, lz])); x += len * segs[i]; }
    joints.push(W([x, -0.002, lz]));
    for (let i = 0; i < 3; i++) bone(`${fn}${i + 1}.${S}`, i ? `${fn}${i}.${S}` : 'hand.' + S, joints[i]);
    HAND[S].fingers.push({ fn, joints, r });
  }
  const tj = [W([0.016, -0.006, 0.021]), W([0.04, -0.011, 0.04]), W([0.066, -0.014, 0.052]), W([0.088, -0.015, 0.058])];
  for (let i = 0; i < 3; i++) bone(`thumb${i + 1}.${S}`, i ? `thumb${i}.${S}` : 'hand.' + S, tj[i]);
  HAND[S].thumb = tj;
  const th = bone('thigh.' + S, 'hips', [0.088 * s, 0.79, 0.0]);
  const kn = bone('shin.' + S, 'thigh.' + S, [0.08 * s, 0.44, 0.01]);
  const an = bone('foot.' + S, 'shin.' + S, [0.076 * s, 0.075, -0.012]);
  bone('toe.' + S, 'foot.' + S, [0.076 * s, 0.02, 0.085]);
}
const P = (n) => B[n].pos;

// ---------------------------------------------------------------- primitive helpers
// prim: {f, k, w:{bone:weight}} or {f,k,stops:[[t,bone],..], t:fn}
const prims = [];
function add(list, f, w, k = 0.02, extra = {}) { const p = { f, k, ...extra }; if (typeof w === 'string') p.w = { [w]: 1 }; else if (Array.isArray(w)) p.stops = w; else p.w = w; list.push(p); return p; }
function compose(list) {
  return (x, y, z) => { let d = 1e9; for (const p of list) { const di = p.f(x, y, z); d = smin(d, di, p.k); } return d; };
}
function weightsAt(list, x, y, z, sigma, remap) {
  const ds = list.map((p) => p.f(x, y, z)); const dmin = Math.min(...ds); const acc = {};
  list.forEach((p, i) => {
    const w = Math.exp(-(ds[i] - dmin) / sigma); if (w < 1e-4) return;
    let bw;
    if (p.w) bw = p.w; else { const t = p.t(x, y, z); const st = p.stops; bw = {};
      if (t <= st[0][0]) bw[st[0][1]] = 1; else if (t >= st[st.length - 1][0]) bw[st[st.length - 1][1]] = 1;
      else for (let j = 0; j < st.length - 1; j++) if (t >= st[j][0] && t <= st[j + 1][0]) { const u = smoothstep(st[j][0], st[j + 1][0], t); bw[st[j][1]] = (bw[st[j][1]] || 0) + 1 - u; bw[st[j + 1][1]] = (bw[st[j + 1][1]] || 0) + u; break; } }
    for (const [b, v] of Object.entries(bw)) { const bb = remap ? remap(b) : b; acc[bb] = (acc[bb] || 0) + v * w; }
  });
  return acc;
}
const sideOf = (n) => n.endsWith('.L') ? 'L' : n.endsWith('.R') ? 'R' : '';

// ---------------------------------------------------------------- BODY (skin)
const body = [];
add(body, ellipsoid([0, 0.84, -0.006], [0.122, 0.095, 0.088]), 'hips', 0.03);
add(body, ellipsoid([0, 0.955, 0.0], [0.098, 0.09, 0.074]), { spine: 0.75, hips: 0.25 }, 0.04);
add(body, ellipsoid([0, 1.105, -0.006], [0.112, 0.13, 0.079]), { chest: 0.85, spine: 0.15 }, 0.04);
for (const s of [1, -1]) add(body, sphere([0.047 * s, 1.118, 0.043], 0.043), 'chest', 0.03);
add(body, capsule([-0.115, 1.226, -0.016], [0.115, 1.226, -0.016], 0.044), 'chest', 0.04);
{ const a = [0, 1.19, -0.016], b = [0, 1.385, -0.004]; add(body, roundCone(a, b, 0.036, 0.0285), [[0.25, 'chest'], [0.42, 'neck'], [0.72, 'neck'], [0.85, 'head']], 0.03, { t: segT(a, b) }); }
for (const s of [1, -1]) {
  const S = s > 0 ? 'L' : 'R';
  add(body, sphere([0.06 * s, 0.775, -0.035], 0.068), { hips: 0.6, ['thigh.' + S]: 0.4 }, 0.03);
  // arm
  add(body, sphere(V.add(P('upperarm.' + S), [-0.008 * s, -0.004, 0]), 0.043), { ['upperarm.' + S]: 0.55, ['shoulder.' + S]: 0.3, chest: 0.15 }, 0.03);
  add(body, roundCone(P('upperarm.' + S), P('forearm.' + S), 0.039, 0.03), 'upperarm.' + S, 0.015);
  add(body, sphere(P('forearm.' + S), 0.0295), { ['upperarm.' + S]: 0.5, ['forearm.' + S]: 0.5 }, 0.012);
  { const a = P('forearm.' + S), b = P('hand.' + S); add(body, roundCone(a, b, 0.029, 0.0165), [[0, 'forearm.' + S], [0.92, 'forearm.' + S], [1, 'hand.' + S]], 0.012, { t: segT(a, b) }); }
  // leg
  add(body, roundCone(P('thigh.' + S), P('shin.' + S), 0.074, 0.046), 'thigh.' + S, 0.03);
  add(body, sphere(V.add(P('shin.' + S), [0, 0.004, 0.004]), 0.0445), { ['thigh.' + S]: 0.5, ['shin.' + S]: 0.5 }, 0.02);
  add(body, roundCone(P('shin.' + S), P('foot.' + S), 0.043, 0.0275), 'shin.' + S, 0.02);
  add(body, ellipsoid([0.079 * s, 0.32, -0.014], [0.041, 0.09, 0.043]), 'shin.' + S, 0.04);
  add(body, capsule(V.add(P('foot.' + S), [0, -0.035, -0.018]), V.add(P('toe.' + S), [0, -0.002, -0.01]), 0.026), { ['foot.' + S]: 0.8, ['toe.' + S]: 0.2 }, 0.03);
}
const bodyF = compose(body);

// ---------------------------------------------------------------- HANDS (separate fine meshes)
function handPrims(S) {
  const H = HAND[S], s = S === 'L' ? 1 : -1, L = [];
  const W = H.W;
  // palm: a few capsules across
  add(L, roundCone(W([-0.05, 0.0, 0.0]), W([0.004, 0, 0.0]), 0.0155, 0.0195), [[0, 'forearm.' + S], [0.8, 'hand.' + S]], 0.01, { t: segT(W([-0.05, 0, 0]), W([0.004, 0, 0])) }); // wrist end tucked inside the forearm
  add(L, capsule(W([0.02, -0.001, 0.016]), W([0.066, -0.001, 0.02]), 0.0105), 'hand.' + S, 0.016);
  add(L, capsule(W([0.02, -0.001, -0.004]), W([0.07, -0.001, 0.0]), 0.0108), 'hand.' + S, 0.016);
  add(L, capsule(W([0.018, -0.001, -0.016]), W([0.06, -0.001, -0.02]), 0.0102), 'hand.' + S, 0.016);
  add(L, ellipsoid(W([0.025, -0.006, -0.012]), [0.012, 0.012, 0.012]), 'hand.' + S, 0.016);
  for (const f of H.fingers) {
    const j = f.joints;
    for (let i = 0; i < 3; i++) {
      const r0 = f.r * (1 - i * 0.1), r1 = f.r * (1 - (i + 1) * 0.1);
      add(L, roundCone(j[i], j[i + 1], r0, r1 * (i === 2 ? 0.92 : 1)), `${f.fn}${i + 1}.${S}`, 0.004);
    }
  }
  const t = H.thumb;
  add(L, roundCone(t[0], t[1], 0.012, 0.0095), 'thumb1.' + S, 0.012);
  add(L, roundCone(t[1], t[2], 0.0092, 0.0083), 'thumb2.' + S, 0.005);
  add(L, roundCone(t[2], t[3], 0.0082, 0.0072), 'thumb3.' + S, 0.004);
  return L;
}

// ---------------------------------------------------------------- HEAD (rigid, head-local coordinates)
const head = [];
add(head, sphere([0, 0.098, -0.014], 0.079), 'head', 0.0);
add(head, ellipsoid([0, 0.062, 0.010], [0.0635, 0.07, 0.062]), 'head', 0.035);
for (const s of [1, -1]) add(head, sphere([0.0275 * s, 0.047, 0.032], 0.0315), 'head', 0.022);
add(head, ellipsoid([0, 0.010, 0.035], [0.0145, 0.0135, 0.015]), 'head', 0.04);
for (const s of [1, -1]) add(head, ellipsoid([0.0665 * s, 0.062, -0.012], [0.011, 0.021, 0.014]), 'head', 0.01);
add(head, sphere([0, 0.047, 0.0655], 0.0045), 'head', 0.012);
// neck stub (hidden inside)
const headF0 = compose(head);
const headF = (x, y, z) => smax(headF0(x, y, z), -(y + 0.03), 0.01);

// hair cap (rigid, head-local)
const capSolid = (x, y, z) => smin(sphere([0, 0.1, -0.016], 0.0915)(x, y, z), ellipsoid([0, 0.058, -0.03], [0.083, 0.085, 0.078])(x, y, z), 0.04);
const capF = (x, y, z) => {
  let d = capSolid(x, y, z);
  // remove face region: in front & below hairline
  const hair = 0.118 - 0.25 * Math.max(0, Math.abs(x) - 0.03); // hairline height, lower at temples
  const cut = Math.max(-(z - 0.005), y - hair);
  d = smax(d, -cut, 0.012);
  d += 0.022 * smoothstep(0.05, -0.005, y) * smoothstep(-0.02, 0.03, -z); // curl the lower back/sides in towards the nape so no flat rim shows below the locks
  d = smax(d, -(y - 0.0), 0.02); // nothing below head-local 0
  return d;
};

// headband + bow (head-local)
const HB = { o: [0, 0.084, -0.018], R: 0.1135, tilt: 0.42 };
const hbU = [0, Math.cos(HB.tilt), Math.sin(HB.tilt)], hbN = [0, -Math.sin(HB.tilt), Math.cos(HB.tilt)];
function headbandF(x, y, z) {
  const p = [x - HB.o[0], y - HB.o[1], z - HB.o[2]];
  const px = p[0], pu = V.dot(p, hbU), pn = V.dot(p, hbN);
  let th = Math.atan2(px, pu); const lim = 1.85; const thc = clamp(th, -lim, lim);
  const R = HB.R * (1 + 0.04 * Math.cos(thc * 2));
  const qr = Math.hypot(px, pu) - R, qn = pn;
  const endD = (Math.abs(th) - lim) * Math.hypot(px, pu);
  const tp = 1 - 0.4 * smoothstep(lim - 0.55, lim, Math.abs(thc)); // band narrows as it tucks behind the ears
  const d0 = smax(roundRect(qr / (0.75 + 0.25 * tp), qn / tp) * tp, endD, 0.012); // rounded, tapered ends instead of a flat cut
  const fl = 0.0022 * fbm(x * 240, y * 240, z * 240, 2);
  return d0 + fl;
}
function roundRect(a, b) { const hx = 0.0085, hy = 0.0175, r = 0.0075; const qx = Math.abs(a) - hx + r, qy = Math.abs(b) - hy + r; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; }
// bow on top of the head, just to the character's left of the ahoge (as in the reference)
const bowK = (() => { const th = 0.18, R = HB.R + 0.008; return V.add(HB.o, V.add([Math.sin(th) * R, 0, 0], V.mul(hbU, Math.cos(th) * R))); })();
function loopF(c, dirA, axis, a, b, wHalf, thick) { // ribbon loop: elliptic torus around axis, major radii a (along dirA), b
  const A = V.norm(dirA), Ax = V.norm(axis), Bv = V.cross(Ax, A);
  return (x, y, z) => { const p = [x - c[0], y - c[1], z - c[2]];
    const u = V.dot(p, A), v = V.dot(p, Bv), w = V.dot(p, Ax);
    const ang = Math.atan2(v / b, u / a); const ex = Math.cos(ang) * a, ey = Math.sin(ang) * b;
    const rr = Math.hypot(u - ex, v - ey) * Math.sign(Math.hypot(u / a, v / b) - 1);
    const pinch = 1 - 0.55 * Math.pow(Math.max(0, -Math.cos(ang)), 3); // narrower near the knot
    const qx = Math.abs(rr) - thick, qy = Math.abs(w) - wHalf * pinch; return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - 0.002; };
}
const bowAxis = V.norm(V.add(hbN, [0.0, 0.0, 0.0]));
const bowUp = hbU;
const bowSide = V.norm(V.cross(bowUp, bowAxis));
function bowF(x, y, z) {
  const dl = V.norm(V.add(V.mul(bowUp, 0.85), V.mul(bowSide, -0.55)));
  const dr = V.norm(V.add(V.mul(bowUp, 0.75), V.mul(bowSide, 0.66)));
  const l1 = loopF(V.add(bowK, V.mul(dl, 0.031)), dl, bowAxis, 0.034, 0.0125, 0.012, 0.0052);
  const l2 = loopF(V.add(bowK, V.mul(dr, 0.03)), dr, V.norm(V.add(bowAxis, V.mul(bowSide, 0.15))), 0.033, 0.012, 0.012, 0.0052);
  const knot = ellipsoid(V.add(bowK, V.mul(bowUp, 0.004)), [0.011, 0.011, 0.012]);
  // short tails hanging down from the knot
  const tl = V.norm(V.add(V.mul(bowUp, -0.8), V.mul(bowSide, -0.6))), tr = V.norm(V.add(V.mul(bowUp, -0.75), V.mul(bowSide, 0.66)));
  const tail = (dir) => { const q = V.sub([x, y, z], bowK); const t = clamp(V.dot(q, dir), 0, 0.03); const c = V.add(bowK, V.mul(dir, t)); const r = V.sub([x, y, z], c);
    const w = Math.abs(V.dot(r, bowAxis)), side = V.cross(dir, bowAxis), sv = Math.abs(V.dot(r, side)), lv = V.dot(r, dir);
    return Math.max(w - 0.004, sv - (0.007 + t * 0.15), Math.max(-lv, lv) - 0.002); };
  // ribbon face filling each loop (slightly behind the rim so the loop edge still reads)
  const fill = (c, dir, ax, a, b) => { const A = V.norm(dir), Ax = V.norm(ax), Bv = V.cross(Ax, A); const q = V.sub([x, y, z], c);
    const u = V.dot(q, A), v = V.dot(q, Bv), w = V.dot(q, Ax) + 0.003; const e = (Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
    return Math.max(e, Math.abs(w) - 0.0022); };
  const f1 = fill(V.add(bowK, V.mul(dl, 0.031)), dl, bowAxis, 0.034, 0.0125);
  const f2 = fill(V.add(bowK, V.mul(dr, 0.03)), dr, V.norm(V.add(bowAxis, V.mul(bowSide, 0.15))), 0.033, 0.012);
  let d = smin(l1(x, y, z), l2(x, y, z), 0.006); d = Math.min(d, f1, f2); d = smin(d, knot(x, y, z), 0.008); d = smin(d, Math.min(tail(tl), tail(tr)), 0.006);
  return d + 0.001 * fbm(x * 300, y * 300, z * 300, 2);
}

// ---------------------------------------------------------------- SHIRT
const shirtOuter = (() => {
  const L = [];
  L.push({ f: ellipsoid([0, 1.1, -0.006], [0.138, 0.15, 0.104]), k: 0.05 });
  for (const s of [1, -1]) L.push({ f: sphere([0.047 * s, 1.118, 0.047], 0.06), k: 0.04 });
  L.push({ f: capsule([-0.112, 1.228, -0.016], [0.112, 1.228, -0.016], 0.062), k: 0.05 });
  const ellCyl = (x, y, z) => { const fl = smoothstep(0.95, 0.83, y); const e = (Math.hypot(x / (0.142 + 0.02 * fl), (z + 0.004) / (0.108 + 0.014 * fl)) - 1) * 0.105; return Math.max(e, Math.abs(y - 0.975) - 0.155); };
  L.push({ f: ellCyl, k: 0.06 });
  for (const s of [1, -1]) { const S = s > 0 ? 'L' : 'R'; const ua = P('upperarm.' + S); const dir = [ARM[0] * s, ARM[1], 0];
    L.push({ f: roundCone(V.add(ua, [-0.035 * s, 0.01, 0]), V.add(ua, V.mul(dir, 0.15)), 0.06, 0.063), k: 0.04 }); }
  return (x, y, z) => { let d = 1e9; for (const p of L) d = smin(d, p.f(x, y, z), p.k); return d; };
})();
function scallop(theta, n, amp) { const f = theta / (2 * Math.PI) * n; const u = (f - Math.floor(f)) * 2 - 1; return amp * Math.sqrt(Math.max(0, 1 - u * u)); }
function sleeveCut(x, y, z, S) { // >0 outside (beyond hem)
  const s = S === 'L' ? 1 : -1; const ua = P('upperarm.' + S); const dir = [ARM[0] * s, ARM[1], 0];
  const p = [x - ua[0], y - ua[1], z - ua[2]]; const along = V.dot(p, dir);
  const perp = V.sub(p, V.mul(dir, along)); const e1 = [0, 0, 1], e2 = V.cross(dir, e1); const th = Math.atan2(V.dot(perp, e2), V.dot(perp, e1));
  return Math.min(along - (0.124 + scallop(th, 7, 0.018)), 0.09 - V.len(perp)); // only near the arm axis
}
const SHIRT_T = 0.007;
const V_Y0 = 1.125, V_K = 1.75; // front V opening: y = V_Y0 + V_K*|x|
function neckCut(x, y, z) { // >0 = keep region (outside neck hole)
  const r = Math.hypot(x, (z + 0.012) * 1.05) - 0.05 - 0.75 * Math.max(0, y - 1.205); // neck hole, flaring so no stand-up rim remains
  // V opening at the front
  const v = (y - (V_Y0 + V_K * Math.abs(x))) ; const front = z - 0.02;
  const vcut = Math.max(-v, -front); // >0 when outside V region
  return Math.min(Math.max(r, -(y - 1.18)), vcut) ;
}
function shirtF(x, y, z) {
  const o = shirtOuter(x, y, z);
  let d = Math.max(o, -(o + SHIRT_T));
  const hem = 0.832 - 0.008 * Math.cos(Math.atan2(x, z)) ; // slight curve
  d = Math.max(d, hem - y);
  d = Math.max(d, sleeveCut(x, y, z, 'L'), sleeveCut(x, y, z, 'R'));
  d = Math.max(d, -neckCut(x, y, z));
  return d;
}
// collar: broad rounded pajama lapels lying on the shirt around the neck opening and down the V
// (shirt blue, with a separate white piping band along the edge)
function collarRegion(x, y, z) { // <0 inside the collar outline
  const rr = Math.hypot(x, (z + 0.012) * 1.05);
  const ring = rr - 0.094 - 0.018 * smoothstep(-0.02, 0.07, z); // band over the shoulders / back of neck
  // front flaps: distance from the V edge, widening toward the shoulders, rounded tip at the bottom
  const vEdge = (Math.abs(x) * V_K - (y - V_Y0)) / Math.hypot(V_K, 1); // <0 inside the V opening
  const w = 0.034 + 0.03 * smoothstep(V_Y0, 1.24, y);
  const low = ((V_Y0 - 0.012 + 1.25 * (Math.abs(x) - 0.01)) - y) / Math.hypot(1, 1.25); // straight lower edge -> pointed lapel corner
  const flap = Math.max(vEdge - w, -z, low);
  let region = smin(smax(ring, -(y - 1.17 - 0.35 * Math.max(0, z - 0.03)), 0.01), flap, 0.012); // rounded joins
  const notch = 0.012 - (Math.abs(Math.abs(x) - 0.1) + Math.abs(y - 1.192)); // V notch where lapel meets the collar band
  region = smax(region, notch * (z > 0 ? 1 : -1), 0.002);
  return smax(region, -neckCut(x, y, z) - 0.013, 0.002); // overhang the shirt's cut edge so its stair-steps stay hidden
}
function collarF(x, y, z) {
  const layer = Math.abs(shirtOuter(x, y, z) - 0.0064) - 0.0024;
  return smax(layer, collarRegion(x, y, z), 0.0018); // rounded rim: surface nets stair-step on sharp shell edges
}
const PIPE_W = 0.0055;
function collarPipeF(x, y, z) { // white piping: a thin band just inside the collar edge, enclosing the collar layer
  const layer = Math.abs(shirtOuter(x, y, z) - 0.0064) - 0.0031;
  const r = collarRegion(x, y, z);
  return smax(layer, smax(r, -(r + PIPE_W), 0.0015), 0.0018);
}
// ---------------------------------------------------------------- SHORTS
function shortsOuter(x, y, z) {
  let d = ellipsoid([0, 0.855, -0.006], [0.148, 0.125, 0.112])(x, y, z);
  for (const s of [1, -1]) {
    const a = [0.096 * s, 0.81, 0.0], b = [0.106 * s, 0.635, 0.008];
    let leg = roundCone(a, b, 0.098, 0.104)(x, y, z); // puffy bloomer legs, widest just above the gathered hem
    // elastic gather near hem then ruffle
    const g = smoothstep(0.705, 0.668, y) * (1 - smoothstep(0.662, 0.644, y));
    leg += 0.0085 * g;
    d = smin(d, leg, 0.05);
    d = smin(d, sphere([0.06 * s, 0.785, -0.042], 0.08)(x, y, z), 0.03); // seat
  }
  return d + 0.03 * smoothstep(0.79, 0.85, y); // tuck the waistband under the shirt hem
}
// shell thickness: thicker in the waist tuck (steep SDF there would let the two layers z-fight)
const shortsT = (y) => 0.0045 + 0.0065 * smoothstep(0.74, 0.79, y) + 0.0025 * smoothstep(0.71, 0.69, y);
function shortsF(x, y, z) {
  const o = shortsOuter(x, y, z);
  let d = Math.max(o, -(o + shortsT(y)));
  d = Math.max(d, y - 0.985);
  const th = Math.atan2(z, Math.abs(x) - 0.097);
  const hem = 0.64 + scallop(th, 10, 0.014) * -1 + 0.004 * Math.cos(th);
  d = Math.max(d, hem - y);
  // separate the legs below the crotch
  d = smax(d, -Math.max(Math.abs(x) - 0.0015 - 0.085 * Math.max(0, 0.725 - y), y - 0.725), 0.006); // inseam: low crotch, narrow gap widening slightly towards the hem
  return d;
}

// ---------------------------------------------------------------- SLIPPERS (rigid to foot)
function slipperF(S) {
  const s = S === 'L' ? 1 : -1; const cx = 0.076 * s;
  const body = ellipsoid([cx, 0.036, 0.034], [0.05, 0.044, 0.1]);
  const hole = ellipsoid([cx, 0.083, -0.012], [0.034, 0.03, 0.046]);
  return (x, y, z) => {
    let d = body(x, y, z);
    d = smax(d, -y + 0.001, 0.012); // flat sole
    d = smax(d, -hole(x, y, z), 0.01);
    d += 0.0034 * fbm(x * 140 + s * 7, y * 140, z * 140, 3);
    return d;
  };
}
function slipperBowF(S) {
  const s = S === 'L' ? 1 : -1; const c = [0.076 * s, 0.077, 0.083];
  const l1 = ellipsoid(V.add(c, [-0.011, 0.002, 0.001]), [0.012, 0.0075, 0.0045]);
  const l2 = ellipsoid(V.add(c, [0.011, 0.002, 0.001]), [0.012, 0.0075, 0.0045]);
  const k = sphere(V.add(c, [0, 0.002, 0.002]), 0.0045);
  return (x, y, z) => smin(smin(l1(x, y, z), l2(x, y, z), 0.003), k(x, y, z), 0.003);
}

// ---------------------------------------------------------------- PILLOW (local frame; corner grip at +x,+y)
const PW = 0.31, PH = 0.22;
function pillowF(x, y, z) {
  // dome profile: full in the middle, pinching to a flat seam with pointed (dog-ear) corners
  const ax = Math.min(1, Math.abs(x) / PW), ay = Math.min(1, Math.abs(y) / PH);
  const px = 1 - ax * ax, py = 1 - ay * ay;
  const prof = Math.pow(Math.max(0, px), 0.5) * Math.pow(Math.max(0, py), 0.5) * (1 - 0.18 * Math.pow(ax * ay, 1.5));
  // soft wrinkles radiating from the gripped corner (+x,+y) and a dent where the hand squeezes
  const gr = Math.hypot(x - PW, y - PH), ga = Math.atan2(y - PH, x - PW);
  const wr = 0.007 * Math.sin(ga * 11 + gr * 16) * Math.exp(-gr * 4.5) * Math.min(1, gr * 8);
  const lump = 0.006 * Math.sin(x * 23 + 1.3) * Math.sin(y * 29 + 0.4); // slightly uneven stuffing
  const zh = 0.088 * Math.pow(prof, 0.8) + 0.0035 + (wr + lump) * prof;
  // stuffed pillow outline: edges bow inward between the corners (the case is pulled taut at the corners)
  const pinchX = 0.022 * (1 - ay * ay), pinchY = 0.018 * (1 - ax * ax);
  const rect = roundBox([0, 0, 0], [PW - pinchX, PH - pinchY, 1], 0.004)(x, y, 0);
  const dz = (Math.abs(z) - zh) * 0.5;
  let d = Math.max(dz, rect);
  const pipe = Math.hypot(rect + 0.004, z) - 0.005; // piping along the seam
  d = smin(d, pipe, 0.004);
  return d + 0.0006 * fbm(x * 40, y * 40, z * 40, 2);
}

// ---------------------------------------------------------------- packing
const out = { bones: bones.map((b) => ({ name: b.name, parent: b.parent, pos: b.pos })), meshes: [], meta: { hand: {}, headband: HB, bowK, PW, PH } };
for (const S of ['L', 'R']) out.meta.hand[S] = { X: HAND[S].X, Y: HAND[S].Y, Z: HAND[S].Z, wr: HAND[S].wr };
const chunks = []; let off = 0;
function pushArr(arr) { const pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(Buffer.alloc(pad)); off += pad; } const buf = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); chunks.push(buf); const o = off; off += buf.length; return o; }
const boneIndex = Object.fromEntries(bones.map((b, i) => [b.name, i]));

// Laplacian smoothing of sparse per-vertex bone weights over mesh edges (normalised each pass)
function smoothWeights(W, idx, iters) {
  const n = W.length; const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) { const a = idx[t + k], b = idx[t + (k + 1) % 3]; nb[a].add(b); nb[b].add(a); }
  const norm = (o) => { let s = 0; for (const v of Object.values(o)) s += v; if (s > 0) for (const k in o) o[k] /= s; return o; };
  W = W.map((o) => norm({ ...o }));
  for (let it = 0; it < iters; it++) {
    W = W.map((o, i) => { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = v * 0.5; const c = nb[i].size || 1;
      for (const j of nb[i]) for (const [k, v] of Object.entries(W[j])) r[k] = (r[k] || 0) + 0.5 * v / c;
      for (const k in r) if (r[k] < 1e-4) delete r[k]; return norm(r); });
  }
  return W;
}
function emit(name, m, opts = {}) {
  const n = m.pos.length / 3; const rec = { name, verts: n, tris: m.idx.length / 3, attr: {} };
  if (opts.offset) for (let i = 0; i < n; i++) { m.pos[i * 3] -= opts.offset[0]; m.pos[i * 3 + 1] -= opts.offset[1]; m.pos[i * 3 + 2] -= opts.offset[2]; }
  rec.attr.position = { off: pushArr(m.pos), type: 'f32', size: 3 };
  const nq = new Int8Array(n * 3); for (let i = 0; i < n * 3; i++) nq[i] = Math.round(clamp(m.nrm[i], -1, 1) * 127);
  rec.attr.normal = { off: pushArr(nq), type: 'i8n', size: 3 };
  if (opts.skin) {
    const si = new Uint8Array(n * 4), sw = new Uint8Array(n * 4);
    let W = []; for (let i = 0; i < n; i++) W.push(opts.skin(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]));
    if (opts.smoothSkin) W = smoothWeights(W, m.idx, opts.smoothSkin); // cloth: diffuse weights over the surface so twists can't fold it
    for (let i = 0; i < n; i++) {
      const acc = W[i];
      const top = Object.entries(acc).sort((a, b) => b[1] - a[1]).slice(0, 4); const sum = top.reduce((a, t) => a + t[1], 0) || 1;
      let rem = 255;
      top.forEach(([b, w], j) => { si[i * 4 + j] = boneIndex[b]; const q = j === top.length - 1 ? Math.max(rem, 0) : Math.min(rem, Math.round(w / sum * 255)); sw[i * 4 + j] = q; rem -= q; });
    }
    rec.attr.skinIndex = { off: pushArr(si), type: 'u8', size: 4 }; rec.attr.skinWeight = { off: pushArr(sw), type: 'u8n', size: 4 };
  }
  if (opts.bone) rec.bone = opts.bone;
  rec.index = { off: pushArr(m.idx), count: m.idx.length };
  if (opts.outer) { // shells: outline only the outer layer (inner-layer hulls poke specks through the cloth)
    const O = [];
    for (let t = 0; t < m.idx.length; t += 3) {
      let cx = 0, cy = 0, cz = 0; for (let k = 0; k < 3; k++) { const v = m.idx[t + k] * 3; cx += m.pos[v]; cy += m.pos[v + 1]; cz += m.pos[v + 2]; }
      if (opts.outer(cx / 3 + (opts.offset?.[0] || 0), cy / 3 + (opts.offset?.[1] || 0), cz / 3 + (opts.offset?.[2] || 0))) O.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
    }
    rec.outlineIndex = { off: pushArr(new Uint32Array(O)), count: O.length };
  }
  out.meshes.push(rec);
  console.log(`${name.padEnd(12)} ${String(n).padStart(7)} v ${String(m.idx.length / 3).padStart(7)} t  ${((Date.now() - T0) / 1000).toFixed(1)}s`);
}
function dropTris(m, keep) { // keep(x,y,z) per vertex -> drop tris where all three verts fail
  const ok = new Uint8Array(m.pos.length / 3); for (let i = 0; i < ok.length; i++) ok[i] = keep(m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]) ? 1 : 0;
  const I = []; for (let t = 0; t < m.idx.length; t += 3) if (ok[m.idx[t]] || ok[m.idx[t + 1]] || ok[m.idx[t + 2]]) I.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
  // compact
  const map = new Int32Array(ok.length).fill(-1); const np = [], nn = []; const ni = new Uint32Array(I.length);
  I.forEach((v, j) => { if (map[v] < 0) { map[v] = np.length / 3; np.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); nn.push(m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]); } ni[j] = map[v]; });
  return { pos: new Float32Array(np), nrm: new Float32Array(nn), idx: ni };
}
const want = (n) => !ONLY || ONLY.includes(n);
const H = (h) => h * Q;

const skinBody = (x, y, z) => weightsAt(body, x, y, z, 0.012);
{ // body
  let m = mesh(bodyF, [[-0.47, -0.01, -0.13], [0.47, 1.40, 0.15]], H(0.0034));
  const slL = slipperF('L'), slR = slipperF('R');
  m = dropTris(m, (x, y, z) => {
    if (y > 0.88 && y < 1.25 && shirtOuter(x, y, z) < -0.012 && neckCut(x, y, z) > 0.01 && sleeveCut(x, y, z, 'L') < -0.012 && sleeveCut(x, y, z, 'R') < -0.012) return false;
    if (y > 0.73 && y < 0.95 && shortsOuter(x, y, z) < -0.012) return false;
    if (y < 0.07 && (slL(x, y, z) < -0.006 || slR(x, y, z) < -0.006)) return false;
    return true;
  });
  emit('body', m, { skin: skinBody });
}
for (const S of ['L', 'R']) if (want('hand')) {
  const L = handPrims(S); const f = compose(L); const wr = HAND[S].wr; const r = 0.13;
  const m = mesh(f, [V.sub(wr, [r, r, r]), V.add(wr, [r, r, r])], H(0.0014));
  emit('hand.' + S, m, { skin: (x, y, z) => weightsAt(L, x, y, z, 0.004) });
}
if (want('head')) emit('head', mesh(headF, [[-0.09, -0.04, -0.1], [0.09, 0.18, 0.09]], H(0.0019)), { bone: 'head' });
if (want('haircap')) emit('haircap', mesh(capF, [[-0.11, -0.02, -0.12], [0.11, 0.2, 0.09]], H(0.0024)), { bone: 'head' });
if (want('headband')) emit('headband', mesh(headbandF, [[-0.14, -0.04, -0.12], [0.14, 0.225, 0.1]], H(0.0021)), { bone: 'head' });
if (want('bow')) emit('bow', mesh(bowF, [V.sub(bowK, [0.09, 0.03, 0.06]), V.add(bowK, [0.09, 0.1, 0.06])], H(0.0016)), { bone: 'head' });
const shirtRemap = (b) => b.startsWith('thigh') ? 'hips' : b.startsWith('forearm') ? b.replace('forearm', 'upperarm') : b === 'head' ? 'neck' : b;
// shirt skin: torso prims only, arm weights only inside the sleeve region (keeps the hem level when arms move)
const torsoPrims = body.filter((p) => !(p.w ? Object.keys(p.w) : p.stops.map((s) => s[1])).some((b) => /arm|hand|shin|foot/.test(b)));
function shirtSkin(x0, y0, z0) {
  // evaluate on the outer surface so inner/outer layers of the shell get identical weights (no layer crossing)
  const e = 0.002, o = shirtOuter(x0, y0, z0);
  const g = [shirtOuter(x0 + e, y0, z0) - shirtOuter(x0 - e, y0, z0), shirtOuter(x0, y0 + e, z0) - shirtOuter(x0, y0 - e, z0), shirtOuter(x0, y0, z0 + e) - shirtOuter(x0, y0, z0 - e)];
  const gl = Math.hypot(...g) || 1; const x = x0 - g[0] / gl * o, y = y0 - g[1] / gl * o, z = z0 - g[2] / gl * o;
  const t = weightsAt(torsoPrims, x, y, z, 0.03, shirtRemap); const ts = Object.values(t).reduce((a, b) => a + b, 0) || 1;
  const S = x > 0 ? 'L' : 'R', s = x > 0 ? 1 : -1; const ua = P('upperarm.' + S); const dir = [ARM[0] * s, ARM[1], 0];
  const p = [x - ua[0], y - ua[1], z - ua[2]]; const a = V.dot(p, dir); const r = V.len(V.sub(p, V.mul(dir, a)));
  const armF = smoothstep(-0.05, 0.02, a) * (1 - smoothstep(0.072, 0.095, r)) * smoothstep(1.04, 1.1, y + a * 1.1);
  const acc = {}; for (const [b, w] of Object.entries(t)) acc[b] = (w / ts) * (1 - armF);
  const u = smoothstep(0.0, 0.07, a); acc['upperarm.' + S] = (acc['upperarm.' + S] || 0) + armF * u; acc['shoulder.' + S] = (acc['shoulder.' + S] || 0) + armF * (1 - u);
  return acc;
}
if (want('shirt')) emit('shirt', mesh(shirtF, [[-0.33, 0.8, -0.15], [0.33, 1.32, 0.17]], H(0.0027)), { skin: shirtSkin, smoothSkin: 24, outer: (x, y, z) => shirtOuter(x, y, z) > -SHIRT_T / 2 });
if (want('collar')) emit('collar', mesh(collarF, [[-0.17, 1.08, -0.13], [0.17, 1.3, 0.16]], H(0.0007)), { skin: shirtSkin, smoothSkin: 24, outer: (x, y, z) => shirtOuter(x, y, z) > 0.0042 });
if (want('collar')) emit('collarPipe', mesh(collarPipeF, [[-0.17, 1.08, -0.13], [0.17, 1.3, 0.16]], H(0.0007)), { skin: shirtSkin, smoothSkin: 24, outer: (x, y, z) => shirtOuter(x, y, z) > 0.0042 });
const shortsRemap = (b) => b.startsWith('shin') ? b.replace('shin', 'thigh') : (b === 'spine' || b === 'chest') ? 'hips' : b;
if (want('shorts')) emit('shorts', mesh(shortsF, [[-0.22, 0.615, -0.14], [0.22, 1.0, 0.14]], H(0.0023)), { smoothSkin: 16, outer: (x, y, z) => shortsOuter(x, y, z) > -shortsT(y) / 2, skin: (x, y, z) => { const a = weightsAt(body, x, y, z, 0.025, shortsRemap); return a; } });
for (const S of ['L', 'R']) {
  if (want('slipper')) emit('slipper.' + S, mesh(slipperF(S), [[0.076 * (S === 'L' ? 1 : -1) - 0.07, -0.01, -0.08], [0.076 * (S === 'L' ? 1 : -1) + 0.07, 0.1, 0.15]], H(0.0022)), { bone: 'foot.' + S, offset: P('foot.' + S) });
  if (want('slipper')) emit('sbow.' + S, mesh(slipperBowF(S), [[0.076 * (S === 'L' ? 1 : -1) - 0.03, 0.06, 0.06], [0.076 * (S === 'L' ? 1 : -1) + 0.03, 0.095, 0.1]], H(0.0009)), { bone: 'foot.' + S, offset: P('foot.' + S) });
}
if (want('pillow')) emit('pillow', mesh(pillowF, [[-PW - 0.02, -PH - 0.02, -0.14], [PW + 0.02, PH + 0.02, 0.14]], H(0.0038)), { bone: 'pillow' });

fs.mkdirSync(new URL('../src/assets/', import.meta.url), { recursive: true });
let prev = null; const jf = new URL('../src/assets/char.json', import.meta.url);
if (ONLY && fs.existsSync(jf)) prev = JSON.parse(fs.readFileSync(jf));
if (prev) { // merge: keep meshes not rebuilt
  const pb = fs.readFileSync(new URL('../src/assets/char.bin', import.meta.url));
  for (const pm of prev.meshes) if (!out.meshes.find((m) => m.name === pm.name)) {
    const rec = { ...pm, attr: {} };
    const sizeOf = (t) => ({ f32: 4, i8n: 1, u8: 1, u8n: 1 })[t];
    for (const [k, a] of Object.entries(pm.attr)) { const len = pm.verts * a.size * sizeOf(a.type); rec.attr[k] = { ...a, off: pushArr(new Uint8Array(pb.subarray(a.off, a.off + len))) }; }
    rec.index = { off: pushArr(new Uint32Array(new Uint8Array(pb.subarray(pm.index.off, pm.index.off + pm.index.count * 4)).buffer)), count: pm.index.count };
    out.meshes.push(rec);
  }
}
fs.writeFileSync(new URL('../src/assets/char.bin', import.meta.url), Buffer.concat(chunks));
fs.writeFileSync(jf, JSON.stringify(out));
console.log(`total ${((Date.now() - T0) / 1000).toFixed(1)}s, ${(off / 1e6).toFixed(1)} MB`);
