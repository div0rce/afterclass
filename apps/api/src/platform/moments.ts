// apps/api — playable moments (docs/MOMENTS.md): how a game leaves something for the next player.
//
// A game does nothing but call `offerMoment` after it has committed its own result, with numbers it
// measured. Nobody publishes anything and no game writes a line: the card's words come from the
// numbers (`@quad/core` `moments.hookFor`). Who may be shown a moment is decided once, where moments
// are read (`repo.moments.open`), so a game never filters players either.
//
// A game whose moment is played from the feed also gives a `MomentGame` (moments-games.ts): whether
// the moment can be played by this reader now, and how a try at it is judged.
import { moments as rules } from '@quad/core';
import type { MomentRow, OpenMomentRow } from '@quad/db';
import type { Platform } from './platform.js';

export interface MomentCtx {
  readonly platform: Platform;
  readonly tenantId: string;
  readonly userId: string;
  readonly now: Date;
  /** Asked from the iPhone app. */
  readonly inApp?: boolean;
}

/** What a judge makes of a try. `gone`: the thing can no longer be played; the try is not used up. */
export type Verdict =
  | { readonly outcome: rules.Outcome; readonly reveal?: NonNullable<rules.TryResponse['reveal']> }
  | { readonly gone: string };

/** A try that is not decided yet. */
export interface OpenTry {
  readonly userId: string;
  readonly at: Date;
  readonly moment: MomentRow;
}

export interface MomentGame {
  readonly game: string;
  readonly type: rules.MomentType;
  /** Whether this reader can play it now (the day is still today, they have a hand left). Not asked: always. */
  readonly open?: (ctx: MomentCtx, moment: MomentRow) => Promise<boolean>;
  /** Null when the body is not a try at this game at all. Checked before the try is recorded. */
  readonly parse: (body: Record<string, unknown>, moment: MomentRow) => unknown | null;
  /** Judge a parsed try. A deferred type answers `open` and decides later. */
  readonly judge: (ctx: MomentCtx, moment: MomentRow, attempt: unknown) => Promise<Verdict>;
  /**
   * For a deferred type whose tries run for `hours` from when they were taken, however long the moment
   * itself lasts: how one went, or null while it can still be done. The timed pass asks this before it
   * closes a try, so a player who did it in time and never came back to the feed still did it.
   */
  readonly own?: { readonly hours: number; readonly decide: (platform: Platform, attempt: OpenTry, now: Date) => Promise<Exclude<rules.Outcome, 'open'> | null> };
  /** Before moments are read for a reader: make what this game makes lazily, and decide the reader's open tries. */
  readonly refresh?: (ctx: MomentCtx) => Promise<void>;
}

/**
 * A relation between a moment's owner and its reader that another feature knows about: of these
 * owners, the ones it holds for. Passing (docs/PASSING.md) registers `passed` with its routes.
 */
export type RelationRead = (input: { tenantId: string; readerId: string; ownerIds: readonly string[] }) => Promise<ReadonlySet<string>>;
const RELATIONS = new Map<'passed', RelationRead>();
export function registerMomentRelation(name: 'passed', read: RelationRead): void {
  RELATIONS.set(name, read);
}
export const relationRead = (name: 'passed'): RelationRead | null => RELATIONS.get(name) ?? null;

/**
 * Offer a moment. Best-effort, like every follow-up to a play: a failure is logged and never undoes
 * what happened. Safe to repeat: the same game, type, owner and `about` is one moment. A load-test
 * account's play makes none, and a draft that is not well formed is refused, not repaired.
 */
export async function offerMoment(platform: Platform, draft: rules.MomentDraft & { readonly tenantId: string }, now: Date = platform.now()): Promise<string | null> {
  try {
    const problem = rules.draftProblem(draft, now);
    if (problem !== null) {
      platform.warn('a moment was not made', new Error(`bad ${problem} from ${draft.game}`));
      return null;
    }
    if (rules.wordsOf(draft.game, draft.type) === null) {
      platform.warn('a moment was not made', new Error(`${draft.game} has no ${draft.type} moment in the registry`));
      return null;
    }
    if (await platform.repo.accounts.isSynthetic(draft.ownerId)) return null;
    return await platform.repo.moments.offer({
      tenantId: draft.tenantId, game: draft.game, type: draft.type, ownerUserId: draft.ownerId, about: draft.about,
      facts: { ...draft.facts }, play: { ...draft.play }, expiresAt: draft.expiresAt,
    });
  } catch (err) {
    platform.warn('a moment was not made', err);
    return null;
  }
}

/** End moments whose subject is gone (the streak broke, the ground changed hands). Best-effort. */
export async function endMoments(platform: Platform, input: Parameters<Platform['repo']['moments']['end']>[0]): Promise<void> {
  try {
    await platform.repo.moments.end(input);
  } catch (err) {
    platform.warn('a moment was not ended', err);
  }
}

/** A try at a score is decided by the scores alone. */
export const beatOutcome = (mine: number, theirs: number): Exclude<rules.Outcome, 'open'> => (mine > theirs ? 'beat' : mine === theirs ? 'level' : 'missed');

/**
 * A player finished a game that has a score. Two things follow, for any game of the `beat` type:
 * their own open tries at other players' scores of the same thing are decided, and their score
 * becomes something to beat. Best-effort.
 *
 * Without `began`, everyone plays the same thing (today's five) and `about` names it: only tries at
 * that are decided. With `began`, every play is its own thing (a match) and `about` is this one: it
 * decides tries at any of the game's scores that were taken before it began, and the player's newest
 * score replaces the one before it.
 */
export async function scored(platform: Platform, input: { tenantId: string; userId: string; game: string; about: string; score: number; min: number; play: rules.Play; expiresAt: Date; now: Date; began?: Date }): Promise<void> {
  const { tenantId, userId, game, about, score, now, began } = input;
  try {
    for (const t of await platform.repo.moments.openTries({ userId, game, ...(began ? {} : { about }) })) {
      const theirs = rules.isFacts(t.moment.facts) ? t.moment.facts.score : undefined;
      if (t.moment.type !== 'beat' || theirs === undefined || (began && t.at.getTime() > began.getTime())) continue;
      await platform.repo.moments.settle({ momentId: t.moment.id, userId, outcome: beatOutcome(score, theirs), now });
    }
  } catch (err) {
    platform.warn('a try at a moment was not decided', err);
  }
  if (score >= input.min && input.expiresAt.getTime() > now.getTime()) {
    const made = await offerMoment(platform, { tenantId, game, type: 'beat', ownerId: userId, about, facts: { score }, play: input.play, expiresAt: input.expiresAt }, now);
    if (made !== null && began) await endMoments(platform, { tenantId, game, type: 'beat', ownerUserId: userId, keepAbout: about, now });
  }
}

export const factsOf = (row: Pick<MomentRow, 'facts'>): rules.Facts => (rules.isFacts(row.facts) ? row.facts : {});
export const playOf = (row: Pick<MomentRow, 'play'>): rules.Play => (rules.isPlay(row.play) ? row.play : {});
export const typeOf = (row: Pick<MomentRow, 'type'>): rules.MomentType | null => (rules.isType(row.type) ? row.type : null);
export type { MomentRow, OpenMomentRow };
