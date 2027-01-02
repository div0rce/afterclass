// apps/web — a round in play cannot be left by accident (docs/FRONTEND.md §9h). A game's page says when a
// round is on (`useInPlay` in in-play.tsx); this is what then holds the page: the document is marked so the
// site's bars step aside (rooms.css), the iPhone app is told (native.ts), the browser's back stays on the
// page and asks the game's own quit question, a link that would leave is not followed, and closing or
// reloading the tab gets the browser's own question. Leaving on purpose is the game's Quit key, always.
//
// It is written against a small stand-in for `window`, so every rule here is tried without a browser.
import { inPlay } from './native';

/** What the guard touches of the page. `window` fits it. */
export interface PlayHost {
  readonly document: { readonly documentElement: { toggleAttribute(name: string, force?: boolean): boolean } };
  readonly history: { readonly state: unknown; readonly length: number; pushState(data: unknown, unused: string): void; back(): void; forward(): void };
  readonly location: { readonly href: string };
  addEventListener(type: string, listener: (event: never) => void, options?: boolean): void;
  removeEventListener(type: string, listener: (event: never) => void, options?: boolean): void;
}

/** What a click tells us, as far as we read it. */
export interface PlayClick {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
  readonly target: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}

/** On the document while a round is in play. The shell's sheets read it. */
export const IN_PLAY = 'data-in-play';
/** Our own entry in the tab's history: the one a press of Back lands off, so the page under it never moves. */
export const MARK = 'acInPlay';

const marked = (state: unknown): boolean => typeof state === 'object' && state !== null && (state as Record<string, unknown>)[MARK] === true;

/** The link a click would follow in this tab, or null. A link that opens elsewhere leaves nothing. */
export function leavingLink(click: PlayClick): { readonly href: string } | null {
  if (click.defaultPrevented || click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null;
  const target = click.target as { closest?: (selector: string) => unknown } | null;
  const link = target?.closest?.('a[href]') as { readonly href: string; readonly target?: string; hasAttribute?: (name: string) => boolean } | null | undefined;
  if (!link || link.target === '_blank' || link.hasAttribute?.('download')) return null;
  return link;
}

export class PlayGuard {
  private holders = 0;
  /** Where our entry was pushed, while it is ours to take back. */
  private pushed: { readonly href: string; readonly length: number } | null = null;
  /** We stepped back off our own entry; the event that follows is ours, not the player's. */
  private dropping = false;
  /** We stepped forward onto our own entry again after the player's Back; that event is ours too. */
  private returning = false;
  private wired: PlayHost | null = null;
  private asker: (() => void) | null = null;
  private back: (() => void) | null = null;
  private lent = false;
  /** The player left on purpose from a round that is still on: nothing is held until it has ended. */
  private loose = false;
  /** What to do once our own entry is off the history. */
  private after: (() => void) | null = null;

  constructor(
    private readonly host: () => PlayHost | null,
    private readonly say: (on: boolean) => void = inPlay,
  ) {}

  /** Whether a round is in play on this page, and held. */
  get on(): boolean {
    return this.holders > 0 && !this.loose;
  }

  /** A round began. One part of a page may say so inside another: the page is let go when the last has left. */
  enter(): void {
    this.holders += 1;
    if (this.holders > 1) return;
    this.loose = false;
    const host = this.host();
    this.say(true);
    if (!host) return;
    host.document.documentElement.toggleAttribute(IN_PLAY, true);
    this.wire(host);
    host.addEventListener('click', this.onClick, true);
    host.addEventListener('beforeunload', this.onUnload);
    if (!this.dropping) this.mark(host);
  }

  /**
   * All a part of a page does to say its round is on (`useInPlay`): the page is held, and `back` is what a
   * press of Back does while no quit key is up. Returns how to let go, once.
   */
  hold(back: () => void): () => void {
    this.enter();
    const drop = this.backBy(back);
    let held = true;
    return () => {
      if (!held) return;
      held = false;
      drop();
      this.leave();
    };
  }

  /** The round is over, was given up, or its page is gone. */
  leave(): void {
    if (this.holders === 0) return;
    this.holders -= 1;
    if (this.holders > 0) return;
    // Left on purpose a moment ago: everything was let go then.
    if (this.loose) {
      this.loose = false;
      return;
    }
    const host = this.host();
    this.say(false);
    if (!host) return;
    this.free(host);
    this.unmark(host);
  }

  /**
   * The player chose to leave a round that stays on without them (today's game waits where it was): the
   * page is let go now, and `then` takes them away once our own entry is off the history. One step back at
   * a time: a browser asked for two in a row may take only one.
   */
  away(then: () => void): void {
    const host = this.host();
    if (!this.on || !host) {
      then();
      return;
    }
    this.loose = true;
    this.say(false);
    this.free(host);
    if (this.unmark(host)) this.after = then;
    else then();
  }

  private free(host: PlayHost): void {
    host.document.documentElement.toggleAttribute(IN_PLAY, false);
    host.removeEventListener('click', this.onClick, true);
    host.removeEventListener('beforeunload', this.onUnload);
  }

  /** A page that was reloaded in the middle of a round comes back standing on our entry. Step off it. */
  tidy(): void {
    const host = this.host();
    if (!host || this.on || this.dropping || !marked(host.history.state)) return;
    this.wire(host);
    this.dropping = true;
    host.history.back();
  }

  /** The game's quit question, while its key is on the screen: a press of Back asks it. */
  quitBy(ask: (() => void) | null): void {
    this.asker = ask;
  }

  /**
   * What a press of Back does while no quit key is up: a queue's Cancel, a room's own menu. Returns how to
   * take it away again.
   */
  backBy(back: () => void): () => void {
    this.back = back;
    return () => {
      if (this.back === back) this.back = null;
    };
  }

  /** Ask the game's own question, as a press of Back does. */
  ask(): void {
    (this.asker ?? this.back)?.();
  }

  /**
   * Something laid over the page has a history entry of its own and hears Back itself (today's game over
   * the feed, daily-here.tsx). While it is up we push none and leave Back to it; it asks through `ask`.
   */
  under(on: boolean): void {
    this.lent = on;
  }

  private wire(host: PlayHost): void {
    if (this.wired === host) return;
    this.wired = host;
    host.addEventListener('popstate', this.onPop);
  }

  private mark(host: PlayHost): void {
    if (this.lent || this.ours(host)) return;
    // An entry of ours that a reload left behind is taken up again, not stacked on.
    if (!marked(host.history.state)) {
      const was = host.history.state;
      host.history.pushState({ ...(typeof was === 'object' && was !== null ? was : {}), [MARK]: true }, '');
    }
    this.pushed = { href: host.location.href, length: host.history.length };
  }

  /** Still standing on the entry we pushed, even where the router has written its own state over ours. */
  private ours(host: PlayHost): boolean {
    return this.pushed !== null && host.location.href === this.pushed.href && host.history.length === this.pushed.length;
  }

  /** Take our entry back. False when there is nothing of ours to step off. */
  private unmark(host: PlayHost): boolean {
    const here = this.pushed !== null && (marked(host.history.state) || this.ours(host));
    this.pushed = null;
    // A game that moved the player on itself left our entry behind it: nothing to take back.
    if (!here) return false;
    this.dropping = true;
    host.history.back();
    return true;
  }

  private readonly onPop = (): void => {
    const host = this.wired;
    if (!host) return;
    if (this.dropping) {
      // Our own step back has landed. A round that began meanwhile still needs its entry.
      this.dropping = false;
      const { after } = this;
      this.after = null;
      if (after) after();
      else if (this.on) this.mark(host);
      return;
    }
    if (this.returning) {
      // Our own step forward has landed: the page stands on its entry again. Now the game's own question.
      this.returning = false;
      if (this.on && !this.lent) this.ask();
      return;
    }
    if (!this.on || this.lent) return;
    // The player's Back: the page under our entry is the same page, so nothing moved. Step forward onto
    // the entry again. No new entry is made: a browser lets a page keep Back only while the page adds
    // nothing to the history by itself (Chrome and Firefox skip every entry of a page that does, and the
    // next Back would leave the site without a word).
    this.returning = true;
    host.history.forward();
  };

  private readonly onClick = (click: PlayClick): void => {
    if (leavingLink(click) === null) return;
    click.preventDefault();
    click.stopPropagation();
  };

  private readonly onUnload = (event: { preventDefault(): void; returnValue?: unknown }): void => {
    event.preventDefault();
    // Older browsers ask only when this is set.
    event.returnValue = '';
  };
}

/** The page's own guard. Outside a browser it holds nothing. */
export const guard = new PlayGuard(() => (typeof window === 'undefined' ? null : (window as unknown as PlayHost)));
