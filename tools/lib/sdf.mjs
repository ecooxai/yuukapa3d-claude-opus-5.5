// Minimal SDF toolkit + coarse-to-fine surface nets mesher (written from scratch for this project).
export const V = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function smin(a, b, k) { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
export function smax(a, b, k) { return -smin(-a, -b, k); }

// distance functions (x,y,z) -> d
export function sphere(c, r) { return (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r; }
export function ellipsoid(c, r) {
  return (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = Math.hypot(px, py, pz);
    const k1 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    return k1 === 0 ? -Math.min(...r) : k0 * (k0 - 1) / k1;
  };
}
// round cone between points a,b with radii ra, rb (iq)
export function roundCone(a, b, r1, r2) {
  const ba = V.sub(b, a), l2 = V.dot(ba, ba), rr = r1 - r2, a2 = l2 - rr * rr, il2 = 1 / l2;
  return (x, y, z) => {
    const pa = [x - a[0], y - a[1], z - a[2]];
    const yv = V.dot(pa, ba), zv = yv - l2;
    const xv = [pa[0] * l2 - ba[0] * yv, pa[1] * l2 - ba[1] * yv, pa[2] * l2 - ba[2] * yv];
    const x2 = V.dot(xv, xv), y2 = yv * yv * l2, z2 = zv * zv * l2;
    const k = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zv) * a2 * z2 > k) return Math.sqrt(x2 + z2) * il2 - r2;
    if (Math.sign(yv) * a2 * y2 < k) return Math.sqrt(x2 + y2) * il2 - r1;
    return (Math.sqrt(x2 * a2 * il2) + yv * rr) * il2 - r1;
  };
}
export const capsule = (a, b, r) => roundCone(a, b, r, r);
// segment param t of point projected onto a->b
export function segT(a, b) { const ba = V.sub(b, a), l2 = V.dot(ba, ba); return (x, y, z) => clamp(((x - a[0]) * ba[0] + (y - a[1]) * ba[1] + (z - a[2]) * ba[2]) / l2, 0, 1); }
export function roundBox(c, h, r) {
  return (x, y, z) => {
    const qx = Math.abs(x - c[0]) - h[0] + r, qy = Math.abs(y - c[1]) - h[1] + r, qz = Math.abs(z - c[2]) - h[2] + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  };
}
// frame helper: returns fn that maps world point into local frame (origin o, orthonormal axes X,Y,Z)
export function toLocal(o, X, Y, Z) { return (x, y, z) => { const p = [x - o[0], y - o[1], z - o[2]]; return [V.dot(p, X), V.dot(p, Y), V.dot(p, Z)]; }; }
export function inFrame(o, X, Y, Z, f) { const L = toLocal(o, X, Y, Z); return (x, y, z) => { const p = L(x, y, z); return f(p[0], p[1], p[2]); }; }

// value noise (deterministic)
function hash3(i, j, k) { let h = (i * 374761393 + j * 668265263 + k * 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h & 0xffffff) / 0xffffff; }
export function vnoise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), fx = x - i, fy = y - j, fz = z - k;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t;
  return L(L(L(hash3(i, j, k), hash3(i + 1, j, k), u), L(hash3(i, j + 1, k), hash3(i + 1, j + 1, k), u), v),
    L(L(hash3(i, j, k + 1), hash3(i + 1, j, k + 1), u), L(hash3(i, j + 1, k + 1), hash3(i + 1, j + 1, k + 1), u), v), w) * 2 - 1;
}
export function fbm(x, y, z, o = 3) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s; }

// Surface nets. f: sdf, bbox [[x0,y0,z0],[x1,y1,z1]], h: cell size. Returns {pos:Float32Array, nrm, idx:Uint32Array}
export function mesh(f, bbox, h, { project = 2, block = 8 } = {}) {
  const [lo, hi] = bbox;
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 1, ny = Math.ceil((hi[1] - lo[1]) / h) + 1, nz = Math.ceil((hi[2] - lo[2]) / h) + 1;
  const N = nx * ny * nz; const val = new Float32Array(N); const at = (i, j, k) => i + nx * (j + ny * k);
  // coarse pass
  const B = block, bh = B * h, cr = bh * 0.9;
  for (let K = 0; K < nz; K += B) for (let J = 0; J < ny; J += B) for (let I = 0; I < nx; I += B) {
    const cx = lo[0] + (I + B / 2) * h, cy = lo[1] + (J + B / 2) * h, cz = lo[2] + (K + B / 2) * h;
    const d = f(cx, cy, cz);
    const i1 = Math.min(nx, I + B + 1), j1 = Math.min(ny, J + B + 1), k1 = Math.min(nz, K + B + 1);
    if (Math.abs(d) > cr + 2 * h) { for (let k = K; k < k1; k++) for (let j = J; j < j1; j++) for (let i = I; i < i1; i++) val[at(i, j, k)] = d; continue; }
    for (let k = K; k < k1; k++) for (let j = J; j < j1; j++) for (let i = I; i < i1; i++) val[at(i, j, k)] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  }
  // vertices per cell
  const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1); const cat = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
  const P = []; const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const co = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const cv = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let m = 0; for (let c = 0; c < 8; c++) { cv[c] = val[at(i + co[c][0], j + co[c][1], k + co[c][2])]; if (cv[c] < 0) m |= 1 << c; }
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of E) { const da = cv[a], db = cv[b]; if ((da < 0) === (db < 0)) continue; const t = da / (da - db);
      sx += co[a][0] + (co[b][0] - co[a][0]) * t; sy += co[a][1] + (co[b][1] - co[a][1]) * t; sz += co[a][2] + (co[b][2] - co[a][2]) * t; n++; }
    cellV[cat(i, j, k)] = P.length / 3; P.push(lo[0] + (i + sx / n) * h, lo[1] + (j + sy / n) * h, lo[2] + (k + sz / n) * h);
  }
  const I = [];
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const d0 = val[at(i, j, k)] < 0;
    // x edge (i,j,k)-(i+1,j,k): cells around: (i,j-1,k-1),(i,j,k-1),(i,j,k),(i,j-1,k)
    if (i < nx - 1 && d0 !== (val[at(i + 1, j, k)] < 0)) quad(cat(i, j - 1, k - 1), cat(i, j, k - 1), cat(i, j, k), cat(i, j - 1, k), d0);
    if (j < ny - 1 && d0 !== (val[at(i, j + 1, k)] < 0)) quad(cat(i - 1, j, k - 1), cat(i - 1, j, k), cat(i, j, k), cat(i, j, k - 1), d0);
    if (k < nz - 1 && d0 !== (val[at(i, j, k + 1)] < 0)) quad(cat(i - 1, j - 1, k), cat(i, j - 1, k), cat(i, j, k), cat(i - 1, j, k), d0);
  }
  function quad(a, b, c, d, flip) {
    a = cellV[a]; b = cellV[b]; c = cellV[c]; d = cellV[d]; if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) I.push(a, b, c, a, c, d); else I.push(a, c, b, a, d, c);
  }
  const pos = new Float32Array(P), nrm = new Float32Array(P.length); const e = h * 0.5;
  for (let v = 0; v < pos.length; v += 3) {
    let x = pos[v], y = pos[v + 1], z = pos[v + 2], g;
    for (let it = 0; it <= project; it++) {
      const d = f(x, y, z);
      g = [f(x + e, y, z) - f(x - e, y, z), f(x, y + e, z) - f(x, y - e, z), f(x, y, z + e) - f(x, y, z - e)];
      const gl = Math.hypot(...g) || 1; g = [g[0] / gl, g[1] / gl, g[2] / gl];
      if (it < project) { const s = clamp(d, -h, h); x -= g[0] * s; y -= g[1] * s; z -= g[2] * s; }
    }
    pos[v] = x; pos[v + 1] = y; pos[v + 2] = z; nrm[v] = g[0]; nrm[v + 1] = g[1]; nrm[v + 2] = g[2];
  }
  const idx = new Uint32Array(I);
  for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const u = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], w = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const cr2 = V.cross(u, w);
    if (cr2[0] * (nrm[a] + nrm[b] + nrm[c]) + cr2[1] * (nrm[a + 1] + nrm[b + 1] + nrm[c + 1]) + cr2[2] * (nrm[a + 2] + nrm[b + 2] + nrm[c + 2]) < 0) { const s = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s; } }
  return { pos, nrm, idx, stats: { nx, ny, nz, verts: pos.length / 3, tris: idx.length / 3 } };
}

// Laplacian-ish smoothing of normals across shared vertices (optional)
export function smoothPositions(m, iters = 1, lambda = 0.5) {
  const n = m.pos.length / 3; const nb = Array.from({ length: n }, () => new Set());
  for (let t = 0; t < m.idx.length; t += 3) { const a = m.idx[t], b = m.idx[t + 1], c = m.idx[t + 2]; nb[a].add(b).add(c); nb[b].add(a).add(c); nb[c].add(a).add(b); }
  for (let it = 0; it < iters; it++) { const np = new Float32Array(m.pos);
    for (let v = 0; v < n; v++) { let sx = 0, sy = 0, sz = 0, c = 0; for (const u of nb[v]) { sx += m.pos[u * 3]; sy += m.pos[u * 3 + 1]; sz += m.pos[u * 3 + 2]; c++; }
      if (!c) continue; np[v * 3] += (sx / c - m.pos[v * 3]) * lambda; np[v * 3 + 1] += (sy / c - m.pos[v * 3 + 1]) * lambda; np[v * 3 + 2] += (sz / c - m.pos[v * 3 + 2]) * lambda; }
    m.pos = np; }
}
