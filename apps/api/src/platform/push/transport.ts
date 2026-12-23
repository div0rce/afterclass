// apps/api — how a push leaves the building (docs/NOTIFICATIONS.md §14). The service only knows
// `PushTransport` (one `send`); the Web Push protocol stays in this file: the message is encrypted
// to the one browser that subscribed (RFC 8291, `aes128gcm`), so the push service that carries it
// cannot read it, and the request is signed with this server's key pair (VAPID, RFC 8292), so the
// push service knows who is sending. No account with Apple, Google or Mozilla is needed.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign as signWith, type KeyObject } from 'node:crypto';
import { push as rules } from '@quad/core';

export interface PushTargetKeys {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** `gone`: the browser unsubscribed or the app was removed, and the address will never work again. */
export type PushOutcome = 'sent' | 'gone' | 'failed';

export interface PushTransport {
  /** The public key browsers subscribe with. */
  readonly publicKey: string;
  send(target: PushTargetKeys, payload: string, options: { readonly ttlSeconds: number; readonly topic?: string }): Promise<PushOutcome>;
}

const b64 = (raw: string): Buffer => Buffer.from(raw, 'base64url');
/** One record holds the whole message: a push service takes 4096 bytes at most. */
const RECORD_SIZE = 4096;
export const MAX_PAYLOAD_BYTES = 3000;

/**
 * Encrypt `payload` to a browser's subscription keys. `salt` and `local` (the sender's one-use key
 * pair) are fresh random values for every message; a test passes fixed ones to check the result
 * against the standard's worked example.
 */
export function encryptPayload(
  payload: Buffer,
  keys: { readonly p256dh: string; readonly auth: string },
  fixed?: { readonly salt: Buffer; readonly localPrivate: Buffer },
): Buffer {
  if (payload.length > MAX_PAYLOAD_BYTES) throw new RangeError('a push message is at most 3000 bytes');
  const receiver = b64(keys.p256dh);
  const secret = b64(keys.auth);
  if (receiver.length !== 65 || receiver[0] !== 4 || secret.length !== 16) throw new RangeError('not a push subscription key');
  const local = createECDH('prime256v1');
  if (fixed) local.setPrivateKey(fixed.localPrivate);
  else local.generateKeys();
  const sender = local.getPublicKey();
  const shared = local.computeSecret(receiver);
  const salt = fixed?.salt ?? randomBytes(16);
  const ikm = Buffer.from(hkdfSync('sha256', shared, secret, Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]), 32));
  const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // 0x02 ends the last (and only) record.
  const sealed = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(RECORD_SIZE, 16);
  header.writeUInt8(sender.length, 20);
  return Buffer.concat([header, sender, sealed]);
}

/** This server's signing key from its two halves, or null when they are not a P-256 key pair. */
export function vapidKey(publicKey: string, privateKey: string): KeyObject | null {
  try {
    const point = b64(publicKey);
    const raw = b64(privateKey);
    if (point.length !== 65 || point[0] !== 4 || raw.length === 0 || raw.length > 32) return null;
    // A private key is a number: one that starts with a zero byte is often written a byte short
    // (about one pair in 256). It is the same key, so it is read at its full width.
    const d = Buffer.concat([Buffer.alloc(32 - raw.length), raw]);
    const check = createECDH('prime256v1');
    check.setPrivateKey(d);
    if (!check.getPublicKey().equals(point)) return null;
    return createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: d.toString('base64url'), x: point.subarray(1, 33).toString('base64url'), y: point.subarray(33).toString('base64url') }, format: 'jwk' });
  } catch {
    return null;
  }
}

/** The signed statement a push service checks: who is sending, to which service, until when. */
export function vapidToken(key: KeyObject, audience: string, subject: string, now: Date): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: subject })}`;
  return `${unsigned}.${signWith('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

export interface VapidOptions {
  readonly publicKey: string;
  readonly privateKey: string;
  /** Who a push service may contact about our sending: `mailto:` an address we read, or an https page. */
  readonly subject: string;
  readonly now?: () => Date;
  /** Tests pass a fake; nothing in a test ever reaches a real push service. */
  readonly fetch?: typeof fetch;
}

/** Null when the keys are not a pair or the subject is not a contact: push stays off rather than half on. */
export function createVapidTransport(options: VapidOptions): PushTransport | null {
  const key = vapidKey(options.publicKey, options.privateKey);
  if (!key || !/^(mailto:[^@\s]+@[^@\s]+|https:\/\/\S+)$/.test(options.subject)) return null;
  const now = options.now ?? (() => new Date());
  const request = options.fetch ?? fetch;
  return {
    publicKey: options.publicKey,
    async send(target, payload, { ttlSeconds, topic }) {
      // The address came from a browser. It was checked when stored and is checked again here, and
      // a redirect is never followed: this server only ever posts to a push service.
      if (rules.endpointProblem(target.endpoint) !== null) return 'gone';
      let body: Buffer;
      try {
        body = encryptPayload(Buffer.from(payload, 'utf8'), target);
      } catch {
        return 'gone';
      }
      try {
        const res = await request(target.endpoint, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: {
            authorization: `vapid t=${vapidToken(key, new URL(target.endpoint).origin, options.subject, now())}, k=${options.publicKey}`,
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: String(ttlSeconds),
            urgency: 'normal',
            ...(topic ? { topic } : {}),
          },
          body: new Uint8Array(body),
        });
        if (res.status === 404 || res.status === 410) return 'gone';
        return res.status >= 200 && res.status < 300 ? 'sent' : 'failed';
      } catch {
        return 'failed';
      }
    },
  };
}

/** Development only: prints what would be sent, and to which push service, never the whole address. */
export function createLogPushTransport(publicKey: string, log: (line: string) => void): PushTransport {
  return {
    publicKey,
    send: async (target, payload) => {
      log(`${new URL(target.endpoint).hostname} ${payload}`);
      return 'sent';
    },
  };
}
