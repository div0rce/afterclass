// apps/api — the words of every text. One builder per kind, each returning what `texts.request`
// needs: `{ category, kind, body, path }`. Spread it in and add `userId`, `dedupeKey` and, for
// something that goes stale, `expiresAt`.
//
// House style: short, says what is waiting and for whom, names the game, ends with the link the
// sender adds. Plain keyboard characters only (a text carries no emoji and no curly quotes in one
// 160-character segment), no greeting, no sign-off. `rules.test.ts` checks every builder fits.
import type { platform as contracts } from '@quad/core';
import { gsmLength } from './rules.js';

export interface TextDraft {
  readonly category: contracts.TextCategory;
  /** What this text is, for the caps and the stats: one word per builder. */
  readonly kind: string;
  /** Without the link. `{who}` is replaced by "ana" or "ana and 2 others" when the text is sent. */
  readonly body: string;
  /** Where the link opens, on our own site. */
  readonly path: string;
}

/** A name someone else typed (a guild, an event) only goes into a text if a text can carry it. */
function plain(value: string, max: number): string | null {
  const text = value.trim();
  return text.length > 0 && text.length <= max && gsmLength(text) === text.length ? text : null;
}

/** "Your Quad battery is full. 3 pixels are waiting." */
export function batteryFull(pixels: number): TextDraft {
  const waiting = pixels === 1 ? '1 pixel is waiting.' : `${pixels} pixels are waiting.`;
  return { category: 'game', kind: 'battery_full', body: `Your Quad battery is full. ${waiting}`, path: '/canvas' };
}

/** "You unlocked the Night Owl frame on Afterclass. Go put it on." */
export function rewardUnlocked(reward: string): TextDraft {
  const name = plain(reward, 40);
  return { category: 'game', kind: 'reward_unlocked', body: `You unlocked ${name ? `the ${name}` : 'something new'} on Afterclass. Go put it on.`, path: '/locker' };
}

/** "Frenzy hits Quad in 10 min. Everyone gets 5 placements." `hook` is one short sentence saying why to show up. */
export function eventStarting(event: string, game: string, minutes: number, hook: string): TextDraft {
  const why = plain(hook, 48);
  return {
    category: 'event',
    kind: 'event_starting',
    body: `${plain(event, 24) ?? 'An event'} hits ${plain(game, 16) ?? 'Afterclass'} in ${minutes} min.${why ? ` ${why}` : ''}`,
    path: '/events',
  };
}

/** "ana and 2 others added you on Afterclass." Requests that arrive close together share one text. */
export function friendRequest(): TextDraft {
  return { category: 'social', kind: 'friend_request', body: '{who} added you on Afterclass.', path: '/friends' };
}

/** "ana invited you to Night Owls on Afterclass." A guild name a text cannot carry is left out. */
export function guildInvite(guild: string): TextDraft {
  const name = plain(guild, 31);
  return { category: 'social', kind: 'guild_invite', body: `{who} invited you to ${name ?? 'a crew'} on Afterclass.`, path: '/guilds' };
}

/** "New on Afterclass: RPS. Rock. Paper. Scissors. One winner." The promotional one: it needs the `release` switch. */
export function weeklyRelease(game: string, tagline: string): TextDraft {
  const line = plain(tagline, 60);
  return { category: 'release', kind: 'weekly_release', body: `New on Afterclass: ${plain(game, 24) ?? 'a new game'}.${line ? ` ${line}` : ''}`, path: '/' };
}

// ---- Texts sent at once, outside the queue -----------------------------------------------------

export function verificationCode(code: string): string {
  return `Afterclass code: ${code}. It expires in 10 minutes. Don't share it.`;
}

export const TEXTS_ON = 'Afterclass: texts are on. Msg & data rates may apply. Reply STOP to cancel, HELP for help.';
export const STOPPED = "You're unsubscribed from Afterclass texts. No more messages. Reply START to rejoin.";
export const STARTED = 'Afterclass: this number can get texts again. Nothing is on until you choose it in Settings. Reply STOP to cancel.';

/** Who we are, what it costs, how to stop, where to ask. The address is left out if it would not fit. */
export function helpReply(supportEmail: string | undefined): string {
  const base = 'Afterclass: texts about the campus games you play. Msg & data rates may apply. Reply STOP to cancel.';
  const full = supportEmail ? `${base} Help: ${supportEmail}` : base;
  const length = gsmLength(full);
  return length !== null && length <= 160 ? full : base;
}
