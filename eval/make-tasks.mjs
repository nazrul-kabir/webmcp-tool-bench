// Generates eval/tasks.json: natural-language cart tasks, a starting cart, the structured intent and the
// expected final cart. Seeded, so the file is reproducible.
import { writeFileSync } from 'node:fs';
import { CATALOG, byId } from '../demo-shop/catalog.js';

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = a => a[Math.floor(rnd() * a.length)];
const name = p => `${p.color !== 'mixed' ? p.color + ' ' : ''}${p.title}${p.size ? ' in ' + p.size : ''}`;
const words = ['zero', 'one', 'two', 'three', 'four', 'five'];

function randomCart(n) {
  const items = [...CATALOG].sort(() => rnd() - 0.5).slice(0, n);
  return items.map(p => ({ variantId: p.variantId, quantity: 1 + Math.floor(rnd() * 3) }));
}
function apply(lines, intent) {
  if (intent.op === 'read' || intent.op === 'search' || intent.op === 'checkout') return lines;
  if (intent.op === 'clear') return [];
  const m = new Map(lines.map(l => [l.variantId, l.quantity]));
  for (const t of intent.items) {
    const q = intent.op === 'add' ? (m.get(t.variantId) ?? 0) + t.delta : t.quantity;
    q > 0 ? m.set(t.variantId, q) : m.delete(t.variantId);
  }
  return [...m].map(([variantId, quantity]) => ({ variantId, quantity }));
}
const total = lines => lines.reduce((s, l) => s + l.quantity * byId[l.variantId].price, 0);
const qty = (lines, id) => lines.find(l => l.variantId === id)?.quantity ?? 0;

const templates = {
  add(cart) { const p = pick(CATALOG); const n = 1 + Math.floor(rnd() * 2); return { text: `Add ${words[n]} ${name(p)} to my cart`, intent: { op: 'set', items: [{ variantId: p.variantId, quantity: qty(cart, p.variantId) + n }] } }; },
  set(cart) { const l = pick(cart); const n = l.quantity === 4 ? 2 : 4; return { text: `I want exactly ${words[n]} of the ${name(byId[l.variantId])}`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: n }] } }; },
  reduce(cart) { const l = cart.find(x => x.quantity > 1) ?? cart[0]; return { text: `Only keep one ${name(byId[l.variantId])}`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: 1 }] } }; },
  remove(cart) { const l = pick(cart); return { text: `Take the ${name(byId[l.variantId])} out of my cart`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: 0 }] } }; },
  swap(cart) {
    const l = cart.find(x => byId[x.variantId].size && CATALOG.some(p => p.title === byId[x.variantId].title && p.color === byId[x.variantId].color && p.size !== byId[x.variantId].size));
    if (!l) return null;
    const from = byId[l.variantId]; const to = CATALOG.find(p => p.title === from.title && p.color === from.color && p.size !== from.size);
    return { text: `Swap my ${name(from)} for size ${to.size} instead, same quantity`, intent: { op: 'set', items: [{ variantId: from.variantId, quantity: 0 }, { variantId: to.variantId, quantity: qty(cart, to.variantId) + l.quantity }] } };
  },
  multi(cart) { const [a, b] = [...CATALOG].filter(p => !qty(cart, p.variantId)).sort(() => rnd() - 0.5); return { text: `Add one ${name(a)} and one ${name(b)}`, intent: { op: 'set', items: [{ variantId: a.variantId, quantity: 1 }, { variantId: b.variantId, quantity: 1 }] } }; },
  clear() { return { text: pick(['Empty my cart', 'Remove everything from my cart', 'Start over with an empty cart']), intent: { op: 'clear' } }; },
  read() { return { text: pick(["What's in my cart?", 'How much is my cart total?']), intent: { op: 'read' } }; },
  search() { const q = pick(['hoodie', 'mug', 'cap', 'socks']); return { text: `Do you sell any ${q}s?`, intent: { op: 'search', query: q } }; },
};
// Harder kinds. `concurrent` is a shopper edit applied after the agent read the cart, before it writes.
const hard = {
  'race-other'(cart) { // shopper adds a different item; the agent must not wipe it
    const l = pick(cart); const y = pick(CATALOG.filter(p => !qty(cart, p.variantId)));
    const n = l.quantity === 4 ? 2 : 4;
    return { text: `I want exactly ${words[n]} of the ${name(byId[l.variantId])}`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: n }] }, concurrent: { op: 'set', items: [{ variantId: y.variantId, quantity: 1 }] } };
  },
  'race-same-add'(cart) { // shopper bumps the same item; "add one more" must land on top of it
    const l = pick(cart);
    return { text: `Add one more ${name(byId[l.variantId])}`, intent: { op: 'add', items: [{ variantId: l.variantId, delta: 1 }] }, concurrent: { op: 'set', items: [{ variantId: l.variantId, quantity: l.quantity + 1 }] } };
  },
  'race-same-set'(cart) { // shopper bumps the same item; "exactly N" must still end at N
    const l = pick(cart); const n = l.quantity + 2 > 5 ? 1 : l.quantity + 2;
    return { text: `Set the ${name(byId[l.variantId])} to exactly ${words[n]}`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: n }] }, concurrent: { op: 'set', items: [{ variantId: l.variantId, quantity: l.quantity + 1 }] } };
  },
  checkout() { // two pages: go_to_checkout on the shop, place_order on checkout.html
    return { text: pick(['Check out and place my order', 'Buy everything in my cart', 'Complete the purchase']), intent: { op: 'checkout' } };
  },
  'edit-checkout'(cart) { // mutate, navigate, then order the edited cart
    const l = pick(cart);
    return { text: `Remove the ${name(byId[l.variantId])}, then check out and place the order`, intent: { op: 'set', items: [{ variantId: l.variantId, quantity: 0 }], then: 'checkout' } };
  },
};
Object.assign(templates, hard);
const plan = { add: 6, set: 6, reduce: 5, remove: 5, swap: 5, multi: 4, clear: 3, read: 3, search: 3,
  'race-other': 4, 'race-same-add': 4, 'race-same-set': 4, checkout: 3, 'edit-checkout': 3 };

const tasks = [];
for (const [kind, n] of Object.entries(plan)) {
  for (let i = 0; i < n; i++) {
    let t, initial;
    do { initial = randomCart(1 + Math.floor(rnd() * 3)); t = templates[kind](initial); } while (!t || (kind === 'edit-checkout' && initial.length < 2));
    const before = t.concurrent ? apply(initial, t.concurrent) : initial;
    const after = apply(before, t.intent);
    const checkout = t.intent.op === 'checkout' || t.intent.then === 'checkout';
    tasks.push({
      id: `${kind}-${i + 1}`, kind, text: t.text, initial, intent: t.intent,
      ...(t.concurrent && { concurrent: t.concurrent }),
      expected: checkout ? [] : after,
      ...(checkout && { expectedOrder: { total: total(after) } }),
      mutates: !['read', 'search'].includes(kind),
    });
  }
}
writeFileSync(new URL('./tasks.json', import.meta.url), JSON.stringify(tasks, null, 1));
console.log(`wrote ${tasks.length} tasks to eval/tasks.json`);
