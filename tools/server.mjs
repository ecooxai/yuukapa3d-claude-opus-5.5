// Static dev server for src/ (or DIR env) on :8972
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', process.env.DIR || 'src');
const PORT = Number(process.env.PORT || 8972);
const T = { '.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.png':'image/png', '.jpg':'image/jpeg', '.json':'application/json', '.bin':'application/octet-stream', '.mp4':'video/mp4' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, path.normalize(p)); if (!f.startsWith(ROOT)) return res.writeHead(403).end();
  fs.stat(f, (e, st) => { if (e || !st.isFile()) return res.writeHead(404).end('nf');
    res.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(res); });
}).listen(PORT, () => console.log('serving', ROOT, 'on', PORT));
