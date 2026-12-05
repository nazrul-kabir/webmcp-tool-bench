// Live playground. Both lanes run the repo's real tool definitions (demo-shop/tool-defs.js) and the stub planner
// (extension/models/stub.js), with an agent loop that mirrors extension/ui/agent.js: read → plan → (shopper edits) →
// write → on conflict, re-read and retry once. With native WebMCP, the shaped lane goes through document.modelContext.
import { CATALOG, byId, label } from '../demo-shop/catalog.js';
import { makeToolSets } from '../demo-shop/tool-defs.js';
import { intentToCalls } from '../extension/models/stub.js';
import { lintTools } from '../extension/src/lint.js';

const $ = (s, el = document) => el.querySelector(s);
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const native = !!document.modelContext;
const short = id => { const p = byId[id]; return [p.title.replace('Classic ', ''), p.color, p.size].filter(Boolean).join(' '); };

// ---------- in-memory cart store (same contract as demo-shop/store.js) ----------
function memStore(onChange) {
  let cart = { version: 1, lines: [] };
  const describeCart = (c = cart) => ({
    version: c.version,
    lines: c.lines.map(l => ({ ...l, title: byId[l.variantId].title, unitPrice: byId[l.variantId].price })),
    total: c.lines.reduce((s, l) => s + l.quantity * byId[l.variantId].price, 0),
  });
  const setLines = lines => {
    const m = new Map();
    for (const l of lines) if (byId[l.variantId] && l.quantity > 0) m.set(l.variantId, (m.get(l.variantId) ?? 0) + l.quantity);
    cart = { version: cart.version + 1, lines: [...m].map(([variantId, quantity]) => ({ variantId, quantity })) };
    onChange?.(cart);
    return cart;
  };
  return { getCart: () => cart, setLines, describeCart, reset: lines => { cart = { version: 3, lines: lines.map(l => ({ ...l })) }; onChange?.(cart); }, navigate: () => {} };
}

// ---------- scenarios (same shapes as eval/make-tasks.mjs) ----------
const SCENARIOS = {
  'same-set': {
    initial: [{ variantId: 'tee-white-m', quantity: 3 }, { variantId: 'mug-white', quantity: 1 }],
    intent: { op: 'set', items: [{ variantId: 'tee-white-m', quantity: 5 }] },
    shopper: { variantId: 'tee-white-m', quantity: 4 }, expectedNote: 'The tee should end at exactly 5.',
    check: c => qty(c, 'tee-white-m') === 5 && qty(c, 'mug-white') === 1,
  },
  other: {
    initial: [{ variantId: 'tee-black-s', quantity: 1 }, { variantId: 'hoodie-grey-m', quantity: 2 }],
    intent: { op: 'set', items: [{ variantId: 'tee-black-s', quantity: 4 }] },
    shopper: { variantId: 'cap-navy', quantity: 1 }, expectedNote: '4 black tees, and the shopper\'s cap must survive.',
    check: c => qty(c, 'tee-black-s') === 4 && qty(c, 'cap-navy') === 1 && qty(c, 'hoodie-grey-m') === 2,
  },
  'same-add': {
    initial: [{ variantId: 'tee-white-l', quantity: 2 }],
    intent: { op: 'add', items: [{ variantId: 'tee-white-l', delta: 1 }] },
    shopper: { variantId: 'tee-white-l', quantity: 3 }, expectedNote: 'Shopper made it 3; one more should make 4.',
    check: c => qty(c, 'tee-white-l') === 4,
  },
};
const qty = (c, id) => c.lines.find(l => l.variantId === id)?.quantity ?? 0;

// ---------- lanes ----------
function makeLane(side) {
  const root = $(`.lane[data-side="${side}"]`);
  let prev = new Map();
  const renderCart = cart => {
    const box = $('.cart', root);
    box.replaceChildren(...cart.lines.map(l => {
      const item = el('span', 'item', `${l.quantity} × ${short(l.variantId)}`);
      if (prev.get(l.variantId) !== l.quantity) { item.classList.add('flash'); setTimeout(() => item.classList.remove('flash'), 700); }
      return item;
    }), el('span', 'ver', `v${cart.version}`));
    prev = new Map(cart.lines.map(l => [l.variantId, l.quantity]));
  };
  const store = memStore(renderCart);
  const tools = makeToolSets(store)[side];
  const log = (cls, html) => { const li = el('li', cls); li.innerHTML = html; $('.log', root).append(li); };
  return { side, root, store, tools, log, renderCart };
}
const lanes = { shaped: makeLane('shaped'), pleading: makeLane('pleading') };

// With native WebMCP, register the shaped tools for real (inspect them with the extension) and route that lane through executeTool.
if (native) {
  for (const t of lanes.shaped.tools) document.modelContext.registerTool(t);
  $('#mode').textContent = 'native WebMCP'; $('#mode').classList.add('native');
  $('#nativeNote').textContent = 'Your browser has WebMCP turned on, so the shaped lane runs through document.modelContext.executeTool, and the Tool Bench extension can see those tools.';
} else {
  $('#mode').textContent = 'simulated WebMCP';
  $('#nativeNote').textContent = 'Your browser doesn\'t have WebMCP turned on, so tool calls go straight to the same tool code. In Chrome 149–162 with the WebMCP flag, the shaped lane uses native executeTool.';
}

async function invoke(lane, name, args) {
  if (native && lane.side === 'shaped') {
    const tool = (await document.modelContext.getTools()).find(t => t.name === name);
    const raw = await document.modelContext.executeTool(tool, args);
    return JSON.parse(JSON.parse(raw).content[0].text);
  }
  const tool = lane.tools.find(t => t.name === name);
  return JSON.parse((await tool.execute(args)).content[0].text);
}

const fmtArgs = args => esc(JSON.stringify(args).replace(/"([a-zA-Z]+)":/g, '$1:'));
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const cartText = c => c.lines.map(l => `${l.quantity}× ${short(l.variantId)}`).join(', ') || 'empty';

async function runLane(lane, sc, { noGuard, beat }) {
  lane.store.reset(sc.initial);
  $('.log', lane.root).replaceChildren(); const v = $('.verdict', lane.root); v.textContent = ''; v.className = 'verdict';
  const names = lane.tools.map(t => t.name);
  let conflicts = 0;
  for (let step = 0; step < 2; step++) {
    await sleep(beat);
    const cart = await invoke(lane, 'get_cart', {});
    lane.log('agent', `🤖 <code>get_cart()</code> → v${cart.version}: ${esc(cartText(cart))}`);
    await sleep(beat);
    const calls = intentToCalls(sc.intent, names, cart);
    lane.log('agent', `🤖 plans ${calls.map(c => `<code>${c.tool}(${fmtArgs(c.args)})</code>`).join(' then ')}`);
    if (step === 0) {
      await sleep(beat);
      const cur = lane.store.getCart().lines.map(l => ({ ...l }));
      const i = cur.findIndex(l => l.variantId === sc.shopper.variantId);
      i >= 0 ? (cur[i].quantity = sc.shopper.quantity) : cur.push({ ...sc.shopper });
      lane.store.setLines(cur);
      lane.log('shopper', `🧑 meanwhile, the shopper sets <b>${esc(short(sc.shopper.variantId))}</b> to ${sc.shopper.quantity} → v${lane.store.getCart().version}`);
    }
    let conflict = false;
    for (const c of calls) {
      await sleep(beat);
      const args = noGuard && c.tool === 'update_cart' ? { ...c.args, expectedVersion: lane.store.getCart().version } : c.args;
      const r = await invoke(lane, c.tool, args);
      if (r.status === 'conflict') { conflict = true; lane.log('bad', `⛔ <code>${c.tool}</code> → <b>conflict</b>: cart changed since v${c.args.expectedVersion}`); break; }
      lane.log(r.status === 'ok' ? 'ok' : 'bad', `✅ <code>${c.tool}</code> → ${esc(r.status)}${r.cart ? `: ${esc(cartText(r.cart))}` : ''}`);
    }
    if (conflict && conflicts++ < 1) { await sleep(beat / 2); lane.log('agent', '🤖 re-reads the cart and retries'); continue; }
    break;
  }
  await sleep(beat);
  const ok = sc.check(lane.store.getCart());
  v.className = `verdict ${ok ? 'ok' : 'bad'}`;
  v.textContent = ok ? `✓ Correct: ${cartText(lane.store.getCart())}`
    : `✗ Wrong: ${cartText(lane.store.getCart())}, and no tool reported an error`;
  return ok;
}

function describeScenario() {
  const sc = SCENARIOS[$('#scenario').value];
  $('#scenarioNote').textContent = `Start: ${cartText({ lines: sc.initial })}. ${sc.expectedNote}`;
  for (const lane of Object.values(lanes)) { lane.store.reset(sc.initial); $('.log', lane.root).replaceChildren(); $('.verdict', lane.root).textContent = ''; }
}
$('#scenario').onchange = describeScenario;
$('#run').onclick = async () => {
  $('#run').disabled = true;
  const sc = SCENARIOS[$('#scenario').value];
  const opts = { noGuard: $('#noguard').checked, beat: Number(new URLSearchParams(location.search).get('beat')) || 750 };
  await Promise.all([runLane(lanes.shaped, sc, opts), runLane(lanes.pleading, sc, opts)]);
  $('#run').disabled = false;
};
describeScenario();

// ---------- lint ----------
const snapshot = tools => tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }));
for (const side of ['shaped', 'pleading']) {
  const r = lintTools(snapshot(lanes[side].tools));
  const box = $(`[data-lint="${side}"]`);
  const color = r.score >= 90 ? 'var(--ok)' : r.score >= 70 ? 'var(--warn)' : 'var(--bad)';
  box.innerHTML = `<h3>${side[0].toUpperCase() + side.slice(1)}</h3>
    <div class="score"><b>${r.score}</b><span>/ 100 agent-ready · ${r.counts.error} error, ${r.counts.warn} warn, ${r.counts.info} info</span></div>
    <div class="meter"><i style="width:0;background:${color}"></i></div>`;
  for (const f of r.findings.filter(f => f.severity !== 'info').concat(r.findings.filter(f => f.severity === 'info'))) {
    const d = el('div', 'finding');
    d.innerHTML = `<span class="sev ${f.severity}">${f.severity}</span><code>${esc(f.tool)}</code> ${esc(f.rule)}: ${esc(f.message)}`;
    box.append(d);
  }
  if (!r.findings.length) box.append(el('div', 'finding', 'No findings.'));
  requestAnimationFrame(() => setTimeout(() => { $('.meter i', box).style.width = `${r.score}%`; }, 100));
}

// ---------- results (stub run over eval/tasks.json, see docs/06) ----------
const RESULTS = [
  ['add', 6, 100, 100], ['set', 6, 100, 100], ['reduce', 5, 100, 100], ['remove', 5, 100, 100], ['swap', 5, 100, 100],
  ['multi', 4, 100, 100], ['clear', 3, 100, 100], ['read', 3, 100, 100], ['search', 3, 100, 100],
  ['race-other', 4, 100, 100, 1], ['race-same-add', 4, 100, 100, 1], ['race-same-set', 4, 100, 0, 1], ['checkout', 3, 100, 100, 1], ['edit-checkout', 3, 100, 100, 1],
];
$('#results').innerHTML = '<tr><th>Task kind</th><th>Tasks</th><th>Shaped</th><th>Pleading</th></tr>' +
  RESULTS.map(([k, n, s, p, hard]) => `<tr class="${hard ? 'hard' : ''}"><td>${k}</td><td>${n}</td><td class="${s === 100 ? 'ok' : 'bad'}">${s}%</td><td class="${p === 100 ? 'ok' : 'bad'}">${p}%</td></tr>`).join('') +
  '<tr><th>All</th><th>58</th><th>100%</th><th>93%</th></tr>';
