// Loads the procedural character (built by tools/build.mjs), builds skeleton, materials, outlines and hair.
import * as THREE from 'three/webgpu';
import { Fn, vec2, vec3, vec4, float, positionGeometry, normalGeometry, texture, mix, smoothstep, abs, max, min, pow, step, fract, dot, normalWorld, clamp, length, atan, sin } from 'three/tsl';
import { toonMaterial, outlineMaterial, U, celT } from './toon.js';
import { makeFaceTextures, makePrintTexture, FACE_W, FACE_Y, TILE } from './textures.js';
import { buildHair } from './hair.js';

const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };
const HAIR_LINE = '#2f2970'; // hair-tone outline (softer than near-black)
// painted cloth folds (rest space): soft shade bands that break up the flat cel fill
function shirtFolds(p) {
  const th = atan(p.x, p.z.add(0.01));
  // hem flare: gentle vertical gathers fading out upwards from the hem
  const g = sin(th.mul(9.0).add(sin(th.mul(3.0)).mul(0.8))).mul(0.5).add(0.5);
  const hem = smoothstep(0.99, 0.86, p.y).mul(smoothstep(0.83, 0.86, p.y));
  let k = smoothstep(0.62, 0.8, g).mul(hem).mul(0.75);
  // soft shadow under the chest (front only) and diagonal drag folds towards the waist sides
  const front = smoothstep(0.0, 0.05, p.z);
  const bust = smoothstep(0.018, 0.0, abs(p.y.sub(1.005).add(abs(p.x).mul(0.12)))).mul(smoothstep(0.02, 0.05, abs(p.x))).mul(smoothstep(0.13, 0.09, abs(p.x)));
  k = max(k, bust.mul(front).mul(0.7));
  const diag = smoothstep(0.006, 0.0, abs(abs(p.x).sub(0.085).sub(p.y.sub(1.0).mul(0.35)))).mul(smoothstep(1.0, 0.96, p.y)).mul(smoothstep(0.88, 0.92, p.y));
  return max(k, diag.mul(front).mul(0.6));
}
function shortsFolds(p) {
  const th = atan(p.z, abs(p.x).sub(0.097));
  const g = sin(th.mul(7.0).add(sin(th.mul(2.3).add(p.y.mul(40.0))).mul(1.1)).add(sin(th.mul(13.0)).mul(0.4))).mul(0.5).add(0.5);
  const hem = smoothstep(0.735, 0.672, p.y).mul(smoothstep(0.655, 0.668, p.y)); // puffy gathers above the elastic
  const waist = smoothstep(0.80, 0.77, p.y).mul(smoothstep(0.74, 0.77, p.y)).mul(0.6);
  return smoothstep(0.6, 0.85, g).mul(max(hem, waist)).mul(0.6);
}
// white piping that follows the scalloped shorts hem (same edge formula as tools/build.mjs shortsF)
function shortsHemPipe(p) {
  const th = atan(p.z, abs(p.x).sub(0.097));
  const u = fract(th.div(6.2831853).mul(10.0)).mul(2.0).sub(1.0);
  const edge = float(0.64).sub(max(u.mul(u).oneMinus(), 0.0).sqrt().mul(0.014)).add(th.cos().mul(0.004));
  return smoothstep(0.0019, 0.0008, abs(p.y.sub(edge).sub(0.0065))).mul(step(p.y, 0.7));
}
// white piping along the scalloped sleeve hem (sleeveCut in tools/build.mjs: arm axis from upperarm (0.132s,1.24,-0.016) along ARM)
function sleeveHemPipe(p) {
  const sx = p.x.sign(); const px = p.x.sub(sx.mul(0.132)), py = p.y.sub(1.24), pz = p.z.add(0.016);
  const along = px.mul(sx).mul(0.643).sub(py.mul(0.766));
  const th = atan(px.mul(-0.766).sub(py.mul(sx).mul(0.643)), pz);
  const u = fract(th.div(6.2831853).mul(7.0)).mul(2.0).sub(1.0);
  const edge = float(0.124).add(max(u.mul(u).oneMinus(), 0.0).sqrt().mul(0.018));
  const perp2 = px.mul(px).add(py.mul(py)).add(pz.mul(pz)).sub(along.mul(along)); // squared distance from the arm axis
  return smoothstep(0.0026, 0.0012, abs(along.sub(edge).add(0.011))).mul(step(0.1, along)).mul(step(perp2, 0.072 * 0.072));
}
export const PAL = {
  skin: ['#fff3ef', '#f2c3bd', '#c98f8c'],
  pj: ['#d3edf7', '#9cc6dd', '#5d8bb0'],
  white: ['#ffffff', '#cfd8ef', '#8c96b8'],
  pink: ['#f193b6', '#cf6b93', '#8f3d61'],
  hair: ['#6660b8', '#47418f', '#27235a'],
};

function geomFrom(rec, bin) {
  const g = new THREE.BufferGeometry();
  const mk = (a, n) => {
    const len = n * a.size;
    if (a.type === 'f32') return new THREE.BufferAttribute(new Float32Array(bin, a.off, len), a.size);
    if (a.type === 'i8n') return new THREE.BufferAttribute(new Int8Array(bin, a.off, len), a.size, true);
    if (a.type === 'u8') return new THREE.BufferAttribute(new Uint8Array(bin, a.off, len), a.size);
    if (a.type === 'u8n') return new THREE.BufferAttribute(new Uint8Array(bin, a.off, len), a.size, true);
  };
  for (const [k, a] of Object.entries(rec.attr)) {
    let at = mk(a, rec.verts);
    // WebGPU needs 4-byte aligned vertex formats: widen skin attributes
    if (k === 'skinIndex') at = new THREE.Uint16BufferAttribute(Uint16Array.from(at.array), 4);
    if (k === 'skinWeight') { const f = Float32Array.from(at.array, (x) => x / 255); at = new THREE.Float32BufferAttribute(f, 4); }
    if (k === 'normal') { const f = Float32Array.from(at.array, (x) => Math.max(x / 127, -1)); at = new THREE.Float32BufferAttribute(f, 3); }
    g.setAttribute(k, at);
  }
  g.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, rec.index.off, rec.index.count), 1));
  g.computeBoundingSphere();
  return g;
}

// cloth print: cylindrical around the body axis in rest space (no tri-planar ghosting); top/bottom faces fall back to planar
function printExtra(printTex) {
  return (c, n, t) => {
    const p = positionGeometry, nr = normalGeometry;
    const N = Math.round((2 * Math.PI * 0.13) / TILE); // whole tiles around the torso -> seamless
    const ang = p.x.atan(p.z.add(0.004)).div(2 * Math.PI).add(0.5).mul(N);
    const side = texture(printTex, vec2(ang, p.y.div(TILE).add(0.12)));
    const top = texture(printTex, vec2(p.x.div(TILE), p.z.div(TILE)));
    const m = mix(side, top, smoothstep(0.75, 0.92, abs(nr.y)));
    const white = mix(col('#eaf6fb'), col('#ffffff'), t);
    const pink = mix(col('#d89ec0'), col('#f4a8cc'), t);
    let r = mix(c, white, m.r.mul(0.8));
    r = mix(r, pink, m.g.mul(0.9));
    r = mix(r, white, m.b.mul(0.85));
    return r;
  };
}

export const HEAD_SCALE = 1.15;
export async function loadCharacter(base = './assets/') {
  const [meta, bin] = await Promise.all([fetch(base + 'char.json').then((r) => r.json()), fetch(base + 'char.bin').then((r) => r.arrayBuffer())]);
  const root = new THREE.Group(); root.name = 'character';
  const bones = {}; const list = [];
  for (const b of meta.bones) {
    const bone = new THREE.Bone(); bone.name = b.name; bones[b.name] = bone; list.push(bone);
    const pp = b.parent ? meta.bones.find((x) => x.name === b.parent).pos : [0, 0, 0];
    bone.position.set(b.pos[0] - pp[0], b.pos[1] - pp[1], b.pos[2] - pp[2]);
    bone.userData.rest = new THREE.Vector3(...b.pos);
    if (b.parent) bones[b.parent].add(bone); else root.add(bone);
  }
  const headRest = new THREE.Vector3(...meta.bones.find((b) => b.name === 'head').pos);
  // hair chain bones (sim driven) are created by the hair builder
  const hair = buildHair(headRest, bones, list);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);

  // ------------------------------------------------ materials
  const [faceOpen, faceClosed] = makeFaceTextures();
  const printTex = makePrintTexture();
  const skinMat = toonMaterial({ lit: PAL.skin[0], shade: PAL.skin[1], threshold: -0.05, rim: 0.12, rimColor: '#fff8f4', chinShadow: true });
  const handMat = toonMaterial({ lit: PAL.skin[0], shade: PAL.skin[1], threshold: -0.1, rim: 0.1, rimColor: '#fff8f4' });
  const headMat = toonMaterial({
    lit: PAL.skin[0], shade: PAL.skin[1], threshold: -0.25, soft: 0.05,
    extra: (c, n, t) => {
      const p = positionGeometry; const uvF = vec2(p.x.div(FACE_W).add(0.5), p.y.sub(FACE_Y).div(FACE_W).add(0.5));
      const fo = texture(faceOpen, uvF), fc = texture(faceClosed, uvF);
      const f = mix(fo, fc, U.blink);
      const mask = smoothstep(0.2, 0.45, normalGeometry.z).mul(step(0.0, p.z));
      const shaded = mix(f.rgb.mul(0.86), f.rgb, t.mul(0.7).add(0.3));
      return mix(c, shaded, f.a.mul(mask));
    },
  });
  const pjExtra = printExtra(printTex);
  const shirtMat = toonMaterial({
    lit: PAL.pj[0], shade: PAL.pj[1], threshold: 0.06, soft: 0.05, rim: 0.1, side: THREE.DoubleSide, inner: '#d3edf7',
    extra: (c, n, t) => {
      let r = pjExtra(c, n, t);
      r = mix(r, r.mul(vec3(0.8, 0.86, 0.94)), shirtFolds(positionGeometry));
      r = mix(r, mix(col('#eaf6fb'), col('#ffffff'), t), sleeveHemPipe(positionGeometry).mul(0.9));
      // pocket (character's left chest) + placket line, painted in rest space
      const p = positionGeometry; const front = smoothstep(0.02, 0.05, p.z);
      const px = p.x.sub(0.074), py = p.y.sub(1.072);
      // rounded-rect pocket: thin stitched sides/bottom, a piped white band along the opening, soft shade inside
      const q2 = vec2(abs(px), abs(py)).sub(vec2(0.033 - 0.008, 0.035 - 0.008));
      const rd = length(max(q2, vec2(0, 0))).add(min(max(q2.x, q2.y), 0)).sub(0.008); // <0 inside
      const line = smoothstep(0.0022, 0.0009, abs(rd)).mul(step(py, 0.03));
      const topLine = smoothstep(0.0034, 0.0022, abs(py.sub(0.029))).mul(step(abs(px), 0.0335));
      const inner = smoothstep(0.0, -0.004, rd).mul(smoothstep(0.026, 0.018, py));
      const white = mix(col('#eaf6fb'), col('#ffffff'), t);
      r = mix(r, r.mul(vec3(0.93, 0.96, 0.99)), inner.mul(front).mul(0.6));
      r = mix(r, white, max(line, topLine).mul(front).mul(0.95));
      const plk = smoothstep(0.0022, 0.0008, abs(p.x.add(0.0035))).mul(step(p.y, 1.12)).mul(front); // overlap edge of the placket
      const plkS = smoothstep(0.012, 0.0, p.x.add(0.0035)).mul(smoothstep(-0.004, 0.0, p.x.add(0.0035))).mul(step(p.y, 1.12)).mul(front);
      r = mix(r, white, plk.mul(0.9));
      r = mix(r, r.mul(0.88), plkS.mul(0.5)); // soft shadow cast by the overlapping flap
      // painted pearl buttons on the placket: rim, body with a soft top-left highlight, two thread holes
      for (const by of [1.075, 1.0, 0.925]) {
        const q = vec2(p.x.add(0.012), p.y.sub(by)); const rr = length(q);
        const disc = smoothstep(0.0072, 0.0062, rr).mul(front);
        const ring = smoothstep(0.0012, 0.0004, abs(rr.sub(0.0062)));
        const hl = smoothstep(0.006, 0.0, length(q.add(vec2(0.0025, -0.0025))));
        const holes = smoothstep(0.0013, 0.0008, length(vec2(abs(q.x).sub(0.0019), q.y)));
        let b = mix(col('#dfe6f4'), col('#ffffff'), hl.mul(0.8).add(t.mul(0.2)));
        b = mix(b, col('#8b9ab8'), max(ring.mul(0.8), holes.mul(0.7)));
        r = mix(r, b, disc);
      }
      return r;
    },
  });
  const shortsMat = toonMaterial({ lit: PAL.pj[0], shade: PAL.pj[1], threshold: 0.1, rim: 0.08, side: THREE.DoubleSide, inner: '#b2d4e6', innerMask: (p) => smoothstep(0.76, 0.72, p.y), // lining only near the leg openings (the waist tuck under the hem confuses aOuter)
    extra: (c, n, t) => {
      const r = mix(mix(pjExtra(c, n, t), pjExtra(c, n, t).mul(vec3(0.8, 0.86, 0.94)), shortsFolds(positionGeometry)), col(PAL.pj[1]), smoothstep(0.785, 0.822, positionGeometry.y).mul(0.75)); // contact shadow under the shirt hem
      return mix(r, mix(col('#eaf6fb'), col('#ffffff'), t), shortsHemPipe(positionGeometry).mul(0.9));
    } });
  const whiteMat = (rim = 0.0) => toonMaterial({ lit: PAL.white[0], shade: PAL.white[1], threshold: -0.15, soft: 0.06, rim, rimColor: '#ffffff', side: THREE.DoubleSide });
  const pinkMat = toonMaterial({ lit: PAL.pink[0], shade: PAL.pink[1], threshold: -0.1 });
  const pillowMat = toonMaterial({
    lit: '#ffffff', shade: '#d6def3', deep: '#aeb9dc', threshold: 0.12, soft: 0.1, rim: 0.15, rimColor: '#ffffff',
    extra: (c, n, t) => {
      const p = positionGeometry;
      const ndl = dot(n, U.lightDir);
      c = mix(c, col('#dfe5f6'), smoothstep(0.95, 0.25, ndl).mul(0.7)); // soft volume gradient across the puffy dome
      c = mix(c, col('#ffffff'), smoothstep(0.88, 0.98, ndl).mul(0.8)); // sheen on the crown
      const edge = smoothstep(0.07, 0.008, abs(p.z)); // the dome falls off toward the seam: soft blue-grey occlusion
      let r = mix(c, mix(col('#c3cce8'), col('#e4e9f7'), t), edge.mul(0.75));
      // painted crease shadows radiating from the gripped corner (+x,+y), matching the sculpted wrinkles in tools/build.mjs
      const gx = p.x.sub(0.31), gy = p.y.sub(0.22); const gr = length(vec2(gx, gy)), ga = atan(gy, gx);
      const crease = smoothstep(0.55, 0.95, sin(ga.mul(11.0).add(gr.mul(16.0)))).mul(smoothstep(0.42, 0.04, gr)).mul(smoothstep(0.012, 0.04, gr));
      r = mix(r, mix(col('#b9c2e0'), col('#d3d9ef'), t), crease.mul(0.8));
      const seam = smoothstep(0.0066, 0.0042, abs(p.z));
      return mix(r, mix(col('#8f97b6'), col('#b4bad3'), t), seam);
    },
  });
  const furExtra = (c, n, t) => c; // reserved
  const collarMat = toonMaterial({ lit: '#f2f9fd', shade: '#cfe0ee', threshold: 0.06, soft: 0.05, rim: 0 }); // near-white lapels like the reference
  const M = {
    body: [skinMat, PAL.skin[2], 0.0013], 'hand.L': [handMat, PAL.skin[2], 0.0007], 'hand.R': [handMat, PAL.skin[2], 0.0007],
    head: [headMat, PAL.skin[2], 0.0011], haircap: [hair.capMat, PAL.hair[2], 0.0016],
    headband: [whiteMat(0.15), PAL.white[2], 0.0012], bow: [whiteMat(0.1), PAL.white[2], 0.001],
    shirt: [shirtMat, PAL.pj[2], 0.0014], collar: [collarMat, PAL.pj[2], 0], collarPipe: [toonMaterial({ lit: '#a8cbe4', shade: '#88abc8', threshold: 0.06, soft: 0.05, rim: 0 }), '#7f9fbc', 0.0006], shorts: [shortsMat, PAL.pj[2], 0.0014],
    'slipper.L': [whiteMat(0.2), PAL.white[2], 0.0014], 'slipper.R': [whiteMat(0.2), PAL.white[2], 0.0014],
    'sbow.L': [pinkMat, PAL.pink[2], 0.0006], 'sbow.R': [pinkMat, PAL.pink[2], 0.0006],
    pillow: [pillowMat, '#8f99bb', 0.0016]
  };
  // hide outline hulls of surfaces covered by the shirt (they poke specks through tight cloth)
  const OUTLINE_MASK = {
    body: (p) => float(1).sub(smoothstep(0.74, 0.78, p.y).mul(smoothstep(1.21, 1.18, p.y)).mul(smoothstep(0.15, 0.13, abs(p.x)))),
    shorts: (p) => smoothstep(0.785, 0.76, p.y), // no hull where the waist tucks under the shirt

  };
  // hands: no hull behind the wrist plane (it would ring the forearm where the hand mesh starts)
  {
    const bodyM = OUTLINE_MASK.body;
    const wristD = (p, S) => { const h = meta.meta.hand[S]; return dot(p.sub(vec3(...h.wr)), vec3(...h.X)); };
    for (const S of ['L', 'R']) OUTLINE_MASK['hand.' + S] = (p) => smoothstep(-0.004, 0.014, wristD(p, S));
    // ...and no body hull on the last few cm of the forearm, which the hand covers
    const keep = (p, S) => float(1).sub(smoothstep(-0.055, -0.035, wristD(p, S)).mul(smoothstep(0.09, 0.07, length(p.sub(vec3(...meta.meta.hand[S].wr))))));
    OUTLINE_MASK.body = (p) => bodyM(p).mul(keep(p, 'L')).mul(keep(p, 'R'));
  }
  const meshes = {};
  const pillowPivot = new THREE.Group(); pillowPivot.name = 'pillowPivot';
  for (const rec of meta.meshes) {
    const g = geomFrom(rec, bin); const [mat, oc, ow] = M[rec.name] || [whiteMat(), '#333', 0.001];
    let og = g;
    if (rec.outlineIndex) { og = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) og.setAttribute(k, a); const oi = new Uint32Array(bin, rec.outlineIndex.off, rec.outlineIndex.count); og.setIndex(new THREE.BufferAttribute(oi, 1));
      // aOuter: 1 on outer-layer vertices of a two-layer cloth shell, 0 on the lining (shaded flat & light)
      const ao = new Float32Array(g.attributes.position.count); for (const i of oi) ao[i] = 1; g.setAttribute('aOuter', new THREE.BufferAttribute(ao, 1)); }
    let mesh, outline;
    if (rec.attr.skinIndex) {
      mesh = new THREE.SkinnedMesh(g, mat); outline = new THREE.SkinnedMesh(og, outlineMaterial(oc, ow, OUTLINE_MASK[rec.name]));
      root.add(mesh, outline); mesh.bind(skeleton); outline.bind(skeleton);
    } else {
      mesh = new THREE.Mesh(g, mat); outline = new THREE.Mesh(og, outlineMaterial(oc, ow));
      const parent = rec.bone === 'pillow' ? pillowPivot : bones[rec.bone];
      parent.add(mesh, outline);
    }
    for (const o of [mesh, outline]) { o.frustumCulled = false; o.castShadow = o === mesh; }
    mesh.name = rec.name; outline.name = rec.name + ':outline'; outline.visible = ow > 0; // ow 0 = no hull (edge drawn by another mesh)
    meshes[rec.name] = { mesh, outline };
  }
  // hair meshes
  for (const h of hair.meshes) {
    let mesh, outline;
    if (h.skinned) { mesh = new THREE.SkinnedMesh(h.geometry, h.material); outline = new THREE.SkinnedMesh(h.geometry, outlineMaterial(HAIR_LINE, h.outline)); root.add(mesh, outline); mesh.bind(skeleton); outline.bind(skeleton); }
    else { mesh = new THREE.Mesh(h.geometry, h.material); outline = new THREE.Mesh(h.geometry, outlineMaterial(HAIR_LINE, h.outline)); bones.head.add(mesh, outline); }
    for (const o of [mesh, outline]) { o.frustumCulled = false; o.castShadow = o === mesh; }
    mesh.name = h.name; meshes[h.name] = { mesh, outline };
  }
  bones['hand.L'].add(pillowPivot);
  bones.head.scale.setScalar(HEAD_SCALE); // anime proportions (~1:6.7); applied after binding so it is a real pose scale
  U.headRad.value = 0.085 * HEAD_SCALE;
  return { root, bones, skeleton, meshes, meta, hair, pillowPivot, headRest };
}
