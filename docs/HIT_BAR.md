# The Hit Bar

Eleven numbers say whether the spring launch worked. Each is read against two levels set before launch: at or above the first is a **hit**, below the second is a **worry**, and between them is **keep watching**, which is not a result. The read is on the campus's `readDay` (Rutgers: Feb 15, 2027, four weeks after launch). Nothing here is tuned after the fact: a level changes only in `packages/core/src/platform/bar.ts`, in a PR, with the reason.

Code: `packages/core/src/platform/bar.ts` (the levels and the arithmetic, pure), `apps/api/src/platform/bar.ts` (the route), `apps/web/src/platform/desk-bar.tsx` (the page), `packages/config/src/tenants.ts` (each campus's launch dates, player targets and chalk addresses).

## 1. The measures

| Measure | Counted as | Hit | Worry | Read from |
| --- | --- | --- | --- | --- |
| Next-day return | Of players whose first play was on one campus day, the share who play the next campus day. Every first day since launch whose next day is over | 50% | under 30% | `active_days` |
| Week-4 retention | Of launch-week players (launch day and the six after), the share who play in the seven days before the read day | 40% | under 20% | `active_days` |
| Daily stickiness | Daily players over the players of the seven days ending that day, averaged over the fourth week. Before the fourth week is over: the last seven days that are, marked "So far" | 35% | under 20% | `active_days` |
| Weekly-game return | Of one release week's players, the share who play in the next (`ANALYTICS.md` §13.6). The newest pair of weeks that has closed | 40% | under 20% | release weeks |
| Caught-up rate | Feed visits that reach the end of the catch-up, since launch | 50% | under 25% | counters `feed/caught_up` over `feed/opened` |
| Room setup | New players who place three or more items in their first seven days, of players who joined at least eight campus days ago (their week is over). Both sides are the same players | 60% | under 30% | counter `room/setup` over sign-ups |
| Room visits | Visits a room gets from someone else, per active player, over the last seven days. The plan judges it from week 6 | 1 | under 0.3 | counter `room/visited` over weekly players |
| Share rate | Finished daily games whose result is shared, since launch | 8% | under 2% | counters `daily/shared` over `daily/finished` |
| Invite factor | Players who came by an invite and played in the first four weeks, per other player who played in those weeks | 0.3 | under 0.1 | sign-ups, `active_days` |
| Drop visits | Claims per shop in the current four-week season, averaged over the shops with a drop in it | 50 | under 15 | `drop_claims` by `drops.place` |
| Players | Verified players who have played. The target is a number by a date (Rutgers: 150 by Jan 31 with a worry under 75, then 500 by Mar 13, the start of spring break) | per campus | per campus | first plays |

Rules every row follows:

- **No data is not zero.** A measure with nothing behind it yet has no value and the status `wait`, with one line saying what it waits for ("Read after Feb 14", "The room is not counting yet").
- **A share shows what it is out of.** `k` of `n` with its 95% Wilson interval, as the growth report does (`ANALYTICS.md` §13.2). Under 30 it is marked as too few.
- **Real players only.** Load-test accounts are in none of the sources.
- **Campus days.** Days are the campus's own (`campusZone`), like streaks.
- **Nobody is named.** The report holds counts, shop names and chalk address names. No handle, code or account id.
- The player target is judged a worry only once its date has passed; before that, short of the target is "keep watching".

## 2. The counters

The bar reads `daily_counters` (day, campus, metric, key, count: no column can hold a person). `BAR_COUNTERS` in `@quad/core` names each one. Some are written by features that land separately; until one writes, its measure waits.

| Metric / key | One more when | Written by |
| --- | --- | --- |
| `feed` / `opened`, `caught_up` | The feed is read; a reader reaches the end of the catch-up | the feed (`FEED.md`) |
| `daily` / `started`, `finished`, `shared` | A daily game step | the daily game (`DAILY.md` §8) |
| `drops` / `claimed` | An account claims a drop | drops (`DROPS.md`) |
| `room` / `placed` | An item is placed in a room | the room |
| `room` / `visited` | A room is opened by someone who is not its owner | the room |
| `room` / `setup` | A player places their third item within seven days of joining. Once per player, and written on the campus day the player **joined**, so it is read against the players who joined by that day | the room |
| `app` / `installed` | The web app is added to a home screen | the installable app |
| `app` / `push_on` | Push notifications are turned on | the installable app |

The page lists the totals no bar judges (feed opens, daily games started, drop claims, items placed, installs, push turned on) under "Counted since".

## 3. Chalk addresses

A campus can have short addresses to write on the ground: `launch.chalk` in its config, each a `path` and the `name` staff see. Rutgers has `/busch`, `/livi`, `/cac` and `/cook`. On the platform host the proxy answers one with a 307 to today's game at that campus, tagged:

```
https://afterclass.lol/busch  ->  /daily?campus=rutgers&utm_source=chalk&utm_medium=street&utm_campaign=busch
```

The tags travel the same road as every campaign link (`ANALYTICS.md` §13.1): the landing's visit is counted with them, the first-touch `ac_src` cookie keeps them (set on the redirect itself when the browser has none, so the tags survive a visitor who never runs the page script), and the account that signs up carries them as `signupSource`, `signupMedium`, `signupCampaign`.

- A chalk word is exact, lower-case, one segment, and must not be a page: `packages/config/src/tenants.test.ts` fails on a word used twice or one that is a page's address, and `apps/web/src/platform/routes.test.ts` checks it against the platform's page list.
- It exists only on the platform host. On a game host the word is an ordinary path.
- No campus is hardcoded: the list is per-tenant config, and a campus with none has none.

The page shows, per address: arrivals (signed-out visits with the tag; visits are not tied to a campus, so this number is for the address everywhere), sign-ups at this campus with the tag, and how many of those played.

## 4. API

`GET /api/v1/staff/bar` (`API.md`). Admins and the operator; anyone else gets `403`. An admin always gets their own campus. The operator gets the first campus with a launch set, or the one named by `?campus=<tenant id>`, and the list to pick from. A campus with no launch set answers with `launch: null` and no measures.

## 5. The page

`/admin/bar`, from the staff desk ("Hit bar"). One row per measure: the name, the number, what it is out of, and a track with a notch at the worry level and a notch at the hit level, filled to the value. The hit notch sits in the same place on every track (halfway, or at the level itself for a share), so the eye reads all eleven the same way. Status is said in words and by colour, never colour alone. A measure that waits shows a dash and an empty track.

## 6. Tests

- `apps/api/src/platform/bar.test.ts`: each measure's arithmetic, the waits, the seasons, the player target before and after its date.
- `apps/api/src/__tests__/platform-details.integration.test.ts`: who may read the report, and the counts against stored rows.
- `apps/web/src/platform/desk-bar.test.tsx`: the page's numbers, tracks, waits and the campus with no launch.
- `packages/config/src/tenants.test.ts`, `apps/web/src/platform/routes.test.ts`, `apps/web/src/proxy.test.ts`: chalk addresses.

## 7. Known limits

- Visits are per browser tab and not tied to a campus (`ANALYTICS.md` §13.1), so a chalk address's arrivals are an estimate of loads, not people.
- The week-4 and stickiness windows are fixed to the read day. After it, the page keeps showing that read; it does not roll.
- Room and app counters are named here and written by those features. A measure whose counter has never been written cannot tell "not built" from "nobody did it", so it says the room is not counting yet.
