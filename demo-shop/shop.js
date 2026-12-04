import { CATALOG, byId, label } from './catalog.js';
import { getCart, setLines, onCartChange } from './store.js';
import { registerShopTools } from './tools.js';

const $ = s => document.querySelector(s);
function el(tag, text, attrs = {}) { const e = document.createElement(tag); e.textContent = text; Object.assign(e, attrs); return e; }

function renderCart(cart = getCart()) {
  $('#cart').replaceChildren(...cart.lines.map(l => {
    const li = el('li', `${l.quantity} × ${label(byId[l.variantId])} `);
    li.dataset.variant = l.variantId;
    li.append(el('button', 'remove', { onclick: () => setLines(getCart().lines.filter(x => x.variantId !== l.variantId)) }));
    return li;
  }));
  $('#total').textContent = `Total $${cart.lines.reduce((s, l) => s + l.quantity * byId[l.variantId].price, 0)} · v${cart.version}`;
}

$('#products').replaceChildren(...CATALOG.map(p => {
  const li = el('li', `${label(p)} — $${p.price} `);
  li.append(el('button', 'add', { onclick: () => setLines([...getCart().lines, { variantId: p.variantId, quantity: 1 }]) }));
  return li;
}));

// Tools and UI share one store, so agent changes show up on screen (Shopify's "UI drift" lesson).
onCartChange(renderCart);
window.addEventListener('storage', () => renderCart());
renderCart();

const { design, registered } = registerShopTools();
$('#status').textContent = document.modelContext
  ? `WebMCP: ${design} design, ${registered.length} tools`
  : 'WebMCP unavailable (enable chrome://flags/#enable-webmcp-testing)';
document.documentElement.dataset.design = design;
