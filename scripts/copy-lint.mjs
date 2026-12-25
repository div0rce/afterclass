// Afterclass — copy lint (docs/adr/0015-engagement-and-monetization-standard.md). Scans the words
// players read in apps/web for wording ADR-0015 rules out: scarcity or urgency that no real number
// or deadline stands behind, "free" beside a price, and wording that dresses a paid placement up as
// a recommendation, and for the one word that belongs to code only. Real counts and deadlines come from variables, so a phrase with the number typed
// into the text is what gets flagged; "only {left} left" is fine.
//
// A line that is right anyway (a real, fixed deadline written out; quoting a banned phrase in a rule)
// carries `copy-lint: allow <rule>` on the same line or the line above, with the reason after it.
// ponytail: line-by-line regexes over source, not a JSX parser. Catches typed phrases, not ones
// assembled from pieces; add a parser if copy starts being built that way.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = [
  { id: 'fake-scarcity', why: 'a scarcity claim with a typed number, not a real count', re: /\bonly\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|a few)\s+(left|remaining|spots?|seats?)\b/i },
  { id: 'fake-scarcity', why: 'scarcity with no count behind it', re: /\b(selling fast|going fast|almost gone|nearly gone|while (supplies|stocks) last)\b/i },
  { id: 'pressure', why: 'pressure wording', re: /\b(act now|(?<!\bno )hurry|don'?t miss out|last chance|before it'?s too late|now or never)\b/i },
  { id: 'fake-deadline', why: 'a countdown with a typed time, not a real deadline', re: /\b(ends|expires|closes|offer ends|left)\s+in\s+\d+\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|days?)\b/i },
  { id: 'fake-deadline', why: 'a typed clock, not a real deadline', re: /(['">]|\s)\d{1,2}:\d{2}:\d{2}(['"<]|\s)/ },
  // "$0" is no price: "liability is limited to $0, since the service is free" is plain fact.
  { id: 'free-with-price', why: '"free" next to a price', re: /\bfree\b.{0,40}(\$\s?(?!0(?![.\d]))\d|\d+\s*\/\s*mo\b)|(\$\s?(?!0(?![.\d]))\d|\/\s*mo\b).{0,40}\bfree\b/i },
  { id: 'disguised-ad', why: 'wording that passes a placement off as a recommendation; label ads "Sponsored"', re: /\b(recommended for you|picked for you|hand-?picked for you|you might (also )?like|you may (also )?like|editor'?s pick)\b/i },
  // Players only ever see "crew"; guild is the name in code and addresses (docs/FRONTEND.md §9f).
  { id: 'guild', why: 'players see "crew", never "guild"', re: /\b(an?|the|your|my|our|this|that|every|each|no|new|any|one|another|bigger|biggest|best|top|join|found|leave)\s+guilds?\b(?![.?]\w)/i },
  { id: 'engine-words', why: 'the event log\'s own numbering, which means nothing to a player', re: /\(\s*seq\s+[{\d]/i },
];

const ALLOW = /copy-lint:\s*allow\s+([a-z-]+)/;
/** A line that is only a comment is not copy a player reads. */
const COMMENT = /^\s*(\/\/|\/\*|\*|\{\s*\/\*)/;

/** Findings for one file's text: `{ line, rule, why, text }`. */
export function lint(text) {
  const lines = text.split('\n');
  const found = [];
  lines.forEach((line, i) => {
    if (COMMENT.test(line)) return;
    const allowed = new Set([line, lines[i - 1] ?? ''].map((l) => ALLOW.exec(l)?.[1]).filter(Boolean));
    for (const rule of RULES) {
      if (rule.re.test(line) && !allowed.has(rule.id)) found.push({ line: i + 1, rule: rule.id, why: rule.why, text: line.trim() });
    }
  });
  return found;
}

function* sources(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* sources(full);
    else if (/\.(tsx?|mdx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) yield full;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const problems = [];
  let files = 0;
  for (const file of sources(path.join(root, 'apps/web/src'))) {
    files++;
    for (const f of lint(readFileSync(file, 'utf8'))) problems.push(`${path.relative(root, file)}:${f.line} [${f.rule}] ${f.why}\n      ${f.text}`);
  }
  if (problems.length > 0) {
    console.error(`copy-lint: ${problems.length} problem(s) (ADR-0015; allow a real one with "copy-lint: allow <rule> <reason>"):\n  - ${problems.join('\n  - ')}`);
    process.exit(1);
  }
  console.log(`copy-lint: ${files} files, clean.`);
}
