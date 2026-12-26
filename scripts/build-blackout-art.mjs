// Blackout's pictures (docs/BLACKOUT.md §5): each hall with the lights off, a sheet of its lit windows,
// and the list of where every window goes. Run after changing a hall in packages/config/src/halls, the
// drawing code in apps/web/src/platform/world, or scripts/blackout/bake.mjs:
//
//   pnpm --filter @quad/config... build && node --experimental-strip-types scripts/build-blackout-art.mjs
//
// `--check` writes nothing and fails when what is committed is not what the code draws now.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CARD, DRAWN, bakeCard, bakeHall, hashOf, png } from './blackout/bake.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PICTURES = path.join(ROOT, 'apps/web/public/blackout');
const LIST = path.join(ROOT, 'apps/web/src/platform/blackout-halls.json');

const halls = {};
const files = {};
for (const each of DRAWN) {
  const baked = bakeHall(each);
  const { art, name, w, h, hall, windows, rest } = baked;
  const pictures = { ...baked.pictures, ...(art === CARD ? { 'card.png': bakeCard(each) } : {}) };
  const drawn = {};
  for (const [file, picture] of Object.entries(pictures)) {
    files[file] = png(picture);
    // The pixels, not the file: two versions of zlib pack the same picture into different bytes.
    drawn[file] = hashOf(picture.data);
  }
  halls[art] = { name, w, h, hall: hall.map(Math.round), windows, rest, drawn };
}
const list = `{\n${Object.entries(halls).map(([art, it]) => `  ${JSON.stringify(art)}: ${JSON.stringify(it)}`).join(',\n')}\n}\n`;

if (process.argv.includes('--check')) {
  if (readFileSync(LIST, 'utf8') !== list) {
    console.error("Blackout's halls are drawn differently now. Run node --experimental-strip-types scripts/build-blackout-art.mjs and commit what it writes.");
    process.exit(1);
  }
  console.log("Blackout's art matches the code that draws it.");
} else {
  mkdirSync(PICTURES, { recursive: true });
  for (const [file, bytes] of Object.entries(files)) writeFileSync(path.join(PICTURES, file), bytes);
  writeFileSync(LIST, list);
  for (const [art, it] of Object.entries(halls)) console.log(`${art}: ${it.name}, ${it.windows.length} windows, ${it.w} by ${it.h}`);
}
