// How a push leaves (docs/NOTIFICATIONS.md §14): the message is encrypted so that only the browser
// that subscribed can read it (checked here by reading it back the way a browser does, RFC 8291),
// the request is signed with this server's key, and the server posts only to a push service.
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createLogPushTransport, createVapidTransport, encryptPayload, MAX_PAYLOAD_BYTES, vapidKey, vapidToken } from './transport.js';

/** A browser: its key pair and secret, and how it opens a message sent to them. */
function browser() {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  const secret = randomBytes(16);
  const keys = { p256dh: pair.getPublicKey().toString('base64url'), auth: secret.toString('base64url') };
  const open = (body: Buffer): string => {
    const salt = body.subarray(0, 16);
    const size = body.readUInt32BE(16);
    const sender = body.subarray(21, 21 + body.readUInt8(20));
    const sealed = body.subarray(21 + sender.length);
    expect(size).toBe(4096);
    expect(body.length).toBeLessThanOrEqual(size);
    const ikm = Buffer.from(hkdfSync('sha256', pair.computeSecret(sender), secret, Buffer.concat([Buffer.from('WebPush: info\0'), pair.getPublicKey(), sender]), 32));
    const key = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const decipher = createDecipheriv('aes-128-gcm', key, nonce);
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    const plain = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
    expect(plain[plain.length - 1]).toBe(2);
    return plain.subarray(0, plain.length - 1).toString('utf8');
  };
  return { keys, open };
}

function serverKeys() {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  return { publicKey: pair.getPublicKey().toString('base64url'), privateKey: pair.getPrivateKey().toString('base64url') };
}

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc123';

describe('encrypting a message', () => {
  it('can be read by the browser it was sent to, and by no other', () => {
    const phone = browser();
    const other = browser();
    const message = JSON.stringify({ title: 'Jan 19: 412', body: 'Your score settled. Top 8% at Rutgers.' });
    const sealed = encryptPayload(Buffer.from(message), phone.keys);
    expect(phone.open(sealed)).toBe(message);
    expect(() => other.open(sealed)).toThrow();
    expect(sealed.includes(Buffer.from('settled'))).toBe(false);
  });

  it('never seals the same message the same way twice', () => {
    const phone = browser();
    expect(encryptPayload(Buffer.from('x'), phone.keys).equals(encryptPayload(Buffer.from('x'), phone.keys))).toBe(false);
  });

  it('gives the same bytes for the same salt and one-use key, so the result can be checked', () => {
    const phone = browser();
    const once = createECDH('prime256v1');
    once.generateKeys();
    const pinned = { salt: Buffer.alloc(16, 7), localPrivate: once.getPrivateKey() };
    expect(encryptPayload(Buffer.from('x'), phone.keys, pinned).equals(encryptPayload(Buffer.from('x'), phone.keys, pinned))).toBe(true);
    expect(phone.open(encryptPayload(Buffer.from('x'), phone.keys, pinned))).toBe('x');
  });

  it('refuses a message too long for one record and keys that are not keys', () => {
    const phone = browser();
    expect(() => encryptPayload(Buffer.alloc(MAX_PAYLOAD_BYTES + 1), phone.keys)).toThrow(RangeError);
    expect(() => encryptPayload(Buffer.from('x'), { p256dh: 'AAAA', auth: phone.keys.auth })).toThrow(RangeError);
    expect(() => encryptPayload(Buffer.from('x'), { p256dh: phone.keys.p256dh, auth: 'AAAA' })).toThrow(RangeError);
  });
});

describe("the server's signature", () => {
  it('needs both halves of one key pair', () => {
    const a = serverKeys();
    const b = serverKeys();
    expect(vapidKey(a.publicKey, a.privateKey)).not.toBeNull();
    expect(vapidKey(a.publicKey, b.privateKey)).toBeNull();
    expect(vapidKey('nope', a.privateKey)).toBeNull();
    expect(vapidKey(a.publicKey, '')).toBeNull();
  });

  it('takes a private key written a byte short, which one pair in 256 is', () => {
    const pair = createECDH('prime256v1');
    do pair.generateKeys();
    while (pair.getPrivateKey().length === 32);
    const key = vapidKey(pair.getPublicKey().toString('base64url'), pair.getPrivateKey().toString('base64url'));
    expect(key).not.toBeNull();
    const [head, claims, signature] = vapidToken(key as NonNullable<typeof key>, 'https://fcm.googleapis.com', 'mailto:hello@afterclass.example', new Date()).split('.') as [string, string, string];
    const publicJwk = { kty: 'EC', crv: 'P-256', x: pair.getPublicKey().subarray(1, 33).toString('base64url'), y: pair.getPublicKey().subarray(33).toString('base64url') };
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: publicJwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
  });

  it('names the push service, a contact and an end within a day, and verifies against the public key', () => {
    const keys = serverKeys();
    const key = vapidKey(keys.publicKey, keys.privateKey);
    if (!key) throw new Error('no key');
    const now = new Date('2027-01-20T05:01:00.000Z');
    const [head, claims, signature] = vapidToken(key, 'https://fcm.googleapis.com', 'mailto:hello@afterclass.example', now).split('.') as [string, string, string];
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: Math.floor(now.getTime() / 1000) + 12 * 3600, sub: 'mailto:hello@afterclass.example' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: createPublicKey(key), dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
  });
});

describe('sending', () => {
  const made = (status: number | Error) => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      if (status instanceof Error) throw status;
      return new Response(null, { status });
    }) as typeof fetch;
    const keys = serverKeys();
    const transport = createVapidTransport({ ...keys, subject: 'mailto:hello@afterclass.example', fetch: fake, now: () => new Date('2027-01-20T05:01:00.000Z') });
    if (!transport) throw new Error('no transport');
    return { transport, calls, keys };
  };

  it('is off unless the keys are a pair and the contact is an address', () => {
    const keys = serverKeys();
    expect(createVapidTransport({ ...keys, subject: '' })).toBeNull();
    expect(createVapidTransport({ ...keys, subject: 'hello@afterclass.example' })).toBeNull();
    expect(createVapidTransport({ publicKey: keys.publicKey, privateKey: serverKeys().privateKey, subject: 'mailto:hello@afterclass.example' })).toBeNull();
    expect(createVapidTransport({ ...keys, subject: 'https://afterclass.example/contact' })).not.toBeNull();
  });

  it('posts the sealed message to the push service, signed, and never follows a redirect', async () => {
    const phone = browser();
    const { transport, calls, keys } = made(201);
    expect(await transport.send({ endpoint: ENDPOINT, ...phone.keys }, '{"title":"Jan 19: 412"}', { ttlSeconds: 43_200, topic: 'daily-settled' })).toBe('sent');
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0] as (typeof calls)[number];
    const headers = init.headers as Record<string, string>;
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('error');
    expect(headers['content-encoding']).toBe('aes128gcm');
    expect(headers['ttl']).toBe('43200');
    expect(headers['topic']).toBe('daily-settled');
    expect(headers['authorization']).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${keys.publicKey}$`));
    expect(phone.open(Buffer.from(init.body as Uint8Array))).toBe('{"title":"Jan 19: 412"}');
  });

  it('says a browser is gone on 404 and 410, and failed on anything else', async () => {
    const phone = browser();
    const target = { endpoint: ENDPOINT, ...phone.keys };
    const options = { ttlSeconds: 60 };
    expect(await made(404).transport.send(target, '{}', options)).toBe('gone');
    expect(await made(410).transport.send(target, '{}', options)).toBe('gone');
    expect(await made(429).transport.send(target, '{}', options)).toBe('failed');
    expect(await made(500).transport.send(target, '{}', options)).toBe('failed');
    expect(await made(302).transport.send(target, '{}', options)).toBe('failed');
    expect(await made(new Error('network')).transport.send(target, '{}', options)).toBe('failed');
  });

  it('posts nowhere but a push service, whatever address is stored', async () => {
    const phone = browser();
    const { transport, calls } = made(201);
    for (const endpoint of ['https://evil.example/x', 'http://127.0.0.1:5432/', 'https://fcm.googleapis.com@evil.example/x']) {
      expect(await transport.send({ endpoint, ...phone.keys }, '{}', { ttlSeconds: 60 })).toBe('gone');
    }
    expect(await transport.send({ endpoint: ENDPOINT, p256dh: 'AAAA', auth: 'AAAA' }, '{}', { ttlSeconds: 60 })).toBe('gone');
    expect(calls).toHaveLength(0);
  });

  it('prints the push service and the message in development, never the whole address', async () => {
    const lines: string[] = [];
    const transport = createLogPushTransport('key', (line) => void lines.push(line));
    expect(await transport.send({ endpoint: ENDPOINT, p256dh: '', auth: '' }, '{"title":"x"}', { ttlSeconds: 60 })).toBe('sent');
    expect(lines).toEqual(['fcm.googleapis.com {"title":"x"}']);
  });
});
