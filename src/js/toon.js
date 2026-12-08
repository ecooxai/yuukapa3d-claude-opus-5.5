// Toon (cel) node materials, written for this project. Everything is unlit + analytic so it looks identical on WebGPU and WebGL2.
import * as THREE from 'three/webgpu';
import { Fn, uniform, vec2, vec3, vec4, float, normalWorld, positionWorld, positionLocal, normalLocal, positionGeometry, normalGeometry, cameraPosition, dot, mix, smoothstep, normalize, max, min, abs, pow, texture, clamp, length, fract, sin, select, faceDirection, step, attribute, modelWorldMatrixInverse } from 'three/tsl';

export const U = {
  lightDir: uniform(new THREE.Vector3(-0.45, 0.62, 0.64).normalize()),
  outlineScale: uniform(1.0),
  headPos: uniform(new THREE.Vector3(0, 1.45, 0)), // world-space head centre for the chin shadow
  headRad: uniform(0.085),
  blink: uniform(0.0),
};
export const C = (h) => vec3(new THREE.Color(h).r, new THREE.Color(h).g, new THREE.Color(h).b);
const col = (h) => { const c = new THREE.Color(h); return vec3(c.r, c.g, c.b); };

// cel factor: 0 shade .. 1 lit
export function celT(n, threshold = 0.0, soft = 0.03) {
  return smoothstep(float(threshold - soft), float(threshold + soft), dot(n, U.lightDir));
}
// view rim factor
export function rimT(n, power = 3) {
  const v = normalize(cameraPosition.sub(positionWorld));
  return pow(float(1).sub(max(dot(n, v), 0)), power);
}
// analytic soft shadow of a sphere (head) onto the point (chin/neck shadow)
export function sphereShadow(occ, rad) {
  const ro = positionWorld, rd = U.lightDir;
  const oc = ro.sub(occ); const b = dot(oc, rd); const c = dot(oc, oc).sub(rad.mul(rad));
  const h = b.mul(b).sub(c);
  // distance from ray to centre
  const t = max(b.negate(), 0.0); const closest = length(oc.add(rd.mul(t)));
  return smoothstep(rad.mul(0.82), rad.mul(1.0), closest).max(step(0.0, b)); // 1 = lit
}

export function toonMaterial({ lit, shade, deep = null, threshold = 0.0, soft = 0.035, rim = 0.0, rimColor = '#ffffff', side = THREE.FrontSide, extra = null, chinShadow = false, inner = null, innerMask = null }) {
  const m = new THREE.MeshBasicNodeMaterial({ side });
  const L = col(lit), S = col(shade), D = deep ? col(deep) : null;
  m.colorNode = Fn(() => {
    const n = normalWorld.mul(faceDirection).normalize();
    let t = celT(n, threshold, soft);
    if (chinShadow) t = t.mul(sphereShadow(U.headPos, U.headRad));
    let c = mix(S, L, t);
    if (D) c = mix(D, c, smoothstep(-0.75, -0.35, dot(n, U.lightDir)));
    if (rim > 0) c = mix(c, col(rimColor), rimT(n, 3).mul(rim).mul(t.mul(0.6).add(0.4)));
    if (extra) c = extra(c, n, t);
    if (inner) {
      let k = max(step(faceDirection, 0), smoothstep(0.6, 0.0, attribute('aOuter', 'float')));
      if (innerMask) k = k.mul(innerMask(positionGeometry));
      c = mix(c, col(inner), k); // inside of sleeves/hems: flat light lining, no dark holes
    }
    return vec4(c, 1.0);
  })();
  return m;
}

export function outlineMaterial(color, width, mask = null) {
  // polygon offset pushes the hull back so it never wins the depth test against its own (noisy) surface
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
  m.colorNode = col(color);
  // extrude only near the silhouette: camera-facing hull pieces stay on the surface so noisy normals can't poke specks through
  const n = normalLocal.normalize();
  const camL = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const facing = abs(dot(n, normalize(camL.sub(positionLocal))));
  let f = float(1).sub(smoothstep(0.45, 0.85, facing));
  if (mask) f = f.mul(mask(positionGeometry)); // 0 where another layer (shirt) covers this surface
  m.positionNode = positionLocal.add(n.mul(U.outlineScale.mul(width).mul(f)));
  return m;
}
