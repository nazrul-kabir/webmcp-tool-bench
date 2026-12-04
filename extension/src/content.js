// ISOLATED-world content script. Verified on Chrome 158: document.modelContext is visible here and
// executeTool runs the page's tool, so no MAIN-world bridge is needed.
(() => {
  if (window.__webmcpBench) return; // guard against double injection (manifest + scripting on install)
  window.__webmcpBench = true;
  const mc = document.modelContext;

  const parseMaybe = v => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return v; } };
  // Tool objects expose fields as prototype getters, so copy them explicitly before messaging.
  const snapshot = t => ({
    name: t.name,
    title: t.title || '',
    description: t.description || '',
    origin: t.origin || location.origin,
    inputSchema: parseMaybe(t.inputSchema) ?? { type: 'object', properties: {} },
    annotations: t.annotations ? JSON.parse(JSON.stringify(t.annotations)) : null,
    declarative: !!document.querySelector(`form[toolname="${CSS.escape(t.name)}"]`),
  });

  async function list() {
    if (!mc) return { available: false, reason: 'document.modelContext missing (flag / origin trial off, or not a secure context)', tools: [] };
    const tools = await mc.getTools();
    return { available: true, tools: tools.map(snapshot) };
  }

  async function exec(name, args) {
    if (!mc) return { ok: false, code: 'UNAVAILABLE', error: 'document.modelContext missing' };
    // Resolve late, by name: a cached tool object would be stale after re-registration.
    const tool = (await mc.getTools()).find(t => t.name === name);
    if (!tool) return { ok: false, code: 'TOOL_GONE', error: `No tool named "${name}" on this page now` };
    const t0 = performance.now();
    try {
      const raw = await mc.executeTool(tool, args ?? {});
      const ms = Math.round(performance.now() - t0);
      if (raw === null) return { ok: true, navigated: true, ms, result: null }; // tool navigated the page
      return { ok: true, ms, result: unwrap(parseMaybe(raw)) };
    } catch (e) {
      return { ok: false, code: e?.name || 'ERROR', error: String(e?.message || e), ms: Math.round(performance.now() - t0) };
    }
  }

  // MCP-style {content:[{type:'text',text}]} → parsed JSON when the text is JSON.
  function unwrap(r) {
    const texts = r?.content?.filter?.(c => c.type === 'text').map(c => c.text);
    if (!texts?.length) return r;
    const parsed = texts.map(parseMaybe);
    return parsed.length === 1 ? parsed[0] : parsed;
  }

  const push = async () => {
    try { chrome.runtime.sendMessage({ type: 'tools', url: location.href, ...(await list()) }); } catch { /* extension reloaded */ }
  };
  let timer;
  const schedulePush = () => { clearTimeout(timer); timer = setTimeout(push, 30); };
  mc?.addEventListener?.('toolchange', schedulePush);
  window.addEventListener('pageshow', schedulePush); // bfcache restore

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === 'list') { list().then(r => reply({ url: location.href, ...r })); return true; }
    if (msg?.type === 'exec') { exec(msg.name, msg.args).then(reply); return true; }
  });

  push();
})();
