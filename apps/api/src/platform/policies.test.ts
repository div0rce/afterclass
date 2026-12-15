// Policy versions (docs/SENTINEL.md §2): the same content always gives the same version, any change gives
// a new one, and the legacy version the migration stored is exactly the one the code names.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEGACY_DECISIONS, LEGACY_REPORTS, POLICY_NAMES, canonical, currentPolicies, versionOf } from './policies.js';
import { UCompute } from '../services/ucompute.js';

const MIGRATION = readFileSync(new URL('../../../../packages/db/prisma/migrations/20261230090000_sentinel/migration.sql', import.meta.url), 'utf8');
const sidecar = (chatModel: string, timeoutMs?: number) => new UCompute({ url: 'http://127.0.0.1:8192', chatModel, ...(timeoutMs ? { timeoutMs } : {}) });

describe('a policy version', () => {
  it('is named by its policy and the start of a SHA-256 of its canonical content', () => {
    const v = versionOf('names', { b: [1, 2], a: { y: 1, x: 2 } });
    expect(v.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(v.id).toBe(`names@${v.hash.slice(0, 12)}`);
    // Key order is not content: canonical JSON sorts keys at every depth; array order is content.
    expect(canonical({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
    expect(versionOf('names', { a: { x: 2, y: 1 }, b: [1, 2] })).toEqual(v);
    expect(versionOf('names', { a: { x: 2, y: 1 }, b: [2, 1] }).id).not.toBe(v.id);
    // The same content under another policy's name is another version.
    expect(versionOf('pulse', v.content).id).not.toBe(v.id);
  });

  it('covers every policy this server runs, the pre-screen only with UCompute on, and its model is part of it', () => {
    expect(currentPolicies().map((p) => p.name)).toEqual(POLICY_NAMES.filter((n) => n !== 'prescreen'));
    const on = currentPolicies(sidecar('chat-a'));
    expect(on.map((p) => p.name)).toEqual([...POLICY_NAMES]);
    expect(new Set(on.map((p) => p.id)).size).toBe(on.length);
    const prescreen = (m: string) => currentPolicies(sidecar(m)).find((p) => p.name === 'prescreen')?.id;
    expect(prescreen('chat-a')).toBe(prescreen('chat-a'));
    expect(prescreen('chat-b')).not.toBe(prescreen('chat-a'));
    // So is the answer budget it actually runs with, when a setting overrides the constant.
    expect(currentPolicies(sidecar('chat-a', 900)).find((p) => p.name === 'prescreen')?.id).not.toBe(prescreen('chat-a'));
    // Everything else does not depend on UCompute.
    expect(on.filter((p) => p.name !== 'prescreen')).toEqual(currentPolicies());
  });

  it('hashes the rules code of the @quad policies, so a logic change is a new version', () => {
    for (const p of currentPolicies(sidecar('chat-a'))) {
      expect((p.content as { code?: unknown }).code, p.name).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('pins the legacy versions stored by the migration: same id, hash and content', () => {
    expect(LEGACY_DECISIONS.id).toBe('next-baseline@3bda3a1f2cfd');
    for (const legacy of [LEGACY_DECISIONS, LEGACY_REPORTS]) {
      const row = new RegExp(`'${legacy.id}', '${legacy.name}', '${legacy.hash}',\\s*'(\\{.*\\})'::jsonb`).exec(MIGRATION);
      expect(row, legacy.id).not.toBeNull();
      expect(JSON.parse(row?.[1] ?? 'null'), legacy.id).toEqual(legacy.content);
    }
    // And it is the column's default, so a rolled-back app keeps writing resolvable decisions.
    expect(MIGRATION).toContain(`DEFAULT ARRAY['${LEGACY_DECISIONS.id}']`);
  });
});
