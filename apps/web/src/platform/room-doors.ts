// apps/web — the dorm's doors (docs/ROOM.md §13, ADR-0058): every part of Afterclass that is not the feed
// or a game opens from a thing in the hallway under your room, or on the street outside. A plain list with
// no page in it, so a script can read what the dorm reaches. The iPhone app draws the same hallway from it.
import type { RoomKey } from './rooms';

/** A thing in the dorm to press. One with a single door opens it; one with several asks which. */
export type PlaceId = 'board' | 'shop' | 'lockers' | 'trophies' | 'stairs' | 'mail' | 'calendar' | 'crew' | 'stop' | 'post';

/** A door only some campuses have: it stands there when the server says so, and otherwise not at all. */
export type DoorSwitch = 'whatsOn' | 'home';

export interface RoomDoor {
  readonly id: string;
  readonly href: string;
  readonly label: string;
  readonly place: PlaceId;
  /** The room whose color and icon it wears (rooms.ts). */
  readonly room: RoomKey;
  readonly needs?: DoorSwitch;
}

export const ROOM_DOORS: readonly RoomDoor[] = [
  { id: 'shop', href: '/shop', label: 'Shop', place: 'shop', room: 'shop' },
  { id: 'locker', href: '/locker', label: 'Locker', place: 'lockers', room: 'locker' },
  { id: 'character', href: '/character', label: 'Character', place: 'lockers', room: 'character' },
  { id: 'friends', href: '/friends', label: 'Friends', place: 'stairs', room: 'friends' },
  { id: 'passing', href: '/passing', label: 'Passing', place: 'stairs', room: 'passing' },
  { id: 'invite', href: '/invite', label: 'Invite', place: 'stairs', room: 'invite' },
  { id: 'home', href: '/home', label: 'Shared room', place: 'stairs', room: 'household', needs: 'home' },
  { id: 'crews', href: '/guilds', label: 'Crews', place: 'crew', room: 'guilds' },
  { id: 'events', href: '/events', label: 'Events', place: 'board', room: 'events' },
  { id: 'whats-on', href: '/whats-on', label: "What's on", place: 'board', room: 'whats-on', needs: 'whatsOn' },
  { id: 'drops', href: '/drops', label: 'Drops', place: 'board', room: 'drop' },
  { id: 'hunt', href: '/hunt', label: 'The Hunt', place: 'board', room: 'hunt' },
  { id: 'daily', href: '/daily', label: 'Daily', place: 'calendar', room: 'daily' },
  { id: 'achievements', href: '/achievements', label: 'Badges', place: 'trophies', room: 'achievements' },
  { id: 'scores', href: '/scores', label: 'Scores', place: 'trophies', room: 'scores' },
  { id: 'wrapped', href: '/wrapped', label: 'Wrapped', place: 'trophies', room: 'wrapped' },
  { id: 'notifications', href: '/notifications', label: 'Mail', place: 'mail', room: 'notifications' },
  { id: 'arcade', href: '/arcade', label: 'Arcade', place: 'stop', room: 'games' },
  { id: 'campus', href: '/whats-on', label: 'Campus', place: 'post', room: 'whats-on', needs: 'whatsOn' },
];

/** What each thing is called when it is read out. */
export const PLACES: Readonly<Record<PlaceId, string>> = {
  board: 'Notice board',
  shop: 'Vending machine',
  lockers: 'Lockers',
  trophies: 'Trophy case',
  stairs: 'Stairwell door',
  mail: 'Mailboxes',
  calendar: 'Wall calendar',
  crew: 'Crew banner',
  stop: 'Bus stop',
  post: 'Campus board',
};

export type Switches = Readonly<Partial<Record<DoorSwitch, boolean>>>;

/** The doors that stand, for what the server says is on. */
export const doorsOpen = (on: Switches): readonly RoomDoor[] => ROOM_DOORS.filter((d) => !d.needs || on[d.needs] === true);

/** The doors of one place, in order. */
export const doorsAt = (place: PlaceId, on: Switches): readonly RoomDoor[] => doorsOpen(on).filter((d) => d.place === place);
