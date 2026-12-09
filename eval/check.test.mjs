// Store checker tests: URL guard (no browser) and scan → report against local pages (Playwright Chromium with WebMCP).
//   node --test eval/check.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { normalizeInput, guardUrl, isPrivateIP, GuardError } from '../checker/guard.mjs';
import { scan, parseRobots, WEBMCP_FLAGS } from '../checker/scan.mjs';
import { buildReport } from '../checker/report.mjs';
import { serve } from '../scripts/serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

// ---------- guard ----------
const publicDNS = async () => [{ address: '93.184.216.34' }];
test('normalizeInput accepts what people type', () => {
  assert.equal(normalizeInput('mystore.com').href, 'https://mystore.com/');
  assert.equal(normalizeInput('  www.mystore.com/products#x ').href, 'https://www.mystore.com/products');
  assert.equal(normalizeInput('http://mystore.com').protocol, 'http:');
});
test('guard refuses non-public and odd addresses', async () => {
  for (const bad of ['', 'localhost', 'file:///etc/passwd', 'ftp://mystore.com', 'javascript:alert(1)', 'https://user:pw@mystore.com',
    'https://mystore.com:8080', 'http://intranet', 'https://printer.local'])
    assert.throws(() => normalizeInput(bad), GuardError, bad);
  for (const bad of ['http://127.0.0.1', 'http://169.254.169.254/latest/meta-data', 'http://[::1]', 'http://10.1.2.3', 'http://192.168.1.1',
    'http://[::ffff:127.0.0.1]', 'http://[fd00::1]', 'http://0.0.0.0'])
    await assert.rejects(guardUrl(normalizeInput(bad), { resolve: publicDNS }), GuardError, bad);
  await assert.rejects(guardUrl(normalizeInput('sneaky.example'), { resolve: async () => [{ address: '127.0.0.1' }] }), GuardError, 'DNS → loopback');
  await assert.rejects(guardUrl(normalizeInput('sneaky.example'), { resolve: async () => [{ address: '8.8.8.8' }, { address: '10.0.0.1' }] }), GuardError, 'any private answer');
  await guardUrl(normalizeInput('mystore.com'), { resolve: publicDNS });
});
test('isPrivateIP covers the usual ranges', () => {
  for (const ip of ['127.0.0.1', '10.0.0.1', '172.16.5.4', '192.168.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fc00::1', '64:ff9b::a9fe:a9fe'])
    assert.equal(isPrivateIP(ip), true, ip);
  for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::6810:84e5', '172.32.0.1']) assert.equal(isPrivateIP(ip), false, ip);
});
test('robots.txt parsing finds blocked AI agents', () => {
  const r = parseRobots('User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin\n');
  assert.deepEqual(r.blocked.sort(), ['CCBot', 'ClaudeBot', 'GPTBot']);
  assert.equal(r.everyoneBlocked, false);
  assert.equal(parseRobots('User-agent: *\nDisallow: /\n').everyoneBlocked, true);
  assert.deepEqual(parseRobots('User-agent: *\nDisallow:\n').blocked, []);
});

// ---------- scan → report on local pages ----------
const FIXTURES = {
  '/products/tee': `<!doctype html><title>Tee</title><script>window.Shopify = { shop: 'fake.myshopify.com' };</script>
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Tee"}</script>
    <script>document.modelContext.registerTool({ name: 'get_cart', description: 'Read the cart.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, execute: () => ({ content: [] }) });
      document.modelContext.registerTool({ name: 'show_size_chart', description: 'Show the size chart for this product.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, execute: () => { throw new Error('never'); } });</script>`,
  '/shopify': `<!doctype html><title>Fake Shopify store</title><script>window.Shopify = { shop: 'fake.myshopify.com' };</script>
    <header><nav><a href="/products/featured-thing">Featured</a> <a href="/collections/all">All</a></nav></header>
    <main><a href="/products/gift-card">Gift card</a> <a href="/products/tee?variant=1"><img alt="">Tee</a></main>
    <script>setTimeout(() => {
      document.modelContext.registerTool({ name: 'get_cart', description: 'Read the cart.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, execute: () => ({ content: [] }) });
      document.modelContext.registerTool({ name: 'update_cart', description: 'Set the cart to exactly these lines.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, cart: { type: 'object' } }, required: ['cart'] }, annotations: { readOnlyHint: false }, execute: () => { throw new Error('the checker must never call tools'); } });
      document.modelContext.registerTool({ name: 'update_gift_note', description: 'Set the gift note.', inputSchema: { type: 'object', properties: { productId: { type: 'string' } }, required: ['productId'] }, annotations: { readOnlyHint: false }, execute: () => { throw new Error('never'); } });
    }, 600);</script>`,
  '/robots.txt': 'User-agent: GPTBot\nDisallow: /\n',
  '/stream': `<!doctype html><title>Keeps a stream open</title><script>const ws = new WebSocket('ws://' + location.host + '/ws'); ws.onmessage = () => {};</script>`,
  '/shopify-std': `<!doctype html><title>Standard Shopify store</title><script>window.Shopify = { shop: 'std.myshopify.com' };</script>
    <main><a href="/products/tee">Tee</a></main>
    <script>document.modelContext.registerTool({ name: 'get_cart', description: 'Read the cart.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, execute: () => ({ content: [] }) });</script>`,
  '/shopify-js': `<!doctype html><title>Standard Shopify store, scripted product data</title><script>window.Shopify = { shop: 'js.myshopify.com' };</script>
    <main><a href="/products/scripted">Scripted</a></main>
    <script>document.modelContext.registerTool({ name: 'get_cart', description: 'Read the cart.', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true }, execute: () => ({ content: [] }) });</script>`,
  '/products/scripted': `<!doctype html><title>Scripted</title><script>const s = document.createElement('script'); s.type = 'application/ld+json';
    s.textContent = JSON.stringify({ '@type': 'Product', name: 'Scripted' }); document.head.append(s);</script>`,
  '/products/micro': `<!doctype html><title>Micro</title><div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Micro</span></div>`,
  '/shopify-micro': `<!doctype html><title>Microdata store</title><script>window.Shopify = { shop: 'm.myshopify.com' };</script><main><a href="/products/micro">Micro</a></main>`,
  '/busyhome': `<!doctype html><title>Busy home</title><a href="/products/tee">Tee</a><script>for (let i = 0; i < 450; i++) fetch('/x' + i).catch(() => {});</script>`,
  '/busy': `<!doctype html><title>Never yields</title><script>addEventListener('load', () => setTimeout(() => { for (;;) {} }, 50));</script>`,
  '/redirect-home': null,
};
const hits = {};
function fixtureServer() {
  const s = http.createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    hits[path] = (hits[path] ?? 0) + 1;
    if (path === '/sse') { res.writeHead(200, { 'content-type': 'text/event-stream' }); const t = setInterval(() => res.write('data: x\n\n'), 200); res.on('close', () => clearInterval(t)); return; }
    if (path === '/redirect-home') { res.writeHead(302, { location: 'http://internal.test/shopify' }).end(); return; }
    if (/^\/x\d+$/.test(path)) { res.writeHead(200).end('1'); return; }
    if (!(path in FIXTURES)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': path.endsWith('.txt') ? 'text/plain' : 'text/html' }).end(FIXTURES[path]);
  });
  // An endless WebSocket (Chromium tunnels it through the checker's proxy with CONNECT), like a store's chat or analytics.
  s.on('upgrade', (req, sock) => {
    hits['/ws'] = (hits['/ws'] ?? 0) + 1;
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const t = setInterval(() => sock.write(Buffer.from([0x81, 1, 0x78])), 200);
    sock.on('close', () => clearInterval(t)).on('error', () => clearInterval(t));
  });
  return new Promise(r => s.listen(0, '127.0.0.1', () => r(s)));
}

test('scan + report: demo shop, homepage, developer page, fake Shopify, redirect trick', async t => {
  const shop = await serve(0, 'shop'), site = await serve(0, 'site'), fx = await fixtureServer();
  const fxPort = fx.address().port;
  const browser = await chromium.launch({ args: WEBMCP_FLAGS });
  const local = { guard: { allowPrivate: true }, settleMs: 2500 };
  const at = (srv, path) => `http://127.0.0.1:${srv.address().port}${path}`;
  try {
    await t.test('careful demo shop grades A, careless grades C', async () => {
      const a = buildReport(await scan(at(shop, '/index.html?design=shaped'), { browser, ...local }));
      const c = buildReport(await scan(at(shop, '/index.html?design=pleading'), { browser, ...local }));
      assert.equal(a.grade, 'A'); assert.equal(c.grade, 'C');
      assert.ok(c.fixes.yours.some(f => f.rule === 'no-concurrency-guard'));
      assert.equal(a.platform, null);
    });
    await t.test('a page with no tools is "not ready", not an F', async () => {
      const r = buildReport(await scan(at(site, '/'), { browser, ...local }));
      assert.equal(r.ready, false); assert.equal(r.grade, null);
    });
    await t.test('the developer page registers its tools natively and grades A', async () => {
      const r = buildReport(await scan(at(site, '/site/dev.html'), { browser, ...local }));
      assert.equal(r.grade, 'A'); assert.ok(r.toolCount >= 4);
    });
    await t.test('fake Shopify page: late tools found, Shopify tools tagged, robots read, no tool executed', async () => {
      const s = await scan(at(fx, '/shopify'), { browser, ...local });
      const r = buildReport(s);
      assert.equal(r.platform, 'Shopify'); assert.equal(r.toolCount, 4, 'three homepage tools + one only on the product page');
      assert.equal(r.tools.find(x => x.name === 'show_size_chart').where, 'product');
      assert.equal(r.tools.find(x => x.name === 'get_cart').where, 'both');
      assert.equal(s.signals.productData, false, 'the homepage itself has no product data');
      assert.deepEqual({ path: new URL(r.productPage.url).pathname, checked: r.productPage.checked, productData: r.productPage.productData },
        { path: '/products/tee', checked: true, productData: true });
      assert.equal(r.tools.find(x => x.name === 'update_cart').platform, 'Shopify');
      assert.equal(r.tools.find(x => x.name === 'update_gift_note').platform, null);
      assert.ok(r.fixes.platform.some(f => f.rule === 'no-concurrency-guard'), 'Shopify update_cart problem attributed to Shopify');
      assert.ok(r.fixes.yours.some(f => f.rule === 'no-concurrency-guard'), 'update_gift_note problem is the owner\'s');
      assert.equal(r.platformOnly, false);
      assert.deepEqual(s.robots.blocked, ['GPTBot']);
      assert.ok(s.ucp, 'Shopify endpoint attempted');
      assert.ok(s.requests.viaProxy > 0, 'browser traffic (even loopback) goes through the vetting proxy');
    });
    await t.test('standard Shopify tools only: the product page is read as HTML, no second tab', async () => {
      const r = buildReport(await scan(at(fx, '/shopify-std'), { browser, ...local }));
      assert.equal(r.platformOnly, true);
      assert.deepEqual({ checked: r.productPage.checked, productData: r.productPage.productData, toolsChecked: r.productPage.toolsChecked },
        { checked: true, productData: true, toolsChecked: false });
      assert.equal(r.toolCount, 1, 'show_size_chart is only seen when the product page is opened in the browser');
    });
    await t.test('product data added by scripts: the raw HTML lacks it, so the browser looks after all', async () => {
      const r = buildReport(await scan(at(fx, '/shopify-js'), { browser, ...local }));
      assert.deepEqual({ checked: r.productPage.checked, productData: r.productPage.productData, toolsChecked: r.productPage.toolsChecked },
        { checked: true, productData: true, toolsChecked: true });
    });
    await t.test('schema.org microdata in the HTML counts as product data, no second tab', async () => {
      const r = buildReport(await scan(at(fx, '/shopify-micro'), { browser, ...local }));
      assert.deepEqual({ productData: r.productPage.productData, toolsChecked: r.productPage.toolsChecked }, { productData: true, toolsChecked: false });
    });
    await t.test('a homepage that uses up its request cap still leaves the product page its own', async () => {
      const r = buildReport(await scan(at(fx, '/busyhome'), { browser, ...local, settleMs: 1500 }));
      assert.equal(r.productPage?.checked, true, 'product page read');
      assert.equal(r.productPage.productData, true);
    });
    await t.test('a page that never yields its main thread can\'t hang the scan past its budget', async () => {
      const start = Date.now();
      const r = await scan(at(fx, '/busy'), { browser, ...local, budgetMs: 12000 }).then(s => buildReport(s), e => e);
      assert.ok(Date.now() - start < 16000, `took ${Date.now() - start} ms`);
      assert.ok(r instanceof Error ? /waiting too long/.test(r.message) : r.ready === false, String(r.message ?? r.state));
    });
    await t.test('a page that keeps a connection streaming doesn\'t keep the scan open', async () => {
      const start = Date.now();
      const r = buildReport(await scan(at(fx, '/stream'), { browser, ...local }));
      assert.equal(r.ready, false);
      assert.ok(hits['/ws'] >= 1, 'the WebSocket was opened through the proxy');
      assert.ok(Date.now() - start < 12000, `took ${Date.now() - start} ms`);
    });
    await t.test('a "public" address that redirects to this machine is refused', async () => {
      // store.test looks public; it redirects to internal.test, which resolves to a private address. Both are really the
      // fixture server (connectTo), so we can count whether the private target was ever reached.
      const resolve = async h => [{ address: h === 'internal.test' ? '10.0.0.5' : '93.184.216.34' }];
      const connectTo = { 'store.test': `127.0.0.1:${fxPort}`, 'internal.test': `127.0.0.1:${fxPort}` };
      const before = hits['/shopify'] ?? 0;
      await assert.rejects(scan('http://store.test/redirect-home', { browser, guard: { resolve, connectTo }, settleMs: 500 }),
        e => { console.log('    redirect trick refused with:', e.constructor.name, e.message); return e instanceof GuardError || /couldn’t open/.test(e.message); });
      assert.equal(hits['/redirect-home'] >= 1, true, 'the public page was loaded');
      assert.equal(hits['/shopify'] ?? 0, before, 'the private target was never requested');
    });
  } finally { await browser.close(); shop.close(); site.close(); fx.closeAllConnections(); fx.close(); }
});
