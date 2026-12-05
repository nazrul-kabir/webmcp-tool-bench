// Chrome's built-in Prompt API (Gemini Nano). Only works where LanguageModel.availability() !== 'unavailable'.
import { buildPrompt, responseSchema, parseCalls } from './prompt.js';

export async function availability() {
  if (typeof LanguageModel === 'undefined') return 'unsupported';
  try { return await LanguageModel.availability(); } catch (e) { return `error: ${e.message}`; }
}

export async function chooseCalls({ task, tools, context, history, onStatus }) {
  const avail = await availability();
  if (avail === 'unavailable' || avail === 'unsupported') throw new Error(`Prompt API ${avail} in this browser`);
  const { system, user } = buildPrompt({ task, tools, context, history });
  const session = await LanguageModel.create({
    initialPrompts: [{ role: 'system', content: system }],
    monitor(m) { m.addEventListener('downloadprogress', e => onStatus?.(`downloading model ${Math.round(e.loaded * 100)}%`)); },
  });
  try {
    let raw;
    try { raw = await session.prompt(user, { responseConstraint: responseSchema(tools) }); }
    catch { raw = await session.prompt(user); } // schema too complex for the constraint engine → free text + parse
    return { calls: parseCalls(raw), raw };
  } finally { session.destroy(); }
}
