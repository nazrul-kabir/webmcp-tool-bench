// Extension-page side of the eval harness: same agent path as the side panel, with auto-approve
// (the harness is the human here; every auto-approved call is recorded).
import { runAgent } from './agent.js';
import { sw } from './bus.js';
import { BACKENDS } from '../models/index.js';

window.bench = {
  findTab: url => sw({ type: 'findTab', url }),
  availability: async () => ({ promptapi: await BACKENDS.promptapi.availability() }),
  resume: () => window.bench._resume?.(),
  async runTask({ tabId, task, backend, model, withCatalog }) {
    const approved = [];
    const r = await runAgent({
      tabId, task: task.text, intent: backend === 'stub' ? task.intent : undefined, backend, model,
      extraContext: withCatalog ? [{ tool: 'search_products', args: { query: '' } }] : [],
      confirm: async (tool, args) => { approved.push({ tool: tool.name, args }); return true; },
      // Race tasks: pause after the first plan so the harness can make the shopper's edit, then resume.
      beforeExecute: async ({ step }) => {
        if (!task.concurrent || step !== 0) return;
        await new Promise(resolve => { window.bench._resume = resolve; document.documentElement.dataset.paused = '1'; });
        delete document.documentElement.dataset.paused;
      },
    });
    document.querySelector('#out').textContent = JSON.stringify(r, null, 2);
    // Drop bulky per-step context before handing results back over CDP.
    return { ...r, steps: r.steps.map(x => ({ outcome: x.outcome, calls: x.plan.calls, ms: x.plan.ms })), approved };
  },
};
document.documentElement.dataset.ready = '1';
