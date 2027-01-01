import { describe, expect, it } from 'vitest';
import { STEPS, openBeforeSetup, setupAddress, stepAt, stepsFor, unfinished } from './setup';

describe('who still has first run ahead of them', () => {
  it('is an account that has not finished it, or that is still under the name it was created with', () => {
    expect(unfinished({ onboarded: false, handle: 'user_0123456789', ageLine: true })).toBe(true);
    expect(unfinished({ onboarded: false, handle: 'ana', ageLine: true })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'user_0a1b2c', ageLine: true })).toBe(true);
    expect(unfinished({ onboarded: true, handle: 'ana', ageLine: true })).toBe(false);
    // And one from before the 18 and over line, which it has not been past.
    expect(unfinished({ onboarded: true, handle: 'ana', ageLine: false })).toBe(true);
    // A name that only starts like the placeholder is a name somebody picked.
    expect(unfinished({ onboarded: true, handle: 'user_friendly', ageLine: true })).toBe(false);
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
  const all = { phone: true };

  it('are all of them for a new account, less a phone no code can be texted to', () => {
    expect(stepsFor({ onboarded: false, named: false, ageLine: true }, all)).toEqual(['name', 'class', 'look', 'phone', 'room']);
    expect(stepsFor({ onboarded: false, named: true, ageLine: true }, all)).toEqual(['name', 'class', 'look', 'phone', 'room']);
    expect(stepsFor({ onboarded: false, named: true, ageLine: true }, { phone: false })).toEqual(['name', 'class', 'look', 'room']);
  });

  it('teach no game: each explains itself the first time it is opened', () => {
    expect([...STEPS]).toEqual(['line', 'name', 'class', 'look', 'phone', 'room']);
  });

  it('begin with the 18 and over line for an account from before there was one, whatever else it owes', () => {
    expect(stepsFor({ onboarded: true, named: true, ageLine: false }, { phone: false })).toEqual(['line']);
    expect(stepsFor({ onboarded: true, named: false, ageLine: false }, all)).toEqual(['line', 'name', 'phone']);
    // Whoever is still on the way in goes past it on the email or the class step.
    expect(stepsFor({ onboarded: false, named: true, ageLine: false }, all)).not.toContain('line');
  });

  it('are only what is missing for an account that finished first run before a name was asked for', () => {
    expect(stepsFor({ onboarded: true, named: false, ageLine: true }, all)).toEqual(['name', 'phone']);
    expect(stepsFor({ onboarded: true, named: false, ageLine: true }, { phone: false })).toEqual(['name']);
    expect(stepsFor({ onboarded: true, named: true, ageLine: true }, all)).toEqual(['phone']);
    expect(stepsFor({ onboarded: true, named: true, ageLine: true }, { phone: false })).toEqual([]);
  });
});

describe('the step that is showing', () => {
  const fresh = stepsFor({ onboarded: false, named: false, ageLine: true }, { phone: true });
  const owes = { ageLine: true, named: true, phoneVerified: false, answered: false };

  it('is the name until one is picked, whatever a stale tab remembers', () => {
    for (const at of [null, 'class', 'phone', 'friends', 'room', 'nonsense']) expect(stepAt(fresh, at, { ...owes, named: false }), String(at)).toBe('name');
  });

  it('is where the tab left off, or just after the name', () => {
    expect(stepAt(fresh, null, { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('class');
    expect(stepAt(fresh, 'look', { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('look');
    expect(stepAt(fresh, 'room', { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('room');
  });

  it('is never past a class that is not answered or a phone that is not verified', () => {
    expect(stepAt(fresh, 'room', owes)).toBe('class');
    expect(stepAt(fresh, 'room', { ...owes, answered: true })).toBe('phone');
    expect(stepAt(fresh, 'look', { ...owes, answered: true })).toBe('look');
  });

  it('goes on from a phone step that is gone because the number is verified', () => {
    const verified = stepsFor({ onboarded: false, named: true, ageLine: true }, { phone: false });
    expect(stepAt(verified, 'phone', { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('room');
  });

  it.each(['friends', 'daily'])('goes on after the phone for a browser left on the %s step, which first run used to have', (gone) => {
    expect(stepAt(fresh, gone, { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('room');
    expect(stepAt(stepsFor({ onboarded: false, named: true, ageLine: true }, { phone: false }), gone, { ageLine: true, named: true, phoneVerified: true, answered: true })).toBe('room');
  });

  it('is the 18 and over line before anything else an account is back for', () => {
    const back = stepsFor({ onboarded: true, named: false, ageLine: false }, { phone: true });
    expect(stepAt(back, 'phone', { ageLine: false, named: false, phoneVerified: false, answered: false })).toBe('line');
    expect(stepAt(back, null, { ageLine: true, named: false, phoneVerified: false, answered: false })).toBe('name');
  });

  it('asks an account back for its name and phone for the name first, then the phone, and never its class', () => {
    const back = stepsFor({ onboarded: true, named: false, ageLine: true }, { phone: true });
    // It never answered the class step, which was added after it finished: not asked now.
    expect(stepAt(back, null, { ageLine: true, named: false, phoneVerified: false, answered: false })).toBe('name');
    expect(stepAt(back, 'phone', { ageLine: true, named: false, phoneVerified: false, answered: false })).toBe('name');
    expect(stepAt(back, 'phone', { ageLine: true, named: true, phoneVerified: false, answered: false })).toBe('phone');
    expect(stepAt(back, null, { ageLine: true, named: true, phoneVerified: false, answered: false })).toBe('phone');
    // Back for its name alone: the name step stays up while the page leaves.
    expect(stepAt(['name'], 'phone', { ageLine: true, named: true, phoneVerified: true, answered: false })).toBe('name');
    // Back for its phone alone.
    expect(stepAt(['phone'], null, { ageLine: true, named: true, phoneVerified: false, answered: false })).toBe('phone');
  });

  it('is always one of the steps the account is asked', () => {
    const either = [true, false];
    for (const onboarded of either) for (const named of either) for (const ageLine of either) for (const phone of either) {
      const steps = stepsFor({ onboarded, named, ageLine }, { phone });
      if (steps.length === 0) continue;
      for (const at of [null, ...STEPS, 'nonsense']) for (const phoneVerified of either) for (const answered of either) {
        const step = stepAt(steps, at, { ageLine, named, phoneVerified, answered });
        expect(steps, `${JSON.stringify({ onboarded, named, ageLine, phone, at, phoneVerified, answered })} showed ${step}`).toContain(step);
      }
    }
  });
});
