// @quad/core — transit: what the Rides tab is sent (docs/API.md). Times are ISO so every screen counts down by itself.
import type { Meeting } from './classes.js';
import type { Room } from './full.js';
import type { LatLon } from './types.js';
import type { PlayerCard } from '../platform/index.js';

export interface Sign {
  readonly line: string;
  readonly name: string;
  readonly color: string;
  readonly ink: string;
}

/** The map and the lists: asked once and kept, since it changes only when the routes do. */
export interface NetworkView {
  readonly version: string;
  readonly stops: readonly { readonly id: string; readonly name: string; readonly at: LatLon; readonly zone?: string }[];
  readonly lines: readonly (Sign & { readonly stops: readonly string[]; readonly loop: boolean; readonly path: readonly LatLon[] })[];
  readonly places: readonly { readonly id: string; readonly name: string; readonly zone: string; readonly at: LatLon; readonly kind: 'class' | 'spot' | 'home' }[];
  /** These buses are made up, for trying the tab. */
  readonly rehearsal: boolean;
  /** The source sees every bus. Without it only buses somebody is riding are on the map. */
  readonly live: boolean;
}

export interface LegView {
  readonly signs: readonly Sign[];
  readonly bus: string | null;
  readonly kind: 'live' | 'rider' | 'table' | 'about';
  readonly on: { readonly stop: string; readonly name: string; readonly at: string };
  readonly off: { readonly stop: string; readonly name: string; readonly at: string };
}

export interface WayView {
  readonly say: string;
  readonly legs: readonly LegView[];
  /** When to walk out. */
  readonly leaveAt: string;
  readonly arriveAt: string;
  /** Nine times in ten it is no later than this. */
  readonly lateAt: string;
  readonly walkMin: number;
  /** Small words under it: "From the timetable". */
  readonly sure: string;
  /** The change is not a safe one. */
  readonly tight: boolean;
}

export interface BusView {
  readonly id: string;
  readonly line: string;
  readonly at: LatLon;
  readonly heading: number;
  readonly seenAt: string;
  readonly next: string | null;
  /** On break since, or null. */
  readonly restSince: string | null;
  /** It is standing still and can be reported. */
  readonly canReport: boolean;
  readonly room: Room | null;
  /** The room is our own estimate, so it is said with "probably". */
  readonly guess: boolean;
  /** Somebody on it is sharing. */
  readonly riders: boolean;
}

/** The next buses at the nearest stop. */
export interface DueView {
  readonly sign: Sign;
  readonly stop: string;
  readonly toward: string;
  readonly at: string;
  readonly bus: string | null;
  readonly kind: LegView['kind'];
  readonly rest: boolean;
}

/** A break somebody at the stop told us about, on a bus nothing tracks. */
export interface SaidView {
  readonly sign: Sign;
  readonly stop: string;
  readonly name: string;
  readonly since: string;
}

export interface NowView {
  /** The network these answers are about: when it is not the one the app holds, the map is asked for again. */
  readonly net: string;
  readonly at: string;
  /** go: there is a way. class: it is to the next class. quiet: nowhere to go was said. none: nothing runs there now. */
  readonly state: 'go' | 'class' | 'quiet' | 'none';
  readonly to: { readonly id: string; readonly name: string } | null;
  readonly klass: { readonly name: string; readonly room: string; readonly startsAt: string } | null;
  readonly ways: readonly WayView[];
  readonly why: string;
  /** Minutes late for class, going right now. 0 when on time. */
  readonly lateMin: number;
  readonly due: readonly DueView[];
  readonly buses: readonly BusView[];
  readonly breaks: readonly SaidView[];
  readonly alerts: readonly string[];
  /** Too old to trust after this. */
  readonly staleAt: string;
}

/** The widget's and the lock screen's whole answer. */
export interface GlanceView {
  readonly state: 'go' | 'class' | 'quiet' | 'off';
  readonly leaveAt: string | null;
  readonly line: { readonly name: string; readonly color: string; readonly ink: string } | null;
  readonly stop: string;
  readonly to: string;
  readonly arriveAt: string | null;
  readonly staleAt: string;
  readonly say: string;
}

export interface ClassesView {
  readonly classes: readonly Meeting[];
  /** The campus day after which they are deleted. */
  readonly until: string | null;
}

export interface FriendsView {
  /** Null when you are not on the map. */
  readonly me: { readonly until: string; readonly only: readonly string[] | null } | null;
  /** What stands in the way of turning it on. */
  readonly needs: 'age' | null;
  readonly friends: readonly { readonly player: PlayerCard; readonly spot: string | null; readonly zone: string; readonly at: string }[];
}

export interface EtaView {
  readonly who: string;
  readonly look: string;
  readonly to: string;
  readonly say: string;
  readonly signs: readonly Sign[];
  readonly arriveAt: string;
  readonly state: 'going' | 'there' | 'over';
}

/** A new arrival link, to hand to the share sheet. */
export interface EtaMade {
  readonly code: string;
  readonly url: string;
  readonly arriveAt: string;
}

/** What a phone sharing its ride is told back. */
export interface RideView {
  readonly id: string;
  readonly line: string;
  /** The bus it is on, once it has moved along its line. */
  readonly bus: string | null;
  /** off: it left the road, so the sharing ended by itself. */
  readonly state: 'on' | 'off';
}
