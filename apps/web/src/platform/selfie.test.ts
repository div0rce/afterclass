// What is promised about the photo (docs/CHARACTER.md §4a): it is read in the page and goes nowhere. The
// files that touch it are read here as text, so a line that could send or keep one fails before it runs. The
// browser walk (scripts/e2e-platform.mjs) watches the network for the same thing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FILES = ['selfie.tsx', 'selfie-fit.ts', 'selfie-read.ts'];
/** The file without its comments. A block comment starts its line; `image/*` in the middle of one does not. */
const code = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\/\*[\s\S]*?\*\//gm, '');

/** Everything a page can send or keep something with. */
const WAYS_OUT = /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|RTCPeerConnection|BroadcastChannel|postMessage|Worker|localStorage|sessionStorage|indexedDB|caches|cookie|FormData|FileReader|toDataURL|toBlob|createObjectURL|showSaveFilePicker|clipboard|console|innerHTML|import\()/;

describe('the photo a character starts from', () => {
  it('is read by files that have no way to send it or keep it', () => {
    for (const file of FILES) expect(code(file).match(WAYS_OUT)?.[0], file).toBeUndefined();
  });

  it('is handled by files that use nothing but each other, React, the pictures and the rules', () => {
    const allowed = new Set(['react', '@quad/core', './character', './pixels', './ui', './selfie-fit', './selfie-read']);
    for (const file of FILES) for (const [, from] of code(file).matchAll(/\bfrom\s+'([^']+)'/g)) expect(allowed.has(from!), `${file} uses ${from}`).toBe(true);
  });

  it('gives the maker a look and nothing else', () => {
    // The one thing handed out of the photo screens is the string of picks of the person that was tapped.
    expect(code('selfie.tsx')).toContain('readonly onPick: (look: string) => void; readonly onClose: () => void');
    expect([...code('maker.tsx').matchAll(/from\s+'\.\/selfie([^']*)'/g)].map(([, part]) => part)).toEqual(['']);
  });

  it('is asked for in words that say so, before a camera or a file is opened', () => {
    const ask = code('selfie.tsx').match(/function Ask[\s\S]*?\n}\n/)![0];
    expect(ask.indexOf('Your photo stays on this device.')).toBeGreaterThan(0);
    expect(ask.indexOf('Your photo stays on this device.')).toBeLessThan(ask.indexOf('type="file"'));
    expect(code('selfie.tsx').match(/type="file"/g)).toHaveLength(2);
  });

  it('is wiped when it leaves the screen', () => {
    expect(code('selfie.tsx')).toContain('useEffect(() => () => wipe(photo), [photo]);');
    expect(code('selfie.tsx')).toContain('picture.close();');
    expect(code('selfie.tsx')).toContain('pixels.data.fill(0);');
  });
});
