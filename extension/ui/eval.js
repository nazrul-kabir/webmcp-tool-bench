// Extension-page side of the eval harness: same agent path as the side panel, with auto-approve
// (the harness is the human here; every auto-approved call is recorded).
import { runAgent } from './agent.js';
import { sw } from './bus.js';
import { BACKENDS } from '../models/index.js';

window.bench = {
  findTab: url => sw({ type: 'findTab', url }),
  availability: async () => ({ promptapi: await BACKENDS.promptapi.availability() }),
  async runTask({ tabId, task, backend, model, withCatalog }) {
    const approved = [];
    const r = await runAgent({
      tabId, task: task.text, intent: backend === 'stub' ? task.intent : undefined, backend, model,
      extraContext: withCatalog ? [{ tool: 'search_products', args: { query: '' } }] : [],
      confirm: async (tool, args) => { approved.push({ tool: tool.name, args }); return true; },
    });
    document.querySelector('#out').textContent = JSON.stringify(r, null, 2);
    return { ...r, approved };
  },
};
document.documentElement.dataset.ready = '1';
