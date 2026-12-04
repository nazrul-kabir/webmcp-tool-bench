// Launch Chromium with WebMCP enabled and the unpacked extension loaded.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { serve } from '../scripts/serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
export const EXT = fileURLToPath(new URL('../extension/', import.meta.url));

export async function launch({ headed = !!process.env.HEADED } = {}) {
  const server = await serve(0);
  const shop = `http://localhost:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext('', {
    headless: !headed,
    channel: 'chromium', // new headless mode, which can load extensions
    args: ['--enable-features=WebMCP,WebMCPTesting', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [worker] = ctx.serviceWorkers();
  worker ??= await ctx.waitForEvent('serviceworker');
  const extId = new URL(worker.url()).host;
  const close = async () => { await ctx.close(); server.close(); };
  return { ctx, shop, extId, ext: path => `chrome-extension://${extId}/${path}`, close };
}
