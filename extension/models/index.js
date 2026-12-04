import * as stub from './stub.js';
import * as promptapi from './promptapi.js';
import * as transformers from './transformers.js';

export const BACKENDS = { stub, promptapi, transformers };

export async function chooseCalls(backend, input) {
  const impl = BACKENDS[backend];
  if (!impl) throw new Error(`Unknown backend ${backend}`);
  const t0 = performance.now();
  const r = await impl.chooseCalls(input);
  return { ...r, backend, ms: Math.round(performance.now() - t0) };
}
