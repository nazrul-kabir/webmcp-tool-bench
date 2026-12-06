# 06 · Day 2: tool linter and harder eval tasks

Built from a phone session while the real-model eval waits for Hugging Face access (the environment change has to
be approved on a computer). Neither part needs model weights.

## Tool-design linter
`extension/src/lint.js` is pure ESM, shared by the side panel, the CLI and the unit tests. Every rule traces back
to something this repo observed or to Shopify's published lessons:

| Rule | Severity | Why |
|---|---|---|
| `incremental-mutation` | warn | add/remove tools need arithmetic on possibly stale state; 1.38 vs 1.00 calls per task |
| `no-concurrency-guard` | warn | the race tasks below: without a version, stale writes go through silently |
| `pleading-description` | warn | ≥2 CAPS/imperative rules: shape steers better than prose (Shopify) |
| `count-not-integer`, `unbounded-count` | warn | `quantity: number` with no minimum allows 1.5, 0 or -3 |
| `free-text-id` | info | agents have to guess ids that an enum would give them |
| `missing-readonly-hint` | warn | unknown means risky: extensions must ask for confirmation |
| `missing-consequential-hint` | error | orders, payments, deletes, transfers |
| `missing-untrusted-hint` | info | user-generated-content results are an injection channel |
| `injection-pattern` | error | "ignore previous instructions", `<script>`/`<img>` in descriptions |
| `declarative-unsupported` | info | `executeTool` fails on `<form toolname>` in Chrome 158 |
| `no-state-read` (page) | warn | mutating tools but no argument-free read tool |

The page score is half the mean, half the worst tool, so one bad tool isn't averaged away.

```
npm run lint:tools                         # demo shop: shaped 95/100, pleading 75/100, checkout 100/100 (shaped was 90 before the Dec 6 calibration on real stores, docs/07)
node scripts/lint.mjs https://site --json  # any page; --fail-on=error|warn|never for CI
```
The side panel shows `agent-ready N/100`, a ⚠ count per tool, and each finding with its fix.

## The agent became multi-step
- **Navigation:** when a tool navigates, the agent waits for the new document (higher generation) to register its
  tools, re-reads state and replans. The prompt lists what earlier steps already did.
- **Conflicts:** a `conflict` from a guarded write triggers one replan with fresh state.

## Harder tasks (58 total: the original 40 unchanged, plus 18 new)
| Kind | n | What happens |
|---|---|---|
| `race-other` | 4 | after the agent reads the cart, the shopper adds a *different* item; "exactly N of X" must not wipe it |
| `race-same-add` | 4 | the shopper bumps X; "add one more X" must land on top of the bump |
| `race-same-set` | 4 | the shopper bumps X; "set X to exactly N" must still end at N |
| `checkout` | 3 | two pages: `go_to_checkout`, then `place_order` on checkout.html |
| `edit-checkout` | 3 | remove an item, navigate, order the edited cart |

The harness pauses the agent after its first plan, makes the shopper's edit in the page, then resumes. Checkout
tasks are scored on the recorded order total and an empty cart.

## Result (stub = perfect understanding, so this measures the designs, not a model)
| design | final state correct | avg calls | conflicts caught |
|---|---|---|---|
| shaped | **100%** (58/58) | 1.36 | 12 |
| pleading | **93%** (54/58) | 1.41 | 0 |

The 4 pleading failures are all `race-same-set`: the agent computed `add_to_cart(+2)` from a stale cart, the
shopper's bump landed in between, and the cart ended one too high. **Nothing signals the error**, so even a perfect
model can't recover. With shaped tools, all 12 races came back as `conflict`; the agent re-read the cart and finished
correctly.

Two caveats worth stating in the write-up:
- A full-state write is only safe *because* of `expectedVersion`. Without the guard, `race-other` would silently
  delete the shopper's item: worse than pleading, which naturally preserves it.
- Incremental tools win `race-same-add` for free (no retry needed); shaped tools need the retry loop.

Both designs handled the two-page checkout flows, including the navigation in between.
