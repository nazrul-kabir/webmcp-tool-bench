// GET /api/check?url=mystore.com → the store owner's report (checker/report.mjs) as JSON.
// Runs headless Chromium 158 (@sparticuz/chromium) with WebMCP turned on, driven by playwright-core 1.63 (its matching
// Chromium build is also 158). One browser is kept warm per function instance; each scan gets its own context and its own
// vetting proxy. Results are cached at Vercel's edge for an hour, so a shared report link doesn't re-scan.
import chromium from '@sparticuz/chromium';
import { chromium as playwright } from 'playwright-core';
import { scan, ScanError, GuardError } from '../checker/scan.mjs';
import { buildReport } from '../checker/report.mjs';

let browserPromise;
async function getBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    if (b?.isConnected()) return b;
  }
  // Merge our feature flags into @sparticuz/chromium's own --enable-features (Chromium honours only one occurrence).
  const args = [...chromium.args];
  const i = args.findIndex(a => a.startsWith('--enable-features='));
  if (i >= 0) args[i] += ',WebMCP,WebMCPTesting'; else args.push('--enable-features=WebMCP,WebMCPTesting');
  browserPromise = playwright.launch({ executablePath: await chromium.executablePath(), args, headless: true });
  return browserPromise;
}

const json = (body, status, cache) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache, 'x-content-type-options': 'nosniff' },
});

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const input = params.get('url');
  try {
    const result = await scan(input, { browser: await getBrowser() });
    // raw=1 adds the full tool definitions (public data from the page), for calibrating the linter against real stores.
    const body = params.get('raw') === '1' ? { ...buildReport(result), raw: { tools: result.tools, ucp: result.ucp, requests: result.requests } } : buildReport(result);
    return json(body, 200, 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  } catch (e) {
    if (e instanceof GuardError) return json({ error: e.message }, 400, 'public, s-maxage=300');
    if (e instanceof ScanError) return json({ error: e.message }, 502, 'public, s-maxage=120');
    console.error('check failed', e);
    browserPromise = null; // a crashed browser shouldn't poison the next request
    return json({ error: 'Something went wrong while checking that store. Try again in a minute.' }, 500, 'no-store');
  }
}
