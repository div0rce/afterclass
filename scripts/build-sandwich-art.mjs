// Fat Sandwich's picture (docs/SANDWICH.md §6): all of its food in one sheet, and the list of where each
// one is in it. Run after changing scripts/sandwich/:
//
//   node scripts/build-sandwich-art.mjs
//
// apps/web/src/platform/sandwich-art.test.ts draws it again and fails when what is committed is something else.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashOf, png } from './blackout/bake.mjs';
import { sheet } from './sandwich/bake.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const food = sheet();
mkdirSync(path.join(ROOT, 'apps/web/public/sandwich'), { recursive: true });
writeFileSync(path.join(ROOT, 'apps/web/public/sandwich/food.png'), png(food));
// The pixels, not the file: two versions of zlib pack the same picture into different bytes.
const { w, h, middle, at } = food;
writeFileSync(path.join(ROOT, 'apps/web/src/platform/sandwich-food.json'), `${JSON.stringify({ w, h, middle, at, drawn: hashOf(food.data) }, null, 2)}\n`);
console.log(`food.png: ${Object.keys(at).length} drawings, ${w} by ${h}`);
