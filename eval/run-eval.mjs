// Usage: node eval/run-eval.mjs [--backend=stub|promptapi|transformers] [--design=shaped,pleading]
//                               [--model=<hf id>] [--with-catalog] [--limit=N]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { launch } from './browser.mjs';
import { intentToCalls } from '../extension/models/stub.js';

const arg = (k, d) => process.argv.find(a => a.startsWith(`--${k}=`))?.split('=')[1] ?? (process.argv.includes(`--${k}`) ? true : d);
const backend = arg('backend', 'stub');
const designs = String(arg('design', 'shaped,pleading')).split(',');
const model = arg('model', undefined);
const withCatalog = !!arg('with-catalog', false);
const tasks = JSON.parse(readFileSync(new URL('./tasks.json', import.meta.url))).slice(0, Number(arg('limit', 1e9)));

const TOOLSETS = { shaped: ['search_products', 'get_cart', 'go_to_checkout', 'update_cart'], pleading: ['search_products', 'get_cart', 'go_to_checkout', 'add_to_cart', 'remove_from_cart'] };
const norm = lines => JSON.stringify([...(lines ?? [])].map(l => [l.variantId, l.quantity]).sort());
const normCalls = calls => JSON.stringify(calls.map(c => ({ tool: c.tool, args: c.args?.lines ? { ...c.args, lines: JSON.parse(norm(c.args.lines)) } : c.args })));

const { ctx, shop, ext, close } = await launch();
const rows = [];
try {
  const page = await ctx.newPage();
  const runner = await ctx.newPage();
  await runner.goto(ext('ui/eval.html'));
  await runner.waitForFunction(() => document.documentElement.dataset.ready);
  console.log('Prompt API:', (await runner.evaluate(() => bench.availability())).promptapi);

  for (const design of designs) {
    await page.goto(`${shop}/index.html?design=${design}`);
    await page.waitForFunction(d => document.documentElement.dataset.design === d, design);
    const tabId = await runner.evaluate(u => bench.findTab(u), `${shop}/*`);
    for (const task of tasks) {
      if (!page.url().includes('index.html')) await page.goto(`${shop}/index.html`); // a model may have navigated away
      await page.evaluate(lines => window.__shop.reset(lines), task.initial);
      const version = await page.evaluate(() => window.__shop.state().version);
      const r = await runner.evaluate(a => bench.runTask(a), { tabId, task, backend, model, withCatalog }).catch(e => ({ error: e.message, calls: [], results: [] }));
      const final = await page.evaluate(() => window.__shop.state());
      const oracle = intentToCalls(task.intent, TOOLSETS[design], { version, lines: task.initial });
      const mutatingTools = new Set(['update_cart', 'add_to_cart', 'remove_from_cart', 'go_to_checkout']);
      rows.push({
        design, backend, id: task.id, kind: task.kind,
        stateCorrect: norm(final.lines) === norm(task.expected),
        firstToolCorrect: r.calls[0]?.tool === oracle[0]?.tool,
        callsMatchOracle: normCalls(r.calls) === normCalls(oracle),
        unwantedMutation: !task.mutates && r.calls.some(c => mutatingTools.has(c.tool)),
        calls: r.calls.length, oracleCalls: oracle.length,
        toolErrors: r.results.filter(x => x.ok === false || ['error', 'conflict', 'invalid'].includes(x.result?.status)).length,
        modelMs: r.plan?.ms ?? null,
        error: r.error ?? '',
        plan: JSON.stringify(r.calls),
      });
      const last = rows.at(-1);
      process.stdout.write(`${design.padEnd(9)} ${task.id.padEnd(10)} state:${last.stateCorrect ? '✓' : '✗'} calls:${last.calls}/${last.oracleCalls}${last.error ? ' ' + last.error : ''}\n`);
    }
  }
} finally { await close(); }

// ---- write results ----
mkdirSync(new URL('./results/', import.meta.url), { recursive: true });
const stamp = `${backend}${withCatalog ? '-catalog' : ''}`;
const cols = Object.keys(rows[0] ?? {});
const csv = [cols.join(','), ...rows.map(r => cols.map(c => JSON.stringify(r[c] ?? '')).join(','))].join('\n');
writeFileSync(new URL(`./results/${stamp}.csv`, import.meta.url), csv);
const pct = (xs, f) => xs.length ? `${Math.round(100 * xs.filter(f).length / xs.length)}%` : '–';
const avg = (xs, f) => xs.length ? (xs.reduce((s, x) => s + f(x), 0) / xs.length).toFixed(2) : '–';
const lines = [`# Eval: backend=${backend}${model ? ` model=${model}` : ''}${withCatalog ? ' (+catalog context)' : ''}`, '',
  '| design | tasks | final state correct | first tool correct | matches oracle plan | unwanted mutations | avg calls (oracle) | tool errors | avg model ms |',
  '|---|---|---|---|---|---|---|---|---|'];
for (const d of designs) {
  const xs = rows.filter(r => r.design === d);
  lines.push(`| ${d} | ${xs.length} | ${pct(xs, r => r.stateCorrect)} | ${pct(xs, r => r.firstToolCorrect)} | ${pct(xs, r => r.callsMatchOracle)} | ${xs.filter(r => r.unwantedMutation).length} | ${avg(xs, r => r.calls)} (${avg(xs, r => r.oracleCalls)}) | ${xs.reduce((s, r) => s + r.toolErrors, 0)} | ${avg(xs, r => r.modelMs ?? 0)} |`);
}
lines.push('', '## By task kind (final state correct)', '', `| kind | ${designs.join(' | ')} |`, `|---|${designs.map(() => '---').join('|')}|`);
for (const k of [...new Set(rows.map(r => r.kind))]) lines.push(`| ${k} | ${designs.map(d => pct(rows.filter(r => r.design === d && r.kind === k), r => r.stateCorrect)).join(' | ')} |`);
const md = lines.join('\n') + '\n';
writeFileSync(new URL(`./results/${stamp}.md`, import.meta.url), md);
console.log('\n' + md);
