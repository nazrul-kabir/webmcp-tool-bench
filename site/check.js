// Store checker page: calls /api/check (api/check.mjs) and renders the report from checker/report.mjs.
// Everything from the scanned store (titles, tool names, descriptions) is rendered as text, never as HTML.
const $ = (s, el = document) => el.querySelector(s);
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const API = new URLSearchParams(location.search).get('api') && location.hostname === 'localhost'
  ? new URLSearchParams(location.search).get('api') : '/api/check';

const STEPS = ['Opening your store…', 'Looking for AI tools…', 'Checking a product page…', 'Checking what else an AI can see…', 'Grading…'];
const firstSentence = s => {
  const m = String(s || '').match(/^[^]*?[.!?](\s|$)/), t = (m ? m[0] : String(s || '')).trim();
  return t.length <= 160 ? t : `${t.slice(0, 160).replace(/[\s(,:;]+\S*$/, '')}…`;
};
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

async function run(input) {
  const out = $('#result');
  out.hidden = false; out.replaceChildren();
  const box = el('div', 'report loading');
  const status = el('p', 'step', STEPS[0]);
  box.append(el('div', 'spinner'), status);
  out.append(box);
  out.scrollIntoView({ behavior: 'smooth', block: 'start' });
  let i = 0; const timer = setInterval(() => { i = Math.min(i + 1, STEPS.length - 1); status.textContent = STEPS[i]; }, 2600);
  $('#go').disabled = true;
  try {
    const res = await fetch(`${API}?url=${encodeURIComponent(input)}`);
    const data = await res.json().catch(() => ({ error: 'The checker sent back something we couldn’t read. Try again in a minute.' }));
    out.replaceChildren(data.error ? renderError(data.error) : render(data));
  } catch {
    out.replaceChildren(renderError('We couldn’t reach the checker. Check your connection and try again.'));
  } finally { clearInterval(timer); $('#go').disabled = false; }
}

function renderError(msg) {
  const box = el('div', 'report state-error');
  box.append(el('div', 'badge', '!'), el('h2', '', 'We couldn’t check that'), el('p', 'line', msg));
  return box;
}

function render(r) {
  const box = el('div', `report state-${r.state}`);
  const head = el('div', 'reporthead');
  const badge = el('div', `badge ${r.grade ? `grade-${r.grade}` : ''}`, r.grade ?? (r.state === 'blocked' ? '🚧' : r.state === 'agent-endpoint-only' ? '½' : '–'));
  const titles = el('div');
  titles.append(el('h2', '', r.headline), el('p', 'line', r.line));
  const pages = r.productPage?.toolsChecked && !r.productPage.isStart ? 'homepage + a product page' : 'this page';
  const meta = el('p', 'meta', `${host(r.url)} · ${r.toolCount} AI tool${r.toolCount === 1 ? '' : 's'} found on ${pages}${r.platform ? ` · ${r.platform}` : ''} · checked in ${Math.round((r.timings?.total ?? 0) / 100) / 10}s`);
  titles.append(meta);
  head.append(badge, titles);
  box.append(head);

  if (r.state === 'graded') {
    const yours = section(box, 'What to fix');
    if (r.fixes.yours.length) list(yours, r.fixes.yours.map(f => f.text));
    else yours.append(el('p', 'good', r.platformOnly ? '✓ Nothing for you to fix. All the tools come from your platform.' : '✓ Nothing for you to fix.'));
    if (r.fixes.platform.length) {
      const p = section(box, `Comes from ${r.platform}: you can’t change these`);
      p.append(el('p', 'fine', `${r.platform} adds these tools to every store. If they matter to you, tell ${r.platform}.`));
      list(p, r.fixes.platform.map(f => (f.severity === 'info' ? f.text : `⚠ ${f.text}`)));
    }
  }
  if (r.state === 'not-ready' || r.state === 'agent-endpoint-only') {
    const g = section(box, 'How to get AI tools');
    list(g, r.signals?.shopify
      ? ['Use a standard Shopify (Liquid) theme, or Hydrogen 2026-10 or later: Shopify adds its AI tools automatically.',
         'If your storefront is custom-built, ask your developer to register tools with WebMCP (document.modelContext.registerTool).']
      : ['Ask your developer to register your store’s main actions (search, cart, checkout) with WebMCP: document.modelContext.registerTool.',
         'Use a full-cart “make it exactly this” update with a version check, not “add 1”: our tests show why on the home page.']);
  }

  if (r.tools?.length) {
    const t = section(box, 'What AI assistants can do here');
    const ul = el('ul', 'toollist');
    for (const tool of r.tools) {
      const li = el('li');
      const name = el('code', '', tool.name);
      const tag = el('span', `tag ${tool.annotations?.readOnlyHint ? 'ro' : 'rw'}`, tool.annotations?.readOnlyHint ? 'looks only' : 'changes things');
      li.append(name, tag);
      if (tool.platform) li.append(el('span', 'tag plat', tool.platform));
      if (tool.where === 'product') li.append(el('span', 'tag', 'product page only'));
      li.append(el('span', 'desc', firstSentence(tool.description)));
      ul.append(li);
    }
    t.append(ul);
  }

  const o = section(box, 'Other things we checked');
  const blocked = r.robots?.blocked ?? [];
  list(o, [
    r.robots?.everyoneBlocked ? '✗ Your robots.txt blocks all bots, including AI assistants.'
      : blocked.length ? `⚠ Your robots.txt blocks some AI assistants: ${blocked.join(', ')}.` : '✓ Your robots.txt doesn’t block AI assistants.',
    productLine(r.productPage),
    ...(r.signals?.shopify ? [r.ucp?.tools?.length ? `✓ Shopify’s agent connection answers, with ${r.ucp.tools.length} tools.` : 'ℹ Shopify’s agent connection didn’t answer.'] : []),
  ]);

  if (r.findings?.length) {
    const d = el('details', 'devlist');
    d.append(el('summary', '', `For your developer (${r.findings.length} findings)`));
    const ul = el('ul');
    for (const f of r.findings) {
      const li = el('li');
      li.append(el('span', `sev ${f.severity}`, f.severity), el('code', '', f.tool), document.createTextNode(` ${f.rule}${f.platform ? ` (${f.platform})` : ''}: ${f.message} `), el('em', '', `Fix: ${f.fix}`));
      ul.append(li);
    }
    d.append(ul);
    box.append(d);
  }

  const share = el('div', 'sharerow');
  const copyLink = el('button', 'ghost', '🔗 Copy link to this report');
  copyLink.onclick = () => copy(location.href, copyLink, '✓ Link copied');
  share.append(copyLink);
  if (r.findings?.length) {
    const copyDev = el('button', 'ghost', '📋 Copy for your developer');
    copyDev.onclick = () => copy(devText(r), copyDev, '✓ Copied');
    share.append(copyDev);
  }
  box.append(share);
  return box;
}

const path = u => { try { return new URL(u).pathname; } catch { return u; } };
function productLine(pp) {
  if (!pp) return 'ℹ We couldn’t find a product page to check. Paste one of your product links to check it directly.';
  const where = pp.isStart ? 'This product page' : `Your product page (${path(pp.url)})`;
  if (!pp.checked) return `ℹ We found a product page (${path(pp.url)}) but couldn’t open it.`;
  return pp.productData ? `✓ ${where} describes the product in a way AI assistants can read: name, price, availability (schema.org).`
    : `✗ ${where} doesn’t describe the product in a way AI assistants can read, so they have to guess prices and sizes from the page.`;
}
const section = (parent, title) => { const s = el('div', 'rsec'); s.append(el('h3', '', title)); parent.append(s); return s; };
const list = (parent, items) => { const ul = el('ul'); for (const t of items) ul.append(el('li', '', t)); parent.append(ul); };
async function copy(text, btn, done) {
  try { await navigator.clipboard.writeText(text); const old = btn.textContent; btn.textContent = done; setTimeout(() => { btn.textContent = old; }, 1600); }
  catch { prompt('Copy this:', text); }
}
const devText = r => [`WebMCP check for ${r.url}: ${r.headline} (${r.score ?? '–'}/100), ${r.toolCount} tools`, '',
  ...r.findings.map(f => `- [${f.severity}] ${f.tool} ${f.rule}${f.platform ? ` (${f.platform})` : ''}: ${f.message}\n  Fix: ${f.fix}`), '',
  `Report: ${location.href}`, 'Linter: https://github.com/nazrul-kabir/webmcp-tool-bench (node scripts/lint.mjs <url>)'].join('\n');

$('#checkform').addEventListener('submit', e => {
  e.preventDefault();
  const v = $('#url').value.trim(); if (!v) return;
  history.replaceState(null, '', `${location.pathname}?url=${encodeURIComponent(v)}`);
  run(v);
});
const initial = new URLSearchParams(location.search).get('url');
if (initial) { $('#url').value = initial; run(initial); }
