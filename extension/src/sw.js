import { needsConfirm } from './policy.js';

// tabId → { generation, url, available, reason, tools, inFlight: Map<callId, {name, reject}> }
const tabs = new Map();
const state = tabId => {
  if (!tabs.has(tabId)) tabs.set(tabId, { generation: 0, url: '', available: null, reason: '', tools: [], inFlight: new Map() });
  return tabs.get(tabId);
};
const publicState = (tabId, st, extra = {}) => ({
  tabId, generation: st.generation, url: st.url, available: st.available, reason: st.reason,
  tools: st.tools, inFlight: [...st.inFlight.values()].map(c => c.name), ...extra,
});
const broadcast = (tabId, extra) => chrome.runtime.sendMessage({ type: 'registry', ...publicState(tabId, state(tabId), extra) }).catch(() => {});

chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Inject into tabs that were already open when the extension was installed or reloaded.
chrome.runtime.onInstalled.addListener(async () => {
  for (const tab of await chrome.tabs.query({ url: ['http://localhost/*', 'http://127.0.0.1/*', 'https://*/*'] })) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/content.js'] }).catch(() => {});
  }
});

function applyList(tabId, r) {
  const st = state(tabId);
  const before = st.tools.map(t => t.name);
  Object.assign(st, { url: r.url ?? st.url, available: r.available, reason: r.reason || '', tools: r.tools || [] });
  const after = st.tools.map(t => t.name);
  broadcast(tabId, { added: after.filter(n => !before.includes(n)), removed: before.filter(n => !after.includes(n)) });
}

async function refresh(tabId) {
  try { applyList(tabId, await chrome.tabs.sendMessage(tabId, { type: 'list' }, { frameId: 0 })); }
  catch (e) { applyList(tabId, { available: false, reason: `No content script on this page (${e.message})`, tools: [] }); }
  return publicState(tabId, state(tabId));
}

// --- Navigation: a committed top-level navigation destroys every registered tool. ---
chrome.webNavigation.onCommitted.addListener(({ tabId, frameId, url }) => {
  if (frameId !== 0) return;
  const st = state(tabId);
  const removed = st.tools.map(t => t.name);
  st.generation++;
  st.url = url;
  st.tools = [];
  for (const call of st.inFlight.values()) call.reject({ ok: false, code: 'NAVIGATED', error: `Page navigated to ${url} while "${call.name}" was running` });
  st.inFlight.clear();
  broadcast(tabId, { navigated: true, removed, added: [] });
  // The new page's content script pushes its tools on load and on each toolchange.
});
// SPA route change: the document survives, so tools may too. Re-list to find out.
chrome.webNavigation.onHistoryStateUpdated.addListener(({ tabId, frameId }) => { if (frameId === 0) setTimeout(() => refresh(tabId), 100); });
chrome.tabs.onRemoved.addListener(tabId => tabs.delete(tabId));

async function exec(tabId, name, args, confirmed) {
  const st = state(tabId);
  if (!st.tools.length) await refresh(tabId);
  const tool = st.tools.find(t => t.name === name);
  if (!tool) return { ok: false, code: 'TOOL_GONE', error: `No tool named "${name}" on this page` };
  // Enforced here too, not just in the UI.
  if (needsConfirm(tool) && !confirmed) return { ok: false, code: 'NEEDS_CONFIRMATION', error: `"${name}" is not read-only; confirm first` };

  const callId = crypto.randomUUID();
  const generation = st.generation;
  const navigated = new Promise(resolve => st.inFlight.set(callId, { name, reject: resolve }));
  broadcast(tabId);
  const t0 = Date.now();
  try {
    const sent = chrome.tabs.sendMessage(tabId, { type: 'exec', name, args }, { frameId: 0 }).catch(e => ({ channelClosed: true, error: e.message }));
    let r = await Promise.race([sent, navigated]);
    if (r.channelClosed) {
      // The old document unloads (closing the channel) before webNavigation.onCommitted fires.
      // Give the commit a moment to arrive before calling it a plain failure.
      r = await Promise.race([navigated, new Promise(res => setTimeout(() => res(null), 1500))])
        ?? (state(tabId).generation !== generation
          ? { ok: false, code: 'NAVIGATED', error: `Page navigated while "${name}" was running` }
          : { ok: false, code: 'NO_RESPONSE', error: r.error });
    }
    return { ...r, totalMs: Date.now() - t0, generation };
  } finally {
    st.inFlight.delete(callId);
    broadcast(tabId);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type === 'tools' && sender.tab) { applyList(sender.tab.id, msg); return; }
  const handlers = {
    getRegistry: () => (tabs.get(msg.tabId)?.available != null ? publicState(msg.tabId, tabs.get(msg.tabId)) : refresh(msg.tabId)),
    refresh: () => refresh(msg.tabId),
    exec: () => exec(msg.tabId, msg.name, msg.args, msg.confirmed),
    findTab: async () => (await chrome.tabs.query({ url: msg.url }))[0]?.id ?? null,
  };
  if (handlers[msg?.type]) { Promise.resolve(handlers[msg.type]()).then(reply, e => reply({ ok: false, code: 'SW_ERROR', error: String(e) })); return true; }
});
