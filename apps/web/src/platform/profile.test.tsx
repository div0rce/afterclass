import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { character, platform } from '@quad/core';

// Whose page is open, and what the API sent for it.
let profile: platform.PlayerProfile;

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), useParams: () => ({ handle: profile.card.handle }), usePathname: () => '/u/ada' }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: { role: 'participant', characterMade: true, card: { handle: 'ada' } }, refresh: () => Promise.resolve() }) }));
vi.mock('./api', async (original) => ({ ...(await original<object>()), useApi: (path: string | null) => ({ data: path === null ? undefined : path.endsWith('/picture') ? null : profile, error: null, status: 200, loading: false, reload: () => Promise.resolve() }) }));

const { default: ProfilePage } = await import('@/app/(platform)/u/[handle]/page');
const { EditTray, draftBody, draftOf, lookAccent, lookBody, withDraft } = await import('./profile-look');
const { sharedGame } = await import('./profile-page');

const nothing = (): void => undefined;
const page = (): string => renderToStaticMarkup(<ProfilePage />).replace(/<!-- -->/g, '');
const tray = (plus: boolean, look: platform.ProfileLook = {}): string =>
  renderToStaticMarkup(<EditTray draft={{ displayName: 'Ada', bio: 'Night owl', look }} own="#123456" plus={plus} onTry={nothing} onSaved={nothing} onClose={nothing} />);

beforeEach(() => {
  profile = {
    card: { handle: 'ada', displayName: 'Ada', look: character.STARTERS[0] },
    relation: 'self',
    limited: false,
    friends: 3,
    games: [],
    achievements: { unlocked: 4, total: 30, points: 1200, recent: [{ id: 'a', name: 'Early bird' }] },
    prestige: { level: 0, rank: null, spent: 250, next: { name: 'Regular', spent: 1000 } },
    predictions: { correct: 5, settled: 9, points: 50 },
  } as unknown as platform.PlayerProfile;
});

describe('a profile', () => {
  const other = (relation: platform.Relation, more: object = {}): platform.PlayerProfile =>
    ({ ...profile, card: { ...profile.card, handle: 'bo' }, relation, prestige: { level: 0, rank: null }, predictions: undefined, ...more }) as unknown as platform.PlayerProfile;

  it('prints what a player has as figures, and locks the ones only the owner is sent', () => {
    const html = page();
    expect(html.split('<dt>')).toHaveLength(6);
    expect(html.split('data-private="true"')).toHaveLength(3);
    for (const text of ['1,200', 'To Regular', 'RPS calls', 'Early bird']) expect(html).toContain(text);
    expect(html).toContain('href="/achievements"');
  });

  it('is one card: the room is asked for, the crew is a tag, and each game shows its figure with the rest behind it', () => {
    profile = {
      ...profile,
      bio: 'Chem by day',
      guild: { slug: 'owls', name: 'Night Owls', tag: 'OWLS', role: 'member' },
      games: [{ gameId: 'quad', name: 'Quad', firstPlayed: '2026-12-01', daysPlayed: 9, seasons: 1, stats: [{ label: 'Pixels placed', value: '1,204' }, { label: 'Top color', value: 'Teal', color: '#00756f' }] }],
    } as unknown as platform.PlayerProfile;
    const html = page();
    expect(html.split('<article')).toHaveLength(2);
    for (const text of ['Chem by day', 'href="/guilds/owls"', 'OWLS', '1,204', 'Pixels placed', 'Top color', 'Teal']) expect(html).toContain(text);
    expect(html.split('<details')).toHaveLength(2);
  });

  it('never says who is here now, and has nowhere to write to anybody', () => {
    profile = other('friend');
    const html = page();
    for (const gone of ['online', 'Online', 'Active now', 'Message', '<textarea', '<input']) expect(html).not.toContain(gone);
  });

  it('offers your own page an edit, your room and one gear, and the gear holds the account', () => {
    const html = page();
    for (const text of ['Edit profile', 'href="/room"', 'aria-label="Your account"', 'href="/settings"', 'Sign out']) expect(html).toContain(text);
    expect(html).not.toContain('href="/admin"');
  });

  it('shows someone else no locked figure, no edit and no way into their pages', () => {
    profile = other('none');
    const html = page();
    expect(html.split('<dt>')).toHaveLength(4);
    expect(html).not.toContain('data-private');
    for (const gone of ['Edit profile', 'Your account', 'href="/achievements"', 'href="/settings"']) expect(html).not.toContain(gone);
    expect(html).toContain('href="/room/bo"');
  });

  it('offers a stranger a friendship and a friend a game', () => {
    profile = other('none');
    expect(page()).toContain('Add @bo as a friend');
    expect(page()).not.toContain('Challenge @bo');
    profile = other('friend');
    expect(page()).toContain('Challenge @bo to');
    expect(page()).not.toContain('Add @bo');
  });

  it('keeps a private profile to its card, and never asks for a picture of that room', () => {
    profile = other('none', { limited: true });
    const html = page();
    expect(html).toContain('The rest is for friends.');
    expect(html).not.toContain('<dt>');
  });

  it('makes your face the key to the character maker, on your own page only', () => {
    expect(page()).toContain('<a class="pc-face" aria-label="Style your character" href="/character">');
    profile = other('none');
    expect(page()).not.toContain('/character');
  });

  it('wears the look it was sent, and its own color without one', () => {
    expect(page()).not.toContain('data-card=');
    profile = { ...profile, look: { color: 'grape', card: 'photo' } };
    const html = page();
    expect(html).toContain('data-card="photo"');
    expect(html).toContain('--room:#c77dff');
  });
});

describe('a challenge', () => {
  const game = (gameId: string, name: string): platform.ProfileGame => ({ gameId, name, firstPlayed: '', daysPlayed: 1, seasons: 1, stats: [] }) as unknown as platform.ProfileGame;
  it('is to a game both have played, and otherwise to the one that is on', () => {
    expect(sharedGame([game('bus', 'Last Bus'), game('squirrels', 'Squirrels')], [game('squirrels', 'Squirrels')])).toEqual({ id: 'squirrels', name: 'Squirrels' });
    expect(sharedGame([game('bus', 'Last Bus')], undefined).id).toBe('quad');
  });
});

describe('editing in place', () => {
  it('shows the card as it will stand, and an emptied name goes back to the username', () => {
    const was = { ...profile, bio: 'Old', look: { color: 'ice' } } as platform.PlayerProfile;
    expect(withDraft(was, null)).toBe(was);
    expect(draftOf(was)).toEqual({ displayName: 'Ada', bio: 'Old', look: { color: 'ice' } });
    const now = withDraft(was, { displayName: ' ', bio: 'New ', look: {} });
    expect(now.card.displayName).toBeUndefined();
    expect(now.bio).toBe('New');
    expect(now.look).toEqual({});
  });

  it('sends the words from anyone, and a look only from a subscriber', () => {
    const draft = { displayName: 'Ada ', bio: '', look: { color: 'mint' } } as const;
    expect(draftBody(draft, false)).toEqual({ displayName: 'Ada', bio: '' });
    expect(draftBody(draft, true)).toEqual({ displayName: 'Ada', bio: '', look: { color: 'mint', card: null } });
  });
});

describe('the edit tray', () => {
  it('names every color and cut for a screen reader, with the current ones checked', () => {
    const html = tray(true, { color: 'ice', card: 'ticket' });
    expect(html.split('type="radio"')).toHaveLength(1 + 12 + 4);
    const checked = (html.match(/<input[^>]*>/g) ?? []).filter((i) => i.includes('checked=""')).map((i) => /aria-label="([^"]+)"/.exec(i)?.[1]);
    expect(checked).toEqual(['Ice', 'Ticket stub']);
    // One group each, so Tab stops once in a group and the arrows move inside it.
    expect(html.split('name="pf-color"')).toHaveLength(1 + 12);
    expect(html.split('name="pf-card"')).toHaveLength(1 + 4);
  });

  it('lets anyone save their words, and shows the way to Afterclass+ once a look is tried on', () => {
    for (const plus of [true, false]) {
      expect(tray(plus)).toContain('>Save<');
      expect(tray(plus)).toContain('Night owl');
      expect(tray(plus)).not.toContain('href="/plus"');
    }
    expect(tray(false, { color: 'mint' })).toContain('href="/plus"');
    expect(tray(true, { color: 'mint' })).not.toContain('href="/plus"');
  });

  it('takes off what is not picked', () => {
    expect(lookBody({ card: 'ticket' })).toEqual({ look: { color: null, card: 'ticket' } });
    expect(lookAccent(undefined, '#123456')).toBe('#123456');
    expect(lookAccent({ color: 'mint' }, '#123456')).toBe(platform.PROFILE_COLORS.mint);
  });
});
