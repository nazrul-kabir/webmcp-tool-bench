import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import http from 'node:http'; import { readFile, mkdir } from 'node:fs/promises'; import { join, extname } from 'node:path';
const dir = new URL('.', import.meta.url).pathname;
const types = { '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' };
const srv = http.createServer(async (q, r) => { try { const p = join(dir, decodeURIComponent(q.url.split('?')[0])); r.writeHead(200, { 'content-type': types[extname(p)] || 'application/octet-stream' }).end(await readFile(p)); } catch { r.writeHead(404).end(); } });
await new Promise(r => srv.listen(8811, r));
const [mode, ...rest] = process.argv.slice(2);
const b = await chromium.launch();
const pg = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: mode === 'all' ? 1.5 : (rest.includes('--hi') ? 1.5 : 1) });
await pg.goto('http://127.0.0.1:8811/video.html'); await pg.evaluate(() => document.fonts.ready);
if (mode === 'all') {
  await mkdir(join(dir, 'frames'), { recursive: true });
  const N = 24 * 30;
  for (let f = 0; f < N; f++) { await pg.evaluate(t => window.seek(t), f / 30); await pg.screenshot({ path: join(dir, 'frames', `f${String(f).padStart(4, '0')}.png`) }); if (f % 60 === 0) console.log(f); }
} else {
  await mkdir(join(dir, 'stills'), { recursive: true });
  for (const t of rest.filter(x => !x.startsWith('--'))) { await pg.evaluate(t => window.seek(t), +t); await pg.screenshot({ path: join(dir, 'stills', `t${(+t).toFixed(2)}.png`) }); }
}
await b.close(); srv.close();
