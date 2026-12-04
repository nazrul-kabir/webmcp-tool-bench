// Re-runs the feasibility probes from docs/02-feasibility.md against the local Chromium.
// Usage: node scripts/probe-webmcp.mjs
import { createRequire } from 'node:module';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { chromium } = createRequire(import.meta.url)('playwright');
const FLAGS = ['--enable-features=WebMCP,WebMCPTesting'];
const route = (ctx, pages) => ctx.route('https://probe.test/**', r => {
  const path = new URL(r.request().url()).pathname;
  r.fulfill({ contentType: 'text/html', body: pages[path] ?? '<p>404</p>' });
});

console.log('## 1. flags');
for (const args of [[], ['--enable-experimental-web-platform-features'], FLAGS]) {
  const b = await chromium.launch({ args });
  const p = await b.newPage();
  await route(p, { '/': '<p>x</p>' });
  await p.goto('https://probe.test/');
  console.log(JSON.stringify(args), await p.evaluate(() => ({
    document: typeof document.modelContext, navigator: typeof navigator.modelContext,
    methods: document.modelContext ? Object.getOwnPropertyNames(Object.getPrototypeOf(document.modelContext)) : null,
    promptApi: typeof self.LanguageModel,
  })));
  await b.close();
}

console.log('\n## 2. content script, navigation, declarative');
const ext = mkdtempSync(join(tmpdir(), 'webmcp-probe-'));
writeFileSync(join(ext, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'probe', version: '1', host_permissions: ['https://probe.test/*'], content_scripts: [{ matches: ['https://probe.test/*'], js: ['cs.js'] }] }));
writeFileSync(join(ext, 'cs.js'), `(async () => { const o = { isolatedSees: typeof document.modelContext };
  try { const t = await document.modelContext.getTools(); o.tools = t.map(x => x.name);
    o.exec = await document.modelContext.executeTool(t.find(x => x.name === 'echo'), { msg: 'from content script' }); } catch (e) { o.err = String(e); }
  document.documentElement.dataset.probe = JSON.stringify(o); })();`);
const ctx = await chromium.launchPersistentContext('', { channel: 'chromium', args: [...FLAGS, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`] });
await route(ctx, {
  '/': `<form toolname="subscribe" tooldescription="Subscribe"><input name="email" type="email" required></form>
    <script>document.modelContext.registerTool({ name: 'echo', description: 'Echo', inputSchema: { type: 'object', properties: { msg: { type: 'string' } } },
      annotations: { readOnlyHint: true }, execute: async ({ msg }) => ({ content: [{ type: 'text', text: 'echo:' + msg }] }) });</script><a href="/next">next</a>`,
  '/next': '<p>next page</p>',
});
const p = await ctx.newPage();
await p.goto('https://probe.test/');
console.log('page world:', await p.evaluate(async () => {
  const tools = await document.modelContext.getTools();
  const echo = tools.find(t => t.name === 'echo'), form = tools.find(t => t.name === 'subscribe');
  let declarative; try { declarative = await document.modelContext.executeTool(form, { email: 'a@b.co' }); } catch (e) { declarative = String(e); }
  return { names: tools.map(t => t.name), keys: Object.keys(echo), exec: await document.modelContext.executeTool(echo, { msg: 'hi' }), annotations: echo.annotations, declarative };
}));
await p.waitForFunction(() => document.documentElement.dataset.probe, null, { timeout: 8000 }).catch(() => {});
console.log('isolated content script:', await p.evaluate(() => document.documentElement.dataset.probe));
await p.click('a'); await p.waitForURL('**/next');
console.log('tools after navigation:', await p.evaluate(async () => (await document.modelContext.getTools()).map(t => t.name)));
console.log('Prompt API availability:', await p.evaluate(async () => { try { return await LanguageModel.availability(); } catch (e) { return String(e); } }));
await ctx.close();
