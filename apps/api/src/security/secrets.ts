// apps/api — third-party secrets at rest (docs/SECURITY.md §"Secrets at rest"). Ported from the
// owner's continuitykit (`lib/security/encryption.ts`), with a key id added so keys can rotate.
//
// AES-256-GCM, a fresh 12-byte IV per value, a 16-byte tag. A stored value reads
//   v1.<keyId>.<iv>.<ciphertext>.<tag>          (each part base64url)
// The key id is also the GCM additional data, so a value cannot be relabelled to another key.
// Encryption always uses the active key; any key still in the ring decrypts, which is what lets old
// values be read while they are re-encrypted (`rotate`).
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
const VERSION = 'v1';
const KEY_ID = /^[A-Za-z0-9_-]{1,32}$/;

export interface Keyring {
  readonly activeKeyId: string;
  readonly keys: ReadonlyMap<string, Buffer>;
}

/**
 * The keyring from the environment:
 *   SECRETS_KEYRING="k2:<base64 32 bytes>,k1:<base64 32 bytes>"   every key that may still decrypt
 *   SECRETS_ACTIVE_KEY_ID="k2"                                     the one new values are written with
 * Null when SECRETS_KEYRING is unset. Throws when it is set but wrong, so a bad key never starts.
 */
export function keyringFromEnv(env: Readonly<Record<string, string | undefined>>): Keyring | null {
  const raw = env['SECRETS_KEYRING']?.trim();
  if (!raw) return null;
  const keys = new Map<string, Buffer>();
  for (const entry of raw.split(',')) {
    const at = entry.indexOf(':');
    const id = entry.slice(0, at).trim();
    const key = Buffer.from(entry.slice(at + 1).trim(), 'base64');
    if (at < 1 || !KEY_ID.test(id)) throw new Error('SECRETS_KEYRING: each entry is <keyId>:<base64 key>, the id 1 to 32 of A-Z a-z 0-9 _ -');
    if (key.length !== KEY_BYTES) throw new Error(`SECRETS_KEYRING: key "${id}" is not 32 bytes of base64`);
    if (keys.has(id)) throw new Error(`SECRETS_KEYRING: key "${id}" is listed twice`);
    keys.set(id, key);
  }
  const activeKeyId = env['SECRETS_ACTIVE_KEY_ID']?.trim() ?? '';
  if (!keys.has(activeKeyId)) throw new Error('SECRETS_ACTIVE_KEY_ID must name a key in SECRETS_KEYRING');
  return { activeKeyId, keys };
}

export function encryptSecret(ring: Keyring, plaintext: string): string {
  const key = ring.keys.get(ring.activeKeyId);
  if (!key) throw new Error('the active key is not in the keyring');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(ring.activeKeyId, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, ring.activeKeyId, iv.toString('base64url'), body.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

/** The key id a stored value was written with, or null when it is not one of ours. */
export function keyIdOf(stored: string): string | null {
  const parts = stored.split('.');
  return parts.length === 5 && parts[0] === VERSION && KEY_ID.test(parts[1] ?? '') ? (parts[1] as string) : null;
}

/** Throws when the value is malformed, its key is not in the ring, or it was changed in any way. */
export function decryptSecret(ring: Keyring, stored: string): string {
  const keyId = keyIdOf(stored);
  if (keyId === null) throw new Error('not an encrypted secret');
  const key = ring.keys.get(keyId);
  if (!key) throw new Error(`no key "${keyId}" in the keyring`);
  const [, , iv, body, tag] = stored.split('.') as [string, string, string, string, string];
  const ivBytes = Buffer.from(iv, 'base64url');
  const tagBytes = Buffer.from(tag, 'base64url');
  if (ivBytes.length !== IV_BYTES || tagBytes.length !== TAG_BYTES) throw new Error('not an encrypted secret');
  const decipher = createDecipheriv(ALGORITHM, key, ivBytes, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(keyId, 'utf8'));
  decipher.setAuthTag(tagBytes);
  // final() throws "Unsupported state or unable to authenticate data" on any change.
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64url')), decipher.final()]).toString('utf8');
}

/** The value re-encrypted with the active key, or null when it already uses it (nothing to write). */
export function rotate(ring: Keyring, stored: string): string | null {
  return keyIdOf(stored) === ring.activeKeyId ? null : encryptSecret(ring, decryptSecret(ring, stored));
}
