# 01 · The brief (starting point)

The pitch that kicked this project off, Dec 4 2026.

> **Calling WebMCP tools from a browser extension: lessons from Shopify's rollout**
>
> **Hook:** On Dec 1, Shopify published lessons from shipping WebMCP tools to every storefront and to Checkout.
> Chrome's blog amplified it on Dec 2. Three findings stand out: a tool's input/output shape steered agents far
> better than its description; page navigations tear down registered tools; and in their checkout test WebMCP was
> 2.7× faster and 58% cheaper than browser automation.
>
> **Angle:** Combine extensions and in-browser AI. Chrome's docs say content scripts can query and execute WebMCP
> tools as long as the extension has host permissions. Build a small MV3 extension that lists the tools on a page
> and calls them, then try driving it with a small local model instead of a frontier one. Shopify argues
> well-shaped tools should make that possible, and you can test that claim directly.
>
> **Outline**
> - WebMCP in one page: `document.modelContext`, imperative vs declarative tools, origin trial status (extended to Chrome 162)
> - The extension: host permissions, a content script that enumerates and executes tools
> - Tool design: why a full-state `update_cart` beats `add_to_cart` (idempotency over pleading prompts)
> - Navigation resets tools: handling re-registration and in-flight calls from the extension side
> - Small-model experiment: transformers.js or Prompt API choosing tools from schemas
> - Security: `exposedTo`, `consequentialHint`, prompt-injection surface
>
> **Demo**
> ```js
> // content.js — MV3, needs host_permissions for the target site
> const tools = await document.modelContext.getTools();
> chrome.runtime.sendMessage({ type: 'tools', tools: tools.map(t => ({ name: t.name, schema: t.inputSchema })) });
> ```
> Then wire a popup with "pick tool → fill args → execute", and log how often a small local model picks the right
> tool and arguments.

## Open questions we started with
1. Is it `document.modelContext` or `navigator.modelContext`? Sources disagreed.
2. Can an **isolated-world** content script really see page tools, or is a MAIN-world bridge needed (as several
   community extensions claim)?
3. Is there a change event, or do we have to poll?
4. What exactly happens to tools and in-flight calls on navigation?
5. Can a small model run here (Prompt API / transformers.js)?

→ Answered in [02-feasibility.md](02-feasibility.md).
