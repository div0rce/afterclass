'use client';
// apps/web — what a page shows while its answer is on the way: the shapes of what is coming, where it
// will stand, so nothing jumps and no screen is ever a lone "Loading" (docs/FRONTEND.md §9c-4).
// `Gate` (ui.tsx) draws the page's own shapes by its address; a list inside a page asks for its own.
import type { ReactElement } from 'react';
import { usePathname } from 'next/navigation';
import './bones.css';

/**
 * One shape, top to bottom, the way the page is on a phone:
 *   `title`          a section's heading
 *   `field`          a search box
 *   `pills`          a row of choices
 *   `rows 5 90`      five rows, each 90px: a mark and two lines
 *   `rows 6 90 300`  the same, side by side wherever each still gets 300px
 *   `card 290`       one card, 290px tall
 *   `cols 290 300`   two cards of those heights: side by side on a wide screen, stacked on a phone
 *   `strip 180`      cards that run off the side
 *   `tiles 4 170`    four tiles, two to a row on a phone and more on a wide screen
 *   `poster`         one big card: its art on top, its words and its key below
 *   `profile`        a player's card: their room, their face on its edge, their name and what is under it
 */
export type Shape = readonly string[];

const LIST: Shape = ['title', 'rows 5 72'];

/** Each page's shapes. A key that ends in a slash is every page under it; the longest key that fits is used. */
export const SHAPES: Readonly<Record<string, Shape>> = {
  '/achievements': ['title', 'rows 9 130 300'],
  '/admin': LIST,
  '/admin/': LIST,
  '/ambassadors': ['cols 290 420'],
  '/ambassadors/': ['card 420'],
  '/archives': ['tiles 10 260'],
  '/blackout': ['poster'],
  '/bracket': ['poster'],
  '/character': ['card 300', 'pills', 'tiles 6 150'],
  '/d/': ['poster'],
  '/daily': ['poster'],
  '/drops': ['poster'],
  '/events': ['title', 'rows 4 144 420'],
  '/events/': ['card 280', 'title', 'rows 3 72'],
  '/feed': ['poster'],
  '/friends': ['field', 'title', 'rows 5 72'],
  '/guilds': ['title', 'card 110', 'title', 'field', 'rows 4 66'],
  '/guilds/': ['card 220', 'title', 'rows 4 66'],
  '/home': ['poster', 'title', 'rows 4 64'],
  '/hunt': ['poster'],
  '/invite': ['card 340', 'title', 'cols 260 260'],
  '/locker': ['title', 'cols 190 96', 'title', 'pills', 'tiles 4 150'],
  '/market': ['title', 'tiles 4 170', 'title', 'card 170'],
  '/moderation': ['rows 4 90'],
  '/moderation/': ['title', 'rows 6 72'],
  '/notifications': ['rows 6 74'],
  '/partners/plan/': ['poster'],
  '/passing': ['poster'],
  '/party': ['poster'],
  '/party/': ['poster'],
  '/plus': ['cols 64 340'],
  '/rps': ['card 200', 'title', 'rows 3 72'],
  '/rps/': ['card 260', 'rows 3 72'],
  '/schools': ['rows 5 66'],
  '/schools/': ['card 240', 'card 140'],
  '/scores': ['pills', 'pills', 'pills', 'title', 'rows 6 58'],
  '/settings': ['title', 'card 480'],
  '/shop': ['title', 'strip 216', 'title', 'card 190'],
  '/deadline': ['poster'],
  '/squirrels': ['poster'],
  '/bus': ['poster'],
  '/exam': ['poster'],
  '/sandwich': ['poster'],
  '/ground': ['poster'],
  '/list': ['title', 'rows 3 320 260'],
  '/whats-on': ['title', 'rows 3 170'],
  '/start': ['title', 'card 300'],
  '/store': ['cols 500 120'],
  '/u/': ['profile'],
  '/workshop': ['pills', 'cols 400 340'],
  '/you': ['profile', 'card 170'],
};

/** The shapes of the page at this address. A page with none of its own is drawn as a list. */
export function shapeOf(pathname: string): Shape {
  const own = SHAPES[pathname];
  if (own) return own;
  const under = Object.keys(SHAPES)
    .filter((key) => key.endsWith('/') && pathname.startsWith(key))
    .sort((a, b) => b.length - a.length)[0];
  return under ? (SHAPES[under] ?? LIST) : LIST;
}

const some = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

function Bone({ of }: { readonly of: string }): ReactElement {
  const [kind = '', first = '', second = '', least = ''] = of.split(' ');
  const count = Number(first);
  if (kind === 'rows')
    return (
      <span className="bn-rows" style={least ? { gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${least}px), 1fr))` } : undefined}>
        {some(count).map((i) => (
          <span key={i} className="bn-row" style={{ height: Number(second) }}>
            <i />
            <b />
          </span>
        ))}
      </span>
    );
  if (kind === 'cols')
    return (
      <span className="bn-cols">
        <span className="bn-card" style={{ height: count }} />
        <span className="bn-card" style={{ height: Number(second) }} />
      </span>
    );
  if (kind === 'tiles')
    return (
      <span className="bn-tiles">
        {some(count).map((i) => (
          <span key={i} className="bn-card" style={{ height: Number(second) }} />
        ))}
      </span>
    );
  if (kind === 'strip')
    return (
      <span className="bn-strip">
        {some(4).map((i) => (
          <span key={i} className="bn-card" style={{ height: count }} />
        ))}
      </span>
    );
  if (kind === 'pills')
    return (
      <span className="bn-pills">
        {some(4).map((i) => (
          <i key={i} />
        ))}
      </span>
    );
  if (kind === 'poster')
    return (
      <span className="bn-poster">
        <i />
        <b />
        <u />
      </span>
    );
  if (kind === 'profile')
    return (
      <span className="bn-profile">
        <i />
        <b />
      </span>
    );
  if (kind === 'card') return <span className="bn-card" style={{ height: count }} />;
  return <span className={`bn-${kind}`} />;
}

/** A page, or with `of` a part of one, before its answer is here. `part` keeps it to its own height. */
export function Bones({ of, part = false }: { readonly of?: Shape; readonly part?: boolean }): ReactElement {
  const pathname = usePathname() ?? '';
  // A desk is several lists on one page, each loading by itself.
  const short = part || /^\/admin(\/|$)/.test(pathname);
  return (
    <div className={short ? 'bn bn-part ac-loading' : 'bn ac-loading'} role="status" aria-busy="true" aria-label="Loading">
      {(of ?? shapeOf(pathname)).map((shape, i) => (
        <Bone key={i} of={shape} />
      ))}
    </div>
  );
}
