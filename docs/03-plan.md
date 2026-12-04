# 03 · The approved plan

> Written before any code, then approved. Kept as written, including the parts that later probes overturned (see the "superseded" notes and [04-build-log.md](04-build-log.md)).


## Context
Shopify's Dec 1 write-up makes three claims: the shape of a tool's schema steers agents more than its description; navigations tear down registered tools; and WebMCP beats browser automation on speed and cost. We'll build a small MV3 extension that (a) lists the WebMCP tools on the current page, (b) lets you pick a tool, fill in its arguments and run it, and (c) lets a **small local model** choose the tool and arguments, logging accuracy. That tests the claim that well-shaped tools make small models enough. The working directory `/home/user` is empty, so this is a new project.

### Feasibility: verified in this container (Chrome for Testing 158, Dec 4)
| Question | Result |
|---|---|
| Native WebMCP? | ✅ `document.modelContext` with `--enable-features=WebMCP,WebMCPTesting` (`navigator.modelContext` undefined). Methods: `registerTool, getTools, executeTool, resumeTool`, events `toolchange, toolactivated, toolcancel` |
| register → getTools → executeTool | ✅ works. `executeTool` returns a **JSON string**. Tool objects expose fields via prototype getters (`Object.keys` is empty), so copy `name/description/inputSchema/annotations` explicitly before messaging |
| ISOLATED content script access | ✅ sees `document.modelContext`, lists and executes page tools with host_permissions. **No MAIN-world bridge needed** (drop it; the community advice is outdated) |
| `toolchange` event | ✅ fires on registration. Use it instead of polling |
| Navigation wipes tools | ✅ confirmed: `getTools()` returns `[]` on the next page. Reproduces Shopify's finding |
| Extensions under Playwright | ✅ headful via xvfb + `--load-extension` |
| Prompt API (`LanguageModel`) | ⚠️ present but `availability()` = `unavailable` (no Gemini Nano here). Testable only in your Chrome |
| transformers.js | ⚠️ npm reachable, but **huggingface.co and jsdelivr are blocked**, so model weights can't download here |

So: the extension, tools, navigation handling and eval harness are fully buildable and testable here. **The small-model step needs either huggingface.co allowed on this environment or running on your machine.**

### API facts gathered earlier (superseded where the table above disagrees)
- `getTools()` returns tool objects. `executeTool(toolObj, inputObject)` takes the **object** (not a name string) and **object** input (string input was deprecated in Chrome 155). It resolves to `null` if the tool navigates. Secure contexts only. The origin trial runs Chrome 149→162; the flag is `chrome://flags/#enable-webmcp-testing`.
- The namespace differs between sources: `document.modelContext` (current Chrome docs and your snippet) vs `navigator.modelContext` (older drafts and polyfills). → **Use an adapter that probes both.**
- Extension access conflicts too. Your note says content scripts work with host permissions. Community extensions say an ISOLATED-world script can't see a page-installed `modelContext` and use a **MAIN-world bridge** plus `postMessage`. → **Try isolated first, fall back to the MAIN-world bridge automatically,** and record which path worked (that's a finding for the post).
- I found no documented `toolchange` event. → Detect changes by re-running `getTools()` on `pageshow`/`popstate`, on the History API, and on a short poll, then diffing.

## Layout (`/home/user/webmcp-bench/`)
```
extension/
  manifest.json          MV3; host_permissions (configurable, default https://*/* + http://localhost/*), scripting, storage, offscreen, sidePanel
  src/adapter.js         getModelContext(): probes document/navigator; listTools(); callTool(name, args) → looks tool up fresh by name each call
  src/content.js         ISOLATED: lists/executes via document.modelContext directly; listens to `toolchange`; relays to SW
  src/sw.js              service worker: per-tab tool registry, routes popup/sidepanel ↔ tab, tracks in-flight calls
  src/navigation.js      webNavigation.onCommitted / onHistoryStateUpdated → mark tab registry stale, fail in-flight calls with NAVIGATED, re-enumerate after load
  ui/sidepanel.html|js   tool list (name, description, schema, annotations), auto-generated arg form from inputSchema, Execute, result/latency log
  ui/agent.js            "Ask the model" box: NL task → model → {tool, args} → confirm (always if consequentialHint / non-readOnly) → execute
  models/promptapi.js    Chrome Prompt API (LanguageModel) with responseConstraint = JSON schema of {tool: enum[names], args}
  models/transformers.js transformers.js in an offscreen document (WebGPU→WASM fallback), small instruct model (e.g. Qwen2.5-0.5B/1.5B-Instruct ONNX), JSON-constrained prompt
  models/index.js        common interface: chooseTool(task, tools) → {tool, args, raw, ms}
demo-shop/
  index.html, shop.js    local HTTPS-free localhost store registering tools two ways (toggle):
                         "pleading": add_to_cart(productId, qty) with long cautionary descriptions
                         "shaped":   get_cart, update_cart(lines:[{variantId, quantity}], expectedCartVersion) full-state + idempotent, search_products, get_checkout
                         plus one declarative <form toolname=…> tool and a page link that triggers navigation
  polyfill.js            minimal modelContext shim used ONLY when native API absent (so it runs in headless Chromium here)
eval/
  tasks.json             ~40 NL tasks with expected {tool, args} / expected final cart state, for both tool designs
  run-eval.mjs           Playwright: loads unpacked extension + demo-shop, runs each task through a model backend, scores
                         tool-choice accuracy, arg exact-match, final-state correctness, latency; writes results.csv + summary.md
README.md
```

## Key design points
1. **Call by name, resolve late.** The UI never holds tool objects. Each execute re-runs `getTools()` in the tab and finds the tool by name. That way a re-registered tool after navigation still works, and a missing one returns a clear `TOOL_GONE` error.
2. **Navigation handling.** The SW keeps `{tabId → {generation, tools, inFlight}}`. A navigation bumps `generation`. In-flight promises reject with `NAVIGATED` unless `executeTool` already resolved `null` (expected for navigating tools, so log it as "navigated, success unknown"). The UI shows a "tools reloaded" diff.
3. **Safety.** Treat tool descriptions and results as untrusted. Render them as text, never HTML. Don't feed tool *results* back into the model in v1 (one-shot choice only). Require confirmation for `consequentialHint`, or when `readOnlyHint` is absent. Respect `exposedTo` if present. Show the origin next to each tool.
4. **The experiment.** Same tasks, same model, two tool designs ("pleading" vs "shaped"), two backends. The headline metric is final-state correctness (the Shopify idempotency argument), alongside tool/arg accuracy.

## Build order
1. demo-shop + polyfill (testable immediately)
2. adapter + content/bridge + SW + side panel: list → form → execute
3. Navigation/re-registration handling
4. Model backends (Prompt API first: no download; then transformers.js offscreen)
5. Eval harness + README write-up hooks

## Verification
- `npx http-server demo-shop` on localhost; Playwright launches Chromium with `--load-extension` (headful via xvfb, since extensions need it) and checks: tools listed in the side panel, schema form renders, `update_cart` executes and the cart DOM updates, clicking the nav link triggers re-enumeration and the in-flight call returns `NAVIGATED`, and a confirmation prompt appears for consequential tools.
- Unit-style tests for the adapter (document vs navigator probing, isolated → MAIN fallback) against the polyfill.
- **Decision: build both backends, decide later.** Here, the model is a deterministic stub backend (`models/stub.js`, e.g. keyword→tool mapping) so the harness, scoring and both tool designs are tested end-to-end. Real backends are selected with `--backend=promptapi|transformers`.
- (Later, if huggingface.co is allowed) run `run-eval.mjs` with the transformers.js backend here (WASM, CPU). Prompt API and native WebMCP can't run in this container, so you'd verify those in real Chrome (Canary/Dev ≥149 with the flag or origin-trial token) using the README steps. I'll state that limitation explicitly rather than claim it was tested.
