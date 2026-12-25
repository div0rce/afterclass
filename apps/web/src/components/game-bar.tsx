'use client';

// apps/web — what a game on its own host carries of Afterclass: the way back to the arcade, your
// tickets and you. The same three things the Afterclass bar holds, drawn the same way, so a player who
// walks from the arcade into Quad is still in the same building. The server owns every number here.
import { useEffect, useState } from 'react';
import type { platform } from '@quad/core';
import { api } from '@/platform/api';
import { Avatar, Sprite } from '@/platform/pixels';

type Account = platform.AccountResponse;

/** Said on the window when this page did something that pays: a pixel placed, a practice round finished. */
const CHANGED = 'afterclass:account';

/** Tell every bar on the page to ask the server for the account again. The server still owns the number. */
export function accountChanged(target: EventTarget = window): void {
  target.dispatchEvent(new Event(CHANGED));
}

/**
 * Call `load` at each moment the account may have moved: the tab is looked at again (a purchase or a
 * sign-in in another tab), the page comes back from the back-forward cache, or the page itself says so.
 * Returns how to stop.
 */
export function onAccountMoments(target: EventTarget, load: () => void): () => void {
  const moments = ['focus', 'pageshow', CHANGED];
  for (const moment of moments) target.addEventListener(moment, load);
  return () => {
    for (const moment of moments) target.removeEventListener(moment, load);
  };
}

/** Who is playing, from the account every game shares. `undefined` while the first answer is on its way. */
export function useAccount(): Account | undefined {
  const [account, setAccount] = useState<Account | undefined>(undefined);
  useEffect(() => {
    let live = true;
    const load = (): void => {
      void api<Account>('GET', '/api/v1/account').then((res) => {
        if (!live) return;
        // A failed request keeps what we knew; only a real answer changes who is playing.
        if (res.ok && res.data) setAccount(res.data);
        else setAccount((known) => known ?? { authenticated: false });
      });
    };
    load();
    const stop = onAccountMoments(window, load);
    return () => {
      live = false;
      stop();
    };
  }, []);
  return account;
}

/** The way out of a game: one round key, top left, as in the room. `/afterclass` is the arcade (routes.ts). */
export function GameBack(): React.ReactElement {
  return (
    <a className="quad-back" href="/afterclass" aria-label="Back to the arcade">
      <Sprite name="undo" size={20} />
    </a>
  );
}

/** Your tickets and you, or a way to sign in. Both keys open Afterclass rooms: the shop and You. */
export function GameMeView({ account }: { readonly account: Account | undefined }): React.ReactElement | null {
  if (account === undefined) return null;
  if (!account.authenticated) {
    return (
      <a className="quad-key quad-key--small quad-key--lit" href="/signin">
        Sign in
      </a>
    );
  }
  const tickets = account.tickets.toLocaleString('en-US');
  return (
    <>
      <a className="quad-tix" href="/shop" aria-label={`${tickets} tickets. Open the shop`}>
        <Sprite name="ticket" size={16} />
        <span>{tickets}</span>
      </a>
      <a className="quad-me" href="/you" aria-label={`You, @${account.card.handle}`}>
        <Avatar card={account.card} size={40} />
      </a>
    </>
  );
}

export function GameMe(): React.ReactElement | null {
  return <GameMeView account={useAccount()} />;
}
