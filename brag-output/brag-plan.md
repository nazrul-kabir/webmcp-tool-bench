# Brag plan: WebMCP Tool Bench

**What it is:** A Chrome extension, a linter and a 58-task eval that test whether WebMCP tools hold up when an AI agent and a real shopper edit the same cart.
**For:** Developers adding WebMCP tools to their sites (and anyone following Shopify's rollout).
**What sets it apart:** It doesn't just argue that "shape beats description". It runs the race and shows the failure: the pleading tool reports `ok` and leaves the cart wrong.
**Most impressive claim (from the repo):** shaped 100% vs pleading 93% final-cart correctness, and every pleading miss was silent; `expectedVersion` caught 12 of 12 races.
**Visual hook:** The site's own headline, "Your agent read the cart. Then the shopper changed it.", with a cart chip that flips from 3 to 4 under it.
**Real UI shown:** The live demo's race lanes (`site/index.html` markup and `site/style.css`), replaying the exact log lines the site produced headless for the "Set the white tee to exactly 5" scenario (captured in `work/race.json`). Also the hero stat cards and the lint score cards with their real scores.
**Tone:** `polished` with a dry edge. The punchline is the tool saying `ok` while being wrong.
**Share caption:** "Your agent read the cart. Then the shopper changed it. One tool design caught it; the other said ok and got it wrong."

**No personal data:** The cart is the demo catalog (tees, mug). The only links are the public site and repo.

## Identity
The site's own palette: bg `#fbfbfa`, ink `#15161a`, accent `#3b5bdb`, ok `#12805c`, bad `#c2362b`, warn `#b7791f`. The site's own CSS for the lanes, cards and meters. Inter stands in for system-ui and JetBrains Mono for code. It's rendered at 1280×720 CSS px with a 1.5 device scale, giving 1920×1080 at 30fps.

## Music
120 BPM (beat 0.5s, bar 2s), A minor, progression Am, F, C, G. The hook has a pad and hats only; the drums drop at the race (3.0s). Effects sit in key on the beat grid: soft ticks for log lines, a low muted hit on the conflict, a bright fifth for "Correct", and a flat low note under "Wrong". It resolves on Am at the end card.

## Storyboard (24.0s, every cut on a beat)
| # | Time | Scene | On screen | Sound |
|---|---|---|---|---|
| 1 | 0.0–3.0 | Hook | Kicker "WebMCP · tools for AI agents". "Your agent read the cart." types in, then "Then the shopper changed it." A cart chip `3 × Tee white M · v3` flips to `4 × … · v4` with the site's amber flash at 2.0s | Pad + hats, a tick on the flip |
| 2 | 3.0–11.5 | The race | The real lanes. Task bar: "Set the white tee to exactly 5". Log lines land one per beat in both lanes, as on the site: get_cart, plan, 🧑 shopper bumps to 4 (both carts flash), shaped ⛔ conflict vs pleading ✅ ok (6×), then the pleading verdict "✗ Wrong … and no tool reported an error" (5.5s), shaped re-reads and retries, ✅ 5×, "✓ Correct". A slow camera push; at 8.5s the logs dim so both verdicts read first | Drums in; ticks; a low hit on the conflict (5.0), a dull note on Wrong (5.5), a bright fifth on Correct (7.5) |
| 3 | 11.5–14.0 | Punch | "Same planner. Same task." / "Only the tool's shape changed." | Drop to pad and kick |
| 4 | 14.0–19.0 | Proof | Three of the site's stat cards land on beats, numbers count up: **100%** shaped tools, final cart correct · **93%** pleading tools, every miss silent · **12 / 12** races caught by `expectedVersion` | Full groove |
| 5 | 19.0–21.5 | Lint | "Lint your own tools": the real lint cards, Shaped **100** and Pleading **75**, meters fill; `node scripts/lint.mjs https://your.site` | Riser into the end |
| 6 | 21.5–24.0 | End card | **WebMCP Tool Bench**, "Chrome extension · linter · 58-task eval", webmcp-tool-bench.vercel.app, github.com/nazrul-kabir/webmcp-tool-bench · MIT | Resolve on Am, fade |

Durations: 3 + 8.5 + 2.5 + 5 + 2.5 + 2.5 = 24.0s.
