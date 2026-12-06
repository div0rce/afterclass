import { describe, expect, it } from 'vitest';
import { logLine } from './guild-ui';

const at = '2026-12-02T12:00:00.000Z';

describe('logLine', () => {
  it('says in words what the platform move did to Quad guild members', () => {
    expect(logLine({ type: 'member_carried_over', at, target: 'ana' })).toBe('@ana came over from Quad’s guilds');
    expect(logLine({ type: 'membership_kept_as_history', at, target: 'ben' })).toBe('@ben was in this guild on Quad and moved on to another');
  });

  it('never shows a raw type for a known entry', () => {
    for (const type of ['created', 'joined', 'left', 'suspended', 'member_carried_over', 'membership_kept_as_history']) {
      expect(logLine({ type, at, actor: 'ana', target: 'ben' })).not.toBe(type);
    }
  });
});
