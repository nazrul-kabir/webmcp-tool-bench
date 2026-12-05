// Lint the WebMCP tools a page registers.
//   node scripts/lint.mjs                      → lints the demo shop (both designs)
//   node scripts/lint.mjs https://example.com  → lints any page (needs Chromium with WebMCP)
//   flags: --json  --fail-on=error|warn|never (default error) --wait=ms
import { createRequire } from 'node:module';
import { lintTools } from '../extension/src/lint.js';
import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const args = process.argv.slice(2);
const opt = (k, d) => args.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? (args.includes(`--${k}`) || d);
const urls = args.filter(a => !a.startsWith('--'));
const failOn = opt('fail-on', 'error');
let server;
if (!urls.length) {
  server = await serve(0);
  const base = `http://localhost:${server.address().port}`;
  urls.push(`${base}/index.html?design=shaped`, `${base}/index.html?design=pleading`, `${base}/checkout.html`);
}

// Same snapshot as extension/src/content.js.
async function snapshot(page) {
  return page.evaluate(async () => {
    if (!document.modelContext) return null;
    const parse = v => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return v; } };
    return (await document.modelContext.getTools()).map(t => ({
      name: t.name, description: t.description || '', origin: t.origin,
      inputSchema: parse(t.inputSchema) ?? { type: 'object', properties: {} },
      annotations: t.annotations ? JSON.parse(JSON.stringify(t.annotations)) : null,
      declarative: !!document.querySelector(`form[toolname="${CSS.escape(t.name)}"]`),
    }));
  });
}

const browser = await chromium.launch({ args: ['--enable-features=WebMCP,WebMCPTesting'] });
const reports = [];
try {
  const page = await browser.newPage();
  for (const url of urls) {
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForTimeout(Number(opt('wait', 300)));
    const tools = await snapshot(page);
    reports.push(tools ? { url, tools: tools.length, ...lintTools(tools) } : { url, error: 'document.modelContext unavailable' });
  }
} finally { await browser.close(); server?.close(); }

if (opt('json', false)) console.log(JSON.stringify(reports, null, 2));
else for (const r of reports) {
  console.log(`\n${r.url}`);
  if (r.error) { console.log(`  ${r.error}`); continue; }
  console.log(`  score ${r.score}/100 · ${r.tools} tools · ${r.counts.error} error, ${r.counts.warn} warn, ${r.counts.info} info`);
  for (const x of r.findings) console.log(`  ${x.severity.padEnd(5)} ${x.rule.padEnd(26)} ${x.tool}: ${x.message}\n        fix: ${x.fix}`);
}
const bad = reports.some(r => r.error || (failOn === 'error' && r.counts.error) || (failOn === 'warn' && (r.counts.error || r.counts.warn)));
process.exit(failOn !== 'never' && bad ? 1 : 0);
