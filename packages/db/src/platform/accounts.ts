// @quad/db — Afterclass accounts. One row per person (the existing `User`), shared by every game.
// Email and phone are DC3: they are never selected into anything that leaves the repository except
// the two booleans `phoneVerified` and consent flags. The phone number and the consent to
// promotional texts are written in one place only, `texts.ts`.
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
}

export interface AccountPatch {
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
}

/** Each switch and the "User" column that stores when it was turned off. */
export const MAIL_COLUMNS = { rivalEmail: 'rivalEmailOffAt', rivalInbox: 'rivalInboxOffAt', weeklyEmail: 'weeklyEmailOffAt' } as const;

/** A player as shown anywhere: name, equipped cosmetics, guild tag. Art is opaque JSON here. */
export interface CardRow {
  readonly userId: string;
  readonly handle: string;
  readonly displayName: string | null;
  readonly avatar: unknown;
  readonly frame: unknown;
  readonly banner: unknown;
  readonly title: string | null;
  readonly guild: { readonly slug: string; readonly name: string; readonly tag: string | null; readonly role: string } | null;
}

const CARD_SLOTS = ['avatar', 'frame', 'banner', 'title'];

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
        await db.user.update({
          where: { id: userId },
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
        rivalEmailOffAt: true, rivalInboxOffAt: true, weeklyEmailOffAt: true,
        profileVisibility: true, friendRequestPolicy: true, activityVisibility: true, referralCode: true,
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
      mail: { rivalEmail: u.rivalEmailOffAt === null, rivalInbox: u.rivalInboxOffAt === null, weeklyEmail: u.weeklyEmailOffAt === null },
      profileVisibility: u.profileVisibility,
      friendRequestPolicy: u.friendRequestPolicy,
      activityVisibility: u.activityVisibility,
      referralCode: u.referralCode,
    };
  }

  /** Apply a validated patch. The unique index on `handleKey` is what makes a username global. */
  async function update(userId: string, patch: AccountPatch, now: Date): Promise<{ kind: 'ok' } | { kind: 'handle_taken' }> {
    const data: Record<string, unknown> = {};
    if (patch.handle !== undefined) {
      data['publicHandle'] = patch.handle;
      data['handleKey'] = patch.handle.toLowerCase();
    }
    if (patch.displayName !== undefined) data['displayName'] = patch.displayName;
    if (patch.bio !== undefined) data['bio'] = patch.bio;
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
      await db.user.update({ where: { id: userId }, data });
      return { kind: 'ok' };
    } catch (e) {
      if (isUniqueViolation(e)) return { kind: 'handle_taken' };
      throw e;
    }
  }

  /** Resolve a username (any case, optional leading @) to an ACTIVE member of the tenant. */
  async function findByHandle(tenantId: string, handle: string): Promise<{ userId: string; handle: string } | null> {
    const key = handle.trim().replace(/^@/, '').toLowerCase();
    if (!key) return null;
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
      conn.user.findMany({ where: { id: { in: ids } }, select: { id: true, publicHandle: true, displayName: true } }),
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
        avatar: bySlot.get(`${u.id}:avatar`) ?? null,
        frame: bySlot.get(`${u.id}:frame`) ?? null,
        banner: bySlot.get(`${u.id}:banner`) ?? null,
        title: typeof titleArt?.text === 'string' ? titleArt.text : null,
        guild: guildOf.get(u.id) ?? null,
      });
    }
    return out;
  }

  /** Whether this is a load-test account (docs/TESTING.md "Synthetic accounts"). One row by primary key. */
  async function isSynthetic(userId: string): Promise<boolean> {
    return (await db.user.findUnique({ where: { id: userId }, select: { isSynthetic: true } }))?.isSynthetic === true;
  }

  /** How many of these accounts are real players, not load-test accounts. One indexed read. */
  async function countReal(userIds: readonly string[]): Promise<number> {
    if (userIds.length === 0) return 0;
    return db.user.count({ where: { id: { in: [...userIds] }, isSynthetic: false } });
  }

  return { ensureDefaults, get, update, findByHandle, markOnboarded, cards, isSynthetic, countReal };
}
