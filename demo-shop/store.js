// Cart state lives in localStorage so it survives navigating to checkout.html.
import { byId } from './catalog.js';
const KEY = 'webmcp-bench-cart';
const listeners = new Set();

export function getCart() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? { version: 1, lines: [] }; }
  catch { return { version: 1, lines: [] }; }
}
export function setLines(lines) {
  const merged = new Map();
  for (const l of lines) if (byId[l.variantId] && l.quantity > 0) merged.set(l.variantId, (merged.get(l.variantId) ?? 0) + l.quantity);
  const cart = { version: getCart().version + 1, lines: [...merged].map(([variantId, quantity]) => ({ variantId, quantity })) };
  localStorage.setItem(KEY, JSON.stringify(cart));
  listeners.forEach(fn => fn(cart));
  return cart;
}
export const onCartChange = fn => listeners.add(fn);
export const describeCart = (cart = getCart()) => ({
  version: cart.version,
  lines: cart.lines.map(l => ({ ...l, title: byId[l.variantId].title, unitPrice: byId[l.variantId].price })),
  total: cart.lines.reduce((s, l) => s + l.quantity * byId[l.variantId].price, 0),
});

// Hooks for the eval harness only (page world; never exposed as tools).
window.__shop = {
  reset: lines => { localStorage.removeItem('webmcp-bench-last-order'); return setLines(lines); },
  state: () => getCart(),
  lastOrder: () => JSON.parse(localStorage.getItem('webmcp-bench-last-order') || 'null'),
  apply: (fn) => setLines(fn(getCart().lines)),
  setDesign: d => localStorage.setItem('webmcp-bench-design', d) };
