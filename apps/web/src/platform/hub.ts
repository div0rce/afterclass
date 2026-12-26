// apps/web — the doors on You: every room the tab bar does not hold, in the order they stand there. The
// iPhone app draws the same wall from this list (docs/IOS.md §1a).
import { ROOMS, type RoomKey } from './rooms';

export interface HubDoor {
  readonly room: RoomKey;
  readonly href: string;
  readonly label: string;
}

const door = (room: RoomKey, href: string = ROOMS[room].href, label: string = ROOMS[room].label): HubDoor => ({ room, href, label });

/** The four doors a player opens most: each a full thumb, in its room's color. */
export const MAIN_DOORS: readonly HubDoor[] = [door('shop'), door('locker'), door('friends'), door('scores')];

/** Every other room, as a key with its name. The drop page lists what is out now; a tag opens /d. */
export const MORE_DOORS: readonly HubDoor[] = [
  door('daily'),
  door('rps'),
  door('drop', '/drops', 'Drops'),
  door('hunt'),
  door('guilds'),
  door('events'),
  door('achievements'),
  door('wrapped'),
  door('invite'),
  door('workshop'),
  door('market'),
  door('store'),
];

/** Across the bottom, in its own color. */
export const WIDE_DOOR: HubDoor = door('plus');
