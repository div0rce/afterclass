# Afterclass: Achievements

> **Platform feature doc.** Achievements belong to the Afterclass account, not to one game. They are judged on numbers the server already stores about a player's real activity; nothing a browser sends can unlock one. Conforms to [`adr/0011-afterclass-platform-layer.md`](adr/0011-afterclass-platform-layer.md), [`LEADERBOARDS.md`](LEADERBOARDS.md) (the points board), [`API.md`](API.md), [`PRINCIPLES.md`](PRINCIPLES.md). Status per requirement: [`PLATFORM_MANIFEST.md`](PLATFORM_MANIFEST.md) §I.

## 1. What an achievement is

One line of data in `apps/api/src/platform/achievements.ts`:

| Field | Meaning |
| --- | --- |
| `id` | Stable id, `group.name` style. Never reused. |
| `name`, `description` | What the player reads. |
| `group` | `quad`, `social`, `invites`, `shop`, `events`, `squirrels` or `platform`. |
| `stat`, `need` | The number it is judged on (a field of `PlayerStats` in `packages/db/src/platform/progress.ts`) and how much of it is needed. Unlocked when `have >= need`; a yes/no stat counts as 0 or 1. |
| `tickets` | Paid once, on unlock (25 to 500). |
| `points` | What it adds to the achievement points board (5 to 100). |
| `itemId` | Optional collectible granted with it. |
| `secret` | Optional. Shown as "Secret" until the player holds it. |

To add an achievement, add a line. If no existing stat counts what it asks for, add that number to `PlayerStats` first. `apps/api/src/platform/achievements.test.ts` fails if an id repeats or a reward leaves its range.

## 2. The list

| Id | Name | Rule | Tickets | Points | Item |
| --- | --- | --- | --- | --- | --- |
| `quad.first-pixel` | First pixel | 1 pixel placed in Quad | 25 | 5 | `col_first_pixel` |
| `quad.ten` | Getting the hang of it | 10 pixels placed | 25 | 5 | |
| `quad.hundred` | Hundred club | 100 pixels placed | 100 | 20 | |
| `quad.thousand` | Thousand strong | 1,000 pixels placed | 500 | 100 | |
| `quad.streak3` | Three in a row | Pixels on 3 UTC days in a row | 50 | 10 | |
| `quad.streak7` | Full week | Pixels on 7 UTC days in a row | 200 | 40 | `col_week_one` |
| `quad.days10` | Regular | Played Quad on 10 different days | 100 | 20 | |
| `quad.standing25` | Holding ground | 25 pixels standing at once | 75 | 15 | |
| `quad.landlord` | Landlord (secret) | 100 pixels standing at once | 250 | 50 | |
| `quad.pioneer` | Original Quad | Placed a pixel on the university's first canvas | 100 | 25 | `col_original_quad` |
| `social.first-friend` | Plus one | 1 friend | 25 | 5 | |
| `social.five-friends` | Study group | 5 friends | 100 | 20 | |
| `guild.join` | Signed up | In a guild | 50 | 10 | |
| `guild.own` | Guild master | Owner of a guild | 100 | 20 | |
| `guild.ten` | Full table | In a guild of 10 or more | 150 | 30 | |
| `invite.one` | Word of mouth | 1 qualified invite | 50 | 10 | |
| `invite.three` | Recruiter | 3 qualified invites | 150 | 30 | |
| `invite.ten` | Campus legend | 10 qualified invites | 500 | 100 | |
| `invite.game` | Bring a crowd | 3 players brought into one game | 100 | 20 | |
| `shop.first-buy` | Treat yourself | 1 purchase | 25 | 5 | |
| `shop.collector` | Collector | 10 items owned | 100 | 20 | |
| `shop.published` | On the shelf | 1 workshop item published | 150 | 30 | |
| `event.enter` | In the bracket | 1 event entered | 50 | 10 | |
| `event.win` | Champion | 1 event won | 300 | 60 | |
| `squirrels.junior` | Bronze acorn | Rating 1250 reached in Squirrels | 75 | 15 | `col_acorn_bronze` |
| `squirrels.senior` | Silver acorn | Rating 1400 reached | 150 | 30 | `col_acorn_silver` |
| `squirrels.super` | Gold acorn | Rating 1600 reached | 300 | 60 | `col_acorn_gold` |
| `platform.setup` | All set | Account setup finished | 25 | 5 | |
| `platform.tutorial` | Quick study | 1 tutorial finished | 25 | 5 | |
| `platform.two-games` | Double major | 2 different games played | 75 | 15 | |
| `platform.five-games` | Overachiever | 5 different games played | 250 | 50 | |
| `platform.tickets-1k` | Pocket money | 1,000 tickets earned in total | 50 | 10 | |
| `platform.tickets-10k` | High roller | 10,000 tickets earned in total | 300 | 60 | |

Days and streaks are counted in UTC from `game_days`, the same tally the weekly boards read.

"Pixels placed" counts placements, not painted cells: a Burst is one, however many cells it paints (`GAMEPLAY.md` §4). "Pixels standing" counts cells.

## 3. The check

`checkAchievements(platform, tenantId, userId)` reads the player's stats and what they already hold, unlocks whatever is earned, and repeats (an unlock pays tickets, which can earn the next one) for at most three passes.

- **Exactly once.** `user_achievements` has the primary key `(user_id, achievement_id)`. The insert that wins pays the tickets (ledger key `ach:<id>`), grants the item and writes the notification, all in one transaction. A check that loses the race writes nothing. Ten simultaneous checks produce one unlock, one payment and one notification (`platform-achievements.integration.test.ts`).
- **Best effort.** A failed check is logged and never fails the action that triggered it. The next check, or opening the achievements page, settles anything missed.
- **A reward item that is not in the catalog yet does not block the unlock.** The tickets and the notification still happen. Each later check looks for held achievements whose item now exists and is not in the player's inventory, and grants it then, once (inventory rows are unique per player and item).

### Where it runs

| After | Who is checked |
| --- | --- |
| A reported play (`recordPlay` follow-up in `play.ts`) | The player, only when the play could matter (below) |
| A friend request accepted, either way round | Both players |
| A guild founded | The founder |
| A guild joined, or a join request approved | The newcomer; the whole roster when the guild reaches a size some achievement asks for |
| A guild left | The player who left |
| Guild ownership transferred | The new owner |
| A shop purchase (not a repeat of the same request) | The buyer |
| An invite that qualifies (the invited player's first play) | The inviter |
| First run completed (`POST /api/v1/account/onboarding/complete`) | The player |
| A tutorial completed | The player |
| An event entered (`POST /api/v1/events/{slug}/enter`) | The entrant; for a guild entry, every member on the roster |
| An event made final (`POST /api/v1/staff/events/{slug}/finalize`) | Every member of the first-place entry (a solo winner, or the winning guild's roster at registration close) and everyone handed a prize item |
| A workshop item approved (`POST /api/v1/staff/workshop/{id}/approve`) | Its maker |
| `GET /api/v1/achievements` | The caller |

A full check costs about twenty small queries, so a play triggers one only when it is the player's first play of the UTC day in that game, when their lifetime total in that game crosses a number some achievement asks for, or every tenth point. One read of `game_days` decides. The read is not atomic with the play, so a trigger can be missed under concurrency; it is then at most ten plays late, or settled by the page.

Any other code that moves a number in `PlayerStats` adds one line after its own write:

```ts
await checkAchievements(platform, tenantId, userId);
```

Every number in `PlayerStats` now has a trigger in the table above. A guild's entry counts as an entry for each member who was on its roster by registration close, and a guild's first place as a win for each of them, the same roster its prizes go to (`eventsEntered` and `eventWins` in `packages/db/src/platform/progress.ts`, read from the roster stored at the close, `EVENTS.md` §3). Leaving the guild after the close changes neither.

## 4. API

| Method | Path | Auth | Answers |
| --- | --- | --- | --- |
| GET | `/api/v1/achievements` | account | 200 `AchievementsResponse`; 401; 429 |
| GET | `/api/v1/players/{handle}` | per profile rules | An open profile carries `achievements: { unlocked, total, points, recent }`; a limited one carries nothing |

`AchievementsResponse` lists every definition in display order. An unlocked entry has `unlockedAt`; a locked one has `progress: { have, need }` with `have` capped at `need`. `holders` is how many active players of the university hold it and `players` is how many active players there are (never zero), so rarity is `holders / players`. A locked secret is sent as `{ id: "secret-N", group, name: "Secret", secret: true }`: its real id, rule and reward are not in the response. `recent` on a profile is the six newest unlocks (`id`, `name`, `at`); a secret the profile's owner has unlocked is named there.

No response or log line carries an email address or a phone number.

## 5. The page

`/achievements` on the platform host (`apps/web/src/app/(platform)/achievements/page.tsx`, styles in `apps/web/src/platform/achievements.css`): points and the unlocked count in the marquee, one section per group, a tile per achievement with its medal, reward, and either a progress bar with numbers or the unlock date and how many players hold it. It needs an account.

## 6. Tests

- Unit (`achievements.test.ts`): definitions are valid; progress caps at `need`; the profile summary; the play trigger.
- Integration (`platform-achievements.integration.test.ts`): unlock at the threshold and not before; rewards paid once; a first purchase paid on the purchase's own ledger and not again on a repeat; ten racing checks; item granted; missing item, then granted once when it appears; first-canvas rule; streak across days; friends and guild triggers; progress and totals; secrets hidden until unlocked; rarity ignores suspended members; no address in any response; open, friends-only and limited profiles; lifetime tickets counted on the next play.
- Elsewhere: `platform-events.integration.test.ts` (an entry unlocks `event.enter`; a solo win and a guild win unlock `event.win` once for each roster member, not for a late joiner; a second-place prize item settles `shop.collector`), `platform-workshop.integration.test.ts` (approval unlocks `shop.published`), `platform-invites.integration.test.ts` (`invite.one`; the third player brought into a game unlocks `invite.game` once), `platform-onboarding.integration.test.ts` (`platform.setup`, `platform.tutorial`).

## 7. Known limits

- Stats are recomputed on each check rather than kept as counters. Fine at today's sizes; if a check becomes hot, keep counters per player and update them where the activity is written.
- The play trigger can miss under concurrency (§3). It never pays twice.
- An achievement that is removed from the list keeps its rows; its points stop counting on the board.
