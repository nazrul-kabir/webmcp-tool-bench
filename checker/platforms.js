// Tools a store's platform registers for it. Their problems are labelled "comes from Shopify; you can't change this" so a
// store owner isn't sent to fix what they don't control. The Shopify list starts from Shopify's published checkout tools and
// is completed from real storefront scans (see docs/07-store-checker.md).
export const PLATFORMS = {
  Shopify: {
    detect: s => !!s.signals?.shopify,
    tools: new Set([
      // Checkout (Shopify changelog, Sep 2026)
      'get_checkout', 'update_checkout', 'complete_checkout', 'navigate_to_storefront', 'navigate_checkout',
    ]),
    // Storefront tools are filled in from the spike; until then, treat cart/catalog tool names on a Shopify page as Shopify's.
    pattern: /^(search_(shop_)?catalog|lookup_catalog|get_product(_details)?|get_cart|update_cart|create_cart|add_to_cart|remove_from_cart|get_shop_policies|search_shop_policies_and_faqs|navigate_to_checkout|get_collection)s?$/,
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
