// The linter's findings in plain words, for store owners. Shared by the homepage (site/home.js) and the checker
// (site/check.js, checker/report.mjs). Keys are rule ids from extension/src/lint.js.
export const PLAIN = {
  'incremental-mutation': 'Uses “add 2” instead of “make it 5”, so a stale look at the cart leads to the wrong amount.',
  'no-concurrency-guard': 'Doesn’t check whether the cart changed since the assistant looked.',
  'pleading-description': 'Relies on ALL-CAPS warnings to the assistant instead of a safer design.',
  'count-not-integer': 'Would accept an order for 1.5 items.',
  'unbounded-count': 'Would accept 0 or negative quantities.',
  'long-description': 'Gives the assistant a long essay to read; small assistants skim it.',
  'free-text-id': 'Makes the assistant guess product codes instead of choosing from a list.',
  'missing-consequential-hint': 'Doesn’t tell the assistant which actions need your OK first (like paying).',
  'missing-readonly-hint': 'Doesn’t say which actions are safe, look-only ones.',
  'no-state-read': 'Gives the assistant no way to look at the cart first.',
  'missing-untrusted-hint': 'Doesn’t warn the assistant that some results are written by other people (like reviews).',
  'readonly-contradiction': 'Labels an action as look-only when it actually changes something.',
  'injection-pattern': 'Contains text that could trick an assistant into ignoring its instructions.',
  'non-object-schema': 'Describes its inputs in a format assistants can’t use.',
  'nothing-required': 'Doesn’t say which details are required, so the assistant can call it with nothing filled in.',
  'missing-description': 'Has no description, so the assistant has to guess what it does.',
  'untyped-property': 'Doesn’t say what kind of value some inputs take.',
  'declarative-unsupported': 'Uses a form-based tool that current Chrome can list but not run.',
};

export const gradeOf = score => (score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 70 ? 'C' : score >= 60 ? 'D' : 'F');

export const GRADE_LINE = {
  A: 'AI assistants can shop here safely.',
  B: 'Mostly safe for AI assistants, with a few gaps.',
  C: 'AI assistants can shop here, but some tasks can go wrong without anyone noticing.',
  D: 'AI assistants are likely to make mistakes here.',
  F: 'AI assistants will struggle here, and mistakes are likely.',
};
