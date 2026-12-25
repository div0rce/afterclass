// What an account may write before it has picked a name (name-first.ts): the list, route by route.
import { describe, expect, it } from 'vitest';
import { allowedBeforeName } from './name-first.js';

describe('before an account has a name', () => {
  it('reads anything it could read anyway', () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS', 'get']) expect(allowedBeforeName(method, '/api/v1/arcade'), method).toBe(true);
  });

  it('signs in and out, sets itself up, changes its own settings and deletes itself', () => {
    const open: Array<[string, string]> = [
      ['POST', '/api/v1/auth/verify/request'],
      ['POST', '/api/v1/auth/signout'],
      ['POST', '/api/v1/auth/signout-all'],
      ['PATCH', '/api/v1/account'],
      ['DELETE', '/api/v1/account'],
      ['POST', '/api/v1/account/onboarding/avatar'],
      ['POST', '/api/v1/account/onboarding/complete'],
      ['POST', '/api/v1/account/phone'],
      ['POST', '/api/v1/account/phone/verify'],
    ];
    for (const [method, route] of open) expect(allowedBeforeName(method, route), `${method} ${route}`).toBe(true);
  });

  it('says no to anything it is sent, by a switch or by a link in a mail', () => {
    const open: Array<[string, string]> = [
      ['PUT', '/api/v1/notifications/preferences'],
      ['DELETE', '/api/v1/account/phone'],
      ['DELETE', '/api/v1/push'],
      ['POST', '/api/v1/push'],
      ['POST', '/api/v1/push/leave'],
      ['POST', '/api/v1/push/here'],
      ['PUT', '/api/v1/feed/me'],
      ['POST', '/api/v1/feed/reset'],
      ['POST', '/api/v1/email/unsubscribe'],
      ['POST', '/api/v1/email/unsubscribe?token=abc'],
      ['POST', '/api/v1/schools/interest'],
      ['POST', '/api/v1/schools/interest/confirm'],
      ['POST', '/api/v1/schools/interest/unsubscribe'],
      ['POST', '/api/v1/partners/plan/:token/cancel'],
      ['POST', '/api/v1/partners/plan/:token/portal'],
    ];
    for (const [method, route] of open) expect(allowedBeforeName(method, route), `${method} ${route}`).toBe(true);
  });

  it('is counted like any page view', () => {
    for (const route of ['/api/v1/views', '/api/v1/views/left', '/api/v1/visits', '/api/v1/app/installed']) expect(allowedBeforeName('POST', route), route).toBe(true);
  });

  it('plays nothing, spends nothing and is seen by nobody, including on routes that only look like an open one', () => {
    const shut: Array<[string, string]> = [
      ['POST', '/api/v1/canvas/current/pixels'],
      ['POST', '/api/v1/daily/answer'],
      ['POST', '/api/v1/quick'],
      ['POST', '/api/v1/rps/matches/:id/commit'],
      ['POST', '/api/v1/friends/requests'],
      ['PUT', '/api/v1/blocks/:handle'],
      ['POST', '/api/v1/guilds'],
      ['PUT', '/api/v1/pairing/guild'],
      ['POST', '/api/v1/pairing/duo'],
      ['POST', '/api/v1/shop/:itemId/buy'],
      ['POST', '/api/v1/store/checkout'],
      ['POST', '/api/v1/plus/checkout'],
      ['POST', '/api/v1/streak/freezes'],
      ['PUT', '/api/v1/room/placements/:itemId'],
      ['POST', '/api/v1/rooms/:handle/stamp'],
      ['POST', '/api/v1/drops/:code/claim'],
      ['POST', '/api/v1/tutorials/:gameId/complete'],
      ['POST', '/api/v1/notifications/read'],
      ['POST', '/api/v1/reports'],
      // Look-alikes of open routes.
      ['PUT', '/api/v1/account/character'],
      ['POST', '/api/v1/account/phone/other'],
      ['POST', '/api/v1/feed/said'],
      ['POST', '/api/v1/feed/seen'],
      ['POST', '/api/v1/feed/mix/:id'],
      ['POST', '/api/v1/views/other'],
      ['POST', '/api/v1/pushy'],
      ['POST', '/api/v1/push/send'],
      ['POST', '/api/v1/partners'],
      ['POST', '/api/v1/schools/interested'],
      ['POST', '/api/v1/email/unsubscribe/all'],
      ['POST', '/api/v1/authority'],
    ];
    for (const [method, route] of shut) expect(allowedBeforeName(method, route), `${method} ${route}`).toBe(false);
  });
});
