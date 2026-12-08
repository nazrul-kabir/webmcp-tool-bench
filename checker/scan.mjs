// scan(url, { browser }) → what an AI shopping assistant sees on a store's page. The browser is a Playwright Browser
// launched with --enable-features=WebMCP,WebMCPTesting: local Playwright in tests and the CLI, playwright-core with
// @sparticuz/chromium in the Vercel function (api/check.mjs). It lists tools; it never calls one.
import { normalizeInput, guardUrl, hostGate, guardedFetch, GuardError } from './guard.mjs';
import { snapshotTools, pageSignals } from './snapshot.js';
import { startEgressProxy } from './egress-proxy.mjs';

export const WEBMCP_FLAGS = ['--enable-features=WebMCP,WebMCPTesting'];
export const CHECKER_UA_SUFFIX = 'WebMCPToolBench-Checker/1.0 (+https://webmcp-tool-bench.vercel.app/check)';
const MAX_REQUESTS = 400; // counts only requests we let through (images, fonts and media are skipped first)
const SKIP_TYPES = new Set(['media', 'font', 'image']);

// page.evaluate and context.close have no timeout of their own: a page whose main thread never yields would hang them.
const within = (p, ms, fallback) => { let t; return Promise.race([p, new Promise(r => { t = setTimeout(() => r(fallback), ms); })]).finally(() => clearTimeout(t)); };
const TIMED_OUT = Symbol('timed out');
const uaCache = new WeakMap();

export async function scan(input, { browser, guard = {}, fetchImpl = fetch, navTimeoutMs = 15000, settleMs = 4000, budgetMs = 45000, followProduct = true, onPhase = () => {} } = {}) {
  const t0 = Date.now(), timings = {};
  const phase = name => onPhase(name, Date.now() - t0);
  const url = normalizeInput(input, guard);
  await guardUrl(url, guard);
  timings.guard = Date.now() - t0;
  phase('guarded');

  if (!uaCache.has(browser)) uaCache.set(browser, await within(browser.newContext().then(async c => { const p = await c.newPage(); const ua = await p.evaluate(() => navigator.userAgent); await c.close(); return ua; }), 10000, null)
    ?? (() => { throw new ScanError('Our browser didn’t start in time. Try again in a minute.'); })());
  const baseUA = uaCache.get(browser).replace('HeadlessChrome', 'Chrome');
  phase('ua');
  const egress = await startEgressProxy(guard);
  const context = await browser.newContext({ userAgent: `${baseUA} ${CHECKER_UA_SUFFIX}`, acceptDownloads: false, serviceWorkers: 'block',
    viewport: { width: 1280, height: 800 }, locale: 'en-US', proxy: { server: egress.server, bypass: '<-loopback>' } });
  const gate = hostGate(guard);
  let requests = 0, blocked = 0;
  const perPage = new WeakMap(); // the cap is per page (tab): the product page gets its own 400
  await context.route('**/*', async route => {
    const req = route.request();
    let key = context; try { key = req.frame().page(); } catch { /* no frame (e.g. a worker): count against the context */ }
    const n = (perPage.get(key) ?? 0) + 1; perPage.set(key, n);
    if (SKIP_TYPES.has(req.resourceType()) || n > MAX_REQUESTS) { blocked++; return route.abort('blockedbyclient'); }
    requests++;
    if (!(await gate(req.url()))) { blocked++; return route.abort('blockedbyclient'); }
    return route.continue();
  });

  let budgetTimer;
  const work = (async () => {
    const page = await context.newPage();
    phase('page');
    let response;
    try {
      response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: navTimeoutMs });
    } catch (e) {
      throw new ScanError(/timeout/i.test(e.message) ? 'The store took too long to load.' : 'We couldn’t open that page.', e);
    }
    const finalUrl = new URL(page.url());
    await guardUrl(finalUrl, guard); // redirects must stay on the public internet too

    // Work that only needs the address or the first HTML starts now, in parallel with the homepage settling:
    // robots.txt, and one product page in a second tab (where product data belongs, and where some stores add tools).
    const robotsTask = readRobots(finalUrl.origin, { ...guard, fetchImpl });
    let productTask = null;
    const startProduct = link => {
      const left = budgetMs - (Date.now() - t0);
      if (!followProduct || !link || left < 20000) return null;
      phase('product-start');
      const task = checkProduct(context, link, { guard, navTimeoutMs: Math.min(navTimeoutMs, left - 12000), settleMs: Math.min(settleMs, 3000) })
        .catch(e => { onPhase(`product-failed: ${String(e.message).split('\n')[0].slice(0, 160)}`, Date.now() - t0); return { url: link, error: 'couldn’t open', tools: [], signals: {} }; })
        .then(p => { timings.product = Date.now() - t0; phase('product'); return p; });
      return task;
    };
    const early = await within(page.evaluate(pageSignals).catch(() => ({})), 3000, {});
    if (!early.productData) productTask = startProduct(early.productLink);

    await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
    timings.load = Date.now() - t0;
    phase('loaded');
    if (!productTask && !early.productData) { // links often render with scripts: look again once the page has loaded
      const loaded = await within(page.evaluate(pageSignals).catch(() => ({})), 3000, {});
      if (!loaded.productData) productTask = startProduct(loaded.productLink);
    }
    const tools = await settleTools(page, settleMs);
    timings.tools = Date.now() - t0;
    phase('tools');
    const signals = await within(page.evaluate(pageSignals).catch(() => ({})), 3000, {});
    signals.httpStatus = response?.status() ?? null;
    phase('signals');
    // Pages that render their links late (single-page apps): the link only shows up now.
    if (!productTask && !signals.productData) productTask = startProduct(signals.productLink);

    const [robots, ucp, product] = await Promise.all([
      robotsTask,
      signals.shopify ? readUcp(finalUrl.origin, { ...guard, fetchImpl }) : null,
      productTask,
    ]);
    timings.total = Date.now() - t0;
    phase('fetched');
    return { input: String(input), url: finalUrl.href, tools: tools ?? [], webmcp: tools !== null, signals, product, robots, ucp,
      requests: { made: requests, blocked, refusedByProxy: egress.stats.refused, viaProxy: egress.stats.allowed }, timings };
  })();
  try {
    const result = await Promise.race([work, new Promise(r => { budgetTimer = setTimeout(() => r(TIMED_OUT), budgetMs - (Date.now() - t0)); })]);
    if (result === TIMED_OUT) { work.catch(() => {}); throw new ScanError('The store’s page kept us waiting too long, so we stopped. Try again, or try a different page of the store.'); }
    return result;
  } finally {
    clearTimeout(budgetTimer);
    await within(context.close().catch(() => {}), 5000);
    await within(egress.close(), 2000);
    phase('closed');
  }
}

// One product page in its own tab. Guarded like the homepage: the link and wherever it redirects must be public.
async function checkProduct(context, link, { guard, navTimeoutMs, settleMs }) {
  const target = new URL(link);
  await guardUrl(target, guard);
  const p = await context.newPage();
  try {
    const r = await p.goto(target.href, { waitUntil: 'domcontentloaded', timeout: navTimeoutMs });
    await guardUrl(new URL(p.url()), guard);
    await p.waitForLoadState('load', { timeout: 4000 }).catch(() => {});
    const tools = await settleTools(p, settleMs);
    const signals = await within(p.evaluate(pageSignals).catch(() => ({})), 3000, {});
    return { url: p.url(), tools: tools ?? [], signals: { ...signals, httpStatus: r?.status() ?? null } };
  } finally { await within(p.close().catch(() => {}), 3000); }
}

// Tools may register late (after hydration or on idle). Poll until the list stops changing.
async function settleTools(page, settleMs) {
  let tools = null, last = '', stable = 0;
  const until = Date.now() + settleMs;
  while (Date.now() < until) {
    tools = await within(page.evaluate(snapshotTools).catch(() => tools), 3000, tools);
    const key = JSON.stringify(tools?.map(t => t.name) ?? null);
    stable = key === last ? stable + 1 : 0; last = key;
    if (stable >= 3) break;
    await page.waitForTimeout(400);
  }
  return tools;
}

export class ScanError extends Error { constructor(msg, cause) { super(msg); this.cause = cause; } }
export { GuardError };

// ---------- robots.txt: do the AI assistants' user-agents get blocked? ----------
export const AI_AGENTS = ['GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot',
  'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'Amazonbot'];

export function parseRobots(text) {
  const groups = []; let cur = null, lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim(); if (!line) continue;
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i); if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') { if (!lastWasAgent || !cur) groups.push(cur = { agents: [], rules: [] }); cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (key === 'allow' || key === 'disallow')) cur.rules.push({ allow: key === 'allow', path: val });
  }
  // Is "/" (the storefront) blocked for this agent? Most specific matching group wins; longest matching rule wins.
  const blockedRoot = agent => {
    const a = agent.toLowerCase();
    const g = groups.find(x => x.agents.includes(a)) ?? groups.find(x => x.agents.includes('*'));
    if (!g) return false;
    const root = g.rules.filter(r => ['/', '/*', '/$'].includes(r.path));
    return root.some(r => !r.allow) && !root.some(r => r.allow);
  };
  return { blocked: AI_AGENTS.filter(blockedRoot), everyoneBlocked: blockedRoot('SomeOtherBot') };
}

async function readRobots(origin, opts) {
  try {
    const r = await guardedFetch(`${origin}/robots.txt`, {}, opts);
    if (r.status !== 200 || !/text\/plain|^$/.test(r.contentType.split(';')[0])) return { found: false };
    return { found: true, ...parseRobots(r.text) };
  } catch { return { found: false, error: true }; }
}

// ---------- Shopify's agent endpoint (UCP MCP): which tools does it offer server-to-server? ----------
async function readUcp(origin, opts) {
  const call = method => guardedFetch(`${origin}/api/ucp/mcp`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params: method === 'initialize'
      ? { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'webmcp-tool-bench-checker', version: '1.0' } } : {} }),
  }, opts);
  const parse = text => {
    const body = text.trim().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5)).join('');
    try { return JSON.parse(body); } catch { return null; }
  };
  try {
    const r = await call('tools/list');
    const j = parse(r.text);
    const tools = j?.result?.tools;
    if (!Array.isArray(tools)) return { status: r.status, tools: null, error: j?.error?.message ?? null };
    return { status: r.status, tools: tools.map(t => ({ name: t.name, description: t.description ?? '', inputSchema: t.inputSchema ?? null, annotations: t.annotations ?? null })) };
  } catch (e) { return { status: null, tools: null, error: e.name === 'TimeoutError' ? 'timeout' : 'unreachable' }; }
}
