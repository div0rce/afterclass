// apps/web — the rooms of Afterclass. Like a game's cover, every room owns one color; the page
// around it stays the same night. Adding a room is one entry here plus its page.
import type { SpriteName } from './pixels';

export interface RoomDef {
  readonly href: string;
  readonly label: string;
  readonly icon: SpriteName;
  /** The room's marquee color and the type color that reads on it. */
  readonly color: string;
  readonly ink: string;
}

const INK = '#0b0d1c';

export const ROOMS = {
  games: { href: '/arcade', label: 'Arcade', icon: 'pad', color: '#f7f4ea', ink: INK },
  shop: { href: '/shop', label: 'Shop', icon: 'ticket', color: '#ffd635', ink: INK },
  locker: { href: '/locker', label: 'Locker', icon: 'chest', color: '#51e9f4', ink: INK },
  character: { href: '/character', label: 'Character', icon: 'person', color: '#ffb3cf', ink: INK },
  scores: { href: '/scores', label: 'Scores', icon: 'trophy', color: '#2743ff', ink: '#fff' },
  friends: { href: '/friends', label: 'Friends', icon: 'heart', color: '#ff4d8f', ink: INK },
  guilds: { href: '/guilds', label: 'Crews', icon: 'banner', color: '#0fa697', ink: INK },
  events: { href: '/events', label: 'Events', icon: 'flag', color: '#ff7a1a', ink: INK },
  drop: { href: '/d', label: 'Drop', icon: 'gift', color: '#ff9d4d', ink: INK },
  hunt: { href: '/hunt', label: 'The Hunt', icon: 'pin', color: '#19c2a0', ink: INK },
  daily: { href: '/daily', label: 'Daily', icon: 'clock', color: '#7cf29a', ink: INK },
  room: { href: '/room', label: 'Room', icon: 'bed', color: '#ff8f6b', ink: INK },
  household: { href: '/home', label: 'Home', icon: 'home', color: '#9be8d8', ink: INK },
  feed: { href: '/feed', label: 'Feed', icon: 'bolt', color: '#f7f4ea', ink: INK },
  wrapped: { href: '/wrapped', label: 'Wrapped', icon: 'star', color: '#ffd635', ink: INK },
  party: { href: '/party', label: 'Pregame', icon: 'pad', color: '#b9ff3d', ink: INK },
  rps: { href: '/rps', label: 'RPS', icon: 'bracket', color: '#ff5c5c', ink: INK },
  squirrels: { href: '/squirrels', label: 'Squirrels', icon: 'pad', color: '#ffcf40', ink: INK },
  bus: { href: '/bus', label: 'Last Bus', icon: 'pad', color: '#ffa629', ink: INK },
  exam: { href: '/exam', label: 'Eyes Down', icon: 'pencil', color: '#96f2d3', ink: INK },
  sandwich: { href: '/sandwich', label: 'Fat Sandwich', icon: 'pad', color: '#ffcc00', ink: INK },
  list: { href: '/list', label: 'Not on the List', icon: 'lock', color: '#4fb4f2', ink: INK },
  'whats-on': { href: '/whats-on', label: "What's on", icon: 'calendar', color: '#ffb000', ink: INK },
  bracket: { href: '/bracket', label: 'Bracket', icon: 'bracket', color: '#ffd635', ink: INK },
  blackout: { href: '/blackout', label: 'Blackout', icon: 'bolt', color: '#ffc94d', ink: INK },
  valentine: { href: '/valentine', label: 'Valentine', icon: 'heart', color: '#ff8fb1', ink: INK },
  ground: { href: '/ground', label: 'Common Ground', icon: 'flame', color: '#ff8a3c', ink: INK },
  passing: { href: '/passing', label: 'Passing', icon: 'person', color: '#9dd1ff', ink: INK },
  achievements: { href: '/achievements', label: 'Achievements', icon: 'shield', color: '#c77dff', ink: INK },
  invite: { href: '/invite', label: 'Invite', icon: 'mail', color: '#b6f03c', ink: INK },
  ambassadors: { href: '/ambassadors', label: 'Ambassadors', icon: 'crown', color: '#3ddc84', ink: INK },
  plus: { href: '/plus', label: 'Afterclass+', icon: 'plus', color: '#a98bff', ink: INK },
  store: { href: '/store', label: 'Store', icon: 'ticket', color: '#ffb35c', ink: INK },
  workshop: { href: '/workshop', label: 'Workshop', icon: 'pencil', color: '#ff99aa', ink: INK },
  market: { href: '/market', label: 'Market', icon: 'chest', color: '#ffb36b', ink: INK },
  schools: { href: '/schools', label: 'Schools', icon: 'crown', color: '#8fa8ff', ink: INK },
  notifications: { href: '/notifications', label: 'Notifications', icon: 'bell', color: '#f7f4ea', ink: INK },
  settings: { href: '/settings', label: 'Settings', icon: 'gear', color: '#f7f4ea', ink: INK },
  you: { href: '/you', label: 'You', icon: 'person', color: '#ffd635', ink: INK },
  terms: { href: '/terms', label: 'Terms', icon: 'check', color: '#f7f4ea', ink: INK },
  privacy: { href: '/privacy', label: 'Privacy', icon: 'lock', color: '#f7f4ea', ink: INK },
  policy: { href: '/policy', label: 'Content policy', icon: 'shield', color: '#f7f4ea', ink: INK },
  partners: { href: '/partners', label: 'Partners', icon: 'flag', color: '#ffb7a1', ink: INK },
  admin: { href: '/admin', label: 'Staff desk', icon: 'shield', color: '#f7f4ea', ink: INK },
  deadline: { href: '/deadline', label: '18+', icon: 'clock', color: '#b8c4ff', ink: INK },
  account: { href: '/signin', label: 'Sign in', icon: 'person', color: '#ffd635', ink: INK },
} as const satisfies Record<string, RoomDef>;

export type RoomKey = keyof typeof ROOMS;

/** The tabs under a player's thumb, left to right: where the app opens, the games, your room. A page
 *  change moves the way its tab sits. Room first was tried and taken back the same day (Dec 25). */
export const TABS: readonly RoomKey[] = ['feed', 'games', 'room'];

const inside = (pathname: string, href: string): boolean => pathname === href || pathname.startsWith(`${href}/`);

/** Whether a page is one of the arcade's own games: its tab stays lit in them, and their way back is the
 *  arcade (ways-back.ts). */
export function arcadeHolds(pathname: string): boolean {
  return ['/daily', '/rps', '/hunt', '/bracket', '/blackout', '/valentine', '/squirrels', '/bus', '/exam', '/sandwich', '/ground', '/list', '/whats-on', '/deadline', '/party'].some((href) => inside(pathname, href));
}

/** Rooms reached from the You hub: every room the tab bar does not hold. */
const HUB: readonly RoomKey[] = ['shop', 'scores', 'friends', 'locker', 'character', 'achievements', 'invite', 'plus', 'store', 'ambassadors', 'workshop', 'market', 'settings', 'admin', 'notifications', 'guilds', 'events', 'schools', 'terms', 'privacy', 'policy', 'wrapped', 'passing', 'household'];
/** The You button stays lit in them. The bell lights itself, so the button leaves it alone. */
export const AVATAR_YOU: readonly RoomKey[] = HUB.filter((k) => k !== 'notifications');

/** The room a path belongs to, for lighting the right tab. */
export function roomOfPath(pathname: string): RoomKey | null {
  // A visitor's front door is the arcade; a signed-in player is sent on to the feed before it draws.
  if (pathname === '/') return 'games';
  const hit = (Object.keys(ROOMS) as RoomKey[]).find((k) => (pathname === ROOMS[k].href || pathname.startsWith(`${ROOMS[k].href}/`)));
  return hit ?? null;
}
