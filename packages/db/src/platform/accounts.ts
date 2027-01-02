// @quad/db — Afterclass accounts. One row per person (the existing `User`), shared by every game.
// Email and phone are DC3: they are never selected into anything that leaves the repository except
// the two booleans `phoneVerified` and consent flags. The phone number and the consent to
// promotional texts are written in one place only, `texts.ts`.
import { character, platform as contracts } from '@quad/core';
import { Prisma } from '../generated/prisma/client.js';
import type { Conn, Db } from './shared.js';
import { isUniqueViolation, newReferralCode, placeholderHandle } from './shared.js';

export interface AccountRow {
  readonly userId: string;
  readonly handle: string;
  readonly displayName: string | null;
  readonly bio: string | null;
  readonly joinedAt: Date;
  readonly onboarded: boolean;
  readonly phoneVerified: boolean;
  readonly smsMarketing: boolean;
  readonly releaseEmail: boolean;
  /** Rival pushes and the weekly campus email: on unless turned off. */
  readonly mail: MailSwitches;
  readonly profileVisibility: string;
  readonly friendRequestPolicy: string;
  readonly activityVisibility: string;
  readonly referralCode: string;
  readonly graduationYear: number | null;
  /** What they last said about their age; null: never asked. */
  readonly age: 'adult' | 'minor' | null;
  /** They have gone past the line that Afterclass is 18 and over (ADR-0059). */
  readonly ageLine: boolean;
  readonly instagram: string | null;
  /** The profile look as stored: names from @quad/core's lists, or null. */
  readonly profileColor: string | null;
  readonly profileCard: string | null;
  /** Their character as drawn, from the same read as `characterMade`, so the two never disagree. */
  readonly look: string;
  /** False until they have made their own character; until then they are drawn as a starting one. */
  readonly characterMade: boolean;
  /** Where they said they live: a hall's id, `none`, or null when they have not been asked. Private: the room decides who is sent it. */
  readonly hall: string | null;
}

/** The character a player is drawn as: the one they made, or the starting one their name gives. */
const drawnLook = (look: string | null, handle: string): string => (character.isLook(look) ? look : character.called(handle));

/**
 * How old an account is treated as. "Under 18" wins while it is set: neither going past the line that
 * Afterclass is for adults (ADR-0059) nor a later checkout box (docs/PAYMENTS.md §4) undoes it.
 */
export const ageOf = (u: { adultAttestedAt: Date | null; ageLineAt: Date | null; minorSaidAt: Date | null }): 'adult' | 'minor' | null =>
  u.minorSaidAt ? 'minor' : u.adultAttestedAt || u.ageLineAt ? 'adult' : null;

/** The same rule as `ageOf(u) === 'adult'`, for a query: accounts that may be in what is for adults. */
export const ADULT = { minorSaidAt: null, OR: [{ adultAttestedAt: { not: null } }, { ageLineAt: { not: null } }] } satisfies Prisma.UserWhereInput;
/** And as SQL, for the "User" row under `alias`, a name written in code. */
export const adultSql = (alias: string): Prisma.Sql => Prisma.raw(`(${alias}."minorSaidAt" IS NULL AND (${alias}."adultAttestedAt" IS NOT NULL OR ${alias}."ageLineAt" IS NOT NULL))`);

export interface AccountPatch {
  readonly graduationYear?: number;
  /** true: said 18 or older. false: said under 18, which also clears the Instagram handle. */
  readonly adult?: boolean;
  /** They were shown that Afterclass is 18 and over and went on. An "under 18" they said before stands. */
  readonly ageLine?: true;
  /** A cleaned handle, or null to remove it. The caller has checked the account may hold one. */
  readonly instagram?: string | null;
  /** A profile color or card cut by name, or null to take it off. The caller has checked the account may set one. */
  readonly profileColor?: string | null;
  readonly profileCard?: string | null;
  readonly handle?: string;
  readonly displayName?: string | null;
  readonly bio?: string | null;
  readonly profileVisibility?: string;
  readonly friendRequestPolicy?: string;
  readonly activityVisibility?: string;
  readonly releaseEmail?: boolean;
  readonly mail?: Partial<MailSwitches>;
}

/** The switches for mail that is on by default (docs/NOTIFICATIONS.md §12). */
export interface MailSwitches {
  readonly rivalEmail: boolean;
  readonly rivalInbox: boolean;
  readonly weeklyEmail: boolean;
  readonly offers: boolean;
}

/** Each switch and the "User" column that stores when it was turned off. */
export const MAIL_COLUMNS = { rivalEmail: 'rivalEmailOffAt', rivalInbox: 'rivalInboxOffAt', weeklyEmail: 'weeklyEmailOffAt', offers: 'offersOffAt' } as const;

/** A player as shown anywhere: name, equipped cosmetics, guild tag. Art is opaque JSON here. */
export interface CardRow {
  readonly userId: string;
  readonly handle: string;
  readonly displayName: string | null;
  /** Their character: the one they made, or the starting one their name gives. Always a valid look. */
  readonly look: string;
  readonly frame: unknown;
  readonly banner: unknown;
  readonly title: string | null;
  readonly guild: { readonly slug: string; readonly name: string; readonly tag: string | null; readonly role: string } | null;
}

const CARD_SLOTS = ['frame', 'banner', 'title'];

export function accounts(db: Db) {
  /**
   * Give an account its username key and invite code if it lacks them (accounts created before the
   * platform, or a username that lost a case-insensitive clash). Safe to call on every sign-in.
   */
  async function ensureDefaults(userId: string): Promise<void> {
    const u = await db.user.findUnique({ where: { id: userId }, select: { publicHandle: true, handleKey: true, referralCode: true } });
    if (!u || (u.publicHandle && u.handleKey && u.referralCode)) return;
    let handle = u.publicHandle ?? placeholderHandle();
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        // Never onto a deleted account: a request that began before the deletion must not name it again.
        await db.user.updateMany({
          where: { id: userId, status: { not: 'deleted' } },
          data: { publicHandle: handle, handleKey: handle.toLowerCase(), referralCode: u.referralCode ?? newReferralCode() },
        });
        return;
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
        handle = `${(u.publicHandle ?? 'user').slice(0, 17)}_${placeholderHandle().slice(5, 11)}`;
      }
    }
    throw new Error('could not assign account defaults');
  }

  async function get(userId: string): Promise<AccountRow | null> {
    await ensureDefaults(userId);
    const u = await db.user.findUnique({
      where: { id: userId },
      select: {
        id: true, publicHandle: true, displayName: true, bio: true, createdAt: true, onboardedAt: true,
        phoneVerifiedAt: true, smsMarketingConsentAt: true, releaseEmailOptInAt: true,
        rivalEmailOffAt: true, rivalInboxOffAt: true, weeklyEmailOffAt: true, offersOffAt: true,
        profileVisibility: true, friendRequestPolicy: true, activityVisibility: true, referralCode: true,
        graduationYear: true, adultAttestedAt: true, ageLineAt: true, minorSaidAt: true, instagramHandle: true,
        profileColor: true, profileCard: true, look: true, hall: true,
      },
    });
    if (!u || !u.publicHandle || !u.referralCode) return null;
    return {
      userId: u.id,
      handle: u.publicHandle,
      displayName: u.displayName,
      bio: u.bio,
      joinedAt: u.createdAt,
      onboarded: u.onboardedAt !== null,
      phoneVerified: u.phoneVerifiedAt !== null,
      smsMarketing: u.smsMarketingConsentAt !== null,
      releaseEmail: u.releaseEmailOptInAt !== null,
      mail: { rivalEmail: u.rivalEmailOffAt === null, rivalInbox: u.rivalInboxOffAt === null, weeklyEmail: u.weeklyEmailOffAt === null, offers: u.offersOffAt === null },
      profileVisibility: u.profileVisibility,
      friendRequestPolicy: u.friendRequestPolicy,
      activityVisibility: u.activityVisibility,
      referralCode: u.referralCode,
      graduationYear: u.graduationYear,
      age: ageOf(u),
      ageLine: u.ageLineAt !== null,
      instagram: u.instagramHandle,
      profileColor: u.profileColor,
      profileCard: u.profileCard,
      look: drawnLook(u.look, u.publicHandle),
      characterMade: character.isLook(u.look),
      hall: u.hall,
    };
  }

  /** Apply a validated patch. The unique index on `handleKey` is what makes a username global. */
  async function update(userId: string, patch: AccountPatch, now: Date): Promise<{ kind: 'ok' } | { kind: 'handle_taken' } | { kind: 'adult_required' }> {
    const data: Record<string, unknown> = {};
    if (patch.handle !== undefined) {
      data['publicHandle'] = patch.handle;
      data['handleKey'] = patch.handle.toLowerCase();
    }
    if (patch.displayName !== undefined) data['displayName'] = patch.displayName;
    if (patch.bio !== undefined) data['bio'] = patch.bio;
    if (patch.graduationYear !== undefined) data['graduationYear'] = patch.graduationYear;
    if (patch.instagram !== undefined) data['instagramHandle'] = patch.instagram;
    if (patch.profileColor !== undefined) data['profileColor'] = patch.profileColor;
    if (patch.profileCard !== undefined) data['profileCard'] = patch.profileCard;
    // One answer stands at a time. Saying under 18 takes the Instagram handle down with it.
    if (patch.adult === true) Object.assign(data, { adultAttestedAt: now, minorSaidAt: null });
    if (patch.adult === false) Object.assign(data, { adultAttestedAt: null, minorSaidAt: now, instagramHandle: null });
    if (patch.ageLine) data['ageLineAt'] = now;
    if (patch.profileVisibility !== undefined) data['profileVisibility'] = patch.profileVisibility;
    if (patch.friendRequestPolicy !== undefined) data['friendRequestPolicy'] = patch.friendRequestPolicy;
    if (patch.activityVisibility !== undefined) data['activityVisibility'] = patch.activityVisibility;
    // Consent is a timestamp so there is a record of when it was given; withdrawing clears it.
    if (patch.releaseEmail !== undefined) data['releaseEmailOptInAt'] = patch.releaseEmail ? now : null;
    // These are on by default, so the timestamp records when one was turned off.
    for (const [key, column] of Object.entries(MAIL_COLUMNS)) {
      const on = patch.mail?.[key as keyof MailSwitches];
      if (on !== undefined) data[column] = on ? null : now;
    }
    if (Object.keys(data).length === 0) return { kind: 'ok' };
    try {
      // A handle is written only onto an account that says 18 or older in the same statement, so an
      // "under 18" saved between a caller's check and this write cannot be followed by the handle.
      const guarded = typeof patch.instagram === 'string' && patch.adult === undefined;
      // `status`: a request that was already running when the account was deleted writes nothing
      // (erase holds the row's lock, so this statement waits and then sees `deleted`).
      const done = await db.user.updateMany({ where: { id: userId, status: { not: 'deleted' }, ...(guarded ? ADULT : {}) }, data });
      if (guarded && done.count === 0) return { kind: 'adult_required' };
      return { kind: 'ok' };
    } catch (e) {
      if (isUniqueViolation(e)) return { kind: 'handle_taken' };
      throw e;
    }
  }

  /** Save where a player said they live. The caller has checked it is a hall of their campus, or `none`. */
  async function saveHall(userId: string, hall: string): Promise<void> {
    await db.user.updateMany({ where: { id: userId, status: { not: 'deleted' } }, data: { hall } });
  }

  /** Save the character a player made. The caller has checked it is a look (`character.parse`). */
  async function saveLook(userId: string, look: string): Promise<void> {
    // Never onto a deleted account, like every other write here.
    await db.user.updateMany({ where: { id: userId, status: { not: 'deleted' } }, data: { look } });
  }

  /** Resolve a username (any case, optional leading @) to an ACTIVE member of the tenant. */
  async function findByHandle(tenantId: string, handle: string): Promise<{ userId: string; handle: string } | null> {
    const key = handle.trim().replace(/^@/, '').toLowerCase();
    // An account nobody has named yet is not somebody to look up.
    if (!key || contracts.isPlaceholderHandle(key)) return null;
    const u = await db.user.findUnique({
      where: { handleKey: key },
      select: { id: true, publicHandle: true, memberships: { where: { tenantId, status: 'active' }, select: { id: true } } },
    });
    if (!u || !u.publicHandle || u.memberships.length === 0) return null;
    return { userId: u.id, handle: u.publicHandle };
  }

  /** Mark first-run onboarding finished. Returns true only the first time. */
  async function markOnboarded(userId: string, now: Date): Promise<boolean> {
    const res = await db.user.updateMany({ where: { id: userId, onboardedAt: null }, data: { onboardedAt: now } });
    return res.count === 1;
  }

  /** Cards for many players at once (one round trip per table, never one per player). */
  async function cards(userIds: readonly string[], conn: Conn = db): Promise<Map<string, CardRow>> {
    const ids = [...new Set(userIds)];
    const out = new Map<string, CardRow>();
    if (ids.length === 0) return out;
    const [users, equipped, guilds] = await Promise.all([
      conn.user.findMany({ where: { id: { in: ids } }, select: { id: true, publicHandle: true, displayName: true, look: true } }),
      conn.equippedItem.findMany({
        where: { userId: { in: ids }, slot: { in: CARD_SLOTS } },
        select: { userId: true, slot: true, owned: { select: { item: { select: { art: true, status: true } } } } },
      }),
      conn.guildMember.findMany({
        where: { userId: { in: ids }, guild: { status: 'active' } },
        select: { userId: true, role: true, guild: { select: { slug: true, name: true, tag: true } } },
      }),
    ]);
    const bySlot = new Map<string, unknown>();
    for (const e of equipped) {
      // An item taken down by moderation stops rendering everywhere, without touching inventories.
      if (e.owned.item.status !== 'removed') bySlot.set(`${e.userId}:${e.slot}`, e.owned.item.art);
    }
    const guildOf = new Map(guilds.map((g) => [g.userId, { ...g.guild, role: g.role }]));
    for (const u of users) {
      if (!u.publicHandle) continue;
      const titleArt = bySlot.get(`${u.id}:title`) as { text?: unknown } | undefined;
      out.set(u.id, {
        userId: u.id,
        handle: u.publicHandle,
        displayName: u.displayName,
        look: drawnLook(u.look, u.publicHandle),
        frame: bySlot.get(`${u.id}:frame`) ?? null,
        banner: bySlot.get(`${u.id}:banner`) ?? null,
        title: typeof titleArt?.text === 'string' ? titleArt.text : null,
        guild: guildOf.get(u.id) ?? null,
      });
    }
    return out;
  }

  /** Whether this is a load-test account (docs/TESTING.md "Synthetic accounts"). One row by primary key. */
  /**
   * Whether this is a real account whose player has not picked a name yet. Such an account plays
   * nothing and is shown to nobody (docs/API.md "A name first"). A load-test account is never named
   * and is never held to this.
   */
  async function nameless(userId: string): Promise<boolean> {
    await ensureDefaults(userId);
    const u = await db.user.findUnique({ where: { id: userId }, select: { publicHandle: true, isSynthetic: true } });
    return u !== null && !u.isSynthetic && contracts.isPlaceholderHandle(u.publicHandle ?? '');
  }

  async function isSynthetic(userId: string): Promise<boolean> {
    return (await db.user.findUnique({ where: { id: userId }, select: { isSynthetic: true } }))?.isSynthetic === true;
  }

  /** How many of these accounts are real players, not load-test accounts. One indexed read. */
  async function countReal(userIds: readonly string[]): Promise<number> {
    if (userIds.length === 0) return 0;
    return db.user.count({ where: { id: { in: [...userIds] }, isSynthetic: false } });
  }

  return { ensureDefaults, get, update, saveLook, saveHall, findByHandle, markOnboarded, cards, nameless, isSynthetic, countReal };
}
