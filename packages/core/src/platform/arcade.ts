// @quad/core — GET /api/v1/arcade: the arcade page as data, for an app that draws it itself. The order,
// the words and which game can be opened are the server's; `packages/config/src/lineup.ts` makes it.

/** One game on the arcade: its cover and the line under it. */
export interface ArcadeCover {
  /** Its own among the page's covers. */
  readonly key: string;
  /** Which drawing it is: a game's id, or `encore` for a week whose returning game is not named yet. */
  readonly cover: string;
  readonly name: string;
  readonly tagline: string;
  /** Where the game stands: "Still open", "Jan 25", "Week 3", "Later". */
  readonly when: string;
  /** Where it is played: an address of ours, or a path on this site. Only a game that can be played has one. */
  readonly url?: string;
  /** When its week opens, for a week with a date. */
  readonly startsAt?: string;
  /** The one release the page counts down to. */
  readonly opensAt?: string;
}

/** The game on the stage. `when` is null once it is simply out. */
export interface ArcadeTop extends Omit<ArcadeCover, 'when'> {
  readonly when: string | null;
  /** When its week closes. Null while launch is not set. */
  readonly endsAt: string | null;
}

export interface ArcadeResponse {
  /** The server's clock, which the countdown runs on. */
  readonly now: number;
  /** Null when there is no game to show. */
  readonly top: ArcadeTop | null;
  /** The daily game is on: it is today's game, in its own band. */
  readonly daily: boolean;
  /** The rest of the season, then a few games for later: always an even count while there are some. */
  readonly shelf: readonly ArcadeCover[];
}

/** GET /api/v1/arcade/adults: covers only a player who has said they are 18 or over is sent (ADR-0050). Empty for anyone else. */
export interface ArcadeAdultsResponse {
  readonly shelf: readonly ArcadeCover[];
}
