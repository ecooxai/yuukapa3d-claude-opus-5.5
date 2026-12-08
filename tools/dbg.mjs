// node tools/dbg.mjs "<js expr run after ready>" out.png
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/home/a/.local/archpkg/pacman/usr/bin/chromium', headless: 'new',
  args: ['--no-sandbox', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist', '--enable-features=Vulkan', '--use-angle=gl-egl'],
  env: { ...process.env, VK_DRIVER_FILES: '/usr/share/vulkan/icd.d/intel_icd.json' } });
const p = await b.newPage(); await p.setViewport({ width: 920, height: 1220 });
p.on('console', (m) => console.log('console:', m.text().slice(0, 300))); p.on('pageerror', (e) => console.log('err', e.message));
await p.goto(`http://localhost:8972/index.html?manual&noui&mode=pose&backend=${process.env.BACKEND || 'webgpu'}`);
await p.waitForFunction('window.__ready || window.__error', { timeout: 60000 });
const r = await p.evaluate(process.argv[2] || '0'); console.log('result:', JSON.stringify(r)?.slice(0, 2000));
if (process.argv[3]) { await p.evaluate('window.__render()'); await (await p.$('#view')).screenshot({ path: process.argv[3] }); }
await b.close();
