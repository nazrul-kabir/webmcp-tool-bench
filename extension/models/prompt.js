// Shared by every model backend: same prompt, same output contract.
export const MAX_CALLS = 4;

export function buildPrompt({ task, tools, context, history }) {
  const toolText = tools.map(t => `- ${t.name}: ${t.description}\n  input schema: ${JSON.stringify(t.inputSchema)}`).join('\n');
  const ctx = context?.length ? context.map(c => `${c.tool}(${JSON.stringify(c.args)}) returned: ${JSON.stringify(c.result)}`).join('\n') : '(none)';
  return {
    system:
      'You operate a web page through the tools listed below. Decide the complete list of tool calls, in order, that ' +
      `completes the user's task (at most ${MAX_CALLS}). Only use listed tools; arguments must match each input schema. ` +
      'If the task continues on another page, include the navigation call last; you will be asked again on the new page. ' +
      'Reply with JSON only: {"calls":[{"tool":"<name>","args":{...}}]}',
    user: `Tools:\n${toolText}\n\nCurrent page state:\n${ctx}\n\n` +
      (history?.length ? `Already done in earlier steps (do not repeat what succeeded):\n${history.map(h => `${h.tool}(${JSON.stringify(h.args)}) → ${h.status}`).join('\n')}\n\n` : '') +
      `Task: ${task}`,
  };
}

// JSON schema for constrained decoding: each call is one of the tools with its own args schema.
export function responseSchema(tools) {
  return {
    type: 'object',
    properties: {
      calls: {
        type: 'array', minItems: 1, maxItems: MAX_CALLS,
        items: { anyOf: tools.map(t => ({ type: 'object', properties: { tool: { type: 'string', enum: [t.name] }, args: t.inputSchema }, required: ['tool', 'args'] })) },
      },
    },
    required: ['calls'],
  };
}

// Pull {"calls":[...]} out of free text (small models wrap JSON in prose or code fences).
export function parseCalls(text) {
  const start = text.indexOf('{');
  for (let end = text.lastIndexOf('}'); start >= 0 && end > start; end = text.lastIndexOf('}', end - 1)) {
    try {
      const obj = JSON.parse(text.slice(start, end + 1));
      const calls = Array.isArray(obj) ? obj : obj.calls ?? (obj.tool ? [obj] : null);
      if (Array.isArray(calls)) return calls.filter(c => c && typeof c.tool === 'string').slice(0, MAX_CALLS).map(c => ({ tool: c.tool, args: c.args ?? {} }));
    } catch { /* shrink and retry */ }
  }
  return [];
}
