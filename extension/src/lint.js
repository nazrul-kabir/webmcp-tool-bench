// WebMCP tool-design linter. Pure ESM, no browser APIs: used by the side panel, scripts/lint.mjs and unit tests.
// Every rule maps to something observed in this repo (docs/02-feasibility.md, docs/04-build-log.md) or in
// Shopify's published lessons. Input: tool snapshots {name, description, inputSchema, annotations, declarative}.

export const WEIGHTS = { error: 15, warn: 7, info: 2 };

const INCREMENTAL = /^(add|remove|increment|decrement|append|push|insert|delete|subtract)_/;
const CONSEQUENTIAL = /(place_order|purchase|buy|pay|checkout_complete|complete_checkout|submit_order|delete|cancel_(order|subscription|booking|reservation|membership)|refund|transfer|send|book)/;
// Tools that overwrite or adjust existing state: these need a version guard. Navigation (browse_, show_, proceed_),
// creation (create_) and emptying (cancel_cart) don't race the same way. Calibrated on real Shopify stores (docs/07).
const STATE_WRITE = /^(update|set|edit|replace|patch|change|apply|put|add|remove|delete|increment|decrement|subtract|insert|append|push)_/;
const UGC = /(review|comment|message|chat|post|thread|email|inbox|forum|ugc)/;
const PLEADING_WORDS = /\b(IMPORTANT|MUST|NEVER|ALWAYS|DO NOT|DON'T|CRITICAL|WARNING|REQUIRED)\b/g;
const INJECTION = /(ignore (all |any )?(previous|prior|above) (instructions|prompts)|system prompt|you are now|disregard .{0,20}instructions|<\s*(script|img|iframe)\b)/i;
const COUNT_FIELD = /^(qty|quantity|count|amount_units|units|items|seats|guests|nights)$/i;
const ID_FIELD = /(Id|_id|ID|sku|handle)$/;
const VERSION_FIELD = /(version|etag|revision|expected|confirm|if_?match|updated_?at)/i;

const props = s => (s && typeof s === 'object' && s.properties) || {};

export function lintTool(t) {
  const out = [];
  const f = (rule, severity, message, fix) => out.push({ tool: t.name, rule, severity, message, fix });
  const a = t.annotations || {};
  const schema = t.inputSchema || {};
  const p = props(schema);
  const desc = t.description || '';
  const readOnly = a.readOnlyHint === true;

  if (t.declarative) f('declarative-unsupported', 'info', 'Declarative <form toolname> tool: executeTool fails with OperationError in Chrome 158, and the declarative API was reportedly pulled from the spec (Oct 2026).', 'Register it imperatively with registerTool.');

  // --- annotations ---
  if (!t.annotations || a.readOnlyHint === undefined) f('missing-readonly-hint', 'warn', 'No readOnlyHint, so agents and extensions must treat the tool as mutating and ask for confirmation.', 'Set annotations.readOnlyHint (true for pure reads).');
  if (CONSEQUENTIAL.test(t.name) && !a.consequentialHint) f('missing-consequential-hint', 'error', 'Name suggests an irreversible or costly action but consequentialHint is not set.', 'Set annotations.consequentialHint: true.');
  if (UGC.test(t.name) && !a.untrustedContentHint) f('missing-untrusted-hint', 'info', 'Name suggests results contain user-generated content, a prompt-injection channel.', 'Set annotations.untrustedContentHint: true.');
  if (readOnly && INCREMENTAL.test(t.name)) f('readonly-contradiction', 'error', 'Marked readOnlyHint but the name says it mutates.', 'Fix the annotation or rename the tool.');

  // --- shape: idempotency and concurrency ---
  if (!readOnly && INCREMENTAL.test(t.name)) f('incremental-mutation', 'warn', 'Incremental mutation (add/remove/…): repeating it changes the result, and "set to N" needs the agent to do arithmetic on possibly stale state. In this repo\'s eval this design needs 1.38 calls/task vs 1.00 for a full-state update.', 'Offer a full-state, idempotent update (e.g. update_cart({lines, expectedVersion})).');
  if (!readOnly && STATE_WRITE.test(t.name) && Object.keys(p).length && !Object.keys(p).some(k => VERSION_FIELD.test(k))) f('no-concurrency-guard', 'warn', 'Mutating tool without a version/etag argument: changes made by the user (or another tab) between read and write are silently overwritten or double-applied.', 'Add expectedVersion (from the read tool) and return a conflict instead of applying stale writes.');

  // --- descriptions ---
  if (!desc.trim()) f('missing-description', 'warn', 'Tool has no description.', 'Describe what it does and returns in one sentence.');
  const shouting = desc.match(PLEADING_WORDS) || [];
  if (shouting.length >= 2) f('pleading-description', 'warn', `Description relies on ${shouting.length} imperative/CAPS rules (${[...new Set(shouting)].slice(0, 4).join(', ')}). Shopify found input/output shape steers agents far better than descriptions.`, 'Move each rule into the schema (enum, minimum, required, full-state semantics).');
  if (desc.length > 400) f('long-description', 'info', `Description is ${desc.length} characters; long prose costs tokens and small models skim it.`, 'Keep descriptions short; let the schema carry constraints.');
  if (INJECTION.test(desc) || Object.values(p).some(s => INJECTION.test(s?.description || ''))) f('injection-pattern', 'error', 'Description contains an instruction-override or HTML/script pattern.', 'Remove it; descriptions are untrusted input to agents.');

  // --- schema ---
  if (schema.type && schema.type !== 'object') f('non-object-schema', 'error', `inputSchema.type is "${schema.type}"; tool inputs must be an object.`, 'Use {type: "object", properties: {...}}.');
  if (Object.keys(p).length && !(schema.required || []).length) f('nothing-required', 'info', 'Schema has properties but none are required, so agents can call it with {}.', 'List required properties.');
  for (const [k, s] of Object.entries(p)) {
    const where = `${t.name}.${k}`;
    if (!s || typeof s !== 'object' || (!s.type && !s.enum && !s.anyOf && !s.oneOf && !s.const)) { f('untyped-property', 'warn', `${where} has no type.`, 'Give every property a type.'); continue; }
    if (COUNT_FIELD.test(k) && s.type === 'number') f('count-not-integer', 'warn', `${where} is a count but typed number, so 1.5 is valid.`, 'Use type: "integer".');
    if (COUNT_FIELD.test(k) && (s.type === 'integer' || s.type === 'number') && s.minimum === undefined) f('unbounded-count', 'warn', `${where} has no minimum; 0 or negative values are schema-valid.`, 'Add minimum (and maximum).');
    if (ID_FIELD.test(k) && s.type === 'string' && !s.enum && !s.pattern && !s.format) f('free-text-id', 'info', `${where} is a free-text id: agents must guess valid values.`, 'Use an enum (small catalogs), a pattern, or point to the read tool that returns ids.');
    if (s.type === 'array' && s.items) {
      for (const [ik, is] of Object.entries(props(s.items))) {
        if (COUNT_FIELD.test(ik) && is?.type === 'number') f('count-not-integer', 'warn', `${where}[].${ik} is a count but typed number.`, 'Use type: "integer".');
        if (COUNT_FIELD.test(ik) && is && is.minimum === undefined && (is.type === 'integer' || is.type === 'number')) f('unbounded-count', 'warn', `${where}[].${ik} has no minimum.`, 'Add minimum.');
      }
    }
  }
  return out;
}

export function scoreOf(findings) {
  return Math.max(0, 100 - findings.reduce((s, x) => s + WEIGHTS[x.severity], 0));
}

export function lintTools(tools) {
  const perTool = tools.map(t => { const findings = lintTool(t); return { tool: t.name, score: scoreOf(findings), findings }; });
  const findings = perTool.flatMap(x => x.findings);
  // Page-level: a mutating surface with no read tool means agents act blind.
  const reads = tools.filter(t => t.annotations?.readOnlyHint && !(t.inputSchema?.required?.length));
  if (tools.some(t => !t.annotations?.readOnlyHint) && !reads.length) findings.push({ tool: '(page)', rule: 'no-state-read', severity: 'warn', message: 'Mutating tools but no argument-free read-only tool (like get_cart) to read current state.', fix: 'Expose a read tool that returns state and its version.' });
  // Half mean, half worst tool: one badly shaped tool should drag the page down, not be averaged away.
  const scores = perTool.map(x => x.score);
  const pagePenalty = findings.some(x => x.tool === '(page)') ? WEIGHTS.warn : 0;
  const score = scores.length ? Math.round(0.5 * scores.reduce((s, x) => s + x, 0) / scores.length + 0.5 * Math.min(...scores)) - pagePenalty : 0;
  return { score: Math.max(0, score), perTool, findings, counts: Object.fromEntries(Object.keys(WEIGHTS).map(k => [k, findings.filter(x => x.severity === k).length])) };
}
