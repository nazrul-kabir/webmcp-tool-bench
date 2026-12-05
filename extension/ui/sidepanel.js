import { riskLabel, needsConfirm } from '../src/policy.js';
import { getRegistry, refresh, execTool } from './bus.js';
import { runAgent } from './agent.js';
import { lintTools } from '../src/lint.js';

const $ = s => document.querySelector(s);
const el = (tag, text = '', cls = '') => { const e = document.createElement(tag); e.textContent = text; if (cls) e.className = cls; return e; };

// ?tabId= lets tests drive the panel as a normal tab; otherwise follow the active tab.
const fixedTab = Number(new URLSearchParams(location.search).get('tabId')) || null;
let tabId = fixedTab;
let registry = { tools: [] };
let selected = null;
let lint = { perTool: [], findings: [] };
const findingsFor = name => lint.findings.filter(f => f.tool === name);

async function activeTabId() {
  if (fixedTab) return fixedTab;
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t?.id;
}

function notice(text) { const n = $('#notice'); n.textContent = text; n.hidden = !text; }

// All page-supplied strings (names, descriptions, results) go through textContent: tool metadata is untrusted.
function render() {
  $('#page').textContent = registry.url ? `${registry.url} · page #${registry.generation}` : '';
  if (registry.available === false) notice(registry.reason);
  $('#count').textContent = `(${registry.tools.length})`;
  lint = lintTools(registry.tools);
  const sc = $('#score');
  sc.textContent = registry.tools.length ? `agent-ready ${lint.score}/100` : '';
  sc.className = `score ${lint.score >= 90 ? 'good' : lint.score >= 70 ? 'ok' : 'bad'}`;
  sc.title = `${lint.counts?.error ?? 0} errors, ${lint.counts?.warn ?? 0} warnings, ${lint.counts?.info ?? 0} info`;
  $('#tools').replaceChildren(...registry.tools.map(t => {
    const li = el('li');
    li.dataset.tool = t.name;
    if (selected?.name === t.name) li.classList.add('sel');
    li.append(el('code', t.name), el('span', riskLabel(t), `badge ${riskLabel(t)}`));
    if (t.declarative) li.append(el('span', 'declarative', 'badge declarative'));
    if (t.annotations?.untrustedContentHint) li.append(el('span', 'untrusted output', 'badge'));
    const n = findingsFor(t.name).filter(f => f.severity !== 'info').length;
    if (n) li.append(el('span', `⚠ ${n}`, 'badge lint'));
    if (t.origin && registry.url && !registry.url.startsWith(t.origin)) li.append(el('span', t.origin, 'badge'));
    li.append(el('div', t.description, 'desc'));
    li.onclick = () => select(t.name);
    return li;
  }));
  if (selected && !registry.tools.some(t => t.name === selected.name)) {
    $('#call').hidden = true;
    notice(`"${selected.name}" is gone from this page.`);
    selected = null;
  }
}

// ---- schema → form ----
function fieldFor(name, schema, required) {
  const label = el('label');
  label.append(el('span', `${name}${required ? ' *' : ''}${schema.description ? ' — ' + schema.description : ''}`));
  let input;
  if (schema.enum) {
    input = el('select');
    if (!required) input.append(el('option', ''));
    for (const v of schema.enum) { const o = el('option', String(v)); o.value = JSON.stringify(v); input.append(o); }
  } else if (schema.type === 'boolean') {
    input = Object.assign(el('input'), { type: 'checkbox' });
  } else if (schema.type === 'integer' || schema.type === 'number') {
    input = Object.assign(el('input'), { type: 'number', step: schema.type === 'integer' ? 1 : 'any' });
  } else if (schema.type === 'array' || schema.type === 'object') {
    input = Object.assign(el('textarea', schema.type === 'array' ? '[]' : '{}'), { rows: 3, spellcheck: false });
  } else {
    input = Object.assign(el('input'), { type: schema.format === 'email' ? 'email' : 'text' });
  }
  input.name = name;
  input.dataset.kind = schema.enum ? 'enum' : schema.type || 'string';
  input.oninput = input.onchange = syncJson;
  label.append(input);
  return label;
}

function readForm() {
  const args = {};
  for (const input of $('#argsForm').elements) {
    const { kind } = input.dataset;
    if (!kind) continue;
    if (kind === 'boolean') { args[input.name] = input.checked; continue; }
    if (input.value === '') continue;
    if (kind === 'integer' || kind === 'number') args[input.name] = Number(input.value);
    else if (kind === 'enum' || kind === 'array' || kind === 'object') { try { args[input.name] = JSON.parse(input.value); } catch { args[input.name] = input.value; } }
    else args[input.name] = input.value;
  }
  return args;
}
function syncJson() { $('#argsJson').value = JSON.stringify(readForm(), null, 2); }

function select(name) {
  selected = registry.tools.find(t => t.name === name);
  if (!selected) return;
  const s = selected.inputSchema || {};
  const req = new Set(s.required || []);
  $('#callName').textContent = name;
  $('#findings').replaceChildren(...findingsFor(name).map(f => {
    const li = el('li', '', f.severity);
    li.append(el('div', `${f.severity} · ${f.rule}: ${f.message}`), el('div', `fix: ${f.fix}`, 'fix'));
    return li;
  }));
  $('#argsForm').replaceChildren(...Object.entries(s.properties || {}).map(([k, v]) => fieldFor(k, v, req.has(k))));
  $('#confirmBar').hidden = true;
  $('#call').hidden = false;
  syncJson();
  render();
}

// ---- confirmation (inline, so it also works when the panel is driven as a tab) ----
function confirmCall(tool, args) {
  return new Promise(resolve => {
    $('#call').hidden = false;
    $('#confirmText').textContent = `${tool.name} is ${riskLabel(tool)}. Args: ${JSON.stringify(args)}`;
    $('#confirmBar').hidden = false;
    const done = v => { $('#confirmBar').hidden = true; resolve(v); };
    $('#confirmYes').onclick = () => done(true);
    $('#confirmNo').onclick = () => done(false);
  });
}

function log(title, r) {
  const li = el('li');
  const status = r.ok === false ? `✗ ${r.code}${r.error ? ': ' + r.error : ''}` : r.navigated ? '↪ navigated (result unknown)' : '✓';
  li.append(el('div', `${new Date().toLocaleTimeString()} ${title}`), el('div', `${status}${r.ms != null ? ` · ${r.ms} ms` : ''}`, r.ok === false ? 'err' : 'ok'));
  if (r.result !== undefined && r.result !== null) li.append(el('pre', JSON.stringify(r.result, null, 2)));
  $('#log').prepend(li);
}

$('#execute').onclick = async () => {
  if (!selected) return;
  let args;
  try { args = JSON.parse($('#argsJson').value || '{}'); } catch (e) { return notice(`Bad JSON: ${e.message}`); }
  const tool = selected;
  if (needsConfirm(tool) && !(await confirmCall(tool, args))) return log(`${tool.name}`, { ok: false, code: 'DECLINED' });
  log(`${tool.name}(${JSON.stringify(args)})`, await execTool(tabId, tool.name, args, true));
};

$('#ask').onclick = async () => {
  const task = $('#task').value.trim();
  if (!task) return;
  const status = t => { $('#agentStatus').textContent = t; };
  try {
    const r = await runAgent({ tabId, task, backend: $('#backend').value, model: $('#model').value.trim(), confirm: confirmCall, onStatus: status });
    if (r.error) return status(r.error);
    status(`${r.plan.backend}: ${r.calls.length} call(s) over ${r.steps.length} step(s) in ${r.modelMs} ms` +
      `${r.navigations ? `, ${r.navigations} navigation(s)` : ''}${r.conflicts ? `, ${r.conflicts} conflict retry` : ''}`);
    r.steps.forEach((s, i) => {
      log(`step ${i + 1} plan (${s.plan.backend}) → ${s.outcome}`, { ok: true, result: { calls: s.plan.calls, raw: s.plan.raw } });
      for (const x of s.results) log(`${x.call.tool}(${JSON.stringify(x.call.args)})`, x);
    });
  } catch (e) { status(`error: ${e.message}`); }
};

$('#refresh').onclick = async () => { registry = await refresh(tabId); render(); };
$('#clearLog').onclick = () => $('#log').replaceChildren();

chrome.runtime.onMessage.addListener(msg => {
  if (msg?.type !== 'registry' || msg.tabId !== tabId) return;
  registry = msg;
  if (msg.navigated) notice(`Page navigated: ${msg.removed.length} tool(s) torn down. Waiting for the new page to register…`);
  else if (msg.added?.length || msg.removed?.length) notice(`Tools changed: +${msg.added.join(', ') || '∅'} −${msg.removed.join(', ') || '∅'}`);
  const st = $('#agentStatus');
  if (msg.inFlight?.length) st.textContent = `running: ${msg.inFlight.join(', ')}`;
  else if (st.textContent.startsWith('running:')) st.textContent = '';
  render();
});

async function follow() {
  tabId = await activeTabId();
  notice('');
  registry = tabId ? await getRegistry(tabId) : { tools: [] };
  selected = null;
  $('#call').hidden = true;
  render();
}
if (!fixedTab) { chrome.tabs.onActivated.addListener(follow); }
follow();
