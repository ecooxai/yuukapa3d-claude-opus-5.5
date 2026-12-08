// Procedural canvas textures: face (eyes, brows, mouth, blush) and the cat-face pajama print.
import * as THREE from 'three/webgpu';

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.needsUpdate = true; return t;
}

// Face mapping (must match toon face shader): u = 0.5 + x / FACE_W, v = 0.5 + (y - FACE_Y) / FACE_W  (head-local metres)
export const FACE_W = 0.16, FACE_Y = 0.06;
const PX = 1024 / FACE_W; // pixels per metre
const fx = (x) => 512 + x * PX, fy = (y) => 1024 - (512 + (y - FACE_Y) * PX);

function drawEye(g, cx, cy, s, closed) {
  // s = +1 for character's left eye (viewer right), -1 for right eye. Eye drawn in head-local coords (metres).
  const W = 0.0275, Hh = 0.03; // eye size
  const X = (x) => fx(cx + x * s), Y = (y) => fy(cy + y);
  g.save();
  const K = 1.3; g.translate(fx(cx), fy(cy)); g.scale(K, K); g.translate(-fx(cx), -fy(cy)); // bigger anime eyes
  if (closed) {
    g.strokeStyle = '#2a1f45'; g.lineWidth = 0.0019 * PX; g.lineCap = 'round';
    g.beginPath(); g.moveTo(X(-W * 0.5), Y(0.0)); g.quadraticCurveTo(X(0), Y(-0.007), X(W * 0.55), Y(0.002)); g.stroke();
    g.restore(); return;
  }
  // eye opening shape (upper lid arc, lower lid softer)
  const top = (t) => [-W * 0.52 + t * W * 1.06, 0.0062 + Math.sin(t * Math.PI) * 0.0038 - t * 0.0006]; // heavy, slightly flat upper lid: sleepy half-lidded look
  g.beginPath();
  for (let i = 0; i <= 20; i++) { const [x, y] = top(i / 20); i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)); }
  g.quadraticCurveTo(X(W * 0.62), Y(-0.011), X(W * 0.05), Y(-0.0145));
  g.quadraticCurveTo(X(-W * 0.45), Y(-0.0135), X(-W * 0.52), Y(0.0058));
  g.closePath();
  g.fillStyle = '#fbfbff'; g.fill();
  g.save(); g.clip();
  // sclera shade under upper lid
  let gr = g.createLinearGradient(0, Y(0.016), 0, Y(0.0));
  gr.addColorStop(0, 'rgba(150,140,200,0.55)'); gr.addColorStop(1, 'rgba(150,140,200,0)'); g.fillStyle = gr; g.fillRect(X(-W), Y(0.02), (X(W) - X(-W)) * s, Y(-0.02) - Y(0.02));
  // iris
  const ix = X(0.0015), iy = Y(-0.0012), rx = 0.0124 * PX, ry = 0.0158 * PX;
  gr = g.createLinearGradient(0, iy - ry, 0, iy + ry);
  gr.addColorStop(0, '#24184f'); gr.addColorStop(0.3, '#4a32a6'); gr.addColorStop(0.68, '#7a62e6'); gr.addColorStop(1, '#c4b6ff');
  g.fillStyle = gr; g.beginPath(); g.ellipse(ix, iy, rx, ry, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#231a52'; g.lineWidth = 0.0009 * PX; g.stroke();
  // inner ring + pupil
  g.fillStyle = 'rgba(40,28,100,0.9)'; g.beginPath(); g.ellipse(ix, iy - ry * 0.12, rx * 0.46, ry * 0.5, 0, 0, Math.PI * 2); g.fill();
  gr = g.createRadialGradient(ix, iy + ry * 0.55, 1, ix, iy + ry * 0.4, rx * 0.9);
  gr.addColorStop(0, 'rgba(210,200,255,0.75)'); gr.addColorStop(1, 'rgba(210,200,255,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(ix, iy + ry * 0.45, rx * 0.8, ry * 0.45, 0, 0, Math.PI * 2); g.fill();
  // iris streaks
  g.strokeStyle = 'rgba(160,150,240,0.35)'; g.lineWidth = 0.0003 * PX;
  for (let a = 0; a < 14; a++) { const an = Math.PI * 0.15 + a / 13 * Math.PI * 0.7; g.beginPath(); g.moveTo(ix + Math.cos(an) * rx * 0.5, iy + Math.sin(an) * ry * 0.5); g.lineTo(ix + Math.cos(an) * rx * 0.92, iy + Math.sin(an) * ry * 0.92); g.stroke(); }
  // upper lid shadow on iris
  gr = g.createLinearGradient(0, Y(0.0125), 0, Y(0.0015));
  gr.addColorStop(0, 'rgba(25,15,60,0.85)'); gr.addColorStop(1, 'rgba(25,15,60,0)'); g.fillStyle = gr; g.fillRect(X(-W), Y(0.02), (X(W) - X(-W)) * s, Y(0.003) - Y(0.02));
  // highlights
  g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(X(-0.0035), Y(0.0042), 0.0024 * PX, 0.0031 * PX, -0.3 * s, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(X(0.0048), Y(-0.0062), 0.0011 * PX, 0.0011 * PX, 0, 0, Math.PI * 2); g.fill();
  g.globalAlpha = 0.6; g.beginPath(); g.ellipse(X(0.004), Y(0.0052), 0.0008 * PX, 0.0008 * PX, 0, 0, Math.PI * 2); g.fill(); g.globalAlpha = 1;
  g.restore();
  // upper lash line (thick, dark, with outer flick)
  g.fillStyle = '#231a3c';
  g.beginPath();
  for (let i = 0; i <= 24; i++) { const [x, y] = top(i / 24); const yy = y + 0.0007; i ? g.lineTo(X(x), Y(yy)) : g.moveTo(X(x - 0.0008), Y(yy - 0.0012)); }
  g.lineTo(X(W * 0.64), Y(0.0042)); g.lineTo(X(W * 0.58), Y(0.0062));
  for (let i = 24; i >= 0; i--) { const t = i / 24; const [x, y] = top(t); const th = 0.0024 + Math.sin(t * Math.PI) * 0.0009 + t * 0.0006; g.lineTo(X(x), Y(y + th)); }
  g.closePath(); g.fill();
  // little lashes at the outer corner
  g.strokeStyle = '#231a3c'; g.lineWidth = 0.0007 * PX; g.lineCap = 'round';
  for (const [a, b, c2, d] of [[0.5, 0.0072, 0.62, 0.0105], [0.42, 0.0095, 0.52, 0.0135]]) { g.beginPath(); g.moveTo(X(W * a), Y(b)); g.lineTo(X(W * c2), Y(d)); g.stroke(); }
  // lower lash hint
  g.strokeStyle = 'rgba(80,50,90,0.75)'; g.lineWidth = 0.0006 * PX;
  g.beginPath(); g.moveTo(X(W * 0.48), Y(-0.0085)); g.quadraticCurveTo(X(W * 0.3), Y(-0.0142), X(W * 0.02), Y(-0.0148)); g.stroke();
  // double eyelid crease
  g.strokeStyle = 'rgba(170,110,120,0.55)'; g.lineWidth = 0.00055 * PX;
  g.beginPath(); g.moveTo(X(-W * 0.2), Y(0.0165)); g.quadraticCurveTo(X(W * 0.2), Y(0.0195), X(W * 0.52), Y(0.0128)); g.stroke();
  g.restore();
}

export function makeFaceTextures() {
  const out = [];
  for (const closed of [false, true]) {
    const [c, g] = canvas(1024, 1024);
    g.clearRect(0, 0, 1024, 1024);
    // blush (soft) + hatch lines
    for (const s of [1, -1]) {
      const bx = fx(0.033 * s), by = fy(0.037);
      const gr = g.createRadialGradient(bx, by, 0, bx, by, 0.016 * PX);
      gr.addColorStop(0, 'rgba(255,120,140,0.42)'); gr.addColorStop(1, 'rgba(255,120,140,0)');
      g.fillStyle = gr; g.beginPath(); g.ellipse(bx, by, 0.019 * PX, 0.0115 * PX, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(235,90,120,0.55)'; g.lineWidth = 0.00045 * PX; g.lineCap = 'round';
      for (let i = -2; i <= 2; i++) { const x0 = bx + i * 0.0033 * PX; g.beginPath(); g.moveTo(x0 + 0.0016 * PX, by - 0.0028 * PX); g.lineTo(x0 - 0.0016 * PX, by + 0.0028 * PX); g.stroke(); }
    }
    // soft hair shadow cast by the bangs on the forehead (wavy lower edge, fades down toward the brows)
    {
      const gr = g.createLinearGradient(0, fy(0.122), 0, fy(0.1));
      gr.addColorStop(0, 'rgba(140,110,195,0.4)'); gr.addColorStop(1, 'rgba(150,118,200,0)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(fx(-0.07), fy(0.14));
      for (let i = 0; i <= 28; i++) { const x = -0.07 + i * 0.005; g.lineTo(fx(x), fy(0.103 + 0.004 * Math.sin(i * 1.9) + 0.002 * Math.sin(i * 4.3))); }
      g.lineTo(fx(0.07), fy(0.14)); g.closePath(); g.fill();
    }
    // eyes
    drawEye(g, 0.0285, 0.064, 1, closed); drawEye(g, -0.0285, 0.064, -1, closed);
    // brows (thin, slightly worried)
    g.strokeStyle = 'rgba(60,45,120,0.85)'; g.lineWidth = 0.0011 * PX; g.lineCap = 'round';
    for (const s of [1, -1]) { g.beginPath(); g.moveTo(fx(0.011 * s), fy(0.0968)); g.quadraticCurveTo(fx(0.025 * s), fy(0.0995), fx(0.042 * s), fy(0.0935)); g.stroke(); }
    // nose: tiny soft mark
    g.fillStyle = 'rgba(220,150,150,0.7)'; g.beginPath(); g.ellipse(fx(0.0012), fy(0.0425), 0.0011 * PX, 0.0008 * PX, 0, 0, Math.PI * 2); g.fill();
    // mouth: small, slightly pouty
    g.strokeStyle = '#8a4a55'; g.lineWidth = 0.0009 * PX; g.lineCap = 'round';
    g.beginPath(); g.moveTo(fx(-0.0042), fy(0.0235)); g.quadraticCurveTo(fx(0.0), fy(0.0247), fx(0.0045), fy(0.0233)); g.stroke();
    g.fillStyle = 'rgba(230,140,150,0.45)'; g.beginPath(); g.ellipse(fx(0), fy(0.0222), 0.0028 * PX, 0.0009 * PX, 0, 0, Math.PI * 2); g.fill();
    out.push(tex(c));
  }
  return out;
}

// Pajama print tile: white outlined cat faces with pink ears. Tile covers TILE metres.
export const TILE = 0.21;
export function makePrintTexture() {
  const [c, g] = canvas(512, 512);
  g.clearRect(0, 0, 512, 512);
  // channel encoding: R = white line, G = pink fill, B = white fill (eyes)
  const cat = (x, y, s, rot) => {
    g.save(); g.translate(x, y); g.rotate(rot); g.scale(s, s);
    // ears (pink fill)
    g.fillStyle = 'rgb(0,255,0)';
    for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * 30, -22); g.lineTo(d * 44, -58); g.lineTo(d * 10, -38); g.closePath(); g.fill(); }
    // head outline (white line)
    g.strokeStyle = 'rgb(255,0,0)'; g.lineWidth = 5; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-50, 0);
    g.bezierCurveTo(-52, -26, -47, -50, -46, -62); g.lineTo(-18, -42); g.bezierCurveTo(-6, -46, 6, -46, 18, -42); g.lineTo(46, -62);
    g.bezierCurveTo(47, -50, 52, -26, 50, 0); g.bezierCurveTo(50, 30, 28, 40, 0, 40); g.bezierCurveTo(-28, 40, -50, 30, -50, 0); g.closePath(); g.stroke();
    // eyes (white dots)
    g.fillStyle = 'rgb(0,0,255)'; for (const d of [-1, 1]) { g.beginPath(); g.arc(d * 20, 4, 6.5, 0, Math.PI * 2); g.fill(); }
    g.restore();
  };
  g.globalCompositeOperation = 'lighter';
  const P = [[128, 140, 1.7, -0.08], [384, 396, 1.7, 0.1], [384 - 512, 396, 1.7, 0.1], [384, 396 - 512, 1.7, 0.1], [384 - 512, 396 - 512, 1.7, 0.1], [128 + 512, 140, 1.7, -0.08], [128, 140 + 512, 1.7, -0.08]];
  for (const [x, y, s, r] of P) cat(x, y, s, r);
  return tex(c, { repeat: true, srgb: false });
}
