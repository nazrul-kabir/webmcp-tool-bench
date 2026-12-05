// Turn a scan (checker/scan.mjs) into the store owner's report: grade, plain fixes split into "yours" and "your platform's",
// the raw findings for a developer, and the "not ready yet" state when the page offers no tools.
import { lintTools } from '../extension/src/lint.js';
import { PLAIN, gradeOf, GRADE_LINE } from '../extension/src/lint-plain.js';
import { platformOf, isPlatformTool } from './platforms.js';

export function buildReport(scan) {
  const platform = platformOf(scan);
  const tools = scan.tools.map(t => ({ ...t, platform: platform && isPlatformTool(platform, t.name) ? platform : null }));
  const base = {
    url: scan.url, platform, toolCount: tools.length,
    tools: tools.map(({ name, description, annotations, declarative, platform: p }) => ({ name, description: description.slice(0, 300), annotations, declarative, platform: p })),
    signals: scan.signals, robots: scan.robots,
    ucp: scan.ucp && { status: scan.ucp.status, error: scan.ucp.error ?? null, tools: scan.ucp.tools?.map(t => t.name) ?? null,
      lint: scan.ucp.tools?.length ? summarize(lintTools(scan.ucp.tools)) : null },
    timings: scan.timings,
  };
  if (!tools.length) return { ...base, ready: false, grade: null, headline: 'Not ready for AI shoppers yet', line: notReadyLine(scan) };

  const lint = lintTools(tools.map(({ platform: _, ...t }) => t));
  const grade = gradeOf(lint.score);
  const owner = t => (t === '(page)' ? null : tools.find(x => x.name === t)?.platform ?? null);
  const fixes = { yours: [], platform: [] };
  const seen = new Set();
  for (const f of lint.findings) {
    const p = owner(f.tool), key = `${p ? 'platform' : 'yours'}:${f.rule}`;
    if (!PLAIN[f.rule] || seen.has(key)) continue;
    seen.add(key);
    (p ? fixes.platform : fixes.yours).push({ rule: f.rule, text: PLAIN[f.rule], severity: f.severity });
  }
  return { ...base, ready: true, grade, score: lint.score, headline: `Grade ${grade}`, line: GRADE_LINE[grade], fixes,
    findings: lint.findings.map(f => ({ ...f, platform: owner(f.tool) })), counts: lint.counts };
}

const summarize = l => ({ score: l.score, grade: gradeOf(l.score), counts: l.counts });

function notReadyLine(scan) {
  if (!scan.webmcp) return 'This page didn’t offer any tools to AI assistants.';
  if (scan.signals?.shopify) return 'This Shopify page didn’t register any AI tools. Shopify adds them to standard (Liquid) themes and to Hydrogen 2026-10 storefronts.';
  return 'This page doesn’t offer any tools to AI assistants yet, so they have to click around it like a person.';
}
