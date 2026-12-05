# WebMCP Tool Bench

An MV3 Chrome extension that **lists the WebMCP tools a page exposes, lets you call them from a schema-generated
form, and lets a small local model pick tools and arguments**. It comes with a demo shop that exposes the same cart
through two tool designs, plus an eval harness to compare them.

![Side panel](sidepanel.png)

It tests the lessons Shopify published on Dec 1: tool *shape* steers agents more than descriptions do, and a
navigation tears down every registered tool.

## What was verified (Chrome for Testing 158, `--enable-features=WebMCP,WebMCPTesting`)

| | |
|---|---|
| API lives at | `document.modelContext` (`navigator.modelContext` is undefined): `registerTool, getTools, executeTool, resumeTool`, events `toolchange, toolactivated, toolcancel` |
| Extension access | An **ISOLATED-world content script** can `getTools()` and `executeTool()` page tools (with host permissions). No MAIN-world bridge needed |
| `executeTool(tool, args)` | Takes the tool *object* from `getTools()` and an args *object*; returns a JSON **string** (MCP `{content:[…]}`) |
| Tool objects | Fields are prototype getters (`name, title, description, origin, inputSchema, annotations`), so `Object.keys()` is empty. Copy them explicitly before `postMessage`/`sendMessage` |
| Annotations | `readOnlyHint, consequentialHint, untrustedContentHint` (an `exposedTo` passed at registration was not echoed back) |
| Declarative `<form toolname>` | Registers and gets a derived schema, but `executeTool` on it threw `OperationError`. Shown in the UI and excluded from the agent |
| Navigation | `getTools()` is `[]` on the next document. **The extension message channel closes *before* `webNavigation.onCommitted` fires**, so the SW waits briefly for the commit before classifying a dropped call as `NAVIGATED` |

## Layout

```
extension/            load unpacked in chrome://extensions
  src/content.js      isolated-world: list/execute by name, push on `toolchange`
  src/sw.js           per-tab registry, navigation generations, in-flight call tracking, confirmation gate
  src/policy.js       anything not readOnlyHint (or anything consequentialHint) needs a human yes
  ui/sidepanel.*      tool list, schema → form, execute, "ask a model", log
  ui/agent.js         read-only no-arg tools → page context → model → calls → execute
  ui/eval.*           page the eval harness drives
  models/             stub (baseline) · promptapi (Gemini Nano) · transformers (transformers.js, vendored)
demo-shop/            localhost store; ?design=shaped | pleading; checkout.html registers different tools
eval/                 make-tasks.mjs → tasks.json (40 tasks) · run-eval.mjs · e2e.mjs · browser.mjs
```

### The two tool designs (same cart, same UI)
- **shaped**: `update_cart({lines:[{variantId: enum, quantity: int≥1}], expectedVersion})`. It sets the full state, is idempotent, and a stale version gets a `conflict`.
- **pleading**: `add_to_cart(productId: string, quantity: number)` + `remove_from_cart(productId)`. The rules ("quantity is ADDED", "NEVER call twice", "compute the difference") live only in CAPS in the descriptions.

Both designs also expose `get_cart`, `search_products` and `go_to_checkout`.

## Run it

```bash
npm run shop                        # http://localhost:8787/?design=shaped
npm test                            # 11 e2e checks: real Chromium + native WebMCP + extension
npm run eval -- --backend=stub      # harness sanity check (stub is a perfect-intent oracle)
```

In your own Chrome (149–162): enable `chrome://flags/#enable-webmcp-testing`, load `extension/` unpacked, open the
shop, and click the toolbar icon to open the side panel.

### Small-model backends
- **Prompt API**: no setup if `LanguageModel.availability()` isn't `unavailable` on your machine (needs Gemini Nano). Uses `responseConstraint` with a per-tool JSON schema and falls back to free text + parsing.
  `npm run eval -- --backend=promptapi` (needs `HEADED=1` and a Chrome profile with the model; otherwise use the side panel).
- **transformers.js**: `npm i -D @huggingface/transformers@3 --ignore-scripts && npm run vendor`, then
  `npm run eval -- --backend=transformers --model=onnx-community/Qwen2.5-0.5B-Instruct`. Weights download from huggingface.co on first use.
- `--with-catalog` also feeds `search_products("")` as context. Without it, only the shaped design carries product
  ids (in its enum), which *is* the shape-vs-description variable, but you should report both runs.

### Metrics (eval/results/<backend>.md, .csv)
Final cart state correct (headline) · first tool correct · plan equals oracle · unwanted mutations on read-only tasks ·
calls per task vs oracle · tool errors (`error/conflict/invalid`) · model latency.

## Status
- ✅ e2e 11/11 and the stub eval run in the container (headless Chromium 158 with native WebMCP).
- ✅ transformers.js loads inside the extension under MV3 CSP (`wasm-unsafe-eval`).
- ⏳ **Not yet measured:** real small-model results. huggingface.co is blocked in the build environment and Gemini Nano
  is unavailable there. Run the two commands above on a machine that has them.

## Safety notes
Tool names, descriptions and results are page-controlled: they are rendered with `textContent` only (tested), passed to
the model as data, and never fed back for multi-step reasoning in v1. Mutating calls need confirmation, and the service
worker enforces this too, not just the UI. The eval harness auto-approves and records every approval.

## Project journal
The brainstorming, feasibility probes, plan, build log and market research are in [docs/](docs/README.md).

## License
MIT — see [LICENSE](LICENSE).
