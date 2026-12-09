# 07: Store checker spike: real stores, Dec 6, 2026

Goal: before building the `/check` page, confirm that a serverless headless Chromium can see real stores' WebMCP tools, measure how long a check takes, and calibrate the linter against Shopify's real tools.

## Setup
- `api/check.mjs` deployed as a Vercel **preview** function: Node 22, 2 GB, 60 s, `@sparticuz/chromium` 158.0.0 driven by `playwright-core` 1.63.0, with `--enable-features=WebMCP,WebMCPTesting`.
- Each scan gets a fresh browser context, and all of its traffic goes through `checker/egress-proxy.mjs`.
- It lists tools and never calls one.
- The preview was deployed by direct file upload, because GitHub-sourced deploys started failing with `no_github_account_connected`.

## Results
| Store | What it is | Tools on the page | Shopify agent endpoint (`/api/ucp/mcp`) | Report | Scan time |
|---|---|---|---|---|---|
| allbirds.com | Shopify, Liquid theme | 12 | 16 tools | **A** (94 after calibration) | 9.1 s |
| allbirds.com/collections/mens | same store, another page | 12 (same) | 16 | A | 14.2 s |
| rothys.com | Shopify, Liquid theme | 12 (**identical** to Allbirds) | 16 | A | 8.6 s |
| colourpop.com | Shopify | 0 | 14 tools | Partly ready (agent endpoint only) | 8.0 s |
| hydrogen.shop | Shopify Hydrogen demo | 0 | 14 tools | Partly ready | 2.4 s |
| gymshark.com | Shopify, custom storefront | 0 | 404 | Not ready | 9.8 s |
| nike.com | not Shopify | 0 | – | Not ready | 6.6 s |
| bombas.com | bot wall ("Vercel Security Checkpoint", HTTP 429) | – | – | **Blocked** (new state) | 1.7 s |
| brooklinen.com | Shopify, Liquid theme | 12 | 16 | A (94); first hit Vercel's 60 s limit, fixed (see below) | 15.0 s |

**Shopify's 12 storefront tools:**
- `ask_business`, `browse_store`, `cancel_cart`, `create_cart`, `get_cart`, `get_product`, `get_ucp_profile`, `manage_orders`, `proceed_to_checkout`, `search_catalog`, `show_variant`, `update_cart`.
- All carry annotations: `readOnlyHint` on the reads, and `untrustedContentHint` on anything returning store content.
- Shopify's `update_cart` is a full replacement ("2 means 2, not 2 more"), which is the shape this project argues for. It has **no version guard**, though, so a shopper's simultaneous change can be overwritten.

## What we learned
1. **The approach works.** Serverless Chromium 158 with the WebMCP flag sees real Shopify tools, and scans take 2–14 s (warm). Nothing was blocked by the proxy on real stores.
2. **Most Shopify grades are Shopify's, not the owner's.** Every standard Shopify store gets the same 12 tools, so the report now says "uses Shopify's standard AI tools; nothing for you to fix". It attributes problems to Shopify and grades only what the store adds itself (apps, custom code).
3. **Pages without tools aren't necessarily dark.** Several Shopify stores have no page tools but answer on Shopify's agent endpoint, so the report has a "partly ready" state for them.
4. **Bot walls exist.** A 401/403/429/503 status or a challenge-page title now reads "this store blocked our checker", not "not ready".

## Linter calibration (from these scans)
- **`no-concurrency-guard`** applies only to tools that overwrite or adjust state (`update_`, `set_`, `add_`, `remove_`, …). It no longer fires on navigation tools (`browse_store`, `show_variant`, `proceed_to_checkout`), on `create_cart`, or on `cancel_cart`. Side effect: the careful demo store scores **95** instead of 90 on the CLI, because its newsletter form is no longer flagged.
- **`missing-consequential-hint`** no longer treats every `cancel` as consequential, only cancelling an order, subscription, booking, reservation or membership. Emptying a cart is reversible.
- **The request cap** counts only requests we let through (images, fonts and media are skipped first), and is raised to 400. Allbirds made 424 requests, so the old cap could cut scripts off.
- **Shopify's agent-endpoint tools are listed but not graded.** Grading them produced a confusing "D" from missing annotations, which the MCP endpoint doesn't carry.

## The /check page (Dec 6)
- `site/check.html` + `check.js`: paste a link (or open a shared `/check?url=` link) and the report renders in place: grade,
  "what to fix" (yours vs Shopify's), the tool list, other checks, a developer list with copy buttons. Not-ready, partly-ready,
  blocked and error states each get their own plain message. Store text is rendered as text only (tested with an `<img onerror>` description).
- The homepage's "Run an online store?" section has the same link box.
- Abuse limit: 10 real scans per visitor per 10 minutes, in memory per warm instance. Cached answers (1 hour) don't count.
- Deploy note: Vercel bundles the function with its own `npm install`, which also installed the dev-only
  `@huggingface/transformers`, and its `onnxruntime-node` install script failed (GPU binary 404). It was removed from
  `package.json`; `npm run vendor` already tells you to install it explicitly.

- **Hang fix:** brooklinen.com ran the function into Vercel's 60 s limit. `page.evaluate` and `context.close` have no
  timeout, so a page whose main thread never yields hangs them (reproduced locally: the old scan still hung at 30 s on a
  `for(;;){}` page). Each now has its own timeout, and the whole scan has a 45 s budget that returns a plain "kept us waiting" message.

## Production (Dec 7)
Live at webmcp-tool-bench.vercel.app/check. Checked there: allbirds.com A (94, 11.5 s), rothys.com A (94, 10.4 s),
brooklinen.com A (94, 15.0 s), nike.com not ready (8.7 s), `localhost` refused with a plain message. A repeat request is
served from Vercel's cache (`x-vercel-cache: HIT`). The per-visitor limit is unit-checked, not load-tested live.

The function also has a hard 50 s deadline (504 with a plain message, browser reset) and logs each scan phase
(`check <host> <phase> <ms>`).

Deploy note: GitHub-sourced deploys fail (`no_github_account_connected`), so production is deployed by uploading a
`vercel.json` whose install step downloads the exact public commit from GitHub and builds it.

## After launch review (Dec 7)
- **Softer Shopify grade:** an A or B that carries a non-info problem from the platform now reads "Grade A, with one known
  gap from Shopify", and the line no longer says "shop here safely". Shopify's `update_cart` has no version check, which is
  the exact failure the homepage demonstrates, so the plain "A" undersold it.
- **Product page:** after the homepage the checker follows the first same-site product link (`/products/<handle>`,
  `/product/`, `/p/`, `/item/`) when the 45 s budget has at least 20 s left. Its tools are merged (each tool says where it was
  offered), and product data is judged on the product page instead of the homepage, which never has it on most stores.

- **Live (Dec 8):** rothys.com A with one known gap, product page `/products/womens-teddy-slipper-oat-milk` has product
  data, 19.4 s. brooklinen.com same grade, 27.2 s. Its first product link was a gift card, which is a poor sample.
  First try on Rothy's failed: its homepage used the whole 400-request cap, so the product page's own request was
  blocked. The cap is now per page (test added).

- **Speed (Dec 8):** the product tab starts as soon as a product link exists: in the first HTML (Rothy's) or, for
  stores that render links with scripts (Brooklinen), only after the homepage settles. Two Shopify tabs are CPU-bound
  on a 2 GB function (about one vCPU), so the function now has 3009 MB. Results: rothys.com 17.5 s (was 19.4),
  brooklinen.com 24.2 s (was 29–30). Brooklinen now samples a sheet set, not a gift card. On production, allbirds.com
  took 28.5 s (homepage-only was 11.5 s): the second full browser tab is the cost.

- **Faster product check (Dec 9):** the product page's HTML is fetched server-side (guarded on every hop, 1.5 MB cap)
  and its JSON-LD read, about a second, in parallel with the homepage. It is opened in a browser tab only when the
  homepage has tools its platform doesn't supply, because only then can the product page's tools differ.
  Preview results: rothys.com 9.9 s (was 17.5), brooklinen.com 13.1 s (was 24.2), allbirds.com 7.5 s (was 28.5).
  Brooklinen's raw HTML has no product data (its scripts add it), so it wrongly read "no product data". Fix: schema.org
  microdata in the HTML also counts, and when the HTML still shows none the browser tab opens as a fallback (budget
  permitting). Stores like Brooklinen pay the extra seconds; stores with product data in their HTML don't.
  Production (3914d6e): allbirds.com 11.9 s, product data found from HTML. brooklinen.com warm 31.1 s via the
  fallback tab, product data found (homepage alone took 16.5 s that run). One cold-start Brooklinen run found no
  product link before the homepage settled, so no product page was checked (25.2 s).

## Still to do
- (done Dec 8: gift cards skipped, main-content links preferred, product page runs in a second tab in parallel)
- Reconnect GitHub in Vercel so pushes deploy again.
