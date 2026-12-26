// apps/web — a room's door to someone who is not signed in (docs/ROOM.md §12, "Signed out"). A friend's
// link is how a new player arrives, so the door says whose room it is and never claims to be theirs.
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { RoomPage } from './room';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/room/mira', useParams: () => ({}) }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: null, refresh: () => Promise.resolve() }) }));

const door = (props: Parameters<typeof RoomPage>[0]): { readonly title: string; readonly line: string; readonly html: string } => {
  const html = renderToStaticMarkup(<RoomPage {...props} />);
  const said = (tag: RegExp): string => (tag.exec(html)?.[1] ?? '').replaceAll('&#x27;', "'");
  return { title: said(/<h1[^>]*>([^<]*)</), line: said(/<p class="rm-line">([^<]*)</), html };
};

describe('a room, signed out', () => {
  it('says whose room a link leads to, with a way to sign in', () => {
    const { title, line, html } = door({ handle: 'mira', name: 'mira' });
    expect(title).toBe("@mira's room");
    expect(line).toBe('Sign in to see how they set it up.');
    expect(html).toContain('href="/signin"');
    expect(html).not.toContain('Your room');
  });

  it('says the same of a name nobody has: only an account may learn who lives where', () => {
    const shape = (name: string): string => door({ handle: name, name }).html.replaceAll(name, 'x').replace(/<svg.*?<\/svg>/s, '');
    expect(shape('mira')).toBe(shape('nope'));
  });

  it('repeats nothing from an address that is not a name an account could have', () => {
    const { title, html } = door({ handle: 'free money', name: '' });
    expect(title).toBe('A dorm room');
    expect(html).not.toContain('free money');
  });

  it('is still your own room at /room', () => {
    expect(door({}).title).toBe('Your room');
  });
});
