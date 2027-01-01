// apps/web — a player's name on a phone in a party room (docs/PARTY.md). Styled in party.css, which every
// room has loaded. In a file of its own, because party.tsx imports the games and the games show names.
import type { ReactElement } from 'react';

/** How much of a name's end always shows. */
const TAIL = 4;

/** A name that has to be cut is cut in the middle: @walkthrough and @walkthrough2 differ only at the end. */
export function Name({ of }: { readonly of: string }): ReactElement {
  if (of.length <= TAIL * 2) return <>{of}</>;
  return (
    <span className="pty-cut">
      <span>{of.slice(0, -TAIL)}</span>
      <span>{of.slice(-TAIL)}</span>
    </span>
  );
}
