// A round in play cannot be left by accident: every rule of the guard, against a stand-in for a browser
// tab that keeps history the way one does (a push drops what was ahead; back lands later, as an event).
import { describe, expect, it } from 'vitest';
import { IN_PLAY, MARK, PlayGuard, leavingLink, type PlayClick, type PlayHost } from './in-play-guard';

type Listener = (event: never) => void;

class Tab implements PlayHost {
  entries: { url: string; state: unknown }[] = [{ url: 'https://afterclass.example/arcade', state: null }, { url: 'https://afterclass.example/squirrels', state: { __NA: true } }];
  index = 1;
  attrs = new Set<string>();
  listeners = new Map<string, Set<Listener>>();
  pending: (() => void)[] = [];
  /** How many entries the page itself has added. */
  pushes = 0;

  document = { documentElement: { toggleAttribute: (name: string, force?: boolean) => ((force ? this.attrs.add(name) : this.attrs.delete(name)), force === true) } };
  location = { href: '' };
  history = ((tab: Tab) => ({
    get state(): unknown {
      return tab.entries[tab.index]?.state ?? null;
    },
    get length(): number {
      return tab.entries.length;
    },
    pushState(data: unknown): void {
      tab.entries = [...tab.entries.slice(0, tab.index + 1), { url: tab.here, state: data }];
      tab.index += 1;
      tab.pushes += 1;
    },
    back(): void {
      // A traversal lands after the code that asked for it has finished.
      tab.pending.push(() => tab.step(-1));
    },
    forward(): void {
      tab.pending.push(() => tab.step(1));
    },
  }))(this);

  constructor() {
    this.location = Object.defineProperty({ href: '' }, 'href', { get: () => this.here });
  }

  get here(): string {
    return this.entries[this.index]?.url ?? '';
  }

  addEventListener(type: string, listener: Listener): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string, event: unknown = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event as never);
  }

  private step(by: number): void {
    if (this.index + by < 0 || this.index + by >= this.entries.length) return;
    this.index += by;
    this.fire('popstate', { state: this.history.state });
  }

  /** The player presses the browser's Back, and whatever the page then asks of history lands. */
  back(): void {
    this.step(-1);
    this.settle();
  }

  /** The player presses Back, and nothing the page asked for has landed yet. */
  backOnly(): void {
    this.step(-1);
  }

  /** Whatever was asked of history lands. */
  settle(): void {
    while (this.pending.length > 0) this.pending.shift()?.();
  }

  /** The router writes its own state over the entry the tab stands on (Next does after a refresh). */
  overwrite(): void {
    this.entries[this.index] = { url: this.here, state: { __NA: true } };
  }

  /** The game moves the player on by itself. */
  go(url: string): void {
    this.entries = [...this.entries.slice(0, this.index + 1), { url, state: { __NA: true } }];
    this.index += 1;
  }
}

const make = (): { tab: Tab; guard: PlayGuard; said: boolean[]; asked: number[] } => {
  const tab = new Tab();
  const said: boolean[] = [];
  const asked: number[] = [];
  const guard = new PlayGuard(
    () => tab,
    (on) => void said.push(on),
  );
  guard.quitBy(() => void asked.push(tab.index));
  return { tab, guard, said, asked };
};

const click = (over: Partial<PlayClick> & { link?: { href: string; target?: string; download?: boolean } | null }): PlayClick & { stopped: boolean; prevented: boolean } => {
  const link = over.link === undefined ? { href: '/arcade' } : over.link;
  const event = {
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    stopped: false,
    prevented: false,
    target: { closest: (selector: string) => (selector === 'a[href]' && link ? { ...link, hasAttribute: (name: string) => name === 'download' && link.download === true } : null) },
    preventDefault(): void {
      event.prevented = true;
    },
    stopPropagation(): void {
      event.stopped = true;
    },
    ...over,
  };
  return event;
};

describe('a round in play', () => {
  it('marks the page, tells the app, and lets go of both when it ends', () => {
    const { tab, guard, said } = make();
    expect(guard.on).toBe(false);
    guard.enter();
    expect(guard.on).toBe(true);
    expect(tab.attrs.has(IN_PLAY)).toBe(true);
    expect(said).toEqual([true]);
    guard.leave();
    tab.settle();
    expect(guard.on).toBe(false);
    expect(tab.attrs.has(IN_PLAY)).toBe(false);
    expect(said).toEqual([true, false]);
  });

  it('is held until the last part that said so has left, and a leave too many is nothing', () => {
    const { tab, guard, said } = make();
    guard.enter();
    guard.enter();
    guard.leave();
    expect(tab.attrs.has(IN_PLAY)).toBe(true);
    expect(said).toEqual([true]);
    guard.leave();
    guard.leave();
    expect(tab.attrs.has(IN_PLAY)).toBe(false);
    expect(said).toEqual([true, false]);
    expect(guard.on).toBe(false);
  });

  it('a part of a page holds it and gives its Back in one go, and lets go once however often it is told to', () => {
    const { tab, guard, said } = make();
    guard.quitBy(null);
    const went: string[] = [];
    const release = guard.hold(() => void went.push('menu'));
    expect(guard.on).toBe(true);
    expect(tab.attrs.has(IN_PLAY)).toBe(true);
    tab.back();
    expect(went).toEqual(['menu']);
    // A second part of the page says so too: the first one's letting go, twice over, takes only its own hold.
    const other = guard.hold(() => void went.push('other'));
    release();
    release();
    expect(guard.on).toBe(true);
    tab.back();
    expect(went).toEqual(['menu', 'other']);
    other();
    tab.settle();
    expect(guard.on).toBe(false);
    expect(tab.attrs.has(IN_PLAY)).toBe(false);
    expect(said).toEqual([true, false]);
    tab.back();
    expect(went).toEqual(['menu', 'other']);
  });

  it('holds nothing where there is no page, and still tells the app', () => {
    const said: boolean[] = [];
    const guard = new PlayGuard(
      () => null,
      (on) => void said.push(on),
    );
    expect(() => {
      guard.enter();
      guard.tidy();
      guard.leave();
    }).not.toThrow();
    expect(said).toEqual([true, false]);
  });
});

describe("the browser's back", () => {
  it('stays on the page and asks the game its quit question, press after press', () => {
    const { tab, guard, asked } = make();
    guard.enter();
    // One entry of our own, on the same address, keeping what the router had written.
    expect(tab.entries).toHaveLength(3);
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(tab.history.state).toEqual({ __NA: true, [MARK]: true });
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(tab.index).toBe(2);
    expect(asked).toHaveLength(1);
    tab.back();
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(tab.entries).toHaveLength(3);
    expect(asked).toHaveLength(3);
  });

  it('keeps Back without adding to the history, since a browser skips a page that adds entries by itself', () => {
    const { tab, guard, asked } = make();
    guard.enter();
    expect(tab.pushes).toBe(1);
    // The press lands on the page underneath, and the page steps forward onto its entry again. Only then
    // is the question asked, so whatever the game does about it starts from the entry it expects.
    tab.backOnly();
    expect(tab.index).toBe(1);
    expect(asked).toHaveLength(0);
    tab.settle();
    expect(tab.index).toBe(2);
    expect(asked).toEqual([2]);
    expect(tab.history.state).toEqual({ __NA: true, [MARK]: true });
    for (let press = 0; press < 5; press += 1) tab.back();
    expect(asked).toHaveLength(6);
    expect(tab.pushes).toBe(1);
    expect(tab.entries).toHaveLength(3);
    // The round over, the entry is stepped off like any other time.
    guard.leave();
    tab.settle();
    expect(tab.index).toBe(1);
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/arcade');
    expect(asked).toHaveLength(6);
  });

  it('comes back to the round when a second press lands before the first has been answered', () => {
    const { tab, guard } = make();
    guard.enter();
    tab.backOnly();
    tab.backOnly();
    expect(tab.here).toBe('https://afterclass.example/arcade');
    tab.settle();
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(tab.index).toBe(2);
    expect(guard.on).toBe(true);
    expect(tab.pushes).toBe(1);
  });

  it('works as it did before once the round is over: our entry is taken back and nothing is asked', () => {
    const { tab, guard, asked } = make();
    guard.enter();
    guard.leave();
    tab.settle();
    expect(tab.index).toBe(1);
    expect(tab.history.state).toEqual({ __NA: true });
    expect(asked).toEqual([]);
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/arcade');
    expect(asked).toEqual([]);
  });

  it('takes its entry back even where the router wrote its own state over it', () => {
    const { tab, guard } = make();
    guard.enter();
    tab.overwrite();
    expect(tab.history.state).toEqual({ __NA: true });
    guard.leave();
    tab.settle();
    expect(tab.index).toBe(1);
  });

  it('leaves history alone when the game itself moved the player on', () => {
    const { tab, guard } = make();
    guard.enter();
    tab.go('https://afterclass.example/arcade');
    guard.leave();
    tab.settle();
    expect(tab.here).toBe('https://afterclass.example/arcade');
    expect(tab.index).toBe(3);
  });

  it('a second round begun before the step back has landed is held too, and asks nothing by itself', () => {
    const { tab, guard, asked } = make();
    guard.enter();
    guard.leave();
    guard.enter();
    tab.settle();
    expect(asked).toEqual([]);
    expect(tab.entries).toHaveLength(3);
    expect(tab.index).toBe(2);
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(asked).toHaveLength(1);
    guard.leave();
    tab.settle();
    expect(tab.index).toBe(1);
  });

  it('a page reloaded in the middle of a round steps off the entry it came back on', () => {
    const { tab, guard, asked } = make();
    guard.enter();
    // The reload: the tab keeps its history, the page and everything it listened with start over.
    tab.listeners.clear();
    const again = new PlayGuard(
      () => tab,
      () => undefined,
    );
    again.tidy();
    again.tidy();
    tab.settle();
    expect(tab.index).toBe(1);
    expect(asked).toEqual([]);
    // And a round begun on that entry before the step back takes it up instead of stacking another.
    tab.listeners.clear();
    const third = new PlayGuard(
      () => tab,
      () => undefined,
    );
    tab.index = 2;
    third.enter();
    expect(tab.entries).toHaveLength(3);
    third.leave();
    tab.settle();
    expect(tab.index).toBe(1);
  });

  it('asks nothing when no quit key is on the screen, and still stays', () => {
    const { tab, guard } = make();
    guard.quitBy(null);
    guard.enter();
    expect(() => tab.back()).not.toThrow();
    expect(tab.here).toBe('https://afterclass.example/squirrels');
    expect(tab.index).toBe(2);
  });

  it("does what the game gave for a moment with no quit key (a queue's Cancel), and the key's question comes first", () => {
    const { tab, guard, asked } = make();
    const cancelled: number[] = [];
    guard.quitBy(null);
    guard.enter();
    const drop = guard.backBy(() => void cancelled.push(tab.index));
    tab.back();
    expect(cancelled).toEqual([2]);
    // The match was found: its quit key is on the screen now.
    guard.quitBy(() => void asked.push(tab.index));
    tab.back();
    expect(cancelled).toEqual([2]);
    expect(asked).toEqual([2]);
    // Taken away by the part that gave it, and only by that part.
    const other = guard.backBy(() => void cancelled.push(-1));
    drop();
    guard.quitBy(null);
    tab.back();
    expect(cancelled).toEqual([2, -1]);
    other();
    tab.back();
    expect(cancelled).toEqual([2, -1]);
  });

  it('pushes nothing and leaves Back alone under something with an entry of its own, which asks through us', () => {
    const { tab, guard, said, asked } = make();
    // Today's game is opened over the feed: its own entry, and its own ear for Back.
    tab.history.pushState(null);
    guard.under(true);
    guard.enter();
    expect(said).toEqual([true]);
    expect(tab.attrs.has(IN_PLAY)).toBe(true);
    expect(tab.entries).toHaveLength(3);
    tab.back();
    expect(asked).toEqual([]);
    expect(tab.index).toBe(1);
    // It stands its own entry up again and asks.
    tab.history.pushState(null);
    guard.ask();
    expect(asked).toEqual([2]);
    guard.leave();
    tab.settle();
    expect(tab.index).toBe(2);
    expect(tab.entries).toHaveLength(3);
    // Once it is gone a round on the page is held by an entry of ours again.
    guard.under(false);
    guard.enter();
    expect(tab.entries).toHaveLength(4);
  });
});

describe('leaving on purpose a round that stays on', () => {
  it('lets the page go at once, and takes the player away only when our own entry is off the history', () => {
    const { tab, guard, said, asked } = make();
    const gone: number[] = [];
    guard.enter();
    expect(tab.index).toBe(2);
    guard.away(() => void gone.push(tab.index));
    // Let go now: the bars are back and the app is told, before anything has moved.
    expect(said).toEqual([true, false]);
    expect(tab.attrs.has(IN_PLAY)).toBe(false);
    expect(guard.on).toBe(false);
    expect(gone).toEqual([]);
    expect(tab.pending).toHaveLength(1);
    // One step, ours; then the game's own step away, from the page's own entry.
    tab.settle();
    expect(gone).toEqual([1]);
    expect(asked).toEqual([]);
    // The player's Back is theirs again.
    tab.back();
    expect(tab.here).toBe('https://afterclass.example/arcade');
    expect(asked).toEqual([]);
    // The round's part of the page goes at last: nothing more is said or stepped.
    guard.leave();
    tab.settle();
    expect(said).toEqual([true, false]);
    expect(tab.index).toBe(0);
    // And the next round is held like any other.
    guard.enter();
    expect(guard.on).toBe(true);
    expect(said).toEqual([true, false, true]);
  });

  it('a link is followed and the tab closes without a question once the player has chosen to go', () => {
    const { tab, guard } = make();
    guard.enter();
    guard.away(() => undefined);
    const press = click({});
    tab.fire('click', press);
    expect(press.prevented).toBe(false);
    const closing = { prevented: false, preventDefault(): void { this.prevented = true; } };
    tab.fire('beforeunload', closing);
    expect(closing.prevented).toBe(false);
  });

  it('with nothing of ours on the history the player is taken away at once: under a game laid over the page, or with no round on', () => {
    const { tab, guard, said } = make();
    const gone: string[] = [];
    guard.away(() => void gone.push('idle'));
    expect(gone).toEqual(['idle']);
    expect(said).toEqual([]);
    tab.history.pushState(null);
    guard.under(true);
    guard.enter();
    guard.away(() => void gone.push('over the feed'));
    expect(gone).toEqual(['idle', 'over the feed']);
    expect(tab.pending).toHaveLength(0);
    expect(guard.on).toBe(false);
    expect(said).toEqual([true, false]);
  });
});

describe('a link, and closing the tab', () => {
  it('a link that would leave is not followed while a round is on, and is again after', () => {
    const { tab, guard } = make();
    const before = click({});
    tab.fire('click', before);
    expect(before.prevented).toBe(false);
    guard.enter();
    const during = click({});
    tab.fire('click', during);
    expect(during.prevented).toBe(true);
    expect(during.stopped).toBe(true);
    guard.leave();
    const after = click({});
    tab.fire('click', after);
    expect(after.prevented).toBe(false);
  });

  it('only a plain press on a link in this tab counts as leaving', () => {
    expect(leavingLink(click({}))).toEqual(expect.objectContaining({ href: '/arcade' }));
    expect(leavingLink(click({ link: null }))).toBeNull();
    expect(leavingLink(click({ link: { href: '/terms', target: '_blank' } }))).toBeNull();
    expect(leavingLink(click({ link: { href: '/card.png', download: true } }))).toBeNull();
    expect(leavingLink(click({ metaKey: true }))).toBeNull();
    expect(leavingLink(click({ ctrlKey: true }))).toBeNull();
    expect(leavingLink(click({ shiftKey: true }))).toBeNull();
    expect(leavingLink(click({ button: 1 }))).toBeNull();
    expect(leavingLink(click({ defaultPrevented: true }))).toBeNull();
    expect(leavingLink({ ...click({}), target: null })).toBeNull();
  });

  it("closing or reloading gets the browser's own question, only while a round is on", () => {
    const { tab, guard } = make();
    const unload = (): { prevented: boolean; returnValue?: unknown } => {
      const event = { prevented: false, returnValue: undefined as unknown, preventDefault: () => void (event.prevented = true) };
      tab.fire('beforeunload', event);
      return event;
    };
    expect(unload().prevented).toBe(false);
    guard.enter();
    const during = unload();
    expect(during.prevented).toBe(true);
    expect(during.returnValue).toBe('');
    guard.leave();
    expect(unload().prevented).toBe(false);
  });
});
