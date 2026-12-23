// The surfaces a view is counted for (@quad/core surfaces.ts, ANALYTICS.md §13.1): a browser path
// maps to the one page that serves it, and only a listed id is ever a counter key.
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const { PAGE_SURFACES, CARD_SURFACES, isViewSurface, surfaceOf } = platform;

describe('surfaceOf', () => {
  it('maps every page route, filled in, to its own id', () => {
    for (const s of PAGE_SURFACES) expect(surfaceOf(s.route.replace(/\[[^\]]+\]/g, 'x1'))).toBe(s.id);
  });

  it('prefers a fixed route over one with a slot in the same place', () => {
    expect(surfaceOf('/schools/confirm')).toBe('schools.confirm');
    expect(surfaceOf('/schools/rutgers')).toBe('school');
    expect(surfaceOf('/admin/events')).toBe('desk.events');
    expect(surfaceOf('/admin/growth')).toBe('desk.section');
    expect(surfaceOf('/archives/F26/replay')).toBe('archive.replay');
  });

  it('ignores a trailing slash and a query, and knows no other path', () => {
    expect(surfaceOf('/')).toBe('home');
    expect(surfaceOf('/guilds/')).toBe('guilds');
    expect(surfaceOf('/u/ana?tab=1')).toBe('profile');
    expect(surfaceOf('/nope')).toBeNull();
    expect(surfaceOf('/u/ana/more')).toBeNull();
  });
});

describe('isViewSurface', () => {
  it('takes the listed ids only, so a counter key can never hold a person', () => {
    expect(new Set([...PAGE_SURFACES.map((s) => s.id), ...CARD_SURFACES]).size).toBe(PAGE_SURFACES.length + CARD_SURFACES.length);
    expect(isViewSurface('home')).toBe(true);
    for (const id of ['card.streak', 'card.rivalry', 'panel.texts', 'panel.app', 'screen.tutorial']) expect(isViewSurface(id)).toBe(true);
    for (const junk of ['someone@rutgers.edu', 'constructor', '', null, 3, '/u/ana']) expect(isViewSurface(junk)).toBe(false);
  });
});
