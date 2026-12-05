import pw from '/opt/node-tools/node_modules/playwright/index.js'; const { chromium } = pw;
import { serve } from '../../scripts/serve.mjs';
const s = await serve(8799, 'site');
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
await p.goto('http://127.0.0.1:8799/?beat=60'); await p.waitForTimeout(500);
const out = {};
out.lint = await p.evaluate(() => [...document.querySelectorAll('[data-lint]')].map(a => a.innerHTML));
for (const sc of ['same-set']) {
  await p.selectOption('#scenario', sc); await p.click('#run');
  await p.waitForFunction(() => !document.querySelector('#run').disabled && document.querySelector('.verdict').textContent);
  out[sc] = await p.evaluate(() => ({ note: document.querySelector('#scenarioNote').textContent,
    lanes: [...document.querySelectorAll('.lane')].map(l => ({ init: '', logs: [...l.querySelectorAll('.log li')].map(li => ({ cls: li.className, html: li.innerHTML })), verdict: l.querySelector('.verdict').outerHTML, cart: l.querySelector('.cart').innerHTML })) }));
}
await p.screenshot({ path: 'site.png', fullPage: false });
console.log(JSON.stringify(out, null, 1)); await b.close(); s.close();
