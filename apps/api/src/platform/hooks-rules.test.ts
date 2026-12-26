// The list of hooks against the bans (ADR-0044, docs/HOOKS.md). This is the check that fails a pull request
// in which something that picks for players could pick a pattern that is never built.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { feed, platform } from '@quad/core';

const ROOT = new URL('../../../../', import.meta.url);
const text = (path: string): string => readFileSync(new URL(path, ROOT), 'utf8');
const good = platform.NEXT_HOOKS.plus_offer;

describe('the bans', () => {
  const broken: Readonly<Record<platform.BannedId, Partial<platform.Hook>>> = {
    'paid-chance': { chance: 'money' },
    'made-up-number': { numbers: 'made_up' },
    'hidden-ad': { ad: 'passed_off' },
    'aimed-at-minors': { under18: 'same' },
    'bought-power': { prize: 'power' },
    'cash-prize': { prize: 'cash' },
    'no-way-out': { stop: 'nothing' },
  };

  it('each catch their own pattern, on a hook that was fine without it', () => {
    expect(platform.bannedBy(good)).toBeNull();
    expect(Object.keys(broken).sort()).toEqual(platform.BANNED.map((b) => b.id).sort());
    for (const [id, over] of Object.entries(broken)) expect(platform.bannedBy({ ...good, ...over }), id).toBe(id);
  });

  it('are broken by nothing on the list', () => {
    expect(platform.HOOKS.filter((h) => platform.bannedBy(h.hook)).map((h) => h.id)).toEqual([]);
  });

  it('stop the brain at the moment it picks, whatever the move is worth', () => {
    const player: platform.BrainPlayer = { here: 5, possible: 14, ignored: 0, paidLately: false };
    const offer: platform.Candidate = { action: 'plus_offer', eligible: true, score: 1, why: 'open' };
    expect(platform.brainRule(offer, 'quiet', player)).toBeNull();
    for (const [id, over] of Object.entries(broken)) {
      expect(platform.brainRule(offer, 'quiet', player, { ...platform.NEXT_HOOKS, plus_offer: { ...good, ...over } })).toBe(`never built: ${id}`);
    }
  });
});

describe('the list', () => {
  it('holds everything a machine can pick from', () => {
    expect(Object.keys(platform.NEXT_HOOKS).sort()).toEqual([...platform.NEXT_ACTIONS].sort());
    expect(Object.keys(platform.MIX_HOOKS).sort()).toEqual([...feed.MIX_KINDS].sort());
    expect(Object.keys(platform.WINBACK_HOOKS).sort()).toEqual([...platform.WINBACK_KINDS].sort());
    expect(Object.keys(platform.JUDGED_HOOKS).sort()).toEqual([...platform.JUDGED].sort());
  });

  it('holds everything that writes to a player: a new sender needs a hook first', () => {
    // Each file here that sends an email, a push or a text, and the hook it is.
    const senders: Readonly<Record<string, string>> = {
      'daily.ts': 'fixed.daily', 'plus.ts': 'fixed.plus', 'releases.ts': 'fixed.release', 'rivals.ts': 'fixed.rival', 'schools.ts': 'fixed.school', 'winback.ts': 'winback.leaving', 'texts/messages.ts': 'fixed.text',
    };
    const dir = 'apps/api/src/platform/';
    const files = readdirSync(new URL(dir, ROOT), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
    const sends = files.filter((f) => /\b(renderEmail|push\.notify)\(|\bemail\(\w+, secret,|\): TextDraft\b/.test(text(dir + f)));
    expect(sends.sort()).toEqual(Object.keys(senders).sort());
    const ids = new Set(platform.HOOKS.map((h) => h.id));
    for (const [file, id] of Object.entries(senders)) expect(ids.has(id), file).toBe(true);
  });

  it('names a test that exists for every hook', () => {
    for (const { id, hook } of platform.HOOKS) expect(existsSync(new URL(hook.proof, ROOT)), `${id}: ${hook.proof}`).toBe(true);
  });

  it('is the table in docs/HOOKS.md', () => {
    const word = { same: 'Same as anyone', unaimed: 'In turn, never aimed', out: 'Never if under 18, never aimed if unknown' } as const;
    const stop = { pass: 'Pass it by', setting: 'Settings, or the link in it', cancel: 'Cancel', nothing: 'Cannot' } as const;
    const rows = platform.HOOKS.map(({ id, hook }) => `| \`${id}\` | ${hook.does} | ${hook.sells ? 'Yes' : hook.ad === 'labelled' ? 'A shop paid, and it says so' : 'No'} | ${hook.personal ? 'Yes' : 'No'} | ${word[hook.under18]} | ${stop[hook.stop]} |`);
    const banned = platform.BANNED.map((b) => `| \`${b.id}\` | ${b.says} | ${b.from} |`);
    const doc = text('docs/HOOKS.md');
    for (const row of [...rows, ...banned]) expect(doc).toContain(row);
    expect(doc.match(/^\| `[a-z]+\.[a-z_]+` \|/gm)?.length).toBe(rows.length);
  });
});

describe('the brain, over every screen it can meet', () => {
  it('never takes a move that is not on offer, sells over a game, or sells to somebody who paid or passed', () => {
    const rich: platform.BrainLearned = {
      counts: ['play', 'quiet'].flatMap((situation) => platform.NEXT_ACTIONS.map((action) => ({ situation, action, days: 1_000, followed: 900, back: platform.isOfferAction(action) ? 990 : 10, payments: 900, cents: 900_000_00 }))),
      visitDays: 1_000, visitCents: 900_000_00,
    };
    const others = platform.NEXT_ACTIONS.filter((a) => a !== 'none');
    for (let screen = 0; screen < 2 ** others.length; screen += 1) {
      const candidates = others.map((action, i): platform.Candidate => ({ action, eligible: (screen & (1 << i)) !== 0, score: 1, why: 'here' }));
      const eligible = new Set(candidates.filter((c) => c.eligible).map((c) => c.action));
      for (const player of [{ here: 7, possible: 14, ignored: 0, paidLately: false }, { here: 7, possible: 14, ignored: 3, paidLately: false }, { here: 7, possible: 14, ignored: 0, paidLately: true }]) {
        for (const seed of [1, 2]) {
          const { action } = platform.think({ candidates, learned: rich, player, seed, explore: true });
          if (action === 'none') continue;
          expect(eligible.has(action)).toBe(true);
          expect(platform.bannedBy(platform.NEXT_HOOKS[action])).toBeNull();
          if (platform.isOfferAction(action)) {
            expect([eligible.has('territory') || eligible.has('play_quad'), player.ignored >= platform.BRAIN_REST_AFTER, player.paidLately]).toEqual([false, false, false]);
          }
        }
      }
    }
  });
});
