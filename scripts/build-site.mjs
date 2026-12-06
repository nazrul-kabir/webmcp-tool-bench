// Bundle the live demo into dist/site/: what's deployed to Vercel.
//   index.html + home.js   plain-language homepage ("you're the shopper")
//   check.html + check.js  store checker page (calls /api/check)
//   dev.html + app.js      developer page (full race playground, lint, results)
//   style.css              shared
//   node scripts/build-site.mjs   (uses npx esbuild; no dependency added)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const out = new URL('../dist/site/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const esbuild = (...a) => execFileSync('npx', ['-y', 'esbuild@0.24', ...a], { stdio: 'inherit' });
const exists = f => { try { readFileSync(f); return true; } catch { return false; } };
for (const js of ['app', 'home', 'check'].filter(n => exists(`site/${n}.js`))) esbuild(`site/${js}.js`, '--bundle', '--format=esm', '--minify', '--charset=utf8', `--outfile=${out}${js}.js`);
esbuild('site/style.css', '--minify', `--outfile=${out}style.css`);
for (const page of ['index', 'dev', 'check'].filter(n => exists(`site/${n}.html`))) {
  writeFileSync(`${out}${page}.html`, readFileSync(`site/${page}.html`, 'utf8')
    .replaceAll('/site/check.html', '/check').replaceAll('/site/dev.html', '/dev').replaceAll('/site/', '/')
    .replace('href="/demo-shop/index.html"', 'href="https://github.com/nazrul-kabir/webmcp-tool-bench/tree/main/demo-shop"'));
}
console.log(`built ${out}`);
