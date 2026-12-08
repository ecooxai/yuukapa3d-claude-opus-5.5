// Showcase clip renderer: node tools/clip.mjs <outDir> <W> <H> [sec=30] [fps=30]
// Deterministic: steps the sim with __step(1/fps) in walk mode and drives the camera directly from the
// character's root (front -> 3/4 -> side -> slow 360 orbit -> back to 3/4, loops seamlessly at 30 s).
// Frames are written as <outDir>/f00000.jpg ... Capture method: env CAPTURE=dataurl (default, canvas.toDataURL
// in the same task as the render) | cdp (Page.captureScreenshot clipped to the canvas). JPEG quality: env Q (0.9).
// Logs timing + 1 s CPU/RAM samples as one JSON line to agent/perf.log.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [outDir, W, H, SEC = '30', FPS = '30'] = process.argv.slice(2);
if (!outDir || !W || !H) { console.log('usage: node tools/clip.mjs <outDir> <W> <H> [sec=30] [fps=30]'); process.exit(1); }
const w = +W, h = +H, fps = +FPS, N = Math.round(+SEC * fps), dt = 1 / fps;
const CAPTURE = process.env.CAPTURE || 'dataurl', Q = +(process.env.Q || 0.9);
fs.mkdirSync(outDir, { recursive: true });

// CPU / RAM monitor (1 s), same as tools/shot.mjs
const mon = []; let prev = os.cpus().map((c) => c.times);
const timer = setInterval(() => {
  const cur = os.cpus().map((c) => c.times); let idle = 0, tot = 0;
  cur.forEach((t, i) => { const p = prev[i]; const d = (k) => t[k] - p[k]; const all = d('user') + d('nice') + d('sys') + d('idle') + d('irq'); tot += all; idle += d('idle'); });
  prev = cur; mon.push({ t: Date.now(), cpu: +(100 * (1 - idle / tot)).toFixed(1), memUsedGB: +((os.totalmem() - os.freemem()) / 2 ** 30).toFixed(2) });
}, 1000);

const t0 = Date.now();
const b = await puppeteer.launch({
  executablePath: '/home/a/.local/archpkg/pacman/usr/bin/chromium', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=gl-egl', `--window-size=${w + 20},${h + 20}`],
  env: { ...process.env, VK_DRIVER_FILES: '/usr/share/vulkan/icd.d/intel_icd.json' },
});
const page = await b.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
// viewport >= 900 wide so the canvas is shown at full size (main.js halves it below 900 px)
await page.setViewport({ width: Math.max(w, 900) + 20, height: h + 20, deviceScaleFactor: 1 });
await page.goto(`http://localhost:${process.env.PORT || 8972}/index.html?manual&noui&backend=webgpu&mode=walk&res=${w}x${h}`, { waitUntil: 'load' });
await page.waitForFunction('window.__ready || window.__error', { timeout: 120000 });
const err = await page.evaluate('window.__error');
if (err) { console.log('ERROR', err); await b.close(); clearInterval(timer); process.exit(2); }
const tLoad = Date.now();

// Install the choreography in the page. Camera azimuth is relative to the character's facing (0 = front).
await page.evaluate((w, h) => {
  const { THREE, camera, ch } = window.__three;
  const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };
  const portrait = h > w;
  window.__cam = (t) => {
    const ph = t % 30;
    // relative yaw: 3/4 (0.6) -> front -> side -> 360 orbit (ends on side again) -> 3/4 (matches t=0)
    const rel = 0.6 - 0.6 * sm(2.5, 5.5, ph) + (Math.PI / 2) * sm(8.5, 11.5, ph)
      + 2 * Math.PI * sm(14, 27, ph) + (0.6 + 2 * Math.PI - Math.PI / 2 - 2 * Math.PI) * sm(27, 30, ph);
    const pitch = 0.07 + 0.08 * Math.sin((ph / 30) * 2 * Math.PI) ** 2;
    const dist = (portrait ? 4.1 : 4.0) + 0.3 * sm(14, 16, ph) - 0.3 * sm(26, 28, ph);
    const tgt = ch.root.position.clone().add(new THREE.Vector3(0, 0.95, 0));
    const yaw = ch.root.rotation.y + rel, cp = Math.cos(pitch);
    camera.position.set(tgt.x + dist * cp * Math.sin(yaw), tgt.y + dist * Math.sin(pitch), tgt.z + dist * cp * Math.cos(yaw));
    camera.lookAt(tgt);
  };
  window.__frame = (t, dt, q, grab) => {
    window.__step(dt, 1); window.__cam(t); window.__render();
    return grab ? document.querySelector('#view').toDataURL('image/jpeg', q) : true;
  };
}, w, h);

const cdp = await page.createCDPSession();
const box = await (await page.$('#view')).boundingBox();
const writes = [];
for (let i = 0; i < N; i++) {
  const f = path.join(outDir, `f${String(i).padStart(5, '0')}.jpg`);
  const t = i * dt;
  if (CAPTURE === 'dataurl') {
    const url = await page.evaluate((t, dt, q) => window.__frame(t, dt, q, true), t, dt, Q);
    writes.push(fs.promises.writeFile(f, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')));
  } else {
    await page.evaluate((t, dt) => window.__frame(t, dt, 0, false), t, dt);
    const r = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: Math.round(Q * 100), optimizeForSpeed: true,
      clip: { x: box.x, y: box.y, width: w, height: h, scale: 1 } });
    writes.push(fs.promises.writeFile(f, Buffer.from(r.data, 'base64')));
  }
  if (writes.length > 64) await Promise.all(writes.splice(0));
  if (i % 150 === 0) console.log(`${i}/${N} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}
await Promise.all(writes);
await b.close(); clearInterval(timer);
const dur = (Date.now() - t0) / 1000, render = (Date.now() - tLoad) / 1000;
const maxCpu = Math.max(...mon.map((m) => m.cpu), 0), maxMem = Math.max(...mon.map((m) => m.memUsedGB), 0);
const rec = { when: new Date().toISOString(), tool: 'clip', out: outDir, size: `${w}x${h}`, frames: N, capture: CAPTURE, q: Q,
  seconds: dur, renderSeconds: render, fps: +(N / render).toFixed(2), maxCpu, maxMem, samples: mon.length };
console.log(JSON.stringify(rec));
fs.appendFileSync('agent/perf.log', JSON.stringify(rec) + '\n');
if (dur > 300) console.log('WARNING: clip run exceeded 5 minutes - try CAPTURE=cdp, lower Q, or fewer fps');
