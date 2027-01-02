// The page and the iPhone shell agree on the bridge: what a page sends, the Swift answers. The two are
// built apart, so a name changed on one side alone would fail silently on a phone; here it fails.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { PLAY_BEAT_MS, TOP, WAKE } from './native';
import { platform } from '@quad/core';
import { SPRITES } from './pixels';
import { ROOMS, TABS } from './rooms';
import { REASONS } from './social';
import { HOW, KINDS, KIND_LABEL, LEDGER, NOT_WORN, RARITY, lineTitle } from './wardrobe';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const shell = (file: string): string => read(`../../../ios/Afterclass/${file}`);
const page = read('./native.ts');
const native = shell('Native.swift');
const cases = new Set([...native.matchAll(/case ((?:"[^"]+"(?:, )?)+):/g)].flatMap((m) => [...(m[1] ?? '').matchAll(/"([^"]+)"/g)].map((n) => n[1])));

describe('the iPhone bridge', () => {
  it('answers everything a page asks for', () => {
    const asked = [...page.matchAll(/do: '([^']+)'/g)].map((m) => m[1]);
    expect(asked).toEqual(expect.arrayContaining(['feel', 'bleed', 'tabs', 'remind', 'notify.ask', 'notify.state']));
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

describe('what the app tells the shell', () => {
  it('a press asks the feed\'s own Sound switch, on the class the feed wears', () => {
    expect(read('./app.tsx')).toContain("answerPresses(document, () => pref('sound'))");
    expect(read('./feed.tsx')).toContain('className="fd-room"');
  });

  it('the reminder waits for the next game to open', () => {
    expect(read('./daily.tsx')).toContain('<RemindAsk opensAt={state.closesAt} />');
  });
});

describe('the whole screen (docs/IOS.md §1)', () => {
  it.each(['./room.tsx', './maker.tsx'])('%s asks for it and gives it back', (file) => {
    const page = read(file);
    expect(page).toContain('bleed(true)');
    expect(page).toContain('bleed(false)');
  });

  it('the shell runs our pages to the edges and paints what shows behind them in the page\'s own color', () => {
    expect(shell('Shell.swift')).toContain('edges: browser.edge ? .all : []');
    // The page starts below the clock by itself; without this line it would sit under it.
    expect(read('./rooms.css')).toContain('--ac-bar-top: calc(4px + env(safe-area-inset-top));');
    expect(shell('Shell.swift')).toContain('browser.tint');
    expect(shell('Browser.swift')).toContain('underPageBackgroundColor');
    expect(shell('Browser.swift')).toContain('Native.coverHook');
  });

  it('every viewport line covers the edges, the one the site adds when it starts included', () => {
    const hook = /coverHook = "(.*)"\n/.exec(native)?.[1] ?? '';
    const metas = [{ content: 'width=device-width, initial-scale=1' }];
    let grown = (): void => undefined;
    const document = { head: {}, querySelectorAll: (which: string) => (which === 'meta[name=viewport]' ? metas : []) };
    class MutationObserver {
      constructor(tell: () => void) {
        grown = tell;
      }
      observe(): void {}
    }
    runInNewContext(hook, { document, MutationObserver });
    metas.push({ content: 'width=device-width, initial-scale=1' });
    grown();
    grown();
    expect(metas.map((meta) => meta.content)).toEqual(Array(2).fill('width=device-width, initial-scale=1, viewport-fit=cover'));
  });

  it('first run and signing in show one way back: their own', () => {
    const screens = shell('Screens.swift');
    // Every web page over a Swift front gets its key from the one place that asks.
    expect(screens).toContain('.overlay(alignment: .bottomLeading) { WebBack(browser: browser) { dismiss() } }');
    // One rule for the key and the swipe (Rules/InPlay.swift, tried by the Swift checks): ours stands aside over
    // signing in and first run, and over a round in play; a page that is lost always has it.
    const back = screens.split('struct WebBack')[1]?.split('struct Heading')[0] ?? '';
    expect(back).toContain('private var on: Bool { InPlay.wayBack(lost: browser.lost, passing: browser.passing, inPlay: browser.inPlay) }');
    expect(back).toMatch(/if on \{\s+BackKey/);
    expect(back).toContain('SwipeBack(on: on)');
    expect(shell('Rules/InPlay.swift')).toMatch(/static func wayBack\(lost: Bool, passing: Bool, inPlay: Bool\) -> Bool \{\s+lost \|\| \(!passing && !inPlay\)\s+\}/);
    expect(shell('Browser.swift')).toContain('view.allowsBackForwardNavigationGestures = !passing && !inPlay');
  });

  it('only the web view makes room for the keyboard, and a swipe down puts it away', () => {
    expect(shell('Shell.swift').split('BrowserView(browser: browser)')[1]?.split('.opacity')[0]).toContain('.ignoresSafeArea(.keyboard)');
    expect(shell('Browser.swift')).toMatch(/down\.direction = \.down[\s\S]*view\.addGestureRecognizer\(down\)/);
  });

  it('the tab bar goes and comes from one place, and stays while a page is lost', () => {
    const file = shell('Shell.swift');
    expect(file.match(/for: \.tabBar/g)).toHaveLength(2);
    // Every tab says what the one on screen wants: left to answer for itself, a room that finished loading off
    // screen took the bar from the feed, and the second visit to it locked the app (Dec 25).
    expect(file).toContain('.toolbar(router.isBare(router.tab) ? .hidden : .visible, for: .tabBar)');
    expect(file).not.toContain('router.isBare(tab)');
    expect(file).toContain('if browser.lost { return false }');
  });

  it('opens on the mark, standing still, with a bar that never comes and goes, until the first page is on the glass', () => {
    const file = shell('Shell.swift');
    expect(file).toContain('case .wait: Opening()');
    expect(file).toMatch(/else if !browser\.drawn \{\s+Opening\(\)/);
    expect(file.split('struct Opening')[1]?.split('struct Mark')[0]).toContain('.ignoresSafeArea()');
    expect(file.split('private var bare: Bool')[1]).toMatch(/^ \{\s+if browser\.lost \{ return false \}\s+return browser\.ready && /);
  });

  it('never stays on the mark when the session cannot be read: the page comes up, and the session is asked for again', () => {
    expect(shell('Session.swift')).toContain('if asked == turn { unreached = who == .unknown }');
    expect(shell('Screens.swift')).toContain('case .unknown: unreached ? .web : .wait');
    expect(shell('Browser.swift').split('didFinish navigation')[1]?.split('didFail')[0]).toContain('landed()');
    expect(shell('Router.swift')).toMatch(/made\.landed = [\s\S]{0,200}session\.who == \.unknown \{ Task \{ await session\.refresh\(\) \} \}/);
  });

  it('a tab keeps its answer about the bar while another one is up, so nothing jumps on the way back', () => {
    // On the phone of Dec 25 Room asked for the bar as it left the screen, came back with it and then dropped it.
    expect(shell('Shell.swift')).not.toMatch(/onDisappear[^\n]*bare/);
    expect(shell('Router.swift')).toContain('MainTab.bare(tab, top: trails[tab]?.last');
    // And the room is laid out without the bar from its first frame, not from when its script has started.
    expect(shell('Browser.swift')).toMatch(/didCommit[\s\S]*?bleed = [^\n]*== \.room/);
  });

  it('the screen before stays until the next tab has drawn itself, and no longer than a moment', () => {
    expect(shell('Router.swift')).toMatch(/if !drawn\(next\) \{ await browser\(next\)\.painted\(\) \}\s+motion\.drawn\(next\)/);
    expect(shell('Motion.swift')).toContain('.sleep(for: .seconds(Ride.patience * Self.pace))');
    // The bar is see-through: a picture of it held behind itself lights it up.
    expect(shell('Motion.swift').split('func keep(over')[1]).toContain('guard let last = Self.front()');
    // It goes as the new page slides in, or a strip of the old one shows beside it.
    expect(shell('Motion.swift').split('func drawn(')[1]?.split('func arrived')[0]).toMatch(/hold = nil\s+if [^\n]*steps\[tab\]\?\.count \+= 1/);
    expect(shell('Motion.swift').split('func front()')[1]?.split('func picture')[0]).toContain('selectedViewController?.view.snapshotView');
    expect(Number(/static let patience = ([\d.]+)/.exec(shell('Rules/Ride.swift'))?.[1])).toBeLessThanOrEqual(0.3);
  });
});

describe('a round in play cannot be left by accident in the app (docs/IOS.md §1a)', () => {
  const browser = shell('Browser.swift');
  const rule = shell('Rules/InPlay.swift');
  const screens = shell('Screens.swift');
  const router = shell('Router.swift');
  const lock = read('./in-play.tsx');

  it('the page says so on the bridge, and again on the beat the app expects', () => {
    expect(page).toContain("void ask({ do: 'play', on });");
    expect(cases.has('play')).toBe(true);
    expect(native).toMatch(/case "play":[\s\S]{0,220}play\(ask\["on"\] as\? Bool \?\? false\)/);
    const beat = Number(/static let beat: TimeInterval = (\d+)/.exec(rule)?.[1]);
    const trust = Number(/static let trust: TimeInterval = (\d+)/.exec(rule)?.[1]);
    expect(beat * 1000).toBe(PLAY_BEAT_MS);
    // Two beats may go missing before the app stops believing a page.
    expect(trust).toBe(beat * 3);
  });

  it('every way out the app draws is off the glass: the bar, its own back key and both swipes', () => {
    expect(shell('Shell.swift')).toContain('return browser.ready && (!browser.tabs || browser.bleed || browser.inPlay)');
    expect(screens).toContain('InPlay.wayBack(lost: browser.lost, passing: browser.passing, inPlay: browser.inPlay)');
    expect(browser).toContain('view.allowsBackForwardNavigationGestures = !passing && !inPlay');
    expect(screens).toContain('holder.on = on && !inPlay');
    expect(screens).toContain('if !inPlay { BackKey { dismiss() }.padding(Lane.edge) }');
  });

  it('iOS\'s own way home is left with the player and only asked to wait for a second swipe', () => {
    const tabs = shell('Shell.swift');
    // Above the tabs, from the router's one answer, and only while a round is on.
    expect(tabs).toMatch(/\.modifier\(PassingCarried\(\)\)\s+(\/\/[^\n]*\s+)*\.defersSystemGestures\(on: router\.inPlay \? \.bottom : \[\]\)\s+\.persistentSystemOverlays\(router\.inPlay \? \.hidden : \.automatic\)/);
    // The answer is published, or the tabs would never hear that a round began; and saying the same again changes nothing.
    expect(router).toContain('@Published private var playing: [MainTab: Set<String>] = [:]');
    expect(router).toMatch(/func play\(_ mark: String, on tab: MainTab, _ on: Bool\) \{\s+guard playing\[tab, default: \[\]\]\.contains\(mark\) != on else \{ return \}/);
    // Nothing takes the gesture away for good: no edge but the bottom, and nowhere else in the app.
    const all = ['Shell', 'Browser', 'Screens', 'Router', 'Native', 'Daily'].map((file) => shell(`${file}.swift`)).join('\n');
    expect(all.match(/defersSystemGestures/g)).toHaveLength(1);
    expect(all).not.toMatch(/defersSystemGestures\(on: \.all\)|prefersHomeIndicatorAutoHidden/);
  });

  it('a page that is gone holds nobody: a new page, a crash and a lost signal each let go', () => {
    expect(browser).toMatch(/tabs = webView\.url\?\.host\?\.lowercased\(\) == site\.root\s+\/\/[^\n]*\s+unheld\(\)/);
    expect(browser).toMatch(/func webViewWebContentProcessDidTerminate[\s\S]{0,220}unheld\(\)/);
    expect(browser).toMatch(/private func fail\(_ error: Error\)[\s\S]{0,320}lost = true\s+unheld\(\)/);
    expect(browser).toMatch(/private func unheld\(\) \{\s+round\.forget\(\)\s+settle\(\)/);
  });

  it('the wait for a page gone quiet stands still while the app is out of sight', () => {
    expect(browser).toContain('selector: #selector(slept), name: UIApplication.willResignActiveNotification');
    expect(browser).toContain('selector: #selector(woke), name: UIApplication.didBecomeActiveNotification');
    expect(browser).toContain('guard round.away == nil, let left = round.left(at: now) else { return }');
  });

  it('a Swift screen that is a game says it the same way, each time it is back on the glass', () => {
    expect(screens).toContain('func inPlay(_ on: Bool, as mark: String) -> some View { modifier(InPlayScreen(on: on, mark: mark)) }');
    expect(screens).toMatch(/\.onAppear \{ say\(on\) \}\s+\.onChange\(of: on\) \{ _, now in say\(now\) \}\s+\.onDisappear \{ router\.clear\(mark\) \}/);
    expect(router).toMatch(/func clear\(_ mark: String\) \{[\s\S]{0,160}play\(mark, on: tab, false\)/);
    expect(shell('Daily.swift')).toContain('.inPlay(game.playing, as: "/daily")');
  });

  it('a reminder tapped in the middle of a round opens nothing', () => {
    expect(router).toContain('guard let self, InPlay.opens(inPlay: self.inPlay) else { return }');
  });

  it('the question is asked in the site\'s words', () => {
    expect(screens).toContain('static let stay = "Keep playing"');
    expect(lock).toContain('Keep playing');
    expect(screens).toContain('var label = "Quit"');
    expect(lock).toContain("label = 'Quit'");
    expect(screens).toContain('Button(label, role: .destructive, action: quit)');
  });

  it('CI runs the rule\'s own checks', () => {
    expect(shell('../Checks/main.swift')).toContain('inPlayChecks()');
  });

  it('the picture walk holds the app to it: the bar up at a game\'s door, off in a round, and back when the round is over', () => {
    const rehearsal = shell('Rehearsal.swift');
    const walk = read('../../../../scripts/ios/pictures.mjs');
    // The app says it of itself: what the bar itself answers, and what the shell takes to be true.
    expect(rehearsal).toContain('if open != nil { Task { @MainActor in await sayBar(router) } }');
    expect(rehearsal).toContain('let file = URL.documentsDirectory.appending(path: "bar.txt")');
    expect(rehearsal).toContain('try? ((barShows ? "bar" : "bare") + (router.inPlay ? " in play" : "")).write(to: file, atomically: true, encoding: .utf8)');
    expect(router).toContain('var inPlay: Bool { playing[tab]?.isEmpty == false }');
    // The walk reads that note, and another word than the one meant fails the run.
    expect(walk).toContain("'Documents', 'bar.txt')");
    expect(walk).toMatch(/if \(said\(\) !== words\) bad\.push\(/);
    // The note of the screen before is put away only once its app has been stopped, or that app writes it again.
    expect(walk).toContain('first: words ? async () => { forgetBar(); await first?.(); } : first');
    // A Swift screen: the Daily's door, and a prompt on the clock.
    expect(walk).toContain("{ name: 'daily-start', screen: '/daily', as: fresh, says: 'bar' }");
    expect(walk).toMatch(/\{ name: 'daily-play', screen: '\/daily', [^\n]*, says: 'bare in play' \}/);
    // A page of the site: a party room before its game, with the game on and once it is stopped, on the one page.
    const room = walk.slice(walk.indexOf("await part('web-party-play'"));
    expect(room).toMatch(/stop\(PHONE\);\s+forgetBar\(\);/);
    const moments = [...room.matchAll(/await says\('web-party-play', '([^']+)', \{ when: '([^']+)'/g)].map((m) => `${m[2]}: ${m[1]}`);
    expect(moments).toEqual(['in the room before a game: bar', 'with Order Up on: bare in play', 'once the game is stopped: bar']);
    expect(room.indexOf("/start`")).toBeGreaterThan(room.indexOf("'in the room before a game'"));
    expect(room.indexOf("/stop`")).toBeGreaterThan(room.indexOf("'with Order Up on'"));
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

  it('a release has no wall', () => {
    expect(ios('Config/App.xcconfig')).toMatch(/^AFTERCLASS_GATE_HOSTS =\s*$/m);
    expect(ios('Info.plist')).toContain('$(AFTERCLASS_GATE_HOSTS)');
  });

  it('CI runs the shell\'s own rules, not only its compiler', () => {
    expect(read('../../../../.github/workflows/ci.yml')).toContain('apps/ios/Checks/*.swift');
  });
});

describe('the app\'s files', () => {
  // Swift refuses to build an app with two files of one name, whatever folders they are in.
  it('have a name each', () => {
    const names = readdirSync(fileURLToPath(new URL('../../../ios/Afterclass', import.meta.url)), { recursive: true, encoding: 'utf8' })
      .filter((path) => path.endsWith('.swift'))
      .map((path) => path.split('/').at(-1));
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
  });
});

describe('the app\'s own tab bar (docs/IOS.md §1a)', () => {
  const tabs = [...(/case ([a-z, ]+)\n/.exec(shell('Rules/MainTab.swift'))?.[1] ?? '').split(', ')];

  it('has the site\'s tabs, and each opens at its room\'s address', () => {
    const paths = TABS.map((key) => ROOMS[key].href).sort();
    expect(tabs.map((tab) => `/${tab}`).sort()).toEqual(paths);
  });

  it('stands in one order: Feed, Arcade, Room', () => {
    expect(tabs).toEqual(['feed', 'arcade', 'room']);
  });

  it('tells a page its tab is up again, or was tapped twice, in the words the page listens for', () => {
    expect(native).toContain(`wakeHook = "window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('${WAKE}'))"`);
    expect(native).toContain(`topHook = "window.dispatchEvent(new Event('${TOP}'))"`);
    expect(shell('Browser.swift')).toContain('Native.wakeHook');
    expect(shell('Browser.swift')).toContain('Native.topHook');
  });

  it('puts the site\'s bar away with the mark the shell makes, and keeps its measure', () => {
    expect(native).toContain("setAttribute('data-shell', 'tabs')");
    expect(shell('Browser.swift')).toContain('Native.tabsHook');
    expect(read('./rooms.css')).toMatch(/:root\[data-shell~='tabs'\] \.ac-tabs \{\n {2}visibility: hidden;\n {2}height: env\(safe-area-inset-bottom\);/);
  });

  it('every screen drawn in Swift is a page the site has, with a view of its own', () => {
    const screens = shell('Screens.swift');
    const drawn = [...(/static let paths: \[String\] = \[([^\]]*)\]/.exec(screens)?.[1] ?? '').matchAll(/"([^"]+)"/g)].map((m) => m[1] ?? '');
    expect(drawn.length).toBeGreaterThan(0);
    for (const path of drawn) {
      expect(existsSync(fileURLToPath(new URL(`../app/(platform)${path}/page.tsx`, import.meta.url))), path).toBe(true);
      expect(screens).toContain(`case "${path}":`);
    }
  });

  it('a Swift screen has the same id in the counts as the page it stands for', async () => {
    const swift = [
      '// Written from the site\'s own list (packages/core/src/platform/surfaces.ts) by',
      '// apps/web/src/platform/native-shell.test.ts. Do not edit: change it there, then run that test with `-u`.',
      'import Foundation',
      '',
      'enum Surfaces {',
      '    /// After this long away, coming back is a new visit.',
      `    static let idle: TimeInterval = ${platform.SITTING_IDLE_MS / 1000}`,
      '',
      '    /// The id a page is counted under, or nothing for a path no page serves. "*" stands for any one part.',
      '    static func of(_ path: String) -> String? {',
      '        let parts = path.split(separator: "/").map(String.init)',
      '        return pages.first { page in',
      '            page.parts.count == parts.count && zip(page.parts, parts).allSatisfy { $0 == "*" || $0 == $1 }',
      '        }?.id',
      '    }',
      '',
      '    /// The fewest "*" first, so a page with a name of its own wins.',
      '    private static let pages: [(id: String, parts: [String])] = [',
      ...platform.PAGE_SURFACES
        .map(({ id, route }) => ({ id, parts: route.split('/').filter(Boolean).map((part) => (part.startsWith('[') ? '*' : part)) }))
        .sort((a, b) => a.parts.filter((part) => part === '*').length - b.parts.filter((part) => part === '*').length)
        .map(({ id, parts }) => `        ("${id}", [${parts.map((part) => `"${part}"`).join(', ')}]),`),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(swift).toMatchFileSnapshot('../../../ios/Afterclass/Rules/Surfaces.swift');
    expect(shell('Shell.swift')).toContain('views.turn(to: router.front, awake: awake)');
    expect(shell('Views.swift')).toContain('"/api/v1/views/left"');
  });

  it('a page under a Swift screen looks again when it is back, and starts over for another player', () => {
    const router = shell('Router.swift');
    expect(router).toContain('if oldValue[tab]?.isEmpty == false, trails[tab]?.isEmpty != false { wake(tab) }');
    expect(router).toContain('where key != tab || trails[key]?.isEmpty == false { browser.stale = true }');
  });

  it('no Swift screen reaches for the page under it: made for that, the page opened on its front and took the screen down', () => {
    // Dec 26: the inbox marked itself read, woke the tab's page and was gone, back to the feed.
    const folder = new URL('../../../ios/Afterclass/', import.meta.url);
    const reach = readdirSync(folder).filter((name) => name.endsWith('.swift') && /\brouter\.browser\(/.test(readFileSync(new URL(name, folder), 'utf8')));
    expect(reach).toEqual(['Shell.swift']);
    expect(shell('Shell.swift').match(/router\.browser\(/g)).toHaveLength(1);
    expect(shell('Shell.swift')).toContain('case .web: WebStand(browser: router.browser(tab))');
    // The bell counts from the session, so that is what is asked again.
    expect(shell('Inbox.swift')).toMatch(/notifications\/read"\)\n(?:\s*\/\/[^\n]*\n)*\s*await session\.refresh\(\)/);
  });

  it('the first screen of signing in goes back to the Swift screen it was opened over', () => {
    const bridge = /case "back":[\s\S]*?(?=\n {8}case )/.exec(shell('Native.swift'))?.[0] ?? '';
    expect(bridge).toContain('replyHandler(leave(), nil)');
    expect(shell('Browser.swift')).toContain('var leave: () -> Bool = { false }');
    expect(shell('Router.swift')).toContain('made.leave = { [weak self] in self?.backOut(of: here) ?? false }');
  });

  it('no request waits for the web view to say its cookies: one keeper has them, and waits for them only so long', () => {
    // Dec 26: every request asked WebKit first, with no limit, and the arcade and the room never came up after a while on the feed.
    const swift = readdirSync(fileURLToPath(new URL('../../../ios/Afterclass', import.meta.url)), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.swift'));
    expect(swift).toContain('Rules/Keeper.swift');
    // `Rehearsal` puts a made-up player's session in, as signing in on a page would.
    const asking = swift.filter((file) => /allCookies\b|getAllCookies|setCookie\(|httpCookieStore/.test(shell(file)));
    expect(asking.sort()).toEqual(['Rehearsal.swift', 'WebCookies.swift']);
    expect(shell('API.swift')).toContain('guard let all = try await Keeper.shared.all() else { throw Refusal.unreached }');
    // Nor does an answer that is already in wait for the web view to store what came with it.
    expect(shell('API.swift')).toMatch(/\n {8}keep\(response, from: url\)\n/);
    expect(shell('Session.swift')).toContain('if (try? await cookies.all()) == nil { unreached = who == .unknown }');
  });

  it('a page loads once the web view has the session Swift just began or ended, so it is never the last player\'s', () => {
    const open = /func open\(_ url: URL\) \{[\s\S]*?\n {4}\}\n/.exec(shell('Browser.swift'))?.[0] ?? '';
    expect(open).toMatch(/guard Keeper\.shared\.storing else \{ return _ = view\.load[\s\S]*await Keeper\.shared\.stored\(\)\s+if !Task\.isCancelled/);
    // Nothing loads a page past it.
    expect(shell('Browser.swift').match(/view\.load\(/g)).toHaveLength(2);
  });

  it('an answer for the last player is dropped, and a page put away is let go', () => {
    expect(shell('Session.swift')).toContain('asked == turn else { return }');
    expect(shell('Browser.swift')).toContain('addScriptMessageHandler(Ear(self)');
    expect(shell('Native.swift')).toContain('private weak var browser: Browser?');
  });

  it('a ticket line says what it was, and never its internal key', () => {
    expect(lineTitle({ kind: 'shop.purchase', memo: 'Neon Frame' })).toBe('Bought Neon Frame');
    expect(lineTitle({ kind: 'shop.refund', memo: 'Neon Frame' })).toBe('Refund: Neon Frame');
    expect(lineTitle({ kind: 'creator.sale', memo: 'Neon Frame' })).toBe('Sold Neon Frame');
    expect(lineTitle({ kind: 'guild.create', memo: 'Night Owls' })).toBe('Started the crew Night Owls');
    expect(lineTitle({ kind: 'achievement', memo: 'First pixel' })).toBe('Unlocked First pixel');
    expect(lineTitle({ kind: 'adjustment', memo: 'sorry' })).toBe('Adjustment: sorry');
    expect(lineTitle({ kind: 'adjustment' })).toBe('Adjustment');
    expect(lineTitle({ kind: 'phone.verified' })).toBe('Verified your phone');
    expect(lineTitle({ kind: 'quad.place', memo: 'Placed a pixel' })).toBe('Placed a pixel');
    expect(lineTitle({ kind: 'quad.place' })).toBe('Tickets');
  });

  it('the icons and room colors in Swift are the site\'s own', async () => {
    const rows = Object.entries(SPRITES).map(([name, art]) => `        "${name}": [${art.map((row) => `"${row}"`).join(', ')}],`);
    const hex = (color: string): string => `0x${(color.length === 4 ? [...color.slice(1)].map((c) => c + c).join('') : color.slice(1)).toUpperCase()}`;
    const rooms = Object.entries(ROOMS).map(([key, room]) => `        "${key}": Room(label: "${room.label}", icon: "${room.icon}", color: ${hex(room.color)}, ink: ${hex(room.ink)}),`);
    const named = (list: ReadonlyArray<readonly [string, string]>): string[] => list.map(([key, label]) => `        Named(key: "${key}", label: "${label}"),`);
    const art = [
      '// Written from the site\'s own icons, rooms and words by apps/web/src/platform/native-shell.test.ts. Do not',
      '// edit: change them there (pixels.tsx, rooms.ts, wardrobe.tsx, social.tsx), then run that test with `-u`.',
      '',
      'enum Art {',
      '    struct Room {',
      '        let label: String',
      '        let icon: String',
      '        let color: UInt32',
      '        let ink: UInt32',
      '    }',
      '',
      '    /// Nine rows of nine cells; "#" is drawn.',
      '    static let sprites: [String: [String]] = [',
      ...rows,
      '    ]',
      '',
      '    static let rooms: [String: Room] = [',
      ...rooms,
      '    ]',
      '',
      '    /// A key the server speaks and the word a player reads.',
      '    struct Named: Identifiable {',
      '        let key: String',
      '        let label: String',
      '        var id: String { key }',
      '    }',
      '',
      '    /// One item\'s kind.',
      '    static let kinds: [String: String] = [',
      ...Object.entries(KIND_LABEL).map(([key, label]) => `        "${key}": "${label}",`),
      '    ]',
      '',
      '    /// The kinds in the order shelves show them.',
      '    static let kindOrder: [Named] = [',
      ...named(KINDS.map((kind) => [kind.value, kind.label])),
      '    ]',
      '',
      '    /// How a thing in the locker was come by.',
      '    static let how: [String: String] = [',
      ...Object.entries(HOW).map(([key, label]) => `        "${key}": "${label}",`),
      '    ]',
      '',
      '    /// Kinds that are owned but not worn, and what happens with them instead.',
      '    static let notWorn: [String: String] = [',
      ...Object.entries(NOT_WORN).map(([key, label]) => `        "${key}": "${label}",`),
      '    ]',
      '',
      '    /// What stands before a ticket line\'s memo.',
      '    static let ledger: [String: String] = [',
      ...Object.entries(LEDGER).map(([key, label]) => `        "${key}": "${label}",`),
      '    ]',
      '',
      '    /// What can be wrong with something reported.',
      '    static let reasons: [Named] = [',
      ...named(REASONS),
      '    ]',
      '',
      '    /// A rarity\'s word and color. One this copy of the app has not heard of reads as common.',
      '    static func rarity(_ key: String) -> (label: String, color: UInt32) {',
      '        switch key {',
      ...Object.entries(RARITY).filter(([key]) => key !== 'common').map(([key, rarity]) => `        case "${key}": ("${rarity.label}", ${hex(rarity.color)})`),
      `        default: ("${RARITY['common']?.label ?? ''}", ${hex(RARITY['common']?.color ?? '#000000')})`,
      '        }',
      '    }',
      '}',
      '',
    ].join('\n');
    await expect(art).toMatchFileSnapshot('../../../ios/Afterclass/Art.swift');
  });
});

describe('the launch screen', () => {
  // Jan 1: the glass stayed bare until the app drew its first frame, 4 to 20 seconds on a busy Mac.
  const plist = read('../../../ios/Info.plist');
  const svg = shell('Assets.xcassets/LaunchMark.imageset/mark.svg');
  const numbers = (tag: string) => Object.fromEntries([...(new RegExp(`<${tag} ([^>]+)>`).exec(svg)?.[1] ?? '').matchAll(/([\w-]+)="([\d.]+)"/g)].map((m) => [m[1], Number(m[2])]));

  it('has the mark on it, in the middle of the glass like the app\'s own', () => {
    expect(plist).toMatch(/<key>UILaunchScreen<\/key>\s*<dict>[^]*?<key>UIColorName<\/key>\s*<string>Night<\/string>\s*<key>UIImageName<\/key>\s*<string>LaunchMark<\/string>\s*<key>UIImageRespectsSafeAreaInsets<\/key>\s*<false\/>/);
    expect(shell('Assets.xcassets/LaunchMark.imageset/Contents.json')).toContain('"mark.svg"');
    expect(shell('Shell.swift').split('struct Opening: View')[1]?.split('\n}')[0]).toContain('.ignoresSafeArea()');
  });

  it('draws it the size `Mark` does, so nothing moves when the app takes over', () => {
    const mark = shell('Shell.swift').split('struct Mark: View')[1]?.split('\n}')[0] ?? '';
    const size = Number(/var size: CGFloat = (\d+)/.exec(mark)?.[1]);
    const [, side] = /frame\(width: size \* ([\d.]+), height: size \* \1\)/.exec(mark)?.map(Number) ?? [];
    const [, right, down] = /offset\(x: size \* ([\d.]+), y: size \* ([\d.]+)\)/.exec(mark)?.map(Number) ?? [];
    // The text's own box: the font's line, and how wide its A is.
    const font = readFileSync(fileURLToPath(new URL('../../../ios/Afterclass/Fonts/DelaGothicOne-Latin.ttf', import.meta.url)));
    const table = (tag: string) => { for (let at = 12; ; at += 16) if (font.toString('latin1', at, at + 4) === tag) return font.readUInt32BE(at + 8); };
    const line = (font.readInt16BE(table('hhea') + 4) - font.readInt16BE(table('hhea') + 6)) / font.readUInt16BE(table('head') + 18) * size;
    const [frame, pixel] = [numbers('svg'), numbers('rect')];
    const edge = (frame.height! - line) / 2;
    expect(edge).toBeGreaterThan(0);
    expect(pixel.width).toBeCloseTo(side! * size, 1);
    expect(pixel.height).toBeCloseTo(side! * size, 1);
    expect(pixel.y).toBeCloseTo(edge + down! * size, 1);
    expect(pixel.x! + pixel.width!).toBeCloseTo(frame.width! - edge + right! * size, 1);
    expect(pixel.x! + pixel.width!).toBeLessThanOrEqual(frame.width!);
  });
});
