import { describe, expect, it } from 'vitest';
import { STEPS, openBeforeSetup, setupAddress, stepAt, stepsFor, unfinished } from './setup';

describe('who still has first run ahead of them', () => {
  it('is an account that has not finished it, or that is still under the name it was created with', () => {
    expect(unfinished({ onboarded: false, handle: 'user_0123456789' })).toBe(true);
    expect(unfinished({ onboarded: false, handle: 'ana' })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'user_0a1b2c' })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'ana' })).toBe(false);
    // A name that only starts like the placeholder is a name somebody picked.
    expect(unfinished({ onboarded: true, handle: 'user_friendly' })).toBe(false);
  });
});

describe('what stays open before first run is finished', () => {
  it('is first run, signing in, the settings and what anyone may read', () => {
    for (const path of ['/start', '/signin', '/settings', '/privacy', '/terms', '/unsubscribe', '/partners', '/schools', '/schools/confirm', '/policy']) expect(openBeforeSetup(path), path).toBe(true);
  });

  it('is nothing a player plays, owns or is seen in', () => {
    for (const path of ['/', '/feed', '/arcade', '/daily', '/rps', '/you', '/room', '/guilds', '/drops', '/d/abc', '/scores', '/friends', '/store', '/u/ana', '/canvas', '/archives', '/starts']) expect(openBeforeSetup(path), path).toBe(false);
  });
});

describe('the way back to first run', () => {
  it('returns to the page it was opened from, query and all', () => {
    expect(setupAddress('/feed')).toBe('/start?next=%2Ffeed');
    expect(setupAddress('/d/abc?utm_source=tag')).toBe('/start?next=%2Fd%2Fabc%3Futm_source%3Dtag');
  });

  it('names no page when there is none to return to', () => {
    expect(setupAddress('/')).toBe('/start');
    expect(setupAddress('https://elsewhere.example/')).toBe('/start');
  });
});

describe('the steps an account is asked', () => {
  const all = { phone: true, daily: true };

  it('are all of them for a new account, less a phone no code can be texted to and a daily that is off', () => {
    expect(stepsFor({ onboarded: false, named: false }, all)).toEqual([...STEPS]);
    expect(stepsFor({ onboarded: false, named: true }, { phone: false, daily: true })).toEqual(['name', 'class', 'look', 'daily', 'room']);
    expect(stepsFor({ onboarded: false, named: true }, { phone: true, daily: false })).toEqual(['name', 'class', 'look', 'phone', 'room']);
  });

  it('are only what is missing for an account that finished first run before a name was asked for', () => {
    expect(stepsFor({ onboarded: true, named: false }, all)).toEqual(['name', 'phone']);
    expect(stepsFor({ onboarded: true, named: false }, { phone: false, daily: true })).toEqual(['name']);
    expect(stepsFor({ onboarded: true, named: true }, all)).toEqual(['phone']);
    expect(stepsFor({ onboarded: true, named: true }, { phone: false, daily: true })).toEqual([]);
  });
});

describe('the step that is showing', () => {
  const fresh = stepsFor({ onboarded: false, named: false }, { phone: true, daily: true });
  const owes = { named: true, phoneVerified: false, answered: false };

  it('is the name until one is picked, whatever a stale tab remembers', () => {
    for (const at of [null, 'class', 'phone', 'friends', 'room', 'nonsense']) expect(stepAt(fresh, at, { ...owes, named: false }), String(at)).toBe('name');
  });

  it('is where the tab left off, or just after the name', () => {
    expect(stepAt(fresh, null, { named: true, phoneVerified: true, answered: true })).toBe('class');
    expect(stepAt(fresh, 'look', { named: true, phoneVerified: true, answered: true })).toBe('look');
    expect(stepAt(fresh, 'room', { named: true, phoneVerified: true, answered: true })).toBe('room');
  });

  it('is never past a class that is not answered or a phone that is not verified', () => {
    expect(stepAt(fresh, 'room', owes)).toBe('class');
    expect(stepAt(fresh, 'room', { ...owes, answered: true })).toBe('phone');
    expect(stepAt(fresh, 'look', { ...owes, answered: true })).toBe('look');
  });

  it('goes on from a phone step that is gone because the number is verified', () => {
    const verified = stepsFor({ onboarded: false, named: true }, { phone: false, daily: true });
    expect(stepAt(verified, 'phone', { named: true, phoneVerified: true, answered: true })).toBe('daily');
  });

  it('goes on after the phone for a browser left on the friends step, which first run used to end with', () => {
    expect(stepAt(fresh, 'friends', { named: true, phoneVerified: true, answered: true })).toBe('daily');
    expect(stepAt(stepsFor({ onboarded: false, named: true }, { phone: false, daily: false }), 'friends', { named: true, phoneVerified: true, answered: true })).toBe('room');
  });

  it('asks an account back for its name and phone for the name first, then the phone, and never its class', () => {
    const back = stepsFor({ onboarded: true, named: false }, { phone: true, daily: true });
    // It never answered the class step, which was added after it finished: not asked now.
    expect(stepAt(back, null, { named: false, phoneVerified: false, answered: false })).toBe('name');
    expect(stepAt(back, 'phone', { named: false, phoneVerified: false, answered: false })).toBe('name');
    expect(stepAt(back, 'phone', { named: true, phoneVerified: false, answered: false })).toBe('phone');
    expect(stepAt(back, null, { named: true, phoneVerified: false, answered: false })).toBe('phone');
    // Back for its name alone: the name step stays up while the page leaves.
    expect(stepAt(['name'], 'phone', { named: true, phoneVerified: true, answered: false })).toBe('name');
    // Back for its phone alone.
    expect(stepAt(['phone'], null, { named: true, phoneVerified: false, answered: false })).toBe('phone');
  });

  it('is always one of the steps the account is asked', () => {
    const either = [true, false];
    for (const onboarded of either) for (const named of either) for (const phone of either) for (const daily of either) {
      const steps = stepsFor({ onboarded, named }, { phone, daily });
      if (steps.length === 0) continue;
      for (const at of [null, ...STEPS, 'nonsense']) for (const phoneVerified of either) for (const answered of either) {
        const step = stepAt(steps, at, { named, phoneVerified, answered });
        expect(steps, `${JSON.stringify({ onboarded, named, phone, daily, at, phoneVerified, answered })} showed ${step}`).toContain(step);
      }
    }
  });
});
