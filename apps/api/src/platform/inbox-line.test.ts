// How the inbox reads (@quad/core `inboxLine`): the one place its words are kept, for the web page and the iPhone app.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const { inboxLine } = platform;

describe('inboxLine', () => {
  it('words a line from the stored fields and says where it leads', () => {
    expect(inboxLine('friend.request', { handle: 'ana' })).toEqual({ room: 'friends', text: '@ana wants to be friends', href: '/friends', action: 'Accept' });
    expect(inboxLine('achievement', { name: 'First pixel', tickets: 1250 }).text).toBe('Achievement unlocked: First pixel (+1,250 tickets)');
    expect(inboxLine('event.results', { title: 'Finals', slug: 'finals', rank: 12 })).toMatchObject({ icon: 'trophy', text: 'Results are in for Finals. You placed 12th', href: '/events/finals' });
  });

  it('a line about something left unfinished says what it was and leads back to it', () => {
    expect(inboxLine('offer.back', { kind: 'store_unpaid', name: 'Ticket pack' })).toMatchObject({ room: 'store', text: 'You left Ticket pack at the checkout. Nothing was charged', href: '/store' });
    expect(inboxLine('offer.back', { kind: 'leaving', day: 'March 3' })).toMatchObject({ room: 'plus', text: 'Your Afterclass+ ends March 3. You can still keep it', href: '/plus' });
    expect(inboxLine('offer.back', { kind: 'ended', day: 'March 3' }).text).toBe('Your Afterclass+ ended March 3. You can turn it back on');
  });

  it('leads to a path on our own site whatever a name holds', () => {
    expect(inboxLine('guild.accepted', { guild: 'X', slug: '../../evil?x' }).href).toBe('/guilds/..%2F..%2Fevil%3Fx');
  });

  it('a kind nobody described, or a name every object has, still reads and leads somewhere', () => {
    for (const type of ['brand.new', 'constructor', 'toString']) {
      expect(inboxLine(type, {})).toEqual({ room: 'notifications', text: 'Something new on Afterclass', href: '/arcade' });
    }
  });

  it('a missing field never shows as undefined', () => {
    for (const type of ['friend.request', 'game.invite', 'guild.invite', 'market.sold', 'streak.freeze', 'rival.push', 'release.out', 'event.prize', 'plus.grant', 'catalogue.paid', 'offer.back']) {
      expect(inboxLine(type, {}).text).not.toMatch(/undefined|NaN/);
    }
  });
});
