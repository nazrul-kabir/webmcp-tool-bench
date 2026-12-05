// transformers.js running in the extension page. Needs `npm run vendor` (copies the library + ONNX wasm into
// extension/vendor/) and network access to huggingface.co for the weights on first use (then browser-cached).
import { buildPrompt, parseCalls } from './prompt.js';

export const DEFAULT_MODEL = 'onnx-community/Qwen2.5-0.5B-Instruct';
let cached; // { id, generator }

async function load(modelId, onStatus) {
  if (cached?.id === modelId) return cached.generator;
  let lib;
  try { lib = await import('../vendor/transformers.min.js'); }
  catch { throw new Error('transformers.js not vendored: run `npm run vendor`'); }
  lib.env.allowLocalModels = false;
  lib.env.backends.onnx.wasm.wasmPaths = chrome.runtime.getURL('vendor/');
  const device = (await navigator.gpu?.requestAdapter()) ? 'webgpu' : 'wasm';
  onStatus?.(`loading ${modelId} on ${device}…`);
  let generator;
  try {
    generator = await lib.pipeline('text-generation', modelId, {
      device, dtype: 'q4',
      progress_callback: p => p.status === 'progress' && onStatus?.(`${p.file} ${Math.round(p.progress)}%`),
    });
  } catch (e) {
    throw new Error(`Could not load ${modelId} (weights come from huggingface.co): ${e.message}`);
  }
  cached = { id: modelId, generator };
  return generator;
}

export async function chooseCalls({ task, tools, context, history, model = DEFAULT_MODEL, onStatus }) {
  const generator = await load(model, onStatus);
  const { system, user } = buildPrompt({ task, tools, context, history });
  const out = await generator([{ role: 'system', content: system }, { role: 'user', content: user }], { max_new_tokens: 320, do_sample: false });
  const raw = out[0].generated_text.at(-1).content;
  return { calls: parseCalls(raw), raw };
}
