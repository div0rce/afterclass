// Afterclass — the look of a profile page that an Afterclass+ subscriber picks (docs/PROFILES.md §5b,
// docs/PAYMENTS.md §1). Two choices, both only paint: the page's color and the cut of its card. They
// change nothing anyone can play, win or earn (ADR-0013 §2 item 7). The server stores them as two
// short names and sends them with a profile only while its owner's subscription is paid up; the page
// turns a name into paint.

/** The colors a profile can take, by name. The values are the rooms' own marquee colors. */
export const PROFILE_COLORS = {
  ticket: '#ffd635',
  ice: '#51e9f4',
  rose: '#ff4d8f',
  cobalt: '#2743ff',
  teal: '#0fa697',
  ember: '#ff7a1a',
  mint: '#7cf29a',
  red: '#ff5c5c',
  grape: '#c77dff',
  lime: '#b6f03c',
  paper: '#f7f4ea',
} as const;

export type ProfileColor = keyof typeof PROFILE_COLORS;

/** The cuts of the card: a ticket stub, a photo taped up, a marquee with its row of bulbs. */
export const PROFILE_CARDS = ['ticket', 'photo', 'marquee'] as const;

export type ProfileCard = (typeof PROFILE_CARDS)[number];

/** What a profile carries: either choice may be absent, which is the plain look. */
export interface ProfileLook {
  readonly color?: ProfileColor;
  readonly card?: ProfileCard;
}

/** A change to the look: a name sets a choice, null takes it off, absent leaves it. */
export interface ProfileLookPatch {
  readonly color?: ProfileColor | null;
  readonly card?: ProfileCard | null;
}

export const isProfileColor = (v: unknown): v is ProfileColor => typeof v === 'string' && Object.hasOwn(PROFILE_COLORS, v);
export const isProfileCard = (v: unknown): v is ProfileCard => typeof v === 'string' && (PROFILE_CARDS as readonly string[]).includes(v);

/** A request's `look` as a patch, or null when it names a color or a cut that does not exist. */
export function parseProfileLook(raw: unknown): ProfileLookPatch | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { color, card } = raw as Record<string, unknown>;
  if (color !== undefined && color !== null && !isProfileColor(color)) return null;
  if (card !== undefined && card !== null && !isProfileCard(card)) return null;
  return { ...(color !== undefined ? { color } : {}), ...(card !== undefined ? { card } : {}) };
}

/** A patch that puts a choice on (rather than only taking choices off) is the part that needs Afterclass+. */
export const setsProfileLook = (patch: ProfileLookPatch): boolean => (patch.color ?? null) !== null || (patch.card ?? null) !== null;

/**
 * The look a profile is sent with: what is stored, and only while the owner is a subscriber. A name
 * the list no longer holds is dropped, so retiring a color never breaks a page.
 */
export function profileLookFor(stored: { readonly color: string | null; readonly card: string | null }, plus: boolean): ProfileLook | undefined {
  if (!plus) return undefined;
  const look: ProfileLook = { ...(isProfileColor(stored.color) ? { color: stored.color } : {}), ...(isProfileCard(stored.card) ? { card: stored.card } : {}) };
  return look.color || look.card ? look : undefined;
}
