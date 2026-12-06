// Tools a store's platform registers for it. Their problems are labelled "comes from Shopify; you can't change this" so a
// store owner isn't sent to fix what they don't control. The Shopify list starts from Shopify's published checkout tools and
// is completed from real storefront scans (see docs/07-store-checker.md).
export const PLATFORMS = {
  Shopify: {
    detect: s => !!s.signals?.shopify,
    tools: new Set([
      // Storefront WebMCP tools: the same 12 on every standard (Liquid) Shopify store we scanned (Dec 6, 2026).
      'ask_business', 'browse_store', 'cancel_cart', 'create_cart', 'get_cart', 'get_product', 'get_ucp_profile', 'manage_orders',
      'proceed_to_checkout', 'search_catalog', 'show_variant', 'update_cart',
      // Checkout (Shopify changelog, Sep 2026) and the store's agent endpoint (/api/ucp/mcp).
      'get_checkout', 'update_checkout', 'complete_checkout', 'navigate_to_storefront', 'navigate_checkout', 'create_checkout',
      'cancel_checkout', 'get_order', 'lookup_catalog', 'search_locations', 'lookup_locations',
    ]),
    pattern: /^$/, // exact names only: a store's own tools must not be mistaken for Shopify's
  },
};

export function platformOf(scan) {
  for (const [name, p] of Object.entries(PLATFORMS)) if (p.detect(scan)) return name;
  return null;
}

export function isPlatformTool(platform, toolName) {
  const p = PLATFORMS[platform];
  return !!p && (p.tools.has(toolName) || p.pattern.test(toolName));
}
