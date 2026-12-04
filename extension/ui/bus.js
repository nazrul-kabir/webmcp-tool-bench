// Thin wrappers over messages to the service worker.
export const sw = msg => chrome.runtime.sendMessage(msg);
export const getRegistry = tabId => sw({ type: 'getRegistry', tabId });
export const refresh = tabId => sw({ type: 'refresh', tabId });
export const execTool = (tabId, name, args, confirmed = false) => sw({ type: 'exec', tabId, name, args, confirmed });
