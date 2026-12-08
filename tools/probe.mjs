import puppeteer from 'puppeteer-core';
const variants = JSON.parse(process.argv[2]);
for (const v of variants) {
  const b = await puppeteer.launch({ executablePath: '/home/a/.local/archpkg/pacman/usr/bin/chromium', headless: 'new', args: ['--no-sandbox', ...v.args], env: { ...process.env, ...v.env } });
  const p = await b.newPage(); await p.goto('http://localhost:8972/probe.html'); await new Promise(r => setTimeout(r, 1500));
  console.log(JSON.stringify(v.args), await p.title()); await b.close();
}
