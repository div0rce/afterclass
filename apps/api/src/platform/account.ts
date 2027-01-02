// apps/api — the signed-in player's own account: GET/PATCH /api/v1/account, and PUT /api/v1/account/character.
// This is the private view (tickets, consents, invite code). It never includes the email address
// or the phone number: the client only learns WHETHER a phone is verified.
import type { FastifyPluginAsync } from 'fastify';
import { character, platform as contracts, type domain } from '@quad/core';
import { fileFlag, prescreen, type Checked } from './prescreen.js';
import { isValidHandle, listTenants, rejectName, universityName } from '@quad/config';
import type { Platform } from './platform.js';
import { body, cleanText, fail, noStore, requireAccount, toCard } from './http.js';
import { moneyOpen } from './money-gates.js';
import { cancelPlusNow, endCheckouts } from './plus.js';
import { IDENTITY_KEEP_DAYS } from '@quad/db';
import type { FastifyReply, FastifyRequest } from 'fastify';

const PROFILE_VISIBILITY = ['public', 'friends', 'private'];
const FRIEND_POLICY = ['everyone', 'nobody'];
const ACTIVITY_VISIBILITY = ['friends', 'nobody'];

export async function accountResponse(platform: Platform, account: domain.Account): Promise<contracts.AccountResponse> {
  const { repo } = platform;
  const [row, cards, wallet, unread, market] = await Promise.all([
    repo.accounts.get(account.userId),
    repo.accounts.cards([account.userId]),
    repo.economy.wallet(account.userId),
    repo.progress.unreadCount(account.userId),
    platform.rewards.market.open === 1 ? moneyOpen(platform, 'market') : false,
  ]);
  const card = cards.get(account.userId);
  if (!row || !card) return { authenticated: false };
  const tenant = listTenants().find((t) => t.id === account.tenantId);
  return {
    authenticated: true,
    // The look comes from the row that says whether they made it. The card is a second read, and a
    // save landing between the two would answer "made" beside the old look.
    card: { ...toCard(card), look: row.look },
    role: account.role,
    university: { slug: tenant?.slug ?? '', title: tenant ? universityName(tenant) : '' },
    joinedAt: row.joinedAt.toISOString(),
    ...(row.bio ? { bio: row.bio } : {}),
    onboarded: row.onboarded,
    phoneVerified: row.phoneVerified,
    consents: { smsMarketing: row.smsMarketing, releaseEmail: row.releaseEmail },
    mail: row.mail,
    privacy: {
      profileVisibility: row.profileVisibility as contracts.ProfileVisibility,
      friendRequestPolicy: row.friendRequestPolicy as contracts.FriendRequestPolicy,
      activityVisibility: row.activityVisibility as contracts.ActivityVisibility,
    },
    tickets: wallet.balance,
    unread,
    referralCode: row.referralCode,
    ...(card.guild ? { guild: { slug: card.guild.slug, name: card.guild.name, role: card.guild.role, ...(card.guild.tag ? { tag: card.guild.tag } : {}) } } : {}),
    details: { graduationYear: row.graduationYear, age: row.age, ageLine: row.ageLine, instagram: row.instagram },
    characterMade: row.characterMade,
    ...(market ? { market: true as const } : {}),
    ...(platform.testSite ? { canStartOver: true as const } : {}),
  };
}

/** What deleting an account needs from the sign-in side: end every session, clear this browser's cookies. */
export interface AccountSessions {
  readonly endAll: (userId: string) => Promise<void>;
  readonly clearCookies: (reply: FastifyReply, request: FastifyRequest) => void;
}

/** Timed pass: a deleted account's identity hash goes after `IDENTITY_KEEP_DAYS` (PRIVACY.md §6). */
/** How long after a deletion the timed pass keeps deleting what a late request may have left. */
export const RESCRUB_MS = 45 * 60_000;

export async function sweepDeletedAccounts(platform: Platform): Promise<void> {
  // A request that was already running when an account was deleted can leave a row behind: what is
  // only theirs is deleted again for 45 minutes after, and then the account is left alone (this
  // pass runs every few seconds). 45 minutes: a visit still open when they deleted is stored once it
  // has been idle for 30 (SITTING_IDLE_MS), and that row goes too.
  await platform.repo.erasure.rescrub(new Date(platform.now().getTime() - RESCRUB_MS));
  await platform.repo.erasure.forgetIdentities(new Date(platform.now().getTime() - IDENTITY_KEEP_DAYS * 86_400_000));
}

export function makeAccountRoutes(platform: Platform, sessions?: AccountSessions): FastifyPluginAsync {
  return async (app) => {
    // Delete the account (docs/PRIVACY.md §6). The player types their username to confirm. Billing is
    // ended first and nothing is deleted if Stripe cannot confirm it; then every session ends, and the
    // account is emptied in one transaction. It cannot be undone.
    app.delete('/api/v1/account', { preHandler: platform.limit('account-delete', 5, 3600) }, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      if (!sessions) return fail(reply, request, 503, 'INTERNAL', 'Deleting an account is not available right now.');
      const row = await platform.repo.accounts.get(account.userId);
      if (!row) return fail(reply, request, 401, 'UNAUTHENTICATED', 'Not signed in.');
      const typed = body(request)['confirm'];
      const confirm = typeof typed === 'string' ? typed.trim().replace(/^@/, '').toLowerCase() : '';
      if (confirm === '' || confirm !== row.handle.toLowerCase()) {
        return fail(reply, request, 422, 'VALIDATION_ERROR', 'Type your username to delete your account.');
      }
      // A checkout left open in another tab could be paid after the account is gone, so each is closed
      // first, and every subscription that could still charge is ended (two paid checkouts make two).
      const closed: string[] = [];
      const endBilling = async (): Promise<string | null> => {
        try {
          const open = await platform.repo.erasure.openCheckouts(account.userId);
          await endCheckouts(platform, open.filter((id) => !closed.includes(id)));
          closed.push(...open);
        } catch (err) {
          platform.warn('account: could not close an open checkout before deleting; nothing was deleted', err);
          return 'A checkout of yours is still open with Stripe, so nothing was deleted. Try again in a minute.';
        }
        try {
          for (const id of await platform.repo.plus.billable(account.userId)) await cancelPlusNow(platform, id);
        } catch (err) {
          platform.warn('account: could not cancel Afterclass+ before deleting; nothing was deleted', err);
          return 'Afterclass+ could not be cancelled just now, so nothing was deleted. Try again in a minute.';
        }
        return null;
      };
      let refused = await endBilling();
      if (refused) return fail(reply, request, 503, 'INTERNAL', refused);
      // Sessions first: from here no new request of theirs can write into what is being deleted. One
      // already under way may still record a checkout; the deletion then stops, and it is closed too.
      await sessions.endAll(account.userId);
      while ((await platform.repo.erasure.erase(account.userId, platform.now(), closed)) === 'checkout_open') {
        refused = await endBilling();
        if (refused) return fail(reply, request, 503, 'INTERNAL', refused);
      }
      sessions.clearCookies(reply, request);
      request.log.info({ userId: account.userId }, 'account deleted');
      noStore(reply);
      return reply.status(204).send();
    });

    app.get('/api/v1/account', async (request, reply) => {
      noStore(reply);
      if (!request.account) return reply.send({ authenticated: false } satisfies contracts.AccountResponse);
      return reply.send(await accountResponse(platform, request.account));
    });

    app.patch('/api/v1/account', { preHandler: platform.limit('account-edit', 30, 3600) }, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const input = body(request);
      const patch: {
        handle?: string; displayName?: string | null; bio?: string | null; profileVisibility?: string;
        friendRequestPolicy?: string; activityVisibility?: string; releaseEmail?: boolean;
        mail?: Partial<contracts.MailSwitches>;
        graduationYear?: number; adult?: boolean; ageLine?: true; instagram?: string | null;
        profileColor?: string | null; profileCard?: string | null;
      } = {};

      // The profile's look (docs/PROFILES.md §5b): a color and a card cut by name. Putting one on is
      // Afterclass+'s; taking one off is anyone's. The page never decides this.
      if (input['look'] !== undefined) {
        const look = contracts.parseProfileLook(input['look']);
        if (!look) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a color and a card from the lists.');
        if (contracts.setsProfileLook(look) && !(await platform.repo.plus.isPlus(account.userId, platform.now()))) {
          return fail(reply, request, 403, 'FORBIDDEN', 'Styling your profile is part of Afterclass+.', { reason: 'plus_required' });
        }
        if (look.color !== undefined) patch.profileColor = look.color;
        if (look.card !== undefined) patch.profileCard = look.card;
      }

      // Details (docs/PROFILES.md "Details"): the year, the age answer, and the Instagram handle.
      if (input['graduationYear'] !== undefined) {
        if (!contracts.isGraduationYear(input['graduationYear'], platform.now())) return fail(reply, request, 422, 'VALIDATION_ERROR', 'Pick a graduation year from the list.');
        patch.graduationYear = input['graduationYear'];
      }
      if (input['adult'] !== undefined) {
        if (typeof input['adult'] !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'adult is true or false.');
        patch.adult = input['adult'];
      }
      // Gone past the line that Afterclass is 18 and over. There is nothing to take back, so only `true` is an answer.
      if (input['ageLine'] !== undefined) {
        if (input['ageLine'] !== true) return fail(reply, request, 422, 'VALIDATION_ERROR', 'ageLine is true.');
        patch.ageLine = true;
      }
      if (input['instagram'] !== undefined) {
        const handle = input['instagram'] === null || input['instagram'] === '' ? null : contracts.cleanInstagram(input['instagram']);
        if (input['instagram'] !== null && input['instagram'] !== '' && !handle) {
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not an Instagram handle: letters, numbers, dots and underscores, up to 30.');
        }
        if (handle) {
          // The age this request states counts; otherwise the stored answer does. Under 18 or never asked: no.
          const age = patch.adult === undefined ? ((await platform.repo.accounts.get(account.userId))?.age ?? null) : patch.adult ? 'adult' : 'minor';
          if (!contracts.mayShowInstagram(age)) return fail(reply, request, 403, 'FORBIDDEN', 'Adding an Instagram handle is for players 18 or older.', { reason: 'adult_required' });
        }
        // Saying under 18 in the same request clears it in the same write (accounts.update).
        if (patch.adult !== false) patch.instagram = handle;
      }

      if (input['handle'] !== undefined) {
        const handle = typeof input['handle'] === 'string' ? input['handle'].trim().replace(/^@/, '') : '';
        if (!isValidHandle(handle)) {
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'Usernames are 3-24 letters, numbers, underscores or hyphens, and some names are reserved.');
        }
        patch.handle = handle;
      }
      // UCompute's second opinion on a new username (docs/UCOMPUTE.md): off, slow or unsure, the rule above stands.
      let screen: Checked = { verdict: 'allow' };
      if (patch.handle && (await platform.repo.accounts.get(account.userId))?.handle.toLowerCase() !== patch.handle.toLowerCase()) {
        screen = await prescreen(platform, 'handle', patch.handle, account);
        if (screen.verdict === 'refuse') return fail(reply, request, 422, 'VALIDATION_ERROR', screen.reason);
      }
      if (input['displayName'] !== undefined) {
        const name = cleanText(input['displayName'], 40);
        if (name && rejectName(name)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That display name is not allowed.');
        patch.displayName = name;
      }
      if (input['bio'] !== undefined) patch.bio = cleanText(input['bio'], 160);

      const privacy = input['privacy'];
      if (privacy !== undefined) {
        const p = (privacy && typeof privacy === 'object' ? privacy : {}) as Record<string, unknown>;
        const pick = (key: string, allowed: readonly string[]): string | undefined | null => {
          if (p[key] === undefined) return undefined;
          return typeof p[key] === 'string' && allowed.includes(p[key]) ? p[key] : null;
        };
        const visibility = pick('profileVisibility', PROFILE_VISIBILITY);
        const friendPolicy = pick('friendRequestPolicy', FRIEND_POLICY);
        const activity = pick('activityVisibility', ACTIVITY_VISIBILITY);
        if (visibility === null || friendPolicy === null || activity === null) {
          return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown privacy setting.');
        }
        if (visibility) patch.profileVisibility = visibility;
        if (friendPolicy) patch.friendRequestPolicy = friendPolicy;
        if (activity) patch.activityVisibility = activity;
      }

      const consents = input['consents'];
      if (consents !== undefined) {
        const c = (consents && typeof consents === 'object' ? consents : {}) as Record<string, unknown>;
        if (c['smsMarketing'] !== undefined) {
          if (typeof c['smsMarketing'] !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Consent must be true or false.');
          // Promotional texts are the `release` switch. Turning it on happens only on the screen that
          // shows the disclosure (PUT /api/v1/notifications/preferences); turning it off works from here too.
          if (c['smsMarketing']) return fail(reply, request, 409, 'CONFLICT', 'Turn release texts on under Phone and texts in Settings.');
          await platform.texts.setSwitches({ userId: account.userId, tenantId: account.tenantId, changes: { release: false } });
        }
        if (c['releaseEmail'] !== undefined) {
          if (typeof c['releaseEmail'] !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Consent must be true or false.');
          patch.releaseEmail = c['releaseEmail'];
        }
      }

      // Rival and weekly mail are on by default; each switch turns one off or back on.
      const mail = input['mail'];
      if (mail !== undefined) {
        const m = (mail && typeof mail === 'object' && !Array.isArray(mail) ? mail : null) as Record<string, unknown> | null;
        const changes: Partial<Record<(typeof contracts.MAIL_SWITCHES)[number], boolean>> = {};
        for (const [key, value] of Object.entries(m ?? { bad: true })) {
          const known = contracts.MAIL_SWITCHES.find((k) => k === key);
          if (!known || typeof value !== 'boolean') return fail(reply, request, 422, 'VALIDATION_ERROR', 'Unknown email setting.');
          changes[known] = value;
        }
        patch.mail = changes;
      }

      const result = await platform.repo.accounts.update(account.userId, patch, platform.now());
      if (result.kind === 'handle_taken') return fail(reply, request, 409, 'CONFLICT', 'That username is taken.');
      if (result.kind === 'adult_required') return fail(reply, request, 403, 'FORBIDDEN', 'Adding an Instagram handle is for players 18 or older.', { reason: 'adult_required' });
      await fileFlag(platform, screen, { tenantId: account.tenantId, userId: account.userId, targetType: 'player', targetId: account.userId });
      noStore(reply);
      return reply.send(await accountResponse(platform, account));
    });

    // The character (docs/CHARACTER.md): one string of picks, each from a fixed list. Anything that is not
    // exactly a look is refused, so nothing a player typed or uploaded can ever be stored here.
    app.put('/api/v1/account/character', { preHandler: platform.limit('character', 60, 3600) }, async (request, reply) => {
      const account = requireAccount(request, reply);
      if (!account) return reply;
      const look = body(request)['look'];
      if (!character.isLook(look)) return fail(reply, request, 422, 'VALIDATION_ERROR', 'That is not a character.');
      await platform.repo.accounts.saveLook(account.userId, look);
      noStore(reply);
      return reply.send({ look } satisfies contracts.SaveCharacter);
    });
  };
}
