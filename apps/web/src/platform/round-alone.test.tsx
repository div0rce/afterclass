// The page the iPhone app's feed holds in a card (docs/IOS.md §1n): what the app may ask it to show.
import { describe, expect, it } from 'vitest';
import { readShow } from './round-alone';

describe('what the app asks the round page for', () => {
  it('is a game that has a round, and the card it is for', () => {
    expect(readShow({ id: 'news round:0', game: 'bus' })).toEqual({ id: 'news round:0', game: 'bus', moment: null });
    expect(readShow({ id: 'mix a', game: 'exam', moment: 'm1', sound: false })).toEqual({ id: 'mix a', game: 'exam', moment: 'm1' });
  });
  it('is nothing when it names none, or none we have', () => {
    for (const odd of [undefined, null, {}, { id: 'x' }, { id: 'x', game: 'daily' }, { game: 'constructor' }, 'bus', 7]) expect(readShow(odd)).toBeNull();
  });
});
