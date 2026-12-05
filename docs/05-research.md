# 05 · Research: ecosystem, competition, market, ideas, roadmap

Desk research from public sources by a parallel research session, 4 Dec 2026. Items marked *(unverified)* come
from a single secondary source. No market-size numbers are invented; only the sizing method is given.

**Headline:** build the CI and monitoring layer. Inspectors are already a commodity. No one sells a product that
answers *"will an agent actually succeed with my tools, and did my last deploy break that?"* This repo's
final-state eval harness, shape rules and navigation handling are the basis for that product.

| Figure | Source |
|---|---|
| 2.7× faster checkout than browser automation (10.3 s vs 27.4 s), 58% cheaper | Shopify |
| 91 / 96 sampled Shopify stores register tools (platform defaults) | Webfuse |
| 2 / 627 reachable top-1,000 homepages register tools | Webfuse |
| 30 Mar 2027: reported end of the extended Chrome origin trial | RichDevTools |

## Ecosystem
**Spec.** A W3C Web Machine Learning Community Group draft, not on the standards track (TAG review #1238). A draft
Agentic Web WG charter listing WebMCP was in horizontal review on 12 Nov 2026; its deliverable may be renamed
"site capabilities for agents". The API moved from `navigator.modelContext` to `document.modelContext` and broke
early code. The declarative API was reportedly pulled from the spec on 8 Oct 2026, which matches our
`OperationError` on `<form toolname>` in 158.

**Browsers.** Chrome: origin trial 149→162, with a DevTools WebMCP pane. Edge: its own trial from ~150.
Firefox: neutral, with a prototype behind a flag reported. Safari/WebKit: opposed (privacy, security, API design),
reportedly with a formal objection.

**Adopters.** Shopify ships tools on every Liquid storefront (since 5 Aug 2026) plus checkout tools
(`get_checkout`, `update_checkout`, `complete_checkout`, `navigate_to_storefront`). Its lessons: shape beats
description (it moved `add_to_cart` → `create_cart`/`update_cart`), route changes through Standard Actions so the
theme UI stays in sync, and navigation resets tools. There are community plugins for WordPress, Magento (MIT) and
Wix. BigCommerce *(unverified)*. Outside platforms, adoption is close to zero.

**Consumers (agents).** Gemini in Chrome (expected early 2027, *unverified*), the ChatGPT desktop app's built-in
browser, Cloudflare Kitesurf / Browser Run, Chrome DevTools MCP (experimental flag), and the MCP-B relay to
desktop MCP clients.

**Benchmarks.** Shopify: 60/60 checkout successes vs 56/60 for automation. Nekuda WindTunnel (49 tasks, 8 sites,
3,087 runs) is the source of the "4.1–23× cheaper" claims; the vendor has a stake. There is no independent
replication yet.

## Competitive landscape
| Product | What it does | Traction | Gap vs Tool Bench |
|---|---|---|---|
| Chrome DevTools WebMCP pane | List, log and run tools by hand | Built in (flags) | No evals, CI or monitoring; will absorb basic inspection |
| Model Context Tool Inspector (Google) | Inspect and run tools manually or with Gemini | Official, v1.9.2 | Dev demo; no suites, no final-state scoring |
| GoogleChromeLabs/webmcp-tools + "Evals for WebMCP" guide | Demos, eval utilities, polyfill, guidance | Official | Guidance, not a product; validates the need for CI evals |
| **GoogleChromeLabs/webmcp-tool-overrides** | Extension to override tool definitions on any origin | Official lab repo | Authoring and debugging aid, not testing. *(The research session missed this one; found in our earlier search.)* |
| Chrome DevTools MCP (`--categoryExperimentalWebmcp`) | Coding agents list and execute tools | Official, experimental | A primitive; no harness |
| WebMCP Inspector | 18 lint rules, 0–100 score | n/a | Heuristic; no model-in-the-loop |
| WebMCP DevTools – Inspector & Auditor | Readiness score, security checklist | n/a | Static score; no regressions |
| munzzyy/webmcp-devtools | DevTools panel, security lint | n/a | Security lint only |
| web-mcp.net | Extension, readiness score, `npx webmcp-cli audit` with CI mode | Commercial | Closest on CI, but a rubric, not measured success |
| MCP-B | Polyfill, extension, relay to desktop MCP | Extension ~1,000 users; repo ~1.1K★ | Owns the bridge and polyfill niche; not testing |
| sdras/webmcp-tools | CLI to evaluate LLM tool-calling | n/a | No browser final-state checks or navigation |
| Nekuda WindTunnel | Open agent benchmark | 3,087 runs | Benchmarks agents, not a product for site owners |
| webmcp-gen | Generates tools for sites | n/a | Generation, not verification |
| Shopify "agent-ready" apps (UCPtools, AgentReady, Asva…) | Score UCP manifests, schema, bot rules | Many apps; UCPtools $9/mo | Audit markup, not WebMCP behaviour |
| Cloudflare Kitesurf / Browser Run | Agent browser with native WebMCP | OSS; beta | Infrastructure; likely a runner for us |

## Buyers
- **Headless commerce teams** (Hydrogen, Magento, BigCommerce, custom) writing their own tools. Liquid stores get tools for free.
- **Commerce and SEO/GEO agencies.** 15+ "agent-ready" Shopify apps appeared within months, but they audit markup.
- **SaaS product teams** exposing in-app actions who need regression safety as models change.
- **QA and testing teams** already paying for Playwright or synthetic monitoring.
- **Agent and browser builders** needing cross-site compatibility data.
- **Accessibility vendors** (speculative): tools as a semantic action layer for voice and switch control.

**Pricing analogues:** UCPtools $9/mo · LangSmith $0 / $39 per seat · Browserbase $20 / $99 per month · a Magento
WebMCP extension "from $99/mo" *(unverified)*. Adjacent rounds: Crux Labs $6M seed, FriskAI $3.6M, Lemma $2.3M.

**Sizing method (not an estimate):** ARR = teams writing custom WebMCP tools × share needing CI or monitoring ×
ARPA. The first term is small today (~200 verified sites). It grows only if Chrome ships to stable and Gemini in
Chrome calls tools.

## Ideas (16, ordered by fit with this repo)
| Idea | Target | MVP | Effort | Monetization |
|---|---|---|---|---|
| **ToolBench CI** | Teams writing custom tools | CLI + GitHub Action: headless suites, final-state score, PR delta comment | M | OSS core; Team $39–99/mo; run credits |
| Shape linter / readiness score | Tool authors, agencies | Rules: idempotency, full-state, enums, expectedVersion, CAPS detection, annotations | S | Free funnel |
| Navigation-resilience tester | Commerce/SPA teams | Fuzz navigation mid-call; assert NAVIGATED/TOOL_GONE, retry idempotency | S | CI tier |
| **Production tool monitoring** | E-commerce, SaaS ops | Scheduled synthetic runs, alerts, history | M | $49–299/mo |
| Tool contract diff / registry | Platform teams | `getTools()` snapshot per deploy, semantic diff, changelog | S | Bundled |
| Schema auto-fixer | Developers | Suggest shaped schemas, verified by re-running evals | M | Paid CI feature |
| Injection scanner | Security, UGC sites | Static manifest scan, dynamic result scan, flag missing `untrustedContentHint` | M | Security add-on |
| Consequential-action policy layer | Enterprises | Allowlists, confirmation rules, audit log | L | Enterprise seats |
| Agent analytics SDK | Site owners | `registerTool` wrapper logging calls and outcomes | M | Usage-based |
| **Commerce audit app** | Merchants, agencies | Real cart and checkout tasks via tools, scored report | M | $9–49/mo; agency tier |
| Agency white-label reports | SEO/commerce agencies | Branded report from lint, eval and navigation results | S | $99–499/mo |
| Cross-agent compatibility matrix | Agent builders | Same suite across Nano, Qwen, Claude, GPT, Gemini | S | Public data; paid private runs |
| Public WebMCP index | Ecosystem, press | Monthly crawl and score, HTTP-Archive style | M | Indirect |
| WebMCP→MCP bridge | Desktop-agent users | Expose active tab's tools to MCP clients | S | Low (MCP-B has it) |
| Accessibility action layer | AT users and vendors | Tools as voice commands; tool/UI parity audit | M | Speculative |
| Dev mocks and overrides | Tool authors | Mock layer, fixtures, API-version shim | S | Free; part of CI |

### Top 3
1. **ToolBench CI.** This repo's strongest asset: final-state scoring, the shaped-vs-pleading result and
   navigation semantics. Chrome's Evals guide shows the need, and no product fills it. It survives if Chrome builds
   the inspector, because inspectors don't answer "did success rate drop on this PR?"
2. **Tool monitoring + contract diff.** Tools vanish on navigation, change with deploys and depend on models that
   change. Recurring revenue, Checkly-style. Reuses the CI runner; can run in Kitesurf or Browser Run.
3. **Commerce audit app.** Distribution: demand for readiness apps is proven, but they audit markup. Focus on
   Hydrogen, custom checkouts and agencies, since Shopify's defaults cover Liquid stores.

## Roadmap extending this repo
**Next 2 weeks: make the harness portable.** CLI runner with JSON/JUnit output · extract the shape linter ·
navigation fuzzer · `navigator`/`document` API shim + declarative-unsupported test · publish the shaped-vs-pleading
write-up with real small-model numbers.

**1–2 months: CI and the model matrix.** GitHub Action with PR delta comments · model matrix (Gemini Nano, Qwen
0.5B, one frontier model) and the "small-model floor" · tool snapshots and breaking-change diffs on `toolchange` ·
injection scanner v1 · auto-fix suggestions · scan 50–100 public stores, anonymised report.

**6 months: hosted product.** Dashboard with scheduled monitors · cloud runner (Kitesurf / Browser Run) · commerce
audit app + white-label agency reports · analytics SDK beta · pricing tests (free extension, Team ~$39–99/mo,
Enterprise) · **go/no-go gate on Chrome's Intent to Ship.**

## Risks
| Risk | Evidence | Mitigation |
|---|---|---|
| Spec churn | navigator→document rename; declarative API reportedly pulled | Adapter layer; pin tests to Chrome versions; follow CG minutes |
| Chrome-only, may not ship | WebKit opposed; Mozilla neutral; trial ends Mar 2027 with no Intent to Ship | Stay standard-agnostic (MCP-B polyfill, Kitesurf); go/no-go gate |
| Platform absorbs tooling | DevTools pane, Google inspector, evals guide; Shopify auto-tools | Stay above inspection: outcome evals, CI, monitoring, cross-model data |
| Security and liability | Prompt injection via descriptions and results | Injection scanner; default-deny consequential calls |
| Thin demand today | 2/627 top homepages; ~200 directory sites | Cheap OSS wedge first; charge once CI usage appears |
| Model variance | Results swing across model versions | Fixed seeds, repeated runs, confidence intervals |

## Sources
- [Shopify Engineering: Shipping WebMCP tools for storefronts and Checkout](https://shopify.engineering/webmcp)
- [AICrier: Shopify reports 2.7x WebMCP speedup](https://aicrier.com/post/y6kzr3j1ysdtwpavovv0)
- [Weaverse: Shopify WebMCP for Hydrogen teams](https://weaverse.io/blogs/shopify-webmcp-hydrogen)
- [learnshopify.dev: storefront exposes 12 tools](https://learnshopify.dev/blog/shopify-webmcp-storefronts)
- [Search Engine Journal: 122 Shopify stores tested](https://www.searchenginejournal.com/your-store-is-agent-ready-by-default-we-tested-122-shopify-stores/591767/)
- [WebMCP spec (WebML CG)](https://webmachinelearning.github.io/webmcp) · [GitHub](https://github.com/webmachinelearning/webmcp) · [TAG review #1238](https://tag-github-bot.w3.org/gh/w3ctag/design-reviews/1238)
- [DRAFT Agentic Web WG Charter](https://w3c.github.io/charter-drafts/2026/agenticweb-wg.html) · [WebML CG minutes 12 Nov 2026](https://www.w3.org/2026/11/12-webmachinelearning-minutes.html)
- [Chrome: WebMCP](https://developer.chrome.com/docs/ai/webmcp) · [Imperative API](https://developer.chrome.com/docs/ai/webmcp/imperative-api) · [Secure tools](https://developer.chrome.com/docs/ai/webmcp/secure-tools) · [Evals](https://developer.chrome.com/docs/ai/webmcp/evals) · [DevTools debugging](https://developer.chrome.com/docs/devtools/application/webmcp)
- [RichDevTools: WebMCP origin trial](https://richdevtools.com/articles/web/webmcp-origin-trial)
- [PPC Land: Chrome change breaks early testers' code](https://ppc.land/googles-change-to-chromes-ai-agent-feature-breaks-early-testers-code/)
- [dev.to: WebMCP for e-commerce, Magento 2 lessons](https://dev.to/angeo/webmcp-for-e-commerce-where-it-stands-now-and-8-lessons-from-building-it-for-magento-2-4ajg)
- [MCPBundles: browser support](https://www.mcpbundles.com/guides/webmcp-browser-support) · [WebMCP ecosystem tracker](https://webmcp.com/ecosystem-tracker)
- [Webfuse: adoption scan of top 1,000 sites](https://www.webfuse.com/blog/webmcp-adoption-2026)
- [Cloudflare: Kitesurf update](https://blog.cloudflare.com/kitesurf-update/) · [Browser Run WebMCP](https://developers.cloudflare.com/browser-run/features/webmcp/) · [WebMCP interface](https://blog.cloudflare.com/webmcp/)
- [GoogleChromeLabs/webmcp-tools](https://github.com/GoogleChromeLabs/webmcp-tools) · [GoogleChromeLabs/webmcp-tool-overrides](https://github.com/GoogleChromeLabs/webmcp-tool-overrides) · [model-context-tool-inspector](https://github.com/beaufortfrancois/model-context-tool-inspector)
- [munzzyy/webmcp-devtools](https://github.com/munzzyy/webmcp-devtools) · [web-mcp.net](https://web-mcp.net/extension) · [MCP-B npm packages](https://github.com/WebMCP-org/npm-packages) · [sdras/webmcp-tools](https://github.com/sdras/webmcp-tools)
- [Nekuda WindTunnel explorer](https://nekuda-windtunnel-results-explorer.static.hf.space/index.html) · [Capital & Compute: which numbers are real](https://capitalandcompute.net/blog/webmcp-token-savings/)
- [dev.to: WebMCP has 0 adoption so I generated the tools](https://dev.to/nidhi-singh/webmcp-has-0-adoption-so-i-generated-the-tools-myself-59k7)
- [UCPtools](https://apps.shopify.com/ucptools-ai-agent-discovery) · [AgentReady](https://apps.shopify.com/agentready-ucp-catalog-audit) · [Asva AI](https://apps.shopify.com/asva-ai)
- [LangSmith pricing](https://www.langchain.com/pricing-langsmith) · [PricingSaaS: Browserbase](https://pricingsaas.com/companies/browserbase)
- [Crux Labs $6M](https://dealroom.co/news/168156-crux-labs-exits-stealth-with-6m-seed-to-audit-ai-agents-against-expert-j/) · [FriskAI $3.6M](https://siliconangle.com/2026/08/11/friskai-launches-3-6m-show-enterprises-ai-agents/) · [Lemma $2.3M](https://dealroom.co/news/143810-lemma-raises-2-3m-pre-seed-to-catch-ai-agents-that-fail-silently/)
