// The page and the iPhone shell agree on the bridge: what a page sends, the Swift answers. The two are
// built apart, so a name changed on one side alone would fail silently on a phone; here it fails.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const shell = (file: string): string => read(`../../../ios/Afterclass/${file}`);
const page = read('./native.ts');
const native = shell('Native.swift');
const cases = new Set([...native.matchAll(/case ((?:"[^"]+"(?:, )?)+):/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/"([^"]+)"/g)].map((n) => n[1])));

describe('the iPhone bridge', () => {
  it('answers everything a page asks for', () => {
    const asked = [...page.matchAll(/do: '([^']+)'/g)].map((m) => m[1]);
    expect(asked).toEqual(expect.arrayContaining(['feel', 'bleed', 'remind', 'notify.ask', 'notify.state']));
    expect(asked.filter((name) => !cases.has(name))).toEqual([]);
  });

  it('knows every feel', () => {
    const feels = [...(/type Feel = ([^;]+);/.exec(page)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(feels.length).toBeGreaterThan(0);
    expect(feels.filter((name) => !cases.has(name))).toEqual([]);
  });

  it('speaks on the channel the page uses, and prints for window.print', () => {
    expect(native).toContain('static let channel = "afterclass"');
    expect(page).toContain('messageHandlers?.afterclass');
    expect(native).toContain('case "print":');
    expect(shell('Browser.swift')).toContain('Native.printHook');
  });
});

describe('the whole screen (docs/IOS.md §1)', () => {
  it('the room asks for it and gives it back', () => {
    const room = read('./room.tsx');
    expect(room).toContain('bleed(true)');
    expect(room).toContain('bleed(false)');
  });

  it('the shell widens the page and paints the strips in the page\'s own color', () => {
    expect(shell('Shell.swift')).toContain('edges: browser.bleed ? .all : []');
    expect(shell('Shell.swift')).toContain('browser.tint');
    expect(shell('Browser.swift')).toContain('underPageBackgroundColor');
    expect(shell('Browser.swift')).toContain('Native.coverHook');
  });
});

describe('signing in never leaves the app (docs/IOS.md §1)', () => {
  const ios = (file: string): string => read(`../../../ios/${file}`);

  it('every page the top frame opens goes through the one rule', () => {
    const browser = shell('Browser.swift');
    expect(browser.match(/site\.move\(to:/g)).toHaveLength(2);
    expect(browser.match(/(?<!func )leave\(url\)/g)).toHaveLength(2);
    expect(browser.match(/case \.leave/g)).toHaveLength(2);
  });

  it('a release has no wall and no key', () => {
    const checkedIn = ios('Config/App.xcconfig');
    for (const name of ['AFTERCLASS_GATE_HOSTS', 'AFTERCLASS_GATE_ID', 'AFTERCLASS_GATE_SECRET']) {
      expect(checkedIn).toMatch(new RegExp(`^${name} =\\s*$`, 'm'));
      expect(ios('Info.plist')).toContain(`$(${name})`);
    }
  });

  it('CI runs the shell\'s own rules, not only its compiler', () => {
    expect(read('../../../../.github/workflows/ci.yml')).toContain('apps/ios/Checks/main.swift');
  });
});
