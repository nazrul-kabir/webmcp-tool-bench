// Tool definitions for both designs, independent of where the cart lives.
// Used by the demo shop (localStorage store) and by the live playground (in-memory stores).
import { CATALOG, byId, label } from './catalog.js';

const text = obj => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const search = ({ query = '' }) => {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return text(CATALOG.filter(p => words.every(w => label(p).toLowerCase().includes(w) || p.variantId.includes(w)))
    .map(p => ({ variantId: p.variantId, name: label(p), price: p.price })));
};

/** @param store { getCart(), setLines(lines), describeCart(cart?), navigate?() } */
export function makeToolSets(store) {
  const { getCart, setLines, describeCart } = store;
  const navigate = store.navigate ?? (() => { location.href = 'checkout.html'; });
  const common = [
    {
      name: 'search_products',
      description: 'Search the catalog. Returns matching variants with their variantId.',
      inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Words to match, e.g. "black tee"' } }, required: ['query'] },
      annotations: { readOnlyHint: true },
      execute: search,
    },
    {
      name: 'get_cart',
      description: 'Return the current cart: version, lines and total.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: () => text(describeCart()),
    },
    {
      name: 'go_to_checkout',
      description: 'Navigate to the checkout page.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: false },
      execute: () => { setTimeout(navigate, 50); return text({ status: 'navigating' }); },
    },
  ];

  // "Shaped": one full-state, idempotent mutation. The schema carries the constraints.
  const shaped = [
    ...common,
    {
      name: 'update_cart',
      description: 'Replace the cart with exactly these lines.',
      inputSchema: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            description: 'The complete desired cart. Omitted variants are removed. Empty array empties the cart.',
            items: {
              type: 'object',
              properties: {
                variantId: { type: 'string', enum: CATALOG.map(p => p.variantId) },
                quantity: { type: 'integer', minimum: 1, maximum: 20 },
              },
              required: ['variantId', 'quantity'],
            },
          },
          expectedVersion: { type: 'integer', description: 'cart.version from get_cart; the update is rejected if the cart changed since.' },
        },
        required: ['lines', 'expectedVersion'],
      },
      annotations: { readOnlyHint: false },
      execute: ({ lines, expectedVersion }) => {
        const cart = getCart();
        if (expectedVersion !== cart.version) return text({ status: 'conflict', cart: describeCart(cart) });
        const bad = (lines ?? []).filter(l => !byId[l.variantId] || !Number.isInteger(l.quantity) || l.quantity < 1);
        if (bad.length) return text({ status: 'invalid', invalidLines: bad });
        return text({ status: 'ok', cart: describeCart(setLines(lines)) });
      },
    },
  ];

  // "Pleading": incremental mutations, loose types, rules written into descriptions.
  const pleading = [
    ...common,
    {
      name: 'add_to_cart',
      description: 'Add a product to the cart. IMPORTANT: the quantity is ADDED to any quantity already in the cart, it does NOT set it. ' +
        'If the user wants a specific total quantity you MUST call get_cart first and add only the difference. ' +
        'NEVER call this twice for the same request. Use the exact product id from search_products, e.g. "tee-black-m". ' +
        'To reduce a quantity you must call remove_from_cart and then add_to_cart again with the new quantity.',
      inputSchema: { type: 'object', properties: { productId: { type: 'string' }, quantity: { type: 'number' } }, required: ['productId'] },
      annotations: { readOnlyHint: false },
      execute: ({ productId, quantity = 1 }) => {
        if (!byId[productId]) return text({ status: 'error', message: `Unknown product ${productId}` });
        const q = Math.trunc(Number(quantity));
        if (!(q > 0)) return text({ status: 'error', message: 'quantity must be positive' });
        return text({ status: 'ok', cart: describeCart(setLines([...getCart().lines, { variantId: productId, quantity: q }])) });
      },
    },
    {
      name: 'remove_from_cart',
      description: 'Remove a product line from the cart ENTIRELY (all units). Please be careful: this cannot be undone. ' +
        'Do not use this to reduce quantity unless you re-add the remaining units afterwards with add_to_cart.',
      inputSchema: { type: 'object', properties: { productId: { type: 'string' } }, required: ['productId'] },
      annotations: { readOnlyHint: false },
      execute: ({ productId }) => {
        const cart = getCart();
        if (!cart.lines.some(l => l.variantId === productId)) return text({ status: 'error', message: `${productId} is not in the cart` });
        return text({ status: 'ok', cart: describeCart(setLines(cart.lines.filter(l => l.variantId !== productId))) });
      },
    },
  ];
  return { shaped, pleading };
}
