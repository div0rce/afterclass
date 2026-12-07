// Afterclass — docs index gate (docs/adr/0017-repository-structure.md). Every markdown doc under docs/
// and docs/adr/ must be linked from docs/README.md, and every relative link there must resolve.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs');
const index = readFileSync(path.join(docs, 'README.md'), 'utf8');
const linked = new Set([...index.matchAll(/\]\(([^)#\s]+)\)/g)].map((m) => m[1]).filter((l) => !/^[a-z]+:/i.test(l)));

const problems = [];
for (const dir of ['', 'adr']) {
  for (const f of readdirSync(path.join(docs, dir))) {
    const rel = dir ? `${dir}/${f}` : f;
    if (f.endsWith('.md') && rel !== 'README.md' && !linked.has(rel)) problems.push(`not indexed: docs/${rel}`);
  }
}
for (const l of linked) if (!existsSync(path.join(docs, l))) problems.push(`broken link in docs/README.md: ${l}`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`docs index: ${linked.size} links, every doc listed`);
