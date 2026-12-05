// Plain-language homepage. Same machinery as site/app.js (the developer page): both stores run the repo's real tool code
// (demo-shop/tool-defs.js) and the stub planner (extension/models/stub.js), which always understands the request. The only
// difference between the two stores is the tool design. Here the visitor plays the shopper who edits the cart mid-task.
import { byId } from '../demo-shop/catalog.js';
import { makeToolSets } from '../demo-shop/tool-defs.js';
import { intentToCalls } from '../extension/models/stub.js';
import { lintTools } from '../extension/src/lint.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BEAT = Number(new URLSearchParams(location.search).get('beat')) || 900;
const COUNTDOWN = Number(new URLSearchParams(location.search).get('countdown')) || 8;

const TEE = 'tee-white-m';
const NAMES = { 'tee-white-m': ['👕', 'White T-shirt'], 'mug-white': ['☕', 'Coffee mug'] };
const INITIAL = [{ variantId: TEE, quantity: 3 }, { variantId: 'mug-white', quantity: 1 }];
const INTENT = { op: 'set', items: [{ variantId: TEE, quantity: 5 }] };
const qty = (c, id) => c.lines.find(l => l.variantId === id)?.quantity ?? 0;
const shirts = n => `${n} shirt${n === 1 ? '' : 's'}`;

// ---------- in-memory cart (same contract as demo-shop/store.js) ----------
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
  return { getCart: () => cart, setLines, describeCart, navigate: () => {},
    reset: lines => { cart = { version: 3, lines: lines.map(l => ({ ...l })) }; onChange?.(cart, true); } };
}

// ---------- stores ----------
function makeStore(side) {
  const root = $(`.store[data-side="${side}"]`);
  let prev = new Map();
  const render = (cart, quiet) => {
    $('.bag', root).replaceChildren(...cart.lines.map(l => {
      const [icon, name] = NAMES[l.variantId] ?? ['📦', byId[l.variantId].title];
      const li = el('li');
      li.append(el('span', 'icon', icon), el('span', 'name', name), el('b', 'qty', `× ${l.quantity}`));
      if (!quiet && prev.get(l.variantId) !== l.quantity) { li.classList.add('flash'); setTimeout(() => li.classList.remove('flash'), 900); }
      return li;
    }));
    prev = new Map(cart.lines.map(l => [l.variantId, l.quantity]));
  };
  const store = memStore(render);
  const tools = makeToolSets(store)[side];
  const say = (who, text) => { const li = el('li', who); li.textContent = text; $('.feed', root).append(li); };
  return { side, root, store, tools, say };
}
const stores = { shaped: makeStore('shaped'), pleading: makeStore('pleading') };

async function invoke(s, name, args) {
  const tool = s.tools.find(t => t.name === name);
  return JSON.parse((await tool.execute(args)).content[0].text);
}

// Translate the planner's tool calls into words.
function planText(calls) {
  return calls.map(c => {
    if (c.tool === 'update_cart') return `make it ${shirts(c.args.lines.find(l => l.variantId === TEE)?.quantity ?? 0)}`;
    if (c.tool === 'add_to_cart') return `add ${c.args.quantity} more`;
    if (c.tool === 'remove_from_cart') return 'take the shirts out';
    return c.tool;
  }).join(', then ');
}

// ---------- the shopper's move: one choice, applied to both stores ----------
let choose; let waiting = 0; let choice;
function shopperMove() {
  return new Promise(resolve => {
    if (++waiting < 2) { choice.then(resolve); return; }
    const bar = $('#actionbar'); bar.hidden = false; bar.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    let left = COUNTDOWN;
    const tick = () => { $('#countdown').textContent = `No choice in ${left}s and we'll add one for you.`; };
    tick();
    const timer = setInterval(() => { left--; if (left <= 0) choose('auto'); else tick(); }, 1000);
    choice.then(c => { clearInterval(timer); bar.hidden = true; resolve(c); });
  });
}

async function runStore(s) {
  s.store.reset(INITIAL);
  $('.feed', s.root).replaceChildren();
  const res = $('.result', s.root); res.textContent = ''; res.className = 'result';
  const names = s.tools.map(t => t.name);
  let retried = false, mine = 'leave';
  for (let step = 0; step < 2; step++) {
    await sleep(BEAT);
    const cart = await invoke(s, 'get_cart', {});
    s.say('agent', `🤖 Looks at your cart: ${shirts(qty(cart, TEE))}.`);
    await sleep(BEAT);
    const calls = intentToCalls(INTENT, names, cart);
    s.say('agent', `🤖 Plans to ${planText(calls)}.`);
    if (step === 0) {
      mine = await shopperMove();
      if (mine !== 'leave') {
        const cur = s.store.getCart().lines.map(l => ({ ...l }));
        cur.find(l => l.variantId === TEE).quantity += 1;
        s.store.setLines(cur);
        s.say('you', `🧑 ${mine === 'auto' ? 'We added a shirt for you' : 'You added a shirt'}. Now ${shirts(qty(s.store.getCart(), TEE))}.`);
      }
    }
    let conflict = false;
    for (const c of calls) {
      await sleep(BEAT);
      const r = await invoke(s, c.tool, c.args);
      if (r.status === 'conflict') { conflict = true; s.say('stop', '🛑 Store: “Your cart changed since you looked.” Nothing was changed.'); break; }
      s.say('done', `✅ Store: “Done.” Cart now has ${shirts(qty(r.cart ?? s.store.getCart(), TEE))}.`);
    }
    if (conflict && !retried) { retried = true; await sleep(BEAT / 2); s.say('agent', '🤖 Checks the cart again…'); continue; }
    break;
  }
  await sleep(BEAT);
  const n = qty(s.store.getCart(), TEE), ok = n === 5;
  res.className = `result ${ok ? 'ok' : 'bad'}`;
  res.textContent = ok ? '✓ Exactly 5 shirts, just what you asked for.'
    : `✗ ${shirts(n)}. You asked for 5, and the store said everything was fine.`;
  return { ok, mine };
}

$('#addone').onclick = () => choose('add');
$('#leave').onclick = () => choose('leave');
$('#start').onclick = async () => {
  const btn = $('#start'); btn.disabled = true; $('#summary').textContent = ''; $('#hint').textContent = 'The assistant is working…';
  waiting = 0; choice = new Promise(r => { choose = r; });
  const narrow = matchMedia('(max-width: 760px)').matches;
  if (narrow) $('.stores').scrollIntoView({ block: 'start', behavior: 'smooth' });
  const [a, b] = await Promise.all([runStore(stores.shaped), runStore(stores.pleading)]);
  const changed = a.mine !== 'leave';
  $('#summary').textContent = !changed
    ? 'Both stores got it right, because nothing changed while the assistant worked. Run it again and add a shirt mid-task.'
    : a.ok && !b.ok ? 'Same assistant, same request, same change to the cart. The only difference is how each store built its buttons for AI.'
    : 'Run it again to see the difference.';
  if (narrow && changed) $('.store[data-side="pleading"] .result').scrollIntoView({ block: 'center', behavior: 'smooth' });
  btn.disabled = false; btn.textContent = changed ? '↻ Run it again' : '↻ Run it again, and add a shirt this time';
  $('#hint').textContent = '';
};
for (const s of Object.values(stores)) s.store.reset(INITIAL);

// ---------- grades for store owners (the real linter, in plain words) ----------
const PLAIN = {
  'incremental-mutation': 'Uses “add 2” instead of “make it 5”, so a stale look at the cart leads to the wrong amount.',
  'no-concurrency-guard': 'Doesn’t check whether the cart changed since the assistant looked.',
  'pleading-description': 'Relies on ALL-CAPS warnings to the assistant instead of a safer design.',
  'count-not-integer': 'Would accept an order for 1.5 shirts.',
  'unbounded-count': 'Would accept 0 or negative quantities.',
  'long-description': 'Gives the assistant a long essay to read; small assistants skim it.',
  'free-text-id': 'Makes the assistant guess product codes instead of choosing from a list.',
  'missing-consequential-hint': 'Doesn’t tell the assistant which actions need your OK first (like paying).',
  'missing-readonly-hint': 'Doesn’t say which actions are safe, look-only ones.',
  'no-state-read': 'Gives the assistant no way to look at the cart first.',
};
const gradeOf = n => (n >= 90 ? 'A' : n >= 80 ? 'B' : n >= 70 ? 'C' : n >= 60 ? 'D' : 'F');
const snapshot = tools => tools.map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations }));
for (const side of ['shaped', 'pleading']) {
  const r = lintTools(snapshot(stores[side].tools));
  const g = gradeOf(r.score);
  const box = $(`[data-grade="${side}"]`);
  box.className = `grade-${g}`;
  box.append(el('h3', '', side === 'shaped' ? '🛡️ Careful store' : '🤷 Careless store'));
  const row = el('div', 'graderow'); row.append(el('b', 'letter', g), el('span', '', `${r.score} / 100 ready for AI shoppers`));
  box.append(row);
  const rules = [...new Set(r.findings.filter(f => PLAIN[f.rule]).map(f => f.rule))];
  const ul = el('ul');
  if (!rules.length) ul.append(el('li', 'good', 'Nothing to fix.'));
  for (const rule of rules) ul.append(el('li', '', PLAIN[rule]));
  box.append(ul);
}
