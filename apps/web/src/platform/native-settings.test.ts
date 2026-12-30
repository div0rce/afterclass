// Settings in the iPhone app (apps/ios/Afterclass/Settings.swift and Texts.swift, docs/IOS.md §1a) against the
// site's: the words a player agrees to are written for it from core, every switch the site has is there, and what
// is said is the site's. After changing one, run `npx vitest run src/platform/native-settings.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { platform } from '@quad/core';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const app = read('../../../ios/Afterclass/Settings.swift') + read('../../../ios/Afterclass/Texts.swift');
const site = read('../app/(platform)/settings/page.tsx') + read('./texts.tsx');

describe('Settings in the iPhone app', () => {
  it('asks for texts in the words that were agreed to', async () => {
    const kinds = platform.TEXT_CATEGORIES.map((key) => `        (${[key, platform.TEXT_CATEGORY_INFO[key].label, platform.TEXT_CATEGORY_INFO[key].about].map((s) => JSON.stringify(s)).join(', ')}),`);
    const file = [
      '// Written from packages/core/src/platform/index.ts by apps/web/src/platform/native-settings.test.ts. Do not edit:',
      '// change it there, then run that test with `-u`.',
      '',
      'enum TextWords {',
      `    static let version = ${platform.TEXT_DISCLOSURE.version}`,
      `    static let disclosure = ${JSON.stringify(platform.TEXT_DISCLOSURE.text)}`,
      '    static let kinds: [(key: String, label: String, about: String)] = [',
      ...kinds,
      '    ]',
      '}',
      '',
    ].join('\n');
    await expect(file).toMatchFileSnapshot('../../../ios/Afterclass/Rules/TextWords.swift');
    expect(app).toContain('Text(TextWords.disclosure)');
    expect(app).toContain('.number(TextWords.version)');
  });

  it('has every choice the site has', () => {
    for (const key of platform.MAIL_SWITCHES) {
      expect(app).toContain(`key: "${key}"`);
      const words = new RegExp(`key: '${key}',\\s+label: '([^']+)'`).exec(site)?.[1];
      expect(words, key).toBeTruthy();
      expect(app).toContain(`label: "${words}"`);
    }
    const choices = [...site.matchAll(/value: '(\w+)', label: '([^']+)', detail: '([^']+)'/g)];
    expect(choices).toHaveLength(9);
    for (const [, value, label] of choices) {
      expect(app).toContain(`"${value}"`);
      expect(app).toContain(`"${label}"`);
    }
    for (const rule of ['profileVisibility', 'friendRequestPolicy', 'activityVisibility']) expect(app).toContain(`Rule(id: "${rule}"`);
  });

  it('asks the server for the same things', () => {
    const asked = (text: string): string[] => [...new Set([...text.matchAll(/["']((?:GET|POST|PUT|PATCH|DELETE))["'],\s*["'](\/api\/v1\/[^"']+)["']/g)].map((m) => `${m[1]} ${m[2]}`))].sort();
    expect(asked(app).filter((one) => one !== 'DELETE /api/v1/push')).toEqual(asked(site));
  });

  it('says the site\'s words', () => {
    for (const words of [
      'Deletes your email, username, room, friends, daily games and settings, and ends Afterclass+.', 'What stays and why', 'to delete it for good', 'Delete my account',
      'Your email address and phone number are never shown to other players, whatever you choose here.', 'Sign out everywhere', 'Hide me from the feed',
      'Tailor my feed to what I play', 'Reset my feed', 'Your feed is reset.', 'is taken. Try another.', 'This number replied STOP, so every text is off.',
      'US numbers only. We text a 6-digit code to check the number is yours.', 'It works for 10 minutes. Never share it with anyone.', 'Number removed. Every text is off.',
      'Rival emails are on.', 'No more rival emails.', 'No more new-game alerts.', 'Tell me when a new game comes out',
    ]) {
      expect(site, words).toContain(words);
      expect(app, words).toContain(words);
    }
  });
});
