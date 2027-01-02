// apps/web — the dorm's doors (docs/ROOM.md §13, ADR-0058): every part of Afterclass that is not the feed
// or a game opens from a thing that is already in your room, or on the street outside. A plain list with
// no page in it, so a script can read what the dorm reaches. The iPhone app opens the same doors from it.
import type { RoomKey } from './rooms';

/** A thing in the dorm to press. One with a single door opens it; one with several asks which. */
export type PlaceId = 'laptop' | 'board' | 'window' | 'you' | 'stop' | 'post';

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
  { id: 'shop', href: '/shop', label: 'Shop', place: 'laptop', room: 'shop' },
  { id: 'daily', href: '/daily', label: 'Daily', place: 'laptop', room: 'daily' },
  { id: 'rps', href: '/rps', label: 'RPS', place: 'laptop', room: 'rps' },
  { id: 'notifications', href: '/notifications', label: 'Mail', place: 'laptop', room: 'notifications' },
  { id: 'crews', href: '/guilds', label: 'Crews', place: 'board', room: 'guilds' },
  { id: 'events', href: '/events', label: 'Events', place: 'board', room: 'events' },
  { id: 'hunt', href: '/hunt', label: 'The Hunt', place: 'board', room: 'hunt' },
  { id: 'whats-on', href: '/whats-on', label: "What's on", place: 'board', room: 'whats-on', needs: 'whatsOn' },
  { id: 'drops', href: '/drops', label: 'Drops', place: 'board', room: 'drop' },
  { id: 'friends', href: '/friends', label: 'Friends', place: 'window', room: 'friends' },
  { id: 'passing', href: '/passing', label: 'Passing', place: 'window', room: 'passing' },
  { id: 'invite', href: '/invite', label: 'Invite', place: 'window', room: 'invite' },
  { id: 'home', href: '/home', label: 'Shared room', place: 'window', room: 'household', needs: 'home' },
  { id: 'locker', href: '/locker', label: 'Locker', place: 'you', room: 'locker' },
  { id: 'character', href: '/character', label: 'Character', place: 'you', room: 'character' },
  { id: 'achievements', href: '/achievements', label: 'Badges', place: 'you', room: 'achievements' },
  { id: 'scores', href: '/scores', label: 'Scores', place: 'you', room: 'scores' },
  { id: 'wrapped', href: '/wrapped', label: 'Wrapped', place: 'you', room: 'wrapped' },
  { id: 'arcade', href: '/arcade', label: 'Arcade', place: 'stop', room: 'games' },
  { id: 'campus', href: '/whats-on', label: 'Campus', place: 'post', room: 'whats-on', needs: 'whatsOn' },
];

/** What each thing is called when it is read out. */
export const PLACES: Readonly<Record<PlaceId, string>> = {
  laptop: 'Laptop',
  board: 'Corkboard',
  window: 'Window',
  you: 'You',
  stop: 'Bus stop',
  post: 'Campus board',
};

/** The piece the laptop comes on: every player was given one. With it put away, the laptop is on the floor. */
export const LAPTOP_ON = 'fur_dorm_desk';

export type Switches = Readonly<Partial<Record<DoorSwitch, boolean>>>;

/** The doors that stand, for what the server says is on. */
export const doorsOpen = (on: Switches): readonly RoomDoor[] => ROOM_DOORS.filter((d) => !d.needs || on[d.needs] === true);

/** The doors of one place, in order. */
export const doorsAt = (place: PlaceId, on: Switches): readonly RoomDoor[] => doorsOpen(on).filter((d) => d.place === place);
