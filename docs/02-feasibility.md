# 02 · Feasibility: what we tested before building

The developer.chrome.com docs were unreachable from the build container, and the web sources contradicted each
other. So instead of trusting the docs, we probed the browser directly. Rerun the probes with
`node scripts/probe-webmcp.mjs`.

Environment: Chrome for Testing **158.0.8127.88** (inside the origin-trial window 149–162), Playwright, Linux.

## Probe 1: which flag exposes the API?
| Launch args | `document.modelContext` | `navigator.modelContext` |
|---|---|---|
| (none) | undefined | undefined |
| `--enable-experimental-web-platform-features` | **object** (also has `resumeTool`) | undefined |
| `--enable-features=WebMCP,WebMCPTesting` | **object** | undefined |
| `--enable-features=WebModelContext` | undefined | undefined |

Prototype: `registerTool, getTools, executeTool, (resumeTool), ontoolchange, ontoolactivated, ontoolcancel`.
**→ `document.modelContext`, and a `toolchange` event exists** (search results had said there was none).

## Probe 2: round trip, content script, navigation, Prompt API
- `registerTool` → `getTools` → `executeTool(toolObject, {msg:'hi'})` returned the **JSON string**
  `{"content":[{"type":"text","text":"echo:hi"}]}`.
- `Object.keys(tool)` is `[]`: fields are prototype getters → must be copied before `sendMessage`.
- `toolchange` fired once on registration.
- **An ISOLATED-world content script** (MV3, host_permissions only) listed *and executed* the page's tool.
  → Chrome's docs were right, and the community advice that you need a MAIN-world bridge is outdated.
- After clicking a link: `getTools()` → `[]`. **Navigation tears tools down** (Shopify's finding reproduced).
- `LanguageModel` exists, but `availability()` → `unavailable` (no Gemini Nano in the container).

## Probe 3: declarative tools and annotations
- `<form toolname="subscribe" tooldescription="…">` with `toolparamdescription` on inputs **registers**, with a
  derived schema `{email: {type:string, description}}, required:[email]`.
- `executeTool` on it → **`OperationError: Tool execution failed`**. (The research later found the declarative
  API was reportedly pulled from the spec on 8 Oct 2026.)
- Tool fields: `name, title, description, window, origin, inputSchema (object), annotations`.
- Annotations echoed back: `consequentialHint, readOnlyHint, untrustedContentHint, debugging`.
  An `exposedTo` passed at registration was **not** echoed.

## Probe 4: network for models
| Host | Reachable |
|---|---|
| registry.npmjs.org | ✅ |
| huggingface.co | ❌ (weights for transformers.js) |
| cdn.jsdelivr.net | ❌ |
| developer.chrome.com | ❌ |

## Verdict
| Part | Feasible here? |
|---|---|
| Extension: list / call / navigation handling | ✅ fully testable, native API |
| Demo shop + two tool designs | ✅ |
| Eval harness (Playwright + extension, headless) | ✅ |
| Prompt API backend | ⚠️ build here, run on a machine with Gemini Nano |
| transformers.js backend | ⚠️ build and vendor here, weights need huggingface.co |

**Decision:** build both model backends plus a deterministic stub, so the harness is tested end to end, and run
the real models later.
