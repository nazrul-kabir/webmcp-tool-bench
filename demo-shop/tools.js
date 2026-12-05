// Two tool designs over the same cart. Pick with ?design=shaped|pleading (remembered in localStorage).
import { getCart, setLines, describeCart } from './store.js';
import { makeToolSets } from './tool-defs.js';

const { shaped, pleading } = makeToolSets({ getCart, setLines, describeCart });

export function currentDesign() {
  const fromUrl = new URLSearchParams(location.search).get('design');
  if (fromUrl) localStorage.setItem('webmcp-bench-design', fromUrl);
  return localStorage.getItem('webmcp-bench-design') === 'pleading' ? 'pleading' : 'shaped';
}

export function registerShopTools() {
  const mc = document.modelContext;
  if (!mc) return { design: currentDesign(), registered: [] };
  const design = currentDesign();
  const set = design === 'pleading' ? pleading : shaped;
  for (const t of set) mc.registerTool(t);
  return { design, registered: set.map(t => t.name) };
}
