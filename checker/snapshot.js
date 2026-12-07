// Runs inside the page (page.evaluate). Same snapshot as extension/src/content.js: copy the fields explicitly, because
// WebMCP tool objects expose them as prototype getters. Never executes a tool.
export async function snapshotTools() {
  if (!document.modelContext) return null;
  const parse = v => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return v; } };
  return (await document.modelContext.getTools()).map(t => ({
    name: t.name, description: t.description || '',
    inputSchema: parse(t.inputSchema) ?? { type: 'object', properties: {} },
    annotations: t.annotations ? JSON.parse(JSON.stringify(t.annotations)) : null,
    declarative: !!document.querySelector(`form[toolname="${CSS.escape(t.name)}"]`),
  }));
}

// Also runs in the page: what an AI can learn from the page besides tools.
export function pageSignals() {
  const types = [];
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const walk = v => { if (!v || typeof v !== 'object') return; if (Array.isArray(v)) return v.forEach(walk);
        const t = v['@type']; if (t) types.push(...[].concat(t).map(String)); walk(v['@graph']); };
      walk(JSON.parse(s.textContent));
    } catch { /* ignore broken JSON-LD */ }
  }
  const shopifyAsset = !!document.querySelector('script[src*="cdn.shopify.com"],link[href*="cdn.shopify.com"],script[src*="/cdn/shop/"]');
  return {
    title: document.title.slice(0, 200),
    webmcp: !!document.modelContext,
    jsonLdTypes: [...new Set(types)].slice(0, 20),
    productData: types.some(t => /^(Product|ProductGroup|Offer|AggregateOffer)$/.test(t)),
    shopify: !!window.Shopify || shopifyAsset,
    hydrogen: !!document.querySelector('meta[name="generator"][content*="Hydrogen" i]') || !!window.__remixContext,
    declarativeForms: document.querySelectorAll('form[toolname]').length,
    productLink: findProductLink(),
  };
  // A product page on the same site to check too: the first link that looks like one (Shopify's /products/<handle>, and
  // the common /product/, /p/ and /item/ shapes). Defined inside so page.evaluate gets it with pageSignals.
  function findProductLink() {
    const here = location.pathname;
    for (const a of document.querySelectorAll('a[href]')) {
      let u; try { u = new URL(a.getAttribute('href'), location.href); } catch { continue; }
      if (u.origin !== location.origin || u.pathname === here) continue;
      if (/\/(products?|p|item)\/[^/]+\/?$/i.test(u.pathname) && !/\/collections?\/[^/]+\/?$/i.test(u.pathname)) return u.origin + u.pathname;
    }
    return null;
  }
}
