// Zero-dependency static server for demo-shop. localhost counts as a secure context, so WebMCP is available.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOTS = { shop: fileURLToPath(new URL('../demo-shop/', import.meta.url)), site: fileURLToPath(new URL('../', import.meta.url)) };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

// mode 'shop': demo-shop/ at /. mode 'site': repo root, with / → site/index.html (mirrors vercel.json).
export function serve(port = Number(process.env.PORT) || 8787, mode = 'shop') {
  const root = ROOTS[mode];
  const server = http.createServer(async (req, res) => {
    let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    if (mode === 'site' && path === '') path = 'site/index.html';
    if (path === '' || path.endsWith('/')) path += 'index.html';
    if (mode === 'site' && /^(node_modules|\.git)/.test(path)) { res.writeHead(404).end(); return; }
    if (path.includes('..')) { res.writeHead(400).end(); return; }
    try {
      const body = await readFile(join(root, path));
      res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise(r => server.listen(port, '127.0.0.1', () => r(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mode = process.argv.includes('--site') ? 'site' : 'shop';
  const s = await serve(undefined, mode);
  console.log(mode === 'site' ? `live demo on http://localhost:${s.address().port}/` : `demo-shop on http://localhost:${s.address().port}/  (?design=shaped|pleading)`);
}
