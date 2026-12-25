// @quad/config — first-line rules for public names (usernames, guild names, guild tags, item
// names). This is a floor, not moderation: it stops impersonation of the platform and the most
// obvious abuse at the door. Player reports and the moderation queue handle everything subtler.
import { platform } from '@quad/core';

const RESERVED = new Set([
  'admin', 'administrator', 'afterclass', 'mod', 'moderator', 'staff', 'support', 'system', 'official',
  'operator', 'root', 'security', 'help', 'me', 'null', 'undefined', 'everyone', 'here', 'quad', 'rutgers',
]);

// ponytail: a short substring list of unambiguous slurs and sexual abuse terms. It will miss creative
// spellings; that is what reporting is for. Grow it from real reports, not from imagination.
const BLOCKED_FRAGMENTS = ['nigg', 'fagg', 'kike', 'chink', 'spic', 'tranny', 'retard', 'rapist', 'pedo', 'nazi', 'hitler', 'kkk'];

/** Letters and digits only, lowercased, with common look-alike digits folded back to letters. */
export function foldName(value: string): string {
  return value
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/[1!|]/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4|@/g, 'a')
    .replace(/5|\$/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z]/g, '');
}

export type NameRejection = 'reserved' | 'blocked';

/** Why a public name is not allowed, or null when it is fine. */
export function rejectName(value: string): NameRejection | null {
  const plain = value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  if (RESERVED.has(plain)) return 'reserved';
  const folded = foldName(value);
  return BLOCKED_FRAGMENTS.some((f) => folded.includes(f)) ? 'blocked' : null;
}

/**
 * The rules as data, for the policy version that records them (docs/SENTINEL.md §2): a change to either
 * list, or to the code of `rejectName`, is a new version.
 */
export const NAME_RULES = { reserved: [...RESERVED], blocked: BLOCKED_FRAGMENTS } as const;

export const HANDLE_PATTERN = /^[a-zA-Z0-9_-]{3,24}$/;

/**
 * A username is 3-24 letters, digits, underscores or hyphens, and passes the name rules. The shape
 * of the name an account is created with is not one a player can pick.
 */
export function isValidHandle(value: string): boolean {
  return HANDLE_PATTERN.test(value) && !platform.isPlaceholderHandle(value) && rejectName(value) === null;
}
