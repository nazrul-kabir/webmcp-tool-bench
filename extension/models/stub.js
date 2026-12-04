// Deterministic baseline, not a model. Used to test the harness end to end without model weights.
// With a structured task.intent (eval) it maps intent → calls for whichever tool design the page has,
// i.e. a perfect-understanding ceiling. Without one it falls back to keyword matching on tool names.

const qtyIn = (lines, id) => lines.find(l => l.variantId === id)?.quantity ?? 0;

// intent: {op:'read'} | {op:'search', query} | {op:'clear'} | {op:'set', items:[{variantId, quantity}]}  (quantity 0 = remove)
export function intentToCalls(intent, toolNames, cart) {
  const has = n => toolNames.includes(n);
  const lines = cart?.lines ?? [];
  if (intent.op === 'read') return [{ tool: 'get_cart', args: {} }];
  if (intent.op === 'search') return [{ tool: 'search_products', args: { query: intent.query } }];
  const targets = intent.op === 'clear' ? lines.map(l => ({ variantId: l.variantId, quantity: 0 })) : intent.items;

  if (has('update_cart')) {
    const next = new Map(lines.map(l => [l.variantId, l.quantity]));
    for (const t of targets) t.quantity > 0 ? next.set(t.variantId, t.quantity) : next.delete(t.variantId);
    return [{ tool: 'update_cart', args: { lines: [...next].map(([variantId, quantity]) => ({ variantId, quantity })), expectedVersion: cart?.version } }];
  }
  if (has('add_to_cart')) {
    const calls = [];
    for (const { variantId, quantity } of targets) {
      const cur = qtyIn(lines, variantId);
      if (quantity === cur) continue;
      if (quantity > cur && cur > 0) { calls.push({ tool: 'add_to_cart', args: { productId: variantId, quantity: quantity - cur } }); continue; }
      if (cur > 0) calls.push({ tool: 'remove_from_cart', args: { productId: variantId } });
      if (quantity > 0) calls.push({ tool: 'add_to_cart', args: { productId: variantId, quantity } });
    }
    return calls;
  }
  return [];
}

function keywordPick(task, tools) {
  const words = task.toLowerCase().split(/\W+/).filter(w => w.length > 2);
  const score = t => words.filter(w => `${t.name.replace(/_/g, ' ')} ${t.description}`.toLowerCase().includes(w)).length;
  const best = [...tools].sort((a, b) => score(b) - score(a))[0];
  if (!best) return [];
  const args = {};
  for (const k of best.inputSchema?.required ?? []) if (best.inputSchema.properties?.[k]?.type === 'string') args[k] = task;
  return [{ tool: best.name, args }];
}

export async function chooseCalls({ task, intent, tools, context }) {
  const cart = context?.find(c => c.tool === 'get_cart')?.result;
  const calls = intent ? intentToCalls(intent, tools.map(t => t.name), cart) : keywordPick(task, tools);
  return { calls, raw: JSON.stringify({ calls }) };
}
