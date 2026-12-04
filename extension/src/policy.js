// When a call needs a human yes. Unknown == risky: anything not explicitly read-only needs confirmation.
export function needsConfirm(tool) {
  const a = tool?.annotations || {};
  return !!a.consequentialHint || !a.readOnlyHint;
}
export function riskLabel(tool) {
  const a = tool?.annotations || {};
  if (a.consequentialHint) return 'consequential';
  if (a.readOnlyHint) return 'read-only';
  return 'mutating';
}
