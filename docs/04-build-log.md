# 04 · Build log: what changed from the plan, and what broke

## Deviations from the plan
| Plan said | What we did | Why |
|---|---|---|
| Adapter probing `document` *and* `navigator` | Use `document.modelContext` only | Probe 1: `navigator.modelContext` is undefined in 158 |
| Try isolated, fall back to a MAIN-world bridge | **No bridge** | Probe 2: the isolated world can list and execute tools |
| Poll / diff to detect tool changes | Listen to `toolchange` (+ `pageshow`) | The event exists |
| `polyfill.js` for non-native browsers | Dropped | A page-world polyfill is invisible to isolated content scripts, so it wouldn't test the real path |
| transformers.js in an offscreen document | Runs in the extension page | Simpler; same CSP (`wasm-unsafe-eval`) |
| Model picks one tool | Model returns an ordered `calls[]` (max 4) | Fairness: the pleading design needs several calls for one intent |
| — | Stub backend | No model weights in the build container; the harness needed an end-to-end test |

## Design decisions made while building
- **Resolve tools late, by name.** The content script calls `getTools()` on every execute, so a stale tool object
  can't be invoked after re-registration. A missing tool gives `TOOL_GONE`.
- **Navigation generations.** The service worker bumps a per-tab counter on `webNavigation.onCommitted`. Calls
  started under an older generation fail with `NAVIGATED`.
- **Confirmation is enforced twice**, in the UI and in the service worker (`NEEDS_CONFIRMATION`). Rule: anything
  not `readOnlyHint`, or anything `consequentialHint`, needs a yes.
- **Context = read-only, no-arg tools** (`get_cart`, `get_checkout`), called before asking the model. Their results
  are passed as data. In v1 nothing is fed back for multi-step reasoning, which keeps the injection surface small.
- **Declarative tools are shown but excluded from the agent** (they fail to execute in 158).
- **Shop UI and tools share one store**, so agent changes appear on screen (Shopify's "UI drift" lesson).

## Bugs and surprises
1. **The message channel closes before `onCommitted`.** The first e2e run reported `NO_RESPONSE` instead of
   `NAVIGATED`: the old document unloads (killing the `sendMessage` channel) *before* Chrome emits the navigation
   commit. Fix: on a closed channel, wait up to 1.5 s for the commit, then classify. (`extension/src/sw.js`)
2. **Hidden textarea.** The args-JSON editor sits in a closed `<details>`, so Playwright couldn't fill it. This was
   a test fix, not a product bug.
3. **`onnxruntime-node` postinstall** tries to download CUDA binaries from GitHub and fails in a restricted
   network. Install with `--ignore-scripts`; the browser build doesn't need them.
4. **Stale "running: …" status** stayed after a call finished. It's now cleared when no call is in flight.

## Results at the end of day 1
- `npm test`: **11/11** e2e checks on Chrome 158 with native WebMCP. They cover listing, schema forms,
  confirmation, the idempotency guard, the SW confirmation gate, NAVIGATED, tool swap on navigation, TOOL_GONE,
  navigating tools, the agent from the panel, and untrusted text rendering.
- Stub eval over 40 tasks: 100% by construction (a harness check). The one real number: **pleading needs 1.38
  calls per task vs 1.00 for shaped**, even with perfect understanding.
- transformers.js loads under MV3 CSP. Only the weight download fails, because huggingface.co is blocked.
- **Not yet measured:** real small-model accuracy (Prompt API / transformers.js).


→ Continued in [06-linter-and-harder-tasks.md](06-linter-and-harder-tasks.md).
