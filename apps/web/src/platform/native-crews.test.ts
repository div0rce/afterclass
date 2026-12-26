// Crews in the iPhone app (apps/ios/Afterclass/Crews.swift and CrewPage.swift, docs/IOS.md §1a) against the
// site's: an emblem's shapes, colors and patterns are written for it from core, the rules and the log's words are
// compared in Checks/CrewChecks.swift, and the screens have the site's words. After changing one, run
// `npx vitest run src/platform/native-crews.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';
import { SWATCHES, VISIBILITY, colorName, logLine, overlapLine, trophyLine } from './guild-ui';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const app = read('../../../ios/Afterclass/Crews.swift') + read('../../../ios/Afterclass/CrewPage.swift');
const site = read('../app/(platform)/guilds/page.tsx') + read('../app/(platform)/guilds/[slug]/page.tsx') + read('./guild-ui.tsx');
const art = read('../../../ios/Afterclass/Art.swift');
const item = read('../../../ios/Afterclass/Item.swift');

describe('crews in the iPhone app', () => {
  it('has the site\'s emblems', async () => {
    const list = (values: readonly string[]): string => values.map((v) => JSON.stringify(v)).join(', ');
    const { shape, fg, bg, pattern } = platform.DEFAULT_GUILD_EMBLEM;
    const file = [
      '// Written from the site\'s crew emblems by apps/web/src/platform/native-crews.test.ts. Do not edit: change them',
      '// there, then run that test with `-u`.',
      '',
      'enum CrewLooks {',
      `    static let shapes = [${list(platform.GUILD_SHAPES)}]`,
      `    static let patterns = [${list(platform.GUILD_PATTERNS)}]`,
      '    /// `level` is the crew level that unlocks the color.',
      '    static let colors: [(key: String, name: String, level: Int)] = [',
      ...SWATCHES.map(({ color, level }) => `        ("${color}", "${colorName(color)}", ${level}),`),
      '    ]',
      `    static let first = (shape: "${shape}", fg: "${fg}", bg: "${bg}", pattern: "${pattern}")`,
      '    /// Who can join.',
      '    static let doors: [(key: String, label: String, detail: String, short: String)] = [',
      ...VISIBILITY.map((v) => `        (${list([v.value, v.label, v.detail, v.short])}),`),
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(file).toMatchFileSnapshot('../../../ios/Afterclass/Rules/CrewLooks.swift');
  });

  it('can draw every one of them', () => {
    for (const shape of platform.GUILD_SHAPES) expect(art, shape).toContain(`"${shape}": [`);
    // A plain banner is the one pattern with nothing to draw over its color.
    for (const pattern of platform.GUILD_PATTERNS) if (pattern !== 'solid') expect(item, pattern).toContain(`case "${pattern}":`);
  });

  it('lets a role do, and says in the log, what the site does', async () => {
    const all = { invite: true, approve: true, kick: true, edit: true };
    const none = { invite: false, approve: false, kick: false, edit: false };
    const can = [undefined, 'member', 'officer', 'owner'].flatMap((role) =>
      [all, none, platform.DEFAULT_GUILD_PERMISSIONS].flatMap((permissions) =>
        (['invite', 'approve', 'kick', 'edit'] as const).map((what) => ({ role, permissions, what, can: platform.guildCan(role as platform.GuildRole | undefined, permissions, what) })),
      ),
    );
    const types = [...site.matchAll(/^ {4}case '(\w+)':$/gm)].map((m) => m[1] ?? '');
    expect(types).toHaveLength(14);
    const log = types.flatMap((type) => [{ type, actor: 'ada', target: 'bo' }, { type, actor: 'ada', target: 'ada' }, { type }].map((entry) => ({ ...entry, line: logLine({ ...entry, at: '' }) })));
    const answers = {
      can,
      xp: [1, 2, 3, 4, 5, 6, 7].map(platform.guildLevelXp),
      log,
      overlap: [[0, 0], [1, 1], [4, 1], [6, 3]].map(([days = 0, games = 0]) => ({ days, games, line: overlapLine({ sharedDays: days, sharedGames: games }) })),
      weeks: ['2026-11-23T00:00:00.000Z', '2025-12-29T00:00:00.000Z'].map((at) => ({ at, title: trophyLine({ kind: 'week', rank: 1, at }).title })),
    };
    await expect(`${JSON.stringify(answers, null, 1)}\n`).toMatchFileSnapshot('../../../ios/Checks/crews.json');
  });

  it('says the site\'s words', () => {
    for (const words of [
      'Let crews find me', ' any time.', 'Leave your crew to join', 'Invitation declined.', 'Search crews by name or tag', 'No crews yet', 'Start the first one', 'Start the crew', 'What you are about (optional)', 'Who can join',
      'No crew at this address', 'It may have been disbanded.', 'See every crew', 'Leave this crew?', 'Your points this week stop counting for it. You can join another crew straight away.',
      'The crew closes and its tag is freed. This cannot be undone.', 'To leave without closing it, hand the crew to a member first.', 'You are in another crew', 'Accept invitation', 'Cancel request', 'Asked. An officer will answer.',
      'A moderator suspended this crew.', 'They become the owner. You stay on as an officer, and only they can hand it back.', 'They leave the roster and are told. They can ask to join again.',
      'Invite players', 'Approve requests to join', 'Remove members', 'Change the description and the emblem', 'Invited, not answered (', 'Crew log', 'Challenge met', 'Challenge missed', 'Report crew',
    ]) {
      expect(site, words).toContain(words);
      expect(app, words).toContain(words);
    }
  });

  it('asks the server for what the site does', () => {
    // The method and the path, with a star for whatever stands for a crew or a player.
    const calls = (text: string): string[] => {
      const found = [...text.matchAll(/["'](POST|PUT|PATCH|DELETE)["'], (?:[`"']([^`"']+)[`"']|base\b)/g)];
      const plain = (path: string): string => path.replace(/\$\{[^}]*\}|\\\((?:[^()]|\([^()]*\))*\)/g, '*').replace('/api/v1/guilds/*', '*');
      return [...new Set(found.map((m) => `${m[1]} ${m[2] ? plain(m[2]) : '*'}`))].sort();
    };
    expect(calls(site).length).toBeGreaterThan(14);
    expect(calls(app)).toEqual(calls(site));
  });
});
