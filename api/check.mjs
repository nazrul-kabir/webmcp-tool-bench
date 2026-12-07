// GET /api/check?url=mystore.com → the store owner's report (checker/report.mjs) as JSON.
// Runs headless Chromium 158 (@sparticuz/chromium) with WebMCP turned on, driven by playwright-core 1.63 (its matching
// Chromium build is also 158). One browser is kept warm per function instance; each scan gets its own context and its own
// vetting proxy. Results are cached at Vercel's edge for an hour, so a shared report link doesn't re-scan.
import chromium from '@sparticuz/chromium';
import { chromium as playwright } from 'playwright-core';
import { scan, ScanError, GuardError } from '../checker/scan.mjs';
import { buildReport } from '../checker/report.mjs';

const DEADLINE_MS = 50_000;
class DeadlineError extends Error {}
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

// Per-visitor limit on real scans (cached answers never reach this function, so they don't count). In memory, per warm
// instance: a speed bump against one visitor hammering the checker, not a global quota.
export const LIMIT = { scans: 10, windowMs: 10 * 60_000 };
const recent = new Map(); // ip → timestamps of recent scans
export function overLimit(ip, now = Date.now()) {
  const kept = (recent.get(ip) ?? []).filter(t => now - t < LIMIT.windowMs);
  if (kept.length >= LIMIT.scans) { recent.set(ip, kept); return Math.ceil((kept[0] + LIMIT.windowMs - now) / 1000); }
  kept.push(now); recent.set(ip, kept);
  if (recent.size > 5000) for (const [k, v] of recent) if (!v.some(t => now - t < LIMIT.windowMs)) recent.delete(k);
  return 0;
}
const clientIp = request => (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown').trim();

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  const input = params.get('url');
  const wait = overLimit(clientIp(request));
  if (wait) return new Response(JSON.stringify({ error: `You’ve run a lot of checks in a short time. Please wait about ${Math.max(1, Math.round(wait / 60))} minute${wait > 90 ? 's' : ''} and try again. Links you’ve already checked still open instantly.` }), {
    status: 429, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'retry-after': String(wait) } });
  try {
    // Phases go to the function log (host only, no query), so a slow store shows where it stalled.
    const host = (() => { try { return new URL(/^https?:/i.test(input) ? input : `https://${input}`).host; } catch { return '?'; } })();
    const onPhase = (name, ms) => console.log(`check ${host} ${name} ${ms}ms`);
    // A hard deadline under Vercel's 60 s limit, whatever stalls (browser launch included): always answer in plain words.
    let deadline;
    const result = await Promise.race([
      getBrowser().then(browser => { onPhase('browser', 0); return scan(input, { browser, onPhase }); }),
      new Promise((_, reject) => { deadline = setTimeout(() => reject(new DeadlineError()), DEADLINE_MS); }),
    ]).finally(() => clearTimeout(deadline));
    // raw=1 adds the full tool definitions (public data from the page), for calibrating the linter against real stores.
    const body = params.get('raw') === '1' ? { ...buildReport(result), raw: { tools: result.tools, ucp: result.ucp, requests: result.requests } } : buildReport(result);
    return json(body, 200, 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
  } catch (e) {
    if (e instanceof GuardError) return json({ error: e.message }, 400, 'public, s-maxage=300');
    if (e instanceof ScanError) return json({ error: e.message }, 502, 'public, s-maxage=120');
    if (e instanceof DeadlineError) {
      console.error('check deadline', input);
      const stale = browserPromise; browserPromise = null; // whatever is stuck stays with the old browser
      stale?.then(b => b.close()).catch(() => {});
      return json({ error: 'That store’s page kept us waiting too long, so we stopped. Try again, or try a different page of the store.' }, 504, 'public, s-maxage=120');
    }
    console.error('check failed', e);
    browserPromise = null; // a crashed browser shouldn't poison the next request
    return json({ error: 'Something went wrong while checking that store. Try again in a minute.' }, 500, 'no-store');
  }
}
