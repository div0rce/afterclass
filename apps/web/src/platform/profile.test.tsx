import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { character, platform } from '@quad/core';

// Whose page is open, and what the API sent for it.
let profile: platform.PlayerProfile;

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), useParams: () => ({ handle: profile.card.handle }), usePathname: () => '/u/ada' }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: { card: { handle: 'ada' } }, refresh: () => Promise.resolve() }) }));
vi.mock('./api', async (original) => ({ ...(await original<object>()), useApi: () => ({ data: profile, error: null, status: 200, loading: false, reload: () => Promise.resolve() }) }));

const { default: ProfilePage } = await import('@/app/(platform)/u/[handle]/page');
const { LookTray, lookAccent, lookBody } = await import('./profile-look');

const nothing = (): void => undefined;
const page = (): string => renderToStaticMarkup(<ProfilePage />).replace(/<!-- -->/g, '');
const tray = (plus: boolean, look: platform.ProfileLook = {}): string =>
  renderToStaticMarkup(<LookTray look={look} own="#123456" plus={plus} onTry={nothing} onSaved={nothing} onClose={nothing} />);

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
  it('prints what a player has as figures, and locks the ones only the owner is sent', () => {
    const html = page();
    expect(html.split('class="pf-num"')).toHaveLength(6);
    expect(html.split('data-private="true"')).toHaveLength(3);
    for (const text of ['1,200', 'To Regular', 'RPS calls', 'Early bird']) expect(html).toContain(text);
    expect(html).toContain('href="/achievements"');
  });

  it('shows someone else no locked figure, no Style key and no way into their pages', () => {
    profile = { ...profile, card: { ...profile.card, handle: 'bo' }, relation: 'none', prestige: { level: 0, rank: null }, predictions: undefined } as unknown as platform.PlayerProfile;
    const html = page();
    expect(html.split('class="pf-num"')).toHaveLength(4);
    expect(html).not.toContain('data-private');
    expect(html).not.toContain('>Style<');
    expect(html).not.toContain('href="/achievements"');
  });

  it('makes your face the key to the character maker, on your own page only', () => {
    expect(page()).toContain('<a class="pf-me" aria-label="Style your character" href="/character">');
    profile = { ...profile, card: { ...profile.card, handle: 'bo' }, relation: 'none' } as unknown as platform.PlayerProfile;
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

describe('the style tray', () => {
  it('names every color and cut for a screen reader, with the current ones checked', () => {
    const html = tray(true, { color: 'ice', card: 'ticket' });
    expect(html.split('type="radio"')).toHaveLength(1 + 12 + 4);
    const checked = (html.match(/<input[^>]*>/g) ?? []).filter((i) => i.includes('checked=""')).map((i) => /aria-label="([^"]+)"/.exec(i)?.[1]);
    expect(checked).toEqual(['Ice', 'Ticket stub']);
    // One group each, so Tab stops once in a group and the arrows move inside it.
    expect(html.split('name="pf-color"')).toHaveLength(1 + 12);
    expect(html.split('name="pf-card"')).toHaveLength(1 + 4);
  });

  it('lets a subscriber save, and shows anyone else the way to Afterclass+', () => {
    expect(tray(true)).toContain('>Save<');
    expect(tray(true)).not.toContain('href="/plus"');
    expect(tray(false)).not.toContain('>Save<');
    expect(tray(false)).toContain('href="/plus"');
  });

  it('takes off what is not picked', () => {
    expect(lookBody({ card: 'ticket' })).toEqual({ look: { color: null, card: 'ticket' } });
    expect(lookAccent(undefined, '#123456')).toBe('#123456');
    expect(lookAccent({ color: 'mint' }, '#123456')).toBe(platform.PROFILE_COLORS.mint);
  });
});
