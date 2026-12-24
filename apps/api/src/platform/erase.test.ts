// Deleting an account names what happens to every column that points at one (docs/PRIVACY.md §6).
// A new table that holds a player's data fails here until `ERASE_PLAN` says: deleted, or kept.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ERASE_PLAN, erasedEmail } from '@quad/db';

const schema = readFileSync(new URL('../../../../packages/db/prisma/schema.prisma', import.meta.url), 'utf8');

/** Every `Model.field` whose relation targets User, read from the schema. */
function columnsPointingAtUser(): string[] {
  const out: string[] = [];
  let model = '';
  for (const line of schema.split('\n')) {
    const opened = /^model (\w+) \{/.exec(line);
    if (opened) model = opened[1] ?? '';
    if (model === 'User' || !/^\s+\w+\s+User\??\s+@relation\(/.test(line)) continue;
    const fields = /fields: \[([^\]]+)\]/.exec(line)?.[1] ?? '';
    for (const field of fields.split(',')) out.push(`${model}.${field.trim()}`);
  }
  return out.sort();
}

describe('the plan for deleting an account', () => {
  it('names every column that points at an account, and no column that does not exist', () => {
    expect(Object.keys(ERASE_PLAN).sort()).toEqual(columnsPointingAtUser());
  });

  it('finds the columns at all (the schema reader is not silently empty)', () => {
    expect(columnsPointingAtUser().length).toBeGreaterThan(60);
    expect(columnsPointingAtUser()).toContain('LedgerEntry.userId');
  });

  it('keeps the records other players and the books depend on', () => {
    for (const column of ['LedgerEntry.userId', 'Wallet.userId', 'Pixel.ownerUserId', 'PixelEvent.actorUserId', 'StaffAction.actorId', 'ModerationAction.actorUserId', 'TextConsent.userId', 'RpsEntry.userId', 'EventEntry.userId']) {
      expect(ERASE_PLAN[column], column).toBe('keep');
    }
  });

  it('gives a deleted account an address no mail can reach and no campus owns', () => {
    expect(erasedEmail('abc')).toBe('deleted-abc@deleted.invalid');
  });
});
