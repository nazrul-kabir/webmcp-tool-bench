// Multi-step agent: read page state from safe tools → model proposes calls → execute in order.
// It replans after (a) a navigation, once the new page has registered its tools, and (b) one stale-write
// conflict, with fresh state. Shopify's lessons: navigation resets tools; full-state writes need a guard.
import { chooseCalls } from '../models/index.js';
import { needsConfirm } from '../src/policy.js';
import { getRegistry, execTool } from './bus.js';

export const MAX_STEPS = 4;
export const MAX_CONFLICT_RETRIES = 1;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Context = read-only tools that need no arguments (get_cart, get_checkout, …). Results are page data;
// they go to the model as data in the prompt, never as instructions.
export async function gatherContext(tabId, tools, extra = []) {
  const ctxTools = tools.filter(t => t.annotations?.readOnlyHint && !(t.inputSchema?.required?.length));
  const context = [];
  for (const c of [...ctxTools.map(t => ({ tool: t.name, args: {} })), ...extra.filter(e => tools.some(t => t.name === e.tool))]) {
    const r = await execTool(tabId, c.tool, c.args);
    if (r.ok) context.push({ ...c, result: r.result });
  }
  return context;
}

// After a navigation, wait until the new document (higher generation) has registered tools.
export async function waitForTools(tabId, afterGeneration = null, timeoutMs = 6000) {
  const t0 = Date.now();
  let reg;
  do {
    reg = await getRegistry(tabId);
    if ((afterGeneration === null || reg.generation > afterGeneration) && reg.tools?.length) return reg;
    await sleep(100);
  } while (Date.now() - t0 < timeoutMs);
  return reg;
}

const summarize = r => r.ok === false ? r.code : r.navigated ? 'navigated' : (r.result?.status ?? 'ok');

/**
 * @param confirm        async (tool, args) => boolean, asked for every call needsConfirm() flags
 * @param beforeExecute  optional async ({step, plan, context}) hook (the eval uses it to inject a concurrent edit)
 */
export async function runAgent({ tabId, task, intent, backend, model, confirm, onStatus, extraContext = [], beforeExecute }) {
  const steps = [];
  const history = [];
  let generation = null;
  let conflicts = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    const reg = await waitForTools(tabId, generation);
    generation = reg.generation;
    const tools = (reg.tools || []).filter(t => !t.declarative); // declarative form tools fail via executeTool on Chrome 158
    if (!tools.length) { steps.push({ error: 'No callable tools on this page', plan: { calls: [] }, results: [] }); break; }
    onStatus?.(`step ${step + 1}: reading page state…`);
    const context = await gatherContext(tabId, tools, extraContext);
    onStatus?.(`step ${step + 1}: asking ${backend}…`);
    const plan = await chooseCalls(backend, { task, intent, tools, context, model, onStatus, history });
    await beforeExecute?.({ step, plan, context });

    const results = [];
    let outcome = plan.calls.length ? 'done' : 'empty';
    for (const call of plan.calls) {
      const tool = tools.find(t => t.name === call.tool);
      if (!tool) { results.push({ call, ok: false, code: 'UNKNOWN_TOOL' }); history.push({ ...call, status: 'UNKNOWN_TOOL' }); continue; }
      if (needsConfirm(tool) && !(await confirm(tool, call.args))) { results.push({ call, ok: false, code: 'DECLINED' }); outcome = 'declined'; break; }
      const r = await execTool(tabId, call.tool, call.args, true);
      results.push({ call, ...r });
      history.push({ ...call, status: summarize(r) });
      if (r.code === 'NAVIGATED' || r.navigated || r.result?.status === 'navigating') { outcome = 'navigated'; break; } // later calls target a page that's gone
      if (r.result?.status === 'conflict') { outcome = 'conflict'; break; }
    }
    steps.push({ context, plan, results, outcome });
    if (outcome === 'navigated') continue;
    if (outcome === 'conflict' && conflicts++ < MAX_CONFLICT_RETRIES) continue;
    break;
  }
  const first = steps[0] || { plan: { calls: [] }, results: [] };
  return {
    steps,
    error: first.error,
    plan: first.plan, context: first.context,
    calls: steps.flatMap(s => s.plan.calls),
    results: steps.flatMap(s => s.results),
    conflicts: steps.filter(s => s.outcome === 'conflict').length,
    navigations: steps.filter(s => s.outcome === 'navigated').length,
    modelMs: steps.reduce((sum, s) => sum + (s.plan.ms || 0), 0),
  };
}
