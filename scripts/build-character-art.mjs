// The character art (docs/CHARACTER.md §3): every part a player can pick, drawn in scripts/character/parts.mjs,
// laid on its two grids and written into packages/core/src/character/generated/parts.ts.
// Run after changing a drawing: node scripts/build-character-art.mjs
// With --check it writes nothing and exits 1 when the file is out of date.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { source } from './character/sprites.mjs';

const OUT = join(new URL('..', import.meta.url).pathname, 'packages/core/src/character/generated/parts.ts');
const next = source();

if (process.argv.includes('--check')) {
  let now = '';
  try {
    now = readFileSync(OUT, 'utf8');
  } catch {
    // no file yet: out of date
  }
  if (now !== next) {
    console.error('packages/core/src/character/generated/parts.ts is out of date. Run: node scripts/build-character-art.mjs');
    process.exit(1);
  }
  console.log('character art: up to date');
} else {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, next);
  console.log(`character art: wrote ${next.length} bytes`);
}
