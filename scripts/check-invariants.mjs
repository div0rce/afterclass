// Quad — invariant catalogue gate. docs/GAMEPLAY.md §14 maps each rule that must never break to the
// tests that hold it, as `path`: `test name` pairs. This fails if the table is missing, a row names no
// test, a named file is gone, or the file no longer has a running `it`/`test` by that exact name
// (a `.skip`/`.todo` does not count), so renaming, deleting or skipping a catalogued test cannot
// silently drop a rule's cover.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOC = 'docs/GAMEPLAY.md';
const doc = readFileSync(path.join(root, DOC), 'utf8');
const table = doc.split('<!-- invariants:start -->')[1]?.split('<!-- invariants:end -->')[0];
if (!table) {
  console.error(`check-invariants: no <!-- invariants:start/end --> table in ${DOC}`);
  process.exit(1);
}

const rows = table.split('\n').filter((l) => l.startsWith('|') && !/^\|\s*(Invariant|-)/.test(l));
const problems = [];
let checked = 0;
for (const row of rows) {
  const rule = row.split('|')[1].trim();
  const refs = [...row.matchAll(/`([^`]+)`: `([^`]+)`/g)];
  if (refs.length === 0) problems.push(`"${rule}" names no test`);
  for (const [, file, name] of refs) {
    checked++;
    const full = path.join(root, file);
    if (!existsSync(full)) {
      problems.push(`"${rule}": ${file} does not exist`);
      continue;
    }
    // Compare against the source with escaped quotes undone, then look for the name as the title of a
    // running `it(`/`test(` call (`.each(...)(`, `.concurrent` and the like allowed). A `.skip`/`.todo`
    // title, or the name in a comment or a message, holds nothing and does not count.
    const src = readFileSync(full, 'utf8').replace(/\\(['"`])/g, '$1');
    const lit = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const call = new RegExp(`\\b(?:it|test)(?:\\.(?:only|concurrent|sequential))*(?:\\.each\\([\\s\\S]*?\\))?\\(\\s*(['"\`])${lit}\\1`);
    if (!call.test(src)) problems.push(`"${rule}": no running test named "${name}" in ${file}`);
  }
}

if (rows.length === 0) problems.push(`the table in ${DOC} has no rows`);
if (problems.length > 0) {
  console.error(`check-invariants: ${problems.length} problem(s) in ${DOC} §14:\n  - ${problems.join('\n  - ')}`);
  process.exit(1);
}
console.log(`check-invariants: ${rows.length} invariants, ${checked} named tests, all present.`);
