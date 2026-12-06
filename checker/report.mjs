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
    ucp: scan.ucp && { status: scan.ucp.status, error: scan.ucp.error ?? null, tools: scan.ucp.tools?.map(t => t.name) ?? null },
    timings: scan.timings,
  };
  if (blockedByBotWall(scan)) return { ...base, state: 'blocked', ready: false, grade: null, headline: 'This store blocked our checker',
    line: 'Its bot protection stopped us before the page loaded, so we couldn’t see its AI tools. AI assistants may be blocked the same way.' };
  if (!tools.length) {
    const viaUcp = scan.ucp?.tools?.length > 0;
    return { ...base, state: viaUcp ? 'agent-endpoint-only' : 'not-ready', ready: false, grade: null,
      headline: viaUcp ? 'Partly ready for AI shoppers' : 'Not ready for AI shoppers yet', line: notReadyLine(scan, viaUcp) };
  }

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
  const platformOnly = !!platform && tools.every(t => t.platform);
  const line = platformOnly ? `Your store uses ${platform}’s standard AI tools, the same on every ${platform} store. ${GRADE_LINE[grade]}` : GRADE_LINE[grade];
  return { ...base, state: 'graded', ready: true, platformOnly, grade, score: lint.score, headline: `Grade ${grade}`, line, fixes,
    findings: lint.findings.map(f => ({ ...f, platform: owner(f.tool) })), counts: lint.counts };
}

const BOT_WALL = /(just a moment|attention required|security checkpoint|access denied|verify you are human|are you a robot|pardon our interruption|request blocked)/i;
const blockedByBotWall = scan => [401, 403, 429, 503].includes(scan.signals?.httpStatus) || BOT_WALL.test(scan.signals?.title ?? '');

function notReadyLine(scan, viaUcp) {
  if (viaUcp) return 'Its pages don’t offer AI tools, but Shopify’s agent connection does: assistants that use it can still search, build a cart and check out. Shopify adds page tools to standard (Liquid) themes and Hydrogen 2026-10 storefronts.';
  if (!scan.webmcp) return 'This page didn’t offer any tools to AI assistants.';
  if (scan.signals?.shopify) return 'This Shopify page didn’t register any AI tools. Shopify adds them to standard (Liquid) themes and to Hydrogen 2026-10 storefronts.';
  return 'This page doesn’t offer any tools to AI assistants yet, so they have to click around it like a person.';
}
