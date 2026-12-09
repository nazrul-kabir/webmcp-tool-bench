// /check page: renders each report state from /api/check (mocked here with reports built by checker/report.mjs), on desktop
// and iPhone. The Shopify fixture is a real scan of a standard Shopify store's public tool list (Dec 6, 2026).
//   node --test eval/check-page.test.mjs        (SHOTS=dir to save screenshots)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { buildReport } from '../checker/report.mjs';
import { serve } from '../scripts/serve.mjs';
const pw = createRequire(import.meta.url)('playwright');

const shop = JSON.parse(readFileSync(new URL('./fixtures/shopify-store-scan.json', import.meta.url)));
const appTool = { name: 'add_gift_wrap', description: 'Add gift wrap. <img src=x onerror="window.pwned=1">', inputSchema: { type: 'object', properties: { quantity: { type: 'number' } } }, annotations: null };
const REPORTS = {
  'shopify.example': buildReport({ ...shop, url: 'https://shopify.example/' }),
  'withapp.example': buildReport({ ...shop, url: 'https://withapp.example/', tools: [...shop.tools, appTool],
    product: { url: 'https://withapp.example/products/tee', via: 'browser', tools: [...shop.tools, { name: 'show_size_chart', description: 'Show the size chart.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }], signals: { productData: true } } }),
  'partly.example': buildReport({ ...shop, url: 'https://partly.example/', tools: [] }),
  'plain.example': buildReport({ url: 'https://plain.example/', tools: [], webmcp: true, signals: { shopify: false, productData: false }, robots: { blocked: ['GPTBot', 'ClaudeBot'], everyoneBlocked: false }, ucp: null, timings: { total: 4200 } }),
  'walled.example': buildReport({ ...shop, url: 'https://walled.example/', tools: [], signals: { ...shop.signals, httpStatus: 429, title: 'Security Checkpoint' } }),
};
const ERRORS = { 'localhost': [400, 'That address points inside a private network, so we can’t check it.'], 'busy.example': [429, 'You’ve run a lot of checks in a short time.'] };

test('/check renders every state, safely, on desktop and iPhone', async t => {
  const site = await serve(0, 'site');
  const base = `http://127.0.0.1:${site.address().port}`;
  const browser = await pw.chromium.launch();
  const apiHits = [];
  try {
    for (const [label, ctxOpts] of [['desktop', { viewport: { width: 1280, height: 900 } }], ['iphone', { ...pw.devices['iPhone 13'] }]]) {
      const ctx = await browser.newContext(ctxOpts);
      await ctx.route('**/api/check?*', route => {
        const u = new URL(route.request().url()).searchParams.get('url');
        apiHits.push(u);
        const key = u.replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/^www\./, '');
        const [status, body] = REPORTS[key] ? [200, REPORTS[key]] : ERRORS[key] ? [ERRORS[key][0], { error: ERRORS[key][1] }] : [502, { error: 'We couldn’t open that page.' }];
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      });
      const page = await ctx.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      const shot = async name => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${label}-${name}.png`, fullPage: true }); };

      await t.test(`${label}: a shared link runs the check by itself; standard Shopify store gets an A with nothing to fix`, async () => {
        await page.goto(`${base}/site/check.html?url=shopify.example`);
        await page.locator('.reporthead h2').waitFor();
        assert.match(await page.locator('.badge').textContent(), /^A$/);
        assert.match(await page.locator('.reporthead h2').textContent(), /Grade A, with one known gap from Shopify/);
        assert.match(await page.locator('.report').textContent(), /⚠ Doesn’t check whether the cart changed/);
        assert.match(await page.locator('.report').textContent(), /couldn’t find a product page/);
        assert.match(await page.locator('.report').textContent(), /Nothing for you to fix/);
        assert.match(await page.locator('.report').textContent(), /Comes from Shopify/);
        assert.equal(await page.locator('.toollist li').count(), 12);
        assert.equal(await page.inputValue('#url'), 'shopify.example');
        await shot('shopify');
      });
      await t.test(`${label}: an owner-added tool is "yours", and its text is shown, not run`, async () => {
        await page.fill('#url', 'withapp.example'); await page.click('#go');
        await page.waitForFunction(() => document.querySelector('.reporthead h2')?.textContent.startsWith('Grade') && location.search.includes('withapp'));
        const yours = await page.locator('.rsec').first().textContent();
        assert.match(yours, /What to fix/); assert.doesNotMatch(yours, /Nothing for you to fix/);
        assert.equal(await page.evaluate(() => window.pwned), undefined);
        assert.equal(await page.locator('.toollist img').count(), 0);
        assert.match(await page.locator('.toollist').textContent(), /show_size_chartlooks onlyproduct page only/);
        assert.match(await page.locator('.report').textContent(), /Your product page \(\/products\/tee\) describes the product/);
        assert.match(await page.locator('.meta').textContent(), /homepage \+ a product page/);
        await page.locator('.devlist summary').click();
        assert.ok(await page.locator('.devlist li').count() > 0);
        await shot('withapp');
      });
      for (const [host, re, name] of [['partly.example', /Partly ready/, 'partly'], ['plain.example', /Not ready/, 'notready'], ['walled.example', /blocked our checker/, 'blocked']]) {
        await t.test(`${label}: ${name} state`, async () => {
          await page.goto(`${base}/site/check.html?url=${host}`);
          await page.locator('.reporthead h2').waitFor();
          assert.match(await page.locator('.reporthead h2').textContent(), re);
          if (name === 'notready') assert.match(await page.locator('.report').textContent(), /blocks some AI assistants: GPTBot, ClaudeBot/);
          await shot(name);
        });
      }
      await t.test(`${label}: refused address and rate limit show a plain message`, async () => {
        for (const host of ['localhost', 'busy.example']) {
          await page.goto(`${base}/site/check.html?url=${host}`);
          await page.locator('.state-error').waitFor();
          assert.match(await page.locator('.state-error .line').textContent(), host === 'localhost' ? /private network/ : /lot of checks/);
        }
        await shot('error');
      });
      await t.test(`${label}: the homepage box opens the checker`, async () => {
        await page.goto(`${base}/`);
        await page.fill('.owners .checkform input', 'shopify.example');
        await page.click('.owners .checkform button');
        await page.locator('.reporthead h2').waitFor();
        assert.match(page.url(), /check\.html\?url=shopify\.example/);
      });
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); site.close(); }
});
