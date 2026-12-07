// apps/api — access codes for invite-only events (docs/EVENTS.md §3a). The idea is continuitykit's
// (`lib/security/accessCode.ts`: a code checked against a stored hash); the shape is ours.
//
// A code is 12 characters of Crockford base32 (60 random bits), shown as ABCD-EFGH-JKLM. Only its
// SHA-256 is stored. A slow hash (continuitykit used bcrypt) is for codes people choose; these are
// random and long, so a fast hash lets the code be looked up directly, and guessing is held off by
// the size of the space and the rate limit on redeeming.
import { createHash, randomBytes } from 'node:crypto';

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 12;

export function newAccessCode(): string {
  // 256 is a multiple of 32, so taking each byte mod 32 is uniform.
  const chars = [...randomBytes(LENGTH)].map((b) => ALPHABET[b % 32]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

/** What a player typed, as it was made: case, spaces and dashes ignored, O read as 0 and I or L as 1. */
export function normalizeAccessCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return code.length === LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

export function hashAccessCode(normalized: string): string {
  return createHash('sha256').update(normalized).digest('hex');
}
