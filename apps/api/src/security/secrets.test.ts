import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, keyIdOf, keyringFromEnv, rotate } from './secrets.js';

const k1 = randomBytes(32).toString('base64');
const k2 = randomBytes(32).toString('base64');
const ring = (keys: string, active: string) => keyringFromEnv({ SECRETS_KEYRING: keys, SECRETS_ACTIVE_KEY_ID: active })!;

describe('secrets at rest', () => {
  it('round-trips, with a fresh IV each time and the key id in the value', () => {
    const r = ring(`k1:${k1}`, 'k1');
    const a = encryptSecret(r, 'oauth-token-ü');
    const b = encryptSecret(r, 'oauth-token-ü');
    expect(a).not.toBe(b);
    expect(a).not.toContain('oauth');
    expect(keyIdOf(a)).toBe('k1');
    expect(decryptSecret(r, a)).toBe('oauth-token-ü');
    expect(decryptSecret(r, encryptSecret(r, ''))).toBe('');
  });

  it('refuses a key id that is not in the ring', () => {
    const stored = encryptSecret(ring(`k2:${k2}`, 'k2'), 'x');
    expect(() => decryptSecret(ring(`k1:${k1}`, 'k1'), stored)).toThrow(/no key "k2"/);
  });

  it('detects any change: ciphertext, tag, IV, or a relabelled key id', () => {
    const r = ring(`k1:${k1},k2:${k1}`, 'k1'); // same bytes under two ids: only the AAD tells them apart
    const stored = encryptSecret(r, 'secret value');
    const parts = stored.split('.');
    const flip = (i: number): string => {
      const bytes = Buffer.from(parts[i]!, 'base64url');
      bytes[0] = (bytes[0] ?? 0) ^ 1;
      return parts.map((p, j) => (j === i ? bytes.toString('base64url') : p)).join('.');
    };
    for (const i of [2, 3, 4]) expect(() => decryptSecret(r, flip(i))).toThrow();
    expect(() => decryptSecret(r, parts.map((p, j) => (j === 1 ? 'k2' : p)).join('.'))).toThrow();
    expect(() => decryptSecret(r, 'plain text')).toThrow(/not an encrypted secret/);
  });

  it('rotates: old values still decrypt, rotate rewrites them with the active key, then leaves them', () => {
    const old = encryptSecret(ring(`k1:${k1}`, 'k1'), 'refresh-token');
    const next = ring(`k2:${k2},k1:${k1}`, 'k2');
    expect(decryptSecret(next, old)).toBe('refresh-token');
    const rotated = rotate(next, old)!;
    expect(keyIdOf(rotated)).toBe('k2');
    expect(rotate(next, rotated)).toBeNull();
    // Once every value is rotated, k1 can leave the ring.
    expect(decryptSecret(ring(`k2:${k2}`, 'k2'), rotated)).toBe('refresh-token');
  });

  it('reads the keyring strictly', () => {
    expect(keyringFromEnv({})).toBeNull();
    expect(() => keyringFromEnv({ SECRETS_KEYRING: `k1:${k1}`, SECRETS_ACTIVE_KEY_ID: 'k9' })).toThrow(/ACTIVE/);
    expect(() => keyringFromEnv({ SECRETS_KEYRING: 'k1:c2hvcnQ=', SECRETS_ACTIVE_KEY_ID: 'k1' })).toThrow(/32 bytes/);
    expect(() => keyringFromEnv({ SECRETS_KEYRING: `bad id:${k1}`, SECRETS_ACTIVE_KEY_ID: 'bad id' })).toThrow();
    expect(() => keyringFromEnv({ SECRETS_KEYRING: `k1:${k1},k1:${k2}`, SECRETS_ACTIVE_KEY_ID: 'k1' })).toThrow(/twice/);
  });
});
