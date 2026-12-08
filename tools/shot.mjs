// Headless screenshots: node tools/shot.mjs [outPrefix] [jobs.json]
// jobs: [{name, view, mode:'pose'|'inplace'|'walk', phase, steps, w, h, dist, y}]  default = 4 views in pose mode.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import os from 'node:os';
import { execSync } from 'node:child_process';

const out = process.argv[2] || 'shots/s';
const jobs = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : [
  { name: 'front', view: 'front' }, { name: 'left', view: 'left' }, { name: 'back', view: 'back' }, { name: 'q34', view: 'q34' },
];
const backend = process.env.BACKEND || 'webgpu';
const URL0 = `http://localhost:${process.env.PORT || 8972}/index.html?manual&noui&backend=${backend}`;
fs.mkdirSync(out.split('/').slice(0, -1).join('/') || '.', { recursive: true });

// CPU / RAM monitor (1 s)
const mon = []; let prev = os.cpus().map((c) => c.times);
const timer = setInterval(() => {
  const cur = os.cpus().map((c) => c.times); let idle = 0, tot = 0;
  cur.forEach((t, i) => { const p = prev[i]; const d = (k) => t[k] - p[k]; const all = d('user') + d('nice') + d('sys') + d('idle') + d('irq'); tot += all; idle += d('idle'); });
  prev = cur; mon.push({ t: Date.now(), cpu: +(100 * (1 - idle / tot)).toFixed(1), memUsedGB: +((os.totalmem() - os.freemem()) / 2 ** 30).toFixed(2) });
}, 1000);

const t0 = Date.now();
const b = await puppeteer.launch({
  executablePath: '/home/a/.local/archpkg/pacman/usr/bin/chromium', headless: 'new', protocolTimeout: 600000,
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=gl-egl', '--window-size=1000,1300'],
  env: { ...process.env, VK_DRIVER_FILES: '/usr/share/vulkan/icd.d/intel_icd.json' },
});
const page = await b.newPage();
const logs = [];
page.on('console', (m) => logs.push(m.type() + ': ' + m.text()));
page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
let lastSize = '';
for (const j of jobs) {
  const w = j.w || 900, h = j.h || 1200; const size = `${w}x${h}`;
  if (size !== lastSize || j.reload) {
    await page.setViewport({ width: Math.max(w, 900) + 20, height: h + 20 });
    await page.goto(`${URL0}&res=${size}&mode=${j.mode || 'pose'}`, { waitUntil: 'load' });
    await page.waitForFunction('window.__ready || window.__error', { timeout: 120000 }).catch(() => {});
    const err = await page.evaluate('window.__error');
    if (err) { console.log('ERROR', err); break; }
    lastSize = size;
  }
  const t1 = Date.now();
  await page.evaluate((j) => {
    const mode = j.mode || 'pose';
    if (mode === 'pose') window.__pose(j.phase ?? 0.13); else { window.__mode(mode); if (j.phase !== undefined) window.__phase(j.phase); }
    window.__step(1 / 60, 1);
    window.__setView(j.view || 'front', { dist: j.dist, y: j.y, yaw: j.yaw, pitch: j.pitch });
    window.__step(1 / 60, j.steps ?? 120);
    if (j.view) window.__setView(j.view, { dist: j.dist, y: j.y, yaw: j.yaw, pitch: j.pitch });
    window.__step(0, 1);
    window.__render();
  }, j);
  const el = await page.$('#view');
  await el.screenshot({ path: `${out}_${j.name}.png` });
  console.log(`${j.name}: ${Date.now() - t1} ms`);
}
const info = await page.evaluate('window.__info && window.__info()').catch(() => null);
await b.close(); clearInterval(timer);
const dur = (Date.now() - t0) / 1000;
const maxCpu = Math.max(...mon.map((m) => m.cpu), 0), maxMem = Math.max(...mon.map((m) => m.memUsedGB), 0);
console.log(JSON.stringify({ info, seconds: dur, maxCpu, maxMemGB: maxMem }));
if (logs.length) console.log(logs.filter((l) => !l.includes('THREE.WebGPURenderer: WebGPU is not available')).slice(0, 30).join('\n'));
fs.appendFileSync('agent/perf.log', JSON.stringify({ when: new Date().toISOString(), tool: 'shot', out, jobs: jobs.length, seconds: dur, maxCpu, maxMem, samples: mon.length }) + '\n');
if (dur > 300) console.log('WARNING: shot run exceeded 5 minutes');
