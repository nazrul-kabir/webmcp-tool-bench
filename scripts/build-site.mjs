// Bundle the live demo into dist/site/ (index.html, style.css, app.js): what's deployed to Vercel.
//   node scripts/build-site.mjs   (uses npx esbuild; no dependency added)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const out = new URL('../dist/site/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const esbuild = (...a) => execFileSync('npx', ['-y', 'esbuild@0.24', ...a], { stdio: 'inherit' });
esbuild('site/app.js', '--bundle', '--format=esm', '--minify', '--charset=utf8', `--outfile=${out}app.js`);
esbuild('site/style.css', '--minify', `--outfile=${out}style.css`);
writeFileSync(`${out}index.html`, readFileSync('site/index.html', 'utf8')
  .replace('/site/style.css', '/style.css').replace('/site/app.js', '/app.js')
  .replace('href="/demo-shop/index.html"', 'href="https://github.com/nazrul-kabir/webmcp-tool-bench/tree/main/demo-shop"'));
console.log(`built ${out}`);
