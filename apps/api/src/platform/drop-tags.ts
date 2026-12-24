// apps/api — what proves a tap (docs/DROPS.md §8). An NTAG 424 DNA tag rewrites two parts of its own
// link on every read: `e`, its id and tap counter encrypted under one key, and `c`, a signature made
// with a second key (NXP AN12196, "Secure Unique NFC message"). Only the tag and this server hold the
// keys, so a link cannot be made up; and the counter only goes up, so a link that was opened once, or
// forwarded, is older than what the server has already taken.
//
// A rotating code is the same idea without a tag: a short code derived from the drop and the half
// minute, shown on a staff phone.
//
// Nothing here reads the clock, the database or the environment.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { drops as rules } from '@quad/core';

const BLOCK = 16;
const ZERO = Buffer.alloc(BLOCK);

function aes(key: Buffer, block: Buffer): Buffer {
  const cipher = createCipheriv('aes-128-ecb', key, null).setAutoPadding(false);
  return Buffer.concat([cipher.update(block), cipher.final()]);
}

/** Shift a block left one bit, and fold the carry back in (the CMAC subkey step, RFC 4493 §2.3). */
function double(block: Buffer): Buffer {
  const out = Buffer.alloc(BLOCK);
  for (let i = 0; i < BLOCK; i++) out[i] = (((block[i] as number) << 1) | (i + 1 < BLOCK ? (block[i + 1] as number) >> 7 : 0)) & 0xff;
  if ((block[0] as number) & 0x80) out[BLOCK - 1] = (out[BLOCK - 1] as number) ^ 0x87;
  return out;
}

/** AES-128 CMAC (RFC 4493). */
export function cmac(key: Buffer, message: Buffer): Buffer {
  const k1 = double(aes(key, ZERO));
  const whole = message.length > 0 && message.length % BLOCK === 0;
  const blocks = Math.max(1, Math.ceil(message.length / BLOCK));
  const last = Buffer.alloc(BLOCK);
  message.copy(last, 0, (blocks - 1) * BLOCK);
  if (!whole) last[message.length % BLOCK] = 0x80;
  const mask = whole ? k1 : double(k1);
  let x: Buffer = ZERO;
  for (let i = 0; i < blocks; i++) {
    const block = i === blocks - 1 ? Buffer.from(last.map((b, j) => b ^ (mask[j] as number))) : message.subarray(i * BLOCK, (i + 1) * BLOCK);
    x = aes(key, Buffer.from(block.map((b, j) => b ^ (x[j] as number))));
  }
  return x;
}

/** The two keys written to one tag: `meta` opens its id and counter, `file` signs them. */
export interface TagKeys {
  readonly meta: Buffer;
  readonly file: Buffer;
}

const derive = (secret: string, label: string): Buffer => createHmac('sha256', secret).update(`afterclass:drops:${label}`).digest();

/**
 * A tag's keys, from the server's secret and the drop's code. Every tag has its own pair, so a key
 * read out of one tag opens no other. The same inputs always give the same keys: they are never stored.
 */
export function tagKeys(secret: string, code: string): TagKeys {
  return { meta: derive(secret, `tag:meta:${code}`).subarray(0, BLOCK), file: derive(secret, `tag:file:${code}`).subarray(0, BLOCK) };
}

/** What a tag says about one tap: its own 7-byte id and how many times it has been read. */
export interface Tap {
  readonly uid: string;
  readonly counter: number;
}

/** The signature a tag puts on a tap: the session key is made from its id and counter, and signs nothing more. */
function tapMac(file: Buffer, uid: Buffer, counter: Buffer): Buffer {
  const session = cmac(file, Buffer.concat([Buffer.from('3cc300010080', 'hex'), uid, counter]));
  // The tag sends every second byte of the CMAC.
  return Buffer.from(cmac(session, Buffer.alloc(0)).filter((_, i) => i % 2 === 1));
}

/**
 * Read a tap's `e` and `c` with a tag's keys. Null when the signature is not that tag's, or the data
 * is not an id and a counter: both are the same answer to whoever sent it.
 */
export function readTap(keys: TagKeys, e: string, c: string): Tap | null {
  if (!rules.tapParams(e, c)) return null;
  const decipher = createDecipheriv('aes-128-cbc', keys.meta, ZERO).setAutoPadding(false);
  const plain = Buffer.concat([decipher.update(Buffer.from(e, 'hex')), decipher.final()]);
  // 0xC7: a 7-byte id and the counter are both present.
  if (plain[0] !== 0xc7) return null;
  const uid = plain.subarray(1, 8);
  const counter = plain.subarray(8, 11);
  if (!timingSafeEqual(tapMac(keys.file, uid, counter), Buffer.from(c, 'hex'))) return null;
  return { uid: uid.toString('hex'), counter: counter.readUIntLE(0, 3) };
}

/** What a real tag would send for this tap. For tests, and for trying a drop before its tag is written. */
export function signTap(keys: TagKeys, tap: Tap, padding: Buffer = randomBytes(5)): { readonly e: string; readonly c: string } {
  const uid = Buffer.from(tap.uid, 'hex');
  if (uid.length !== 7 || !Number.isInteger(tap.counter) || tap.counter < 0 || tap.counter > 0xffffff) throw new RangeError('a tap is a 7-byte id and a counter of at most 3 bytes');
  const counter = Buffer.alloc(3);
  counter.writeUIntLE(tap.counter, 0, 3);
  const cipher = createCipheriv('aes-128-cbc', keys.meta, ZERO).setAutoPadding(false);
  const e = Buffer.concat([cipher.update(Buffer.concat([Buffer.from([0xc7]), uid, counter, padding.subarray(0, 5)])), cipher.final()]);
  return { e: e.toString('hex'), c: tapMac(keys.file, uid, counter).toString('hex') };
}

/** The rotating code of a drop for one half minute. */
export function rotatingCode(secret: string, dropId: string, step: number): string {
  return rules.rotatingFrom(derive(secret, `rotating:${dropId}:${step}`));
}

/** Whether a scanned rotating code is this half minute's or the one before. */
export function rotatingOk(secret: string, dropId: string, given: string, now: Date): boolean {
  const step = rules.rotatingStep(now);
  const want = Buffer.from(given);
  return [step, step - 1].some((s) => timingSafeEqual(Buffer.from(rotatingCode(secret, dropId, s)), want));
}

/** A new hold: the token its holder keeps, and the hash the server stores. */
export function newHold(): { readonly token: string; readonly hash: string } {
  const token = randomBytes(24).toString('base64url');
  return { token, hash: holdHash(token) };
}

const HOLD_RE = /^[A-Za-z0-9_-]{32}$/;
/** The stored hash of a hold token. */
export const holdHash = (token: string): string => createHash('sha256').update(token).digest('hex');
/** A hold token as a link carries it, or null when it is not one. */
export const cleanHold = (token: unknown): string | null => (typeof token === 'string' && HOLD_RE.test(token) ? token : null);
