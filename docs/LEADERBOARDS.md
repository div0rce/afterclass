# Afterclass: Scoreboards

> **Platform feature doc.** A scoreboard ranks players (or guilds) of one university by one number the server already stores. Scores are read from stored real activity on every request: nothing is seeded, padded or estimated, and nothing a browser sends can move one. Conforms to [`adr/0011-afterclass-platform-layer.md`](adr/0011-afterclass-platform-layer.md), [`EVENT_SOURCING.md`](EVENT_SOURCING.md) (the event log is the truth), [`MULTI_TENANCY.md`](MULTI_TENANCY.md), [`ACHIEVEMENTS.md`](ACHIEVEMENTS.md), [`API.md`](API.md). Status per requirement: [`PLATFORM_MANIFEST.md`](PLATFORM_MANIFEST.md) §J.
>
> This replaces the Quad-only leaderboard (`GET /api/v1/leaderboards`, its page and its client), which is removed. `/leaderboards` redirects to `/scores`.

## 1. Boards

A board is one entry in `BOARDS` (`apps/api/src/platform/scores.ts`): what it counts, over which periods, and one grouped query that returns every scorer of a university.

| Board | Counts | Periods | Rows | Read from | Signed out |
| --- | --- | --- | --- | --- | --- |
| `quad.placed` | Pixels placed in Quad | week, season, all | players | `game_days` (week), `game_participation.score` (season, all) | yes |
| `quad.standing` | Pixels still on the current canvas | season | players | `pixels`, grouped by owner | yes |
| `exam.best` | Each player's best GPA in Eyes Down, in hundredths, shown as `3.70` (`EYES_DOWN.md` §3) | week, all | players | `solo_runs` | yes |
| `bus.best` | Each player's best run of Last Bus; every solo game has one like it (`RUNS.md` §5) | week, all | players | `solo_runs` | yes |
| `sandwich.best` | Each player's tallest sandwich in Fat Sandwich, in layers (`SANDWICH.md`) | week, all | players | `solo_runs` | yes |
| `deadline.best` | Each player's best round of Drunk Deadline. Listed for, and answered to, only an account that counts as 18 or over (ADR-0050) | week, all | players | `solo_runs` | yes |
| `points` | Achievement points | all | players | `user_achievements` joined to each achievement's worth | no |
| `invites` | Qualified invites | all | players | `platform_referrals` with status `qualified` | no |
| `guilds` | This week's guild score in the current game | week | guilds | `game_days` through `guild_members` | no |

- **A board never mixes games.** It counts one thing in one game, or one platform-wide number. The only score that spans games is achievement points, and each achievement sets its worth explicitly.
- **Guild scoring is capped.** Only a guild's best scorers count and each counts up to a limit (`rewards.guild.scoreTop`, `scoreMemberCap`), so headcount alone cannot win.
- **Adding a game's board** is one line: `playsBoard(gameId, id, name, unit, season)`. The game reports plays through `recordPlay`; the board reads the tallies that call writes.
- **Load-test accounts are never ranked.** `recordPlay` writes no tally for a synthetic account, and every board and guild score leaves synthetic accounts out even if a tally exists (`TESTING.md` §8b).

## 2. Scope and period

| Scope | Who is ranked |
| --- | --- |
| `university` | Every eligible player of the caller's university |
| `friends` | The caller and their accepted friends |
| `guild` | The members of the caller's guild (404 when they are in none) |

Ranks inside `friends` and `guild` are ranks within that group.

| Period | Window |
| --- | --- |
| `week` | Since Monday 00:00 on the campus's own clock (`campusZone`; Rutgers: Eastern time). A Sunday-night play counts for the week it was played in, wherever the server is |
| `season` | The game's current instance (Quad: the newest canvas, open or archived, so a finished term keeps its final board) |
| `all` | Everything |

A board lists the scopes and periods it supports; asking for another is a 422.

## 3. Ranking

- Highest score first. **Ties share a rank and the next rank skips: 1, 2, 2, 4.** Inside a tie the order is by lowercased username (guild slug on the guild board), so it is the same on every request.
- **A score of zero is not listed.** A board lists people who scored.
- Every row carries the player's `PlayerCard` (or the guild's `GuildSummary`).
- `you` is the caller's own row whether or not it is on the page, and `null` when they have no score. On the guild board it is their guild's row.
- `total` is how many hold a rank in that scope.

## 4. Who appears

| Left out | How |
| --- | --- |
| Suspended, banned or otherwise inactive members | Membership must be `active` |
| Accounts with no username | `handleKey` must be set |
| Players of another university | Every query is filtered by the caller's university |
| Players staff removed | An open row in `leaderboard_exclusions` for that board or for all boards (`*`) |
| The other side of a block | Hidden from that caller only. **Ranks stay as computed for everyone**, so a hidden player leaves a gap in the numbers rather than changing anyone's rank |

Staff removal is `PUT /api/v1/staff/scores/exclusions/{handle}` with `{ board?, reason }` (moderator or admin; no `board` means every board). `DELETE` with a reason puts the player back, and their real numbers return because nothing was changed but the visibility. The removal row is kept with who lifted it and why. A player removed from every board, or from `guilds`, does not count toward a guild's score either, and that includes guild weeks already stored: the removal and its lift both flag the stored weeks the player played in for a recount (§13).

## 5. Paging

`limit` is 1 to 100 (default 25). `nextCursor` is opaque: it holds the score and tie key of the last row shown, a position in the ranking rather than an offset.

**Guarantee:** a row whose score does not change while a reader pages is returned exactly once, however the rows around it move. A player whose score changes between two pages may be missed or seen again at their new place; `rank` on every row is always the true rank at the moment of that request.

A cursor that this API did not make is a 422.

## 6. Signed-out reads

A visitor may read the `university` scope of a board marked `public`. The university is the game host's; on the platform host, which has none, it is named with `?university=<slug>`. Those answers are cacheable for 30 seconds. Every other board and scope answers 401. A signed-in player always reads their own university and their answers are `no-store`.

## 7. API

| Method | Path | Auth | Answers |
| --- | --- | --- | --- |
| GET | `/api/v1/scores/boards` | none | 200 `ScoreBoardsResponse`; 429 |
| GET | `/api/v1/scores?board=&scope=&period=&cursor=&limit=&university=` | see §6 | 200 `ScoresResponse`; 401 board or scope needs an account; 404 unknown board, or `scope=guild` with no guild; 422 unsupported scope or period, bad cursor, or no university named; 429 |
| PUT | `/api/v1/staff/scores/exclusions/{handle}` | moderator | 200 `{ excluded: true, board }` (repeating it changes nothing and records nothing); 401; 403; 404 unknown player; 422 unknown board or no reason; 429 |
| DELETE | `/api/v1/staff/scores/exclusions/{handle}` | moderator | 200 `{ excluded: false, board }`; 401; 403; 404 unknown player or nothing to lift; 422; 429 |
| GET | `/api/v1/staff/scores/exclusions?before=&limit=` | moderator | 200 `StaffExclusionsResponse`, newest first, `nextCursor` for the next `before`; 401; 403; 422 bad cursor; 429 |

There is no write endpoint for a score. Responses carry usernames and cosmetics only, never an email address or a phone number.

## 8. Storage

| Table | Role |
| --- | --- |
| `pixel_events` | The truth for Quad. Never read by a board request |
| `game_days` | One row per player, game and UTC day with that day's points. Written by `recordPlay`. Read by everything that is not a weekly board: events, the rivalry, tickets, day-N return |
| `campus_days` | The same tally keyed on the **campus's** day, written in the same statement. The weekly boards read this one (`campus: true` on the window), so the week turns at the campus's Monday midnight. Migration `20270114090000_launch_details`, additive, backfilled from `game_days` |
| `game_participation` | One row per player, game and instance. `score` is the season tally, added in migration `20261207090000_scores` and backfilled from `pixel_events` |
| `pixels` | The current canvas; `quad.standing` groups it by owner |
| `leaderboard_exclusions` | Staff removals; gains `lifted_by_user_id` and `lift_reason` |
| `guild_weeks` | One row per guild per closed week of the `guilds` board in which it scored (§13). Migration `20261211090000_guild_weeks`, additive |

The migration also adds `game_participation(tenant_id, game_id)`, which the all-time read uses. It is additive.

### Recount

The tallies are derived, so they can always be rebuilt: `repo.scores.recountQuad(zones)` recomputes every Quad day and season row from `pixel_events`, writes only the rows that differ and removes day rows with no events behind them. It rebuilds both day tallies: `game_days` by UTC day and `campus_days` by each campus's own day (`zones` is tenant id to IANA zone; the script passes every campus in config). The migration's backfill copies UTC days, so run the recount once after it to move Quad's history onto campus days.

```
pnpm exec turbo run build --filter=@quad/db --filter=@quad/config
DATABASE_URL=postgresql://... node scripts/recount-game-days.mjs
```

It is safe to run at any time and to repeat. A placement that commits while it runs can leave that player's day one off; running it again settles it.

## 9. Cost

Each request runs one grouped query for the board, one query for who may appear, an in-memory sort, and then card lookups for one page. No query runs per row.

| Board | Query | Grows with |
| --- | --- | --- |
| `quad.placed` week | Sum of `game_days` for the university and game since Monday, grouped by player (`game_days(tenant_id, game_id, day)`) | Players who played this week × days played, at most 7 rows each |
| `quad.placed` season | `game_participation` rows of the current instance | Players in the season |
| `quad.placed` all | Sum of `game_participation` grouped by player (`game_participation(tenant_id, game_id)`) | Players × seasons played |
| `quad.standing` | `pixels` of the current canvas grouped by owner (primary-key prefix scan) | Cells on the canvas, not players |
| `points` | `user_achievements` joined to the worth list and to membership, grouped by player | Unlocks at the university |
| `invites` | Qualified `platform_referrals` joined to membership, grouped by inviter | Qualified invites |
| `guilds` | This week's `game_days` capped per player, ranked inside each guild, summed over the best few | Players who played this week |
| every player board | Who may appear: one query over membership, username and open removals for the scorers | Scorers in scope |

**Measured** on a development laptop shared with other work, Postgres 17, 5,040 ranked players (20,040 day rows, 5,040 season rows, 10,137 unlocks; synthetic rows, deleted afterwards):

| Query | Database time |
| --- | --- |
| `quad.placed` week | 36 ms |
| `quad.placed` season | 4 ms |
| `quad.placed` all | 4 ms |
| `points` | 13 ms |
| `guilds` | 24 ms |
| who may appear, all 5,040 | 63 ms (includes building the id list in SQL for the measurement) |

A whole `GET /api/v1/scores` for `quad.placed` with all 5,040 ranked answered in 50 to 150 ms once warm (first request 280 to 430 ms). **Not measured at size:** `quad.standing` (the test canvas held 400 cells; a full 256×256 canvas is 65,536 rows in one index-prefix scan) and `invites` (no qualified invites exist yet). At this size Postgres reads the tally tables whole, so the indexes above matter only once a table holds more than one university or game.

## 10. The page

`/scores` on the platform host (`apps/web/src/app/(platform)/scores/page.tsx`, the room in `apps/web/src/platform/scores.tsx`, styles in `scores.css` beside it). Its controls are built from `GET /scores/boards` and the choice lives in the URL (`?board=&scope=&period=`). The top three stand on a podium, the rest are rows, the caller's own row is pinned above the tab bar when it is further down than what is loaded, and "Load more" follows the cursor. An empty board has one key, straight to the thing that puts a player on it (`firstKey`). It works signed out for public boards.

## 11. Tests

- Unit (`apps/api/src/platform/ranking.test.ts`): ordering, competition ranks, zero scores, cursors, paging.
- Integration (`apps/api/src/__tests__/platform-scores.integration.test.ts`): every number comes from pixels placed through the API in the test. Week, season and all time across a week boundary and a new canvas; the points and invites boards; a client cannot move a score; ties; paging with `you`; validation; friends and guild scopes; another university never appears; suspended and unnamed accounts; blocked pairs; staff removal per board and for all boards, and return; visitor rules; no address in any response; capped guild scoring; recount repairs corrupted rows.
- Guild progression: unit (`apps/api/src/platform/guild-progress.test.ts`: level curve, unlock levels, challenge target, streaks, the last closed week) and integration (`apps/api/src/__tests__/platform-guild-weeks.integration.test.ts`: a closed week is stored once when the pass runs twice and on two servers at once; the stored score equals the live capped score for exactly that week and a big quiet guild does not outrank a small active one; a second save of the same week inserts only new rows and does not fail; nothing is stored for a week that has not ended, weeks before the first close are never ranked, and a missed week after it is made up from real plays only; a staff removal from `guilds` and its lift recount the stored week (a guild suspended since keeps its place), and so do a suspension and a tally recount; another university never appears in ranks or payloads; experience, level, streak, podiums and the challenge on the page come from stored weeks; a locked emblem color is refused with 422 until the level is reached). Web: `apps/web/src/platform/guild-progress.test.tsx` (locked colors carry their unlock level visibly on the swatch).

## 12. Known limits

- The whole board is ranked on each request. That is one grouped query and a sort, fine to tens of thousands of scorers; past that, cache the ranked list per board for a few seconds or rank in SQL.
- Seasons are not snapshotted: a past season's board is not offered once a new one starts, though its rows remain in `game_participation`.
- There is no staff screen or listing endpoint for removals yet; the two calls in §7 are the whole surface.
- Two moderators removing the same player in the same instant can write two open rows. They read as one and are lifted together.

## 13. Guild progression

A guild has a level that grows from its real weekly results. Nothing here is estimated or seeded: every number is a stored closed week of the `guilds` board, or this week's live count.

**Closing a week.** The timed pass (`app.runEvents`, every 30 s on each API node) ends with `closeGuildWeeks` (`apps/api/src/platform/guilds.ts`). For each university with a guild, and each week that has ended (Monday 00:00 UTC plus a 10-minute grace for plays in flight) after the university's newest stored week, it computes the board exactly as the live board does (`repo.guilds.scores` with `since` = the week's Monday and `until` = its Sunday: each member capped at `scoreMemberCap`, the best `scoreTop` counted, staff removals respected, members who joined after the week ended left out) and writes one row per active guild that scored to `guild_weeks` in a single `INSERT ... ON CONFLICT DO NOTHING` (primary key `guild_id, week_start`). Several nodes closing the same week store it once. A week that has not ended is never written. A university with no stored week starts at the last closed week: weeks before the first close are never ranked after the fact, so a deploy awards no podium nobody saw. A week the pass missed after the newest stored one is made up from the stored plays, at most 8 weeks back; if one fails, the pass stops there and retries, so no later week is stored before it. A guild that did not score that week gets no row.

**Corrections after close.** A stored week is rewritten only when a score correction flags it (`recount`, set by `markGuildWeeks` in `packages/db/src/platform/shared.ts`): a staff removal from `guilds` or every board and its lift (the weeks that player played in), a change to an account's standing by moderation (the same), and a recount of the play tallies that changed a row (every stored week). The next pass recounts each flagged week of the last 8 as at close, keeping the guilds it stored even if suspended since, re-ranks them, and replaces the week's rows in one transaction. So xp, level, podiums, streak and unlocks never keep points a correction removed, and get back points a lifted removal restores.

| Column | Meaning |
| --- | --- |
| `score` | The guild's capped week score, the same number the board showed for that week when it closed on time, corrections since then applied |
| `active_members` | Members who scored, counted among the best `scoreTop` |
| `rank` | Among the university's active guilds that scored that week. Ties share a rank: one more than the number of guilds strictly ahead (1, 2, 2, 4), as on the live board |
| `challenge_met` | `active_members` reached the week's challenge target |
| `recount` | A correction flagged the week; the next pass rewrites it and clears this |

**Experience and level.** Experience is the sum of a guild's stored weekly scores. Level `n` needs `500 × n(n−1)/2` experience: level 1 at 0, 2 at 500, 3 at 1,500, 4 at 3,000, 5 at 5,000 (`guildLevel`, `guildLevelXp` in `@quad/core`). Because a week is already capped per member and counts only the best few, a bigger roster does not level faster once its best `scoreTop` play.

**Weekly challenge.** `rewards.guild.challengeMembers` (default 3) distinct members score in the week, but never more than the guild's roster at close or `scoreTop`, so a two-player guild needs two (`guildChallengeTarget`). This week's progress on the page is live; whether a closed week met it is stored.

**Streak.** Weeks in a row, ending with the last closed week, with the challenge met. A week with no stored row breaks it.

**Podiums.** Every stored week with rank 1 to 3 is a trophy on the guild page next to event trophies (`kind: 'week'` versus `kind: 'event'`), and `progression.podiums` counts them.

**Unlocks, cosmetic only.** Levels unlock extra emblem colors: Bronze and Silver at level 3, Brass and Royal at level 5 (`GUILD_UNLOCK_COLORS`). The designer shows locked colors with the level that unlocks them, as an `L3`/`L5` badge on the swatch (visible on a phone, not only in a tooltip); the server refuses a locked color on create and on edit with 422, whatever the page sends.

**What it never affects.** Level, experience, streak, the challenge and unlocks change no score, rank, event entry, prize, ticket amount or game rule. The board itself is unchanged: it still ranks by this week's capped score. Progression reads only guild-level totals; no member's name, address or personal number is in it.

**Known limits.** A week written late (a missed close, the first close after a deploy that lands mid-week, or a recount) is computed with guild rosters and guild status at the time it is written: a member who left since is not counted, and a late close leaves out a guild suspended since. Its challenge target uses the roster at that time too. A correction older than the last 8 closed weeks is not applied to stored weeks. The guild page reads every stored week of the guild on each view; aggregate in SQL once guilds have years of weeks. Rows record the current game's board (`currentGame()`); they do not name a game.

## 14. Campus rivalry

A weekly standing of campuses against each other, read from the same stored play as the boards.

- **What it counts.** For the current UTC week (Monday 00:00 UTC on), each active campus's points from every game (`game_days.score` summed) and the number of distinct players who scored them. Load-test accounts are left out of both (`realPlayer`). Ranked by points, ties sharing a rank as in §3.
- **Two or more, or nothing.** When fewer than two campuses scored this week, `campuses` is empty and the homepage card is not drawn. No rival is ever made up, and a campus whose only scorers are load-test accounts does not count.
- **Where it shows.** The homepage card under the season's games (`apps/web/src/platform/rivalry.tsx`), and the weekly email after the week closes (`NOTIFICATIONS.md` §12).
- **API.** `GET /api/v1/rivalry`, public, no account: `RivalryResponse { weekStart, weekEnd, campuses: [{ slug, name, rank, points, players }] }`. One database read serves a minute of requests (`Cache-Control: public, max-age=60`); 120 requests a minute per IP.
- **Cost.** One grouped query over this week's `game_days` (`game_days(tenant_id, game_id, day)` does not lead with the day, so this reads the week's rows of every campus; fine while that is thousands of rows, add an index on `day` past that).

Rival pushes (passed on Quad's weekly board, pixels painted over) are notifications, not a board: `NOTIFICATIONS.md` §12.
