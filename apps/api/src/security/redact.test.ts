import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { redactingLogger, scrub, scrubString } from './redact.js';

// Every value here must never reach a log line.
const PII = [
  'alice.smith@scarletmail.rutgers.edu',
  '+17325550199',
  '(732) 555-0142',
  '732.555.0177',
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJlLWhlcmU',
  'fake_partner_key_51HxQabcdefghijklmnopqrstuvwxyz0123',
  'q7Zx9Lm2Pp4Rr8Tt0Vv6Ww1Yy3Kk5Jj8Hh',
  'ses-3f9a1c7e5b2d4f6a8c0e1b3d5f7a9c2e',
  'K7QX-M2PA-9TZC',
  'INVITE7Q2',
];

function capture(): { app: ReturnType<typeof Fastify>; lines: () => string } {
  let out = '';
  const stream = new Writable({
    write(chunk, _enc, done) {
      out += String(chunk);
      done();
    },
  });
  const app = Fastify({ logger: { ...redactingLogger(), stream } as never });
  return { app, lines: () => out };
}

describe('log redaction', () => {
  it('scrubs strings: emails, phones, tokens, cookies, auth headers, invite and access codes', () => {
    const text = [
      `user ${PII[0]} texted from ${PII[1]} and ${PII[2]} or ${PII[3]}`,
      `Authorization: Bearer ${PII[4]}`,
      `cookie: quad_session=${PII[7]}; ac_ref=${PII[9]}`,
      `GET /verify?token=${PII[5]}&code=123456`,
      `stray key ${PII[6]}`,
      `access code ${PII[8]}, link https://afterclass.lol/r/${PII[9]}/quad`,
    ].join('\n');
    const out = scrubString(text);
    for (const secret of [...PII, '123456']) expect(out).not.toContain(secret);
    // What is not personal stays readable.
    expect(scrubString('placed at 2026-12-06T10:00:00Z on 192.168.1.167 in 42ms')).toBe('placed at 2026-12-06T10:00:00Z on 192.168.1.167 in 42ms');
  });

  it('drops sensitive keys whatever they hold, nested, and in errors', () => {
    const err = Object.assign(new Error(`could not mail ${PII[0]}`), { code: 'P2002', meta: { email: 'x' } });
    const out = JSON.stringify(
      scrub({
        headers: { authorization: 'abc', cookie: 'quad_session=abc', 'user-agent': 'ua' },
        user: { email: 'short', phoneE164: '1', inviteCode: 'ABC', referralCode: 'XYZ', accessCode: 'Q', handle: 'scarlet' },
        list: [{ token: 't' }],
        err,
      }),
    );
    expect(out).not.toMatch(/"abc"|quad_session=abc|"short"|"XYZ"|"ABC"|"t"/);
    expect(out).toContain('scarlet');
    expect(out).toContain('ua');
    expect(out).toContain('P2002');
    expect(out).not.toContain(PII[0]);
    // Cycles do not hang the logger.
    const loop: Record<string, unknown> = { a: 1 };
    loop['self'] = loop;
    expect(scrub(loop)).toEqual({ a: 1, self: '[Circular]' });
  });

  it('the API logger writes none of it, through message, object and error', async () => {
    const { app, lines } = capture();
    await app.ready();
    app.log.info({ email: PII[0], phone: PII[1], nested: { note: `call ${PII[2]}`, authorization: `Bearer ${PII[4]}` } }, `sign-in for ${PII[0]} with code ${PII[8]}`);
    app.log.warn(`token=${PII[5]} cookie: quad_session=${PII[7]}`);
    app.log.error({ err: new Error(`mail to ${PII[0]} failed, key ${PII[6]}, invite /r/${PII[9]}`) }, 'request failed');
    await app.close();
    const out = lines();
    expect(out).toContain('request failed');
    expect(out).toContain('"type":"Error"');
    expect(out).toContain('[REDACTED]');
    for (const secret of PII) expect(out).not.toContain(secret);
  });

  it('a server error logs the route template, never the URL, headers or body', async () => {
    const { app, lines } = capture();
    app.post('/api/v1/events/:slug/enter', async () => {
      throw new Error('boom');
    });
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/events/finals/enter?email=${encodeURIComponent(PII[0]!)}`,
      headers: { cookie: `quad_session=${PII[7]}`, authorization: `Bearer ${PII[4]}`, 'content-type': 'application/json' },
      payload: { code: PII[8] },
    });
    expect(res.statusCode).toBe(500);
    await app.close();
    const out = lines();
    expect(out).toContain('/api/v1/events/:slug/enter');
    for (const secret of PII) expect(out).not.toContain(secret);
    expect(out).not.toContain('scarletmail');
  });

  it("Fastify's own not-found line (the raw URL) loses its query and any encoded address; dates stay readable", async () => {
    const { app, lines } = capture();
    await app.ready();
    app.log.info({ at: new Date('2026-12-06T10:00:00.000Z') }, 'when');
    await app.inject({ url: `/nope?email=${encodeURIComponent(PII[0]!)}&phone=${encodeURIComponent(PII[1]!)}` });
    await app.inject({ url: `/u/${encodeURIComponent(PII[0]!)}` });
    await app.close();
    const out = lines();
    expect(out).toContain('Route GET:/nope?[REDACTED] not found');
    expect(out).toContain('"at":"2026-12-06T10:00:00.000Z"');
    expect(out).not.toContain('scarletmail');
    expect(out).not.toContain('5550199');
  });
});
