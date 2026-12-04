// One-shot agent: gather page state from safe tools → model proposes calls → execute in order.
import { chooseCalls } from '../models/index.js';
import { needsConfirm } from '../src/policy.js';
import { getRegistry, execTool } from './bus.js';

// Context = read-only tools that need no arguments (get_cart, get_checkout, …). Results are page data;
// they go to the model as data in the prompt, never as instructions.
export async function gatherContext(tabId, tools, extra = []) {
  const ctxTools = tools.filter(t => t.annotations?.readOnlyHint && !(t.inputSchema?.required?.length));
  const context = [];
  for (const c of [...ctxTools.map(t => ({ tool: t.name, args: {} })), ...extra]) {
    const r = await execTool(tabId, c.tool, c.args);
    if (r.ok) context.push({ ...c, result: r.result });
  }
  return context;
}

/**
 * @param confirm async (tool, args) => boolean — asked for every call needsConfirm() flags.
 */
export async function runAgent({ tabId, task, intent, backend, model, confirm, onStatus, extraContext }) {
  const reg = await getRegistry(tabId);
  const tools = reg.tools.filter(t => !t.declarative); // declarative form tools fail via executeTool on Chrome 158
  if (!tools.length) return { error: 'No callable tools on this page', calls: [], results: [] };
  onStatus?.('reading page state…');
  const context = await gatherContext(tabId, tools, extraContext);
  onStatus?.(`asking ${backend}…`);
  const plan = await chooseCalls(backend, { task, intent, tools, context, model, onStatus });
  const results = [];
  for (const call of plan.calls) {
    const tool = tools.find(t => t.name === call.tool);
    if (!tool) { results.push({ call, ok: false, code: 'UNKNOWN_TOOL' }); continue; }
    const ok = needsConfirm(tool) ? await confirm(tool, call.args) : true;
    if (!ok) { results.push({ call, ok: false, code: 'DECLINED' }); break; }
    const r = await execTool(tabId, call.tool, call.args, true);
    results.push({ call, ...r });
    if (r.code === 'NAVIGATED' || r.navigated) break; // later calls would target a page that's gone
  }
  return { context, plan, calls: plan.calls, results };
}
