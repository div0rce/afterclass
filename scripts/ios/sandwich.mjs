// Packs Fat Sandwich for the iPhone app: the rules, the scene and the words of the site's own game, in one script
// the app runs (apps/web/src/platform/sandwich-native.ts, docs/IOS.md §1n). `node scripts/ios/sandwich.mjs` writes
// apps/ios/Afterclass/Sandwich.json. native-sandwich.test.ts fails when that file is not what this makes of the
// code as it stands. Needs `pnpm build` of the packages, as the tests do.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
export const PACKED = at('apps/ios/Afterclass/Sandwich.json');

/** Only what the game uses goes in, so a change to some other game's rules does not change this file. */
const only = {
  name: 'only-the-game',
  setup(b) {
    // The app does the asking itself, with the player's session: the site's own fetch stays out, and React with it.
    b.onResolve({ filter: /^\.\/api$/ }, () => ({ path: 'api', namespace: 'left-out' }));
    b.onLoad({ filter: /.*/, namespace: 'left-out' }, () => ({ contents: 'export const api = undefined;' }));
    b.onResolve({ filter: /^@quad\/core$|^\.\.?\// }, async (ask) => {
      if (ask.pluginData) return undefined;
      const found = await b.resolve(ask.path, { resolveDir: ask.resolveDir, importer: ask.importer, kind: ask.kind, pluginData: true });
      return found.path.includes('/packages/core/') ? { ...found, sideEffects: false } : found;
    });
  },
};

export async function pack() {
  const made = await build({
    absWorkingDir: at(''),
    entryPoints: [at('apps/web/src/platform/sandwich-native.ts')],
    bundle: true, minify: true, write: false, format: 'iife', globalName: 'Sandwich',
    // JavaScriptCore as iOS 17 has it, with no page and no Node round it.
    target: 'safari17', platform: 'neutral', mainFields: ['module', 'main'],
    legalComments: 'inline', charset: 'ascii', plugins: [only],
  });
  return `${JSON.stringify({ script: made.outputFiles[0].text })}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(PACKED, await pack());
