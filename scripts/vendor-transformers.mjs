// MV3 forbids remote code, so copy transformers.js and the ONNX Runtime wasm into the extension.
// Install first with: npm i -D @huggingface/transformers@3 --ignore-scripts
// (--ignore-scripts skips onnxruntime-node's CUDA download; the browser build doesn't need it.)
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
const src = new URL('../node_modules/@huggingface/transformers/dist/', import.meta.url);
const dst = new URL('../extension/vendor/', import.meta.url);
if (!existsSync(src)) { console.error('Run: npm i -D @huggingface/transformers@3 --ignore-scripts'); process.exit(1); }
mkdirSync(dst, { recursive: true });
for (const f of ['transformers.min.js', 'ort-wasm-simd-threaded.jsep.mjs', 'ort-wasm-simd-threaded.jsep.wasm']) {
  copyFileSync(new URL(f, src), new URL(f, dst));
  console.log('vendored', f);
}
