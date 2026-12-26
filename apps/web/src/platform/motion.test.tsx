import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { forget, remember, sittingNow, useApi } from './api';
import { RIDE_IN_MS, RIDE_OUT_MS, safeBack, travel } from './motion';
import { TABS } from './rooms';

describe('the way a change of screen travels', () => {
  it('follows the order of the tabs', () => {
    expect(TABS).toEqual(['feed', 'games', 'room']);
    expect(travel('feed', 'games')).toBe('right');
    expect(travel('games', 'feed')).toBe('left');
    expect(travel('feed', 'feed')).toBeNull();
  });

  it('points the bus the way the Room tab sits, and back again on the way out', () => {
    for (const from of TABS.filter((t) => t !== 'room')) {
      const there = travel(from, 'room');
      const back = travel('room', from);
      const want = TABS.indexOf('room') > TABS.indexOf(from) ? 'right' : 'left';
      expect(there, from).toBe(want);
      expect(back, from).toBe(want === 'right' ? 'left' : 'right');
    }
  });

  it('rides from a screen with no tab as from the tab the player last stood on', () => {
    expect(travel('you', 'room', 'feed')).toBe('right');
    expect(travel('room', 'shop', 'games')).toBe('left');
    // Opened cold (a link straight to a profile): the side of the bar the Room tab is on.
    expect(travel('you', 'room')).toBe('right');
    expect(travel('room', 'you')).toBe('left');
    // Two screens with no tab between them have no side.
    expect(travel('you', 'shop', 'feed')).toBeNull();
  });

  it('is over in under a second, and long enough to see the bus', () => {
    expect(RIDE_IN_MS + RIDE_OUT_MS).toBeLessThanOrEqual(900);
    expect(RIDE_IN_MS).toBeGreaterThanOrEqual(400);
  });
});

describe('the way back out of the room', () => {
  it('is a screen on this site that is not the room', () => {
    expect(safeBack('/arcade')).toBe('/arcade');
    expect(safeBack('/u/mira_q?x=1')).toBe('/u/mira_q?x=1');
    for (const no of [null, undefined, '', 'arcade', '//evil.example/x', '/\\evil.example', 'https://evil.example/', '/room', '/room/mira_q', '/room?x=1', '/signin?next=/room', '/signin/confirm?token=x', '/start']) expect(safeBack(no), String(no)).toBeNull();
  });
});

describe('what a screen last showed', () => {
  afterEach(forget);

  function Probe({ path }: { readonly path: string }) {
    const loaded = useApi<{ n: number }>(path);
    return <p data-state={loaded.data === undefined ? 'waiting' : 'drawn'}>{loaded.data?.n ?? ''}</p>;
  }

  it('is drawn on the first frame of the next visit, with no waiting state', () => {
    expect(renderToStaticMarkup(<Probe path="/api/v1/room" />)).toContain('data-state="waiting"');
    remember('/api/v1/room', { n: 7 });
    const again = renderToStaticMarkup(<Probe path="/api/v1/room" />);
    expect(again).toContain('data-state="drawn"');
    expect(again).toContain('>7<');
    // Another path knows nothing of it.
    expect(renderToStaticMarkup(<Probe path="/api/v1/feed" />)).toContain('data-state="waiting"');
  });

  it('is forgotten when the player changes', () => {
    remember('/api/v1/room', { n: 7 });
    forget();
    expect(renderToStaticMarkup(<Probe path="/api/v1/room" />)).toContain('data-state="waiting"');
  });

  it('refuses an answer asked for before the player changed', () => {
    const askedIn = sittingNow();
    forget();
    remember('/api/v1/coupons', { n: 7 }, askedIn);
    expect(renderToStaticMarkup(<Probe path="/api/v1/coupons" />)).toContain('data-state="waiting"');
  });

  it('never keeps the staff desk or the inbox', () => {
    for (const path of ['/api/v1/staff/drops', '/api/v1/notifications']) {
      remember(path, { n: 7 });
      expect(renderToStaticMarkup(<Probe path={path} />), path).toContain('data-state="waiting"');
    }
  });

  it('holds a bounded number of screens, dropping the oldest', () => {
    for (let i = 0; i < 80; i += 1) remember(`/api/v1/p/${i}`, { n: i });
    expect(renderToStaticMarkup(<Probe path="/api/v1/p/0" />)).toContain('data-state="waiting"');
    expect(renderToStaticMarkup(<Probe path="/api/v1/p/79" />)).toContain('data-state="drawn"');
  });
});
