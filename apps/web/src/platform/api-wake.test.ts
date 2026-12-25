// What a screen shows when a tab of the iPhone app comes back and its page asks the server again.
import { afterEach, describe, expect, it } from 'vitest';
import { forget, remember, settle } from './api';

const PATH = '/api/v1/shop';
const lost = { path: PATH, askedIn: 0, data: null, error: 'No connection.', status: 0 };
const list = { path: PATH, askedIn: 0, data: ['a frame'], error: '', status: 200 };

describe('asking again when a tab comes back', () => {
  afterEach(() => forget());

  it('a lost connection keeps what is on screen', () => {
    expect(settle(list, lost, true)).toBe(list);
  });

  it('a lost connection keeps what the last visit knew, too', () => {
    remember(PATH, ['a frame']);
    expect(settle(null, lost, true)).toBeNull();
  });

  it('a page still waiting for its first answer says the connection is lost', () => {
    expect(settle<string[]>(null, lost, true)).toBe(lost);
    expect(settle<string[]>(lost, lost, true)).toBe(lost);
    // What another path answered is not something to keep.
    expect(settle({ ...list, path: '/api/v1/locker' }, lost, true)).toBe(lost);
  });

  it('an answer always shows, and so does a loss the player asked into', () => {
    expect(settle(lost, list, true)).toBe(list);
    expect(settle(list, lost, false)).toBe(lost);
  });
});
