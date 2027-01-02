// The iPhone's widgets (docs/IOS.md §6) are built apart from the app and from the server they ask, so a name changed on
// one side alone would show on nobody's screen until a phone did. Here it fails.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { roomOfPath } from './rooms';

const at = (path: string): string => fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
const read = (path: string): string => readFileSync(at(path), 'utf8');
const ios = (path: string): string => read(`apps/ios/${path}`);
const sources = readdirSync(at('apps/ios/Widgets/Sources')).filter((name) => name.endsWith('.swift'));
const widgets = sources.map((name) => ios(`Widgets/Sources/${name}`)).join('\n');
const glance = ios('Afterclass/Rules/Glance.swift');
const project = ios('Afterclass.xcodeproj/project.pbxproj');

describe('the iPhone widgets', () => {
  it('every widget is in the bundle, and leads somewhere the app opens', () => {
    const made = [...widgets.matchAll(/struct (\w+): Widget \{/g)].map((m) => m[1]);
    expect(made.length).toBeGreaterThan(2);
    for (const name of made) expect(ios('Widgets/Sources/AfterclassWidgets.swift')).toContain(`${name}()`);
    const doors = [...(/let doors: Set<String> = \[([^\]]*)\]/.exec(glance)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    const links = [...widgets.matchAll(/Glance\.link\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(links.length).toBe(made.length);
    for (const link of links) {
      expect(doors).toContain(link);
      expect(link === '/canvas' || roomOfPath(link), link).toBeTruthy();
    }
  });

  it('asks the server only for what it answers, and changes nothing', () => {
    const routes = ['platform/streaks.ts', 'routes/game.ts', 'routes/pixels.ts', 'platform/room.ts'].map((file) => read(`apps/api/src/${file}`)).join('\n');
    expect(routes).toContain("app.get('/api/v1/streak'");
    expect(widgets).toContain('"/api/v1/streak"');
    expect(widgets).toContain('"/api/v1/canvas/current"');
    for (const end of ['', '/snapshot', '/game']) expect(routes).toContain(`app.get('/api/v1/canvas/current${end}'`);
    expect(routes).toContain("app.get('/api/v1/rooms/:handle/picture'");
    expect(ios('Afterclass/Glances.swift')).toContain('"/api/v1/rooms/\\(card.handle.escaped)/picture"');
    expect(widgets).not.toMatch(/httpMethod|httpBody/);
  });

  it('hands over the session under the name the server gives it, and clears it with the player', () => {
    expect(read('apps/api/src/auth/cookies.ts')).toContain("SESSION_COOKIE = 'ac_session'");
    expect(glance).toContain('static let session = "ac_session"');
    const session = ios('Afterclass/Session.swift');
    // Before the early return: the wall's cookies can change while the session does not.
    expect(session.indexOf('Glances.take(all)')).toBeGreaterThan(-1);
    expect(session.indexOf('Glances.take(all)')).toBeLessThan(session.indexOf('if looked && now == held'));
    const take = /static func take\([\s\S]*?\n    \}/.exec(ios('Afterclass/Glances.swift'))?.[0] ?? '';
    expect(take.indexOf('Shelf.clear()')).toBeGreaterThan(-1);
    expect(take.indexOf('Shelf.clear()')).toBeLessThan(take.indexOf('Shelf.hand(now)'));
    expect(ios('Afterclass/Shelf.swift')).toContain('kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly');
  });

  it('a tap goes through the one door, never over a round', () => {
    expect(ios('Afterclass/Shell.swift')).toContain('.onOpenURL { router.knock($0) }');
    expect(ios('Afterclass/Router.swift')).toMatch(/func knock[\s\S]{0,120}InPlay\.opens\(inPlay: inPlay\)/);
    // Registered, any page could send the player somewhere.
    expect(ios('Info.plist')).not.toContain('CFBundleURLTypes');
  });

  it('the app and its widgets name the same shelf and the same server', () => {
    for (const plist of ['Info.plist', 'Widgets/Info.plist']) {
      expect(ios(plist)).toMatch(/<key>AfterclassGroup<\/key>\s*<string>group\.\$\(AFTERCLASS_BUNDLE_ID\)<\/string>/);
      expect(ios(plist)).toMatch(/<key>AfterclassRootHost<\/key>\s*<string>\$\(AFTERCLASS_ROOT_HOST\)<\/string>/);
    }
    expect(ios('Config/Afterclass.entitlements')).toContain('<string>group.$(AFTERCLASS_BUNDLE_ID)</string>');
    // The app and the extension, each in Debug and Release.
    expect(project.match(/CODE_SIGN_ENTITLEMENTS = Config\/Afterclass\.entitlements;/g)).toHaveLength(4);
  });

  it('the extension and its tests are given the same files of the app', () => {
    const lists = [...project.matchAll(/membershipExceptions = \(([^)]*)\);\s*target = \w+ \/\* (\w+) \*\//g)].map((m) => [m[2], m[1]!.split(',').map((one) => one.trim()).filter(Boolean)] as const);
    expect(lists.map(([name]) => name)).toEqual(['AfterclassWidgets', 'AfterclassWidgetsTests']);
    expect(lists[0]![1]).toEqual(lists[1]![1]);
    for (const file of lists[0]![1]) expect(() => ios(`Afterclass/${file}`), file).not.toThrow();
  });

  it('every picture a widget test compares is kept, and none is left over', () => {
    const kept = readdirSync(at('apps/ios/Widgets/Tests/Pictures')).filter((name) => name.endsWith('.png'));
    expect(kept.length).toBeGreaterThan(40);
    expect(kept.filter((name) => !/^widget-(streak|quad|room)[a-z-]*-(se|max)\.png$/.test(name))).toEqual([]);
  });
});
