# Feed (what the campus did since you last looked)

The feed is a page at `/feed`. It opens on today's game, then shows what happened on the reader's campus since they last caught up: who finished the daily five, who knocked whom out, who found a drop. It ends at "You're caught up". The product decision is ADR-0030.

This is the first slice of the feed: the catch-up. The endless mix of things to play below the line is a later change.

## 1. Who reads what

1. **The feed is public to a campus.** Every signed-in player of a campus reads the same events, by handle. A visitor reads them too when the address names the campus (`/feed?campus=rutgers`) or the site is that campus's own. There is no default campus: with neither, the page asks for a sign-in.
2. **One campus never reads another's.** Every read names the campus.
3. **What differs per reader is the order and who is left out**, never the facts (§3, §4).

## 2. What is recorded

One row in `feed_events` per thing that happened, written by the game after it has committed the thing itself. Writing is best-effort and safe to repeat: the row's key is the kind, the player and what it was about.

| Kind | Written when | About |
|---|---|---|
| `daily.finished` | An account finishes the day's five | The campus day |
| `drop.claimed` | An account claims a drop for the first time | The drop |
| `knockout.rps` | A bracket match ends with a winner | The match, with the round and the player knocked out |

A guest's game and a load-test account's play write nothing. A new kind is one entry in `@quad/core` `feed.KINDS`, one writer and one card.

## 3. The catch-up

1. **Today first.** The first card is always today's daily game for this reader (waiting, done, or not offered at this campus) with their streak from the stored streak.
2. **The window** runs from the reader's last catch-up to now, and never more than 7 days back.
3. **Folding.** Events of one kind about one thing, at the same closeness, are one card: "@ana, @ben and 4 more finished the daily five". The count is the number of events in the fold. A card names 3 handles at most. A knockout is never folded.
4. **Order.** What happened to the reader comes first, whatever its age. The rest are ordered by closeness × freshness × kind:

   | Factor | Values |
   |---|---|
   | Closeness | You 4, a friend 3, someone in your guild 2, the campus 1 |
   | Freshness | Halves every 12 hours |
   | Kind | Knockout 1.0, daily finished 0.7, drop found 0.7 |

5. **The cap.** 12 cards at most, the Today card included, then "You're caught up".
6. **Caught up is a fact.** The page tells the server when the last card has been on screen (`POST /api/v1/feed/seen` with the `until` the feed gave), and the next catch-up starts at that time, not at the time of the call: news that came while the page sat open is still new. It never moves back.

The order is `feed.catchUp` in `@quad/core`: a pure function, so the same events give the same cards on a reload.

## 4. Who is never named

1. **A player who turned on "Hide me from the feed".** The switch is on the feed page. A hidden player is still counted and ranked on boards; no card on anyone's feed names them, as the one who did a thing or the one it was done to.
2. **Anyone the reader has a block with**, in either direction. Nobody else's feed changes.
3. **Load-test accounts**, accounts that are not active, and accounts without a handle.
4. **A deleted account.** Its events are deleted with it.

A drop is shown **an hour after the claim**, by the drop's name and item, never its place. A card says someone found it; it never says where anyone is now. For the catch-up window a drop counts from the hour it could be shown, so one claimed just before a reader caught up still reaches them.

## 5. What is not here

No following, no comments, no reactions, no free text. A card holds handles, a drop's name and numbers. There is nothing a player can write, so there is nothing to moderate beyond the handle rules that already apply.

## 6. What it stores

| Table | Holds | Kept |
|---|---|---|
| `feed_events` | Campus, kind, the player, the player it was done to (knockouts), what it was about, the round, the time | Until either account is deleted |
| `feed_prefs` | Per player: when they last caught up, and the hide-me switch | Until the account is deleted |

Two counters per campus day, with no account on them (`ANALYTICS.md` §13.1): `feed/opened` and `feed/caught_up`. Their ratio is the hit bar's caught-up rate.

## 7. API

| Route | Who | Does |
|---|---|---|
| `GET /api/v1/feed` | Anyone at a campus | The cards (`feed.FeedResponse`). `?campus=<slug>` for a visitor |
| `POST /api/v1/feed/seen` | Account | `{ "until" }`: marks the catch-up read up to the time the feed gave. 204 |
| `PUT /api/v1/feed/me` | Account | `{ "hidden": true \| false }` |

## 8. Tests

`apps/api/src/platform/feed-rules.test.ts` (closeness, score, window, folding, cap, stable order), `apps/api/src/__tests__/platform-feed.integration.test.ts` (the real app and database) and `apps/web/src/platform/feed.test.ts` (the words on a card).
