// @quad/core — transit (docs/BUSES.md): the shapes every part of the Bus tab shares. Nothing here names a
// campus, a bus company or a tracking app: a source is turned into these and the rest never asks where it came from.

/** Latitude and longitude, in degrees. */
export type LatLon = readonly [number, number];

export interface Stop {
  readonly id: string;
  readonly name: string;
  readonly at: LatLon;
  /** The part of campus it is in. */
  readonly zone?: string;
}

/** When a line runs without printed times: about every so many minutes between two times of day. */
export interface Service {
  /** 0 is Sunday. The day is the one the service starts on. */
  readonly days: readonly number[];
  /** Minutes after midnight. `to` passes 1440 when the line runs past midnight. */
  readonly from: number;
  readonly to: number;
  readonly every: number;
}

/** One route in one direction or loop: its stops in order and how long each stretch takes on a quiet road. */
export interface Line {
  readonly id: string;
  /** What the bus's sign reads. */
  readonly name: string;
  readonly color: string;
  /** The color that reads on it. */
  readonly ink: string;
  readonly stops: readonly string[];
  /** The last stop leads back to the first. */
  readonly loop: boolean;
  /** Seconds from each stop to the next, as the timetable has it; one more entry than gaps when it loops. */
  readonly secs: readonly number[];
  /** The road it follows. Absent: straight from stop to stop. */
  readonly path?: readonly LatLon[];
  readonly service?: readonly Service[];
}

/** One timetabled run: a line leaving its first stop `start` seconds after the service day began. */
export interface Trip {
  readonly line: string;
  readonly service: string;
  readonly start: number;
}

/** The days a set of trips runs, by calendar day (YYYY-MM-DD). */
export interface Calendar {
  readonly id: string;
  readonly days: readonly number[];
  readonly from: string;
  readonly to: string;
  readonly added: readonly string[];
  readonly removed: readonly string[];
}

/** Somewhere a student goes: a building with its codes on a schedule, a spot friends can be seen at, or a home, which is never named to anyone. */
export interface Place {
  readonly id: string;
  readonly name: string;
  readonly zone: string;
  readonly at: LatLon;
  readonly codes?: readonly string[];
  readonly kind: 'class' | 'spot' | 'home';
}

export interface Network {
  readonly stops: readonly Stop[];
  readonly lines: readonly Line[];
  readonly places: readonly Place[];
  /** Stops and roads were put down by eye: a bus may be seen farther from its line. */
  readonly rough?: boolean;
  readonly trips?: readonly Trip[];
  readonly calendars?: readonly Calendar[];
}

/** Where one bus was seen, by the feed or by a rider on it. */
export interface Sighting {
  readonly id: string;
  /** Lines it may be on: a feed names a route, and a route can be several lines. */
  readonly lines: readonly string[];
  readonly at: LatLon;
  /** When, in milliseconds. */
  readonly seen: number;
  readonly source: 'feed' | 'rider';
  /** How full, 0 to 1, when the source counts. */
  readonly full?: number;
  /** Which way it points, in degrees from north, when the source says. */
  readonly heading?: number;
}

/** What is wrong somewhere, in the source's own words. */
export interface Alert {
  readonly id: string;
  readonly text: string;
  readonly lines: readonly string[];
  readonly stops: readonly string[];
}
