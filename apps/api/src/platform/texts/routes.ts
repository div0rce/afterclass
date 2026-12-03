// apps/api — the HTTP side of text messages: adding and removing a phone number, the four
// switches, the tracked link, the staff numbers, and the provider's webhook.
//
// No answer here contains a phone number or a code. The player sees whether a number is verified
// and its last four numbers, masked; staff see counts.
import type { FastifyPluginAsync } from 'fastify';
import { platform as contracts } from '@quad/core';
import type { Platform } from '../platform.js';
import { body, fail, intParam, noStore, param, query, requireAccount, requireStaff } from '../http.js';
import { signatureValid } from './rules.js';
import { parseTelnyxEvent } from './transport.js';

export function makeTextRoutes(platform: Platform): FastifyPluginAsync {
  const { texts } = platform;
  // Asking for a code costs money each time, so it is limited by address as well as (in the
  // database) by account, by number and by a daily total.
  const sendCode = { preHandler: platform.limit('phone-code', texts.config.verifyPerIpHour, 3600, 'ip') };
  const checkCode = { preHandler: platform.limit('phone-verify', 30, 3600) };
  const write = { preHandler: platform.limit('text-settings', 60, 3600) };
  const follow = { preHandler: platform.limit('text-link', 120, 60, 'ip') };

  return async (app) => {
    app.post('/api/v1/account/phone', sendCode, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const result = await texts.sendCode({ userId: account.userId, tenantId: account.tenantId, phone: body(request)['phone'] });
      switch (result) {
        case 'sent':
          noStore(reply);
          return reply.send(await texts.preferences(account.userId));
        case 'unavailable':
          return fail(reply, request, 503, 'INTERNAL', 'Texts are not available yet.');
        case 'invalid':
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'Enter a US mobile number, like (201) 555-0123.');
        case 'has_phone':
          return fail(reply, request, 409, 'CONFLICT', 'Remove your current number before adding another.');
        case 'stopped':
          return fail(reply, request, 409, 'CONFLICT', 'That number replied STOP to Afterclass. Text START to our number from that phone, then try again.');
        case 'account_limit':
          return fail(reply, request, 429, 'RATE_LIMITED', 'Too many codes for now. Try again later.');
        case 'number_limit':
          return fail(reply, request, 429, 'RATE_LIMITED', 'That number has been sent too many codes today. Try again tomorrow.');
        case 'cap':
          return fail(reply, request, 503, 'INTERNAL', 'We cannot send codes right now. Try again tomorrow.');
        case 'undeliverable':
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'We could not text that number. Check that it is a mobile number.');
        default:
          return fail(reply, request, 502, 'INTERNAL', 'The code did not go out. Try again in a minute.');
      }
    });

    app.post('/api/v1/account/phone/verify', checkCode, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const raw = body(request)['code'];
      const code = typeof raw === 'string' ? raw.replace(/\s/g, '') : '';
      if (!/^\d{6}$/.test(code)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Enter the 6-digit code.');
      const result = await texts.checkCode({ userId: account.userId, code, reward: platform.rewards.phoneVerified });
      switch (result.kind) {
        case 'ok':
          noStore(reply);
          return reply.send(await texts.preferences(account.userId, result.rewarded));
        case 'wrong':
          return fail(reply, request, 422, 'VALIDATION_ERROR', `That code is not right. ${result.left === 1 ? '1 try' : `${result.left} tries`} left.`, { attemptsLeft: result.left });
        case 'locked':
          return fail(reply, request, 429, 'RATE_LIMITED', 'Too many wrong codes. Send a new one.');
        case 'taken':
          // Nothing about which account: only that this one cannot have it.
          return fail(reply, request, 409, 'CONFLICT', 'That number is already in use.');
        default:
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'That code expired. Send a new one.');
      }
    });

    app.delete('/api/v1/account/phone', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      await texts.removePhone(account.userId);
      noStore(reply);
      return reply.send(await texts.preferences(account.userId));
    });

    app.get('/api/v1/notifications/preferences', async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      noStore(reply);
      return reply.send(await texts.preferences(account.userId));
    });

    // Send only the switches that change. Turning any on needs `consent: true` and the version of
    // the disclosure the screen showed; turning off needs nothing and always works.
    app.put('/api/v1/notifications/preferences', write, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const raw = input['texts'];
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Say what to change: { texts: { ... } }.');
      const changes: Partial<Record<contracts.TextCategory, boolean>> = {};
      for (const [key, value] of Object.entries(raw)) {
        const category = contracts.TEXT_CATEGORIES.find((c) => c === key);
        if (!category || typeof value !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown text setting.');
        changes[category] = value;
      }
      const turningOn = Object.values(changes).some((v) => v);
      if (turningOn) {
        if (input['consent'] !== true) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Agree to the text terms shown to turn this on.');
        if (input['disclosure'] !== contracts.TEXT_DISCLOSURE.version) return fail(reply, request, 409, 'CONFLICT', 'The text terms changed. Reload the page and try again.');
      }
      const result = await texts.setSwitches({
        userId: account.userId, tenantId: account.tenantId, changes,
        // Kept with the consent record as evidence of where the opt-in came from.
        ...(turningOn ? { disclosure: contracts.TEXT_DISCLOSURE.version, ip: request.ip } : {}),
      });
      if (result === 'unavailable') return fail(reply, request, 503, 'INTERNAL', 'Texts are not available yet.');
      if (result === 'no_phone') return fail(reply, request, 409, 'CONFLICT', 'Verify your phone number before turning texts on.');
      if (result === 'stopped') return fail(reply, request, 409, 'CONFLICT', 'This number replied STOP. Text START to our number to allow texts again.');
      noStore(reply);
      return reply.send(await texts.preferences(account.userId));
    });

    // The link in a text. It records the first open and goes to the path stored with that text:
    // a place on our own site, never an address taken from the request.
    app.get('/api/v1/t/:code', follow, async (request, reply) => {
      noStore(reply);
      return reply.redirect(await texts.click(param(request, 'code')), 302);
    });

    app.get('/api/v1/staff/texts/stats', async (request, reply) => {
      const account = requireStaff(request, reply, 'admin');
      if (!account) return reply;
      noStore(reply);
      return reply.send(await texts.stats(account.tenantId, intParam(query(request)['days'], 30, 1, 90)));
    });
  };
}

/**
 * The provider's webhook, in a plugin of its own: the signature is over the exact bytes received,
 * so this route (and only this route) takes its body as text and parses it after checking.
 */
export function makeTextWebhookRoutes(platform: Platform): FastifyPluginAsync {
  const { texts, repo } = platform;
  return async (app) => {
    app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, raw, done) => done(null, raw));

    app.post('/api/v1/texts/webhook/telnyx', { preHandler: platform.limit('texts-webhook', 600, 60, 'ip') }, async (request, reply) => {
      const publicKey = texts.config.webhookPublicKey;
      if (!publicKey) return fail(reply, request, 503, 'INTERNAL', 'Texts are not available yet.');
      const header = (name: string): string | undefined => {
        const value = request.headers[name];
        return typeof value === 'string' ? value : undefined;
      };
      const rawBody = typeof request.body === 'string' ? request.body : '';
      const signed = signatureValid({ publicKey, signature: header('telnyx-signature-ed25519'), timestamp: header('telnyx-timestamp'), rawBody, now: platform.now() });
      if (!signed) return fail(reply, request, 401, 'UNAUTHENTICATED', 'Signature check failed.');
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawBody);
      } catch {
        parsed = null;
      }
      const event = parseTelnyxEvent(parsed);
      if (!event) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Not an event.');
      // The provider delivers at least once: an event id already handled is acknowledged and skipped.
      if (!(await repo.texts.claimEvent(event.id, platform.now()))) return reply.send({ received: true });
      try {
        await texts.handle(event);
      } catch (err) {
        await repo.texts.releaseEvent(event.id);
        throw err;
      }
      return reply.send({ received: true });
    });
  };
}
