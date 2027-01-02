# Invites

How a player brings friends to Afterclass, exactly when a friend counts, what is paid and when, and the rules that keep it honest.

Code: `apps/api/src/platform/invites.ts` (routes, cookie, campaigns), `packages/db/src/platform/invites.ts` (storage and every rule that must hold under concurrency), `apps/web/src/platform/invite.tsx` (the `/invite` room). Tests: `apps/api/src/__tests__/platform-invites.integration.test.ts`, `apps/api/src/platform/invites.test.ts`.

## 1. Two kinds, one link

Every account has one permanent code (`User.referralCode`, 6 to 16 characters of `0-9A-Z`). It makes two links, both on the platform host:

| Link | Says | Kind |
| --- | --- | --- |
| `https://<platform host>/r/<code>` | "Come to Afterclass." | Platform invite: lifetime. |
| `https://<platform host>/r/<code>/<game>` | "Come play this with me." | Game invite: per game, per season. A new account following it also counts as a platform invite. |

The two kinds are counted separately and paid separately. One friend can count toward both.

`GET /api/v1/invites` builds both links from the platform host of the request (`platformOrigin`, `@quad/config`). Nothing a client sends ever becomes part of a link.

## 2. From link to record

1. **The link.** The web proxy (`apps/web/src/proxy.ts`) answers `/r/<code>[/<game>]`, writes the cookie `ac_ref` (`CODE` or `CODE.game`; HttpOnly, SameSite=Lax, 30 days, scoped to the platform root so game subdomains send it too) and redirects to the game's own page (`inviteLanding`: its path on the platform root, its subdomain for Quad, `/party` for what only a party room plays), or to the homepage as `/?invited=1` so the link unfurls in a message as "You're invited to Afterclass" (`FRONTEND.md` §4b). Both landings carry `utm_source=invite&utm_medium=link`; that tag makes the landing page's visit count one open of the link (`ANALYTICS.md` §13), and the page then takes it off the address. The value is only accepted in the exact shape `^[0-9A-Z]{6,16}(\.[a-z0-9]{2,24})?$`.
2. **A visitor** keeps the cookie until they sign in. `POST /api/v1/auth/verify/request` stores the value with the pending sign-in, so it survives the email round trip even if the link is opened in another browser. On confirmation the API clears the cookie and records what the link was for (`inviteSignIn`).
3. **A player who is already signed in** presents the cookie on their next API request, whichever request that is. A hook that runs before the route records the game invite and clears the cookie in the same response. There is no claim endpoint.

Why the API reads the cookie itself instead of exposing `POST /invites/claim`: no page and no game has to remember to call anything; the claim is on record before the handler of the request that carried it, even when that request is the player's first move; and a cookie is cleared in the response that used it, so it cannot be replayed. The cookie is never trusted for more than "this player says this code brought them here": every rule below is checked against the database.

A code that does not exist, belongs to a player of another university, or names a game with no invite campaign is ignored silently. Sign-in always proceeds.

## 3. Platform invites (lifetime)

**Recorded** when a sign-in that carries a valid code **creates** the account: one `platform_referrals` row, `pending`. An existing account opening an invite link changes nothing for platform invites, ever.

**Qualifies** once, when the invited player has a verified university email (always true: an account cannot exist without one) and reports their first play in any game. `recordPlay` runs this after every reported play; the row's own status is the gate, so parallel first plays qualify it once.

**Paid**, in one transaction with the status change:

| Who | What | Ledger key (per player) |
| --- | --- | --- |
| Invited player | `rewards.referral.referred` (100) | `referral:welcome` |
| Inviter | `rewards.referral.referrer` (200) | `referral:platform:<invited user id>` |
| Inviter | each milestone in `rewards.referral.milestones` whose count is reached: tickets, and its item when it has one | `referral:milestone:<count>` |

Default milestones: 1 friend (100), 3 (300 and the frame `frm_ringleader`), 10 (1,000 and the title `ttl_headliner`), 25 (2,500 and the banner `bnr_marquee`). The three items are in the first-party catalog (`apps/api/src/platform/catalog.ts`) with no price: they are earned, never sold, and the shop shows how. An item is added to the inventory once, with source `reward`, so it appears in the locker like anything else a player owns. A milestone's tickets are paid even if its item is missing from the `items` table (a reward table pointing at an item that was never synced); the item is granted the next time an invite of theirs qualifies and it exists. Both players get a notification (`invite.welcome`, `invite.joined`, and `invite.milestone` per milestone).

**Campus ambassadors.** When the inviter is an active campus ambassador and the invite was recorded after their approval, the same transaction also pays the ambassador bonus (`ambassador.signup`, key `ambassador:signup:<invited user id>`) and, with the first, the Ambassador frame; capped per term. The link and the rules above are unchanged: an ambassador's link is this link (`AMBASSADORS.md`).

Every payment goes through `applyLedger` (`ECONOMY.md` §3) with the key above, and the ledger is unique per player and key. A replay, a retry or a second worker lands on the same entry and pays nothing. Nothing here writes a balance any other way. Each entry carries a memo, so the ticket history in the locker says what it was.

## 4. Game invites (per game, per season)

"Invite three friends. Unlock a reward. Every game." The count belongs to one game and one season of it, and starts again with the next season. For Quad a season is a canvas.

**Recorded** when a player follows a game link while that game has a season open and they have not played in it: one `game_referrals` row, `pending`, for (game, season, invited player). The player may be new or years old. A new account created through a game link gets this row and the platform row.

**Qualifies** on the invited player's first play in that season, if that play happened after the link was followed (`game_participation.first_at >= game_referrals.created_at`).

**Unlocks** when the inviter's qualified count for that game and season reaches `rewards.referral.gameGoal` (3). Once, in the same transaction:

- `rewards.referral.gameTickets` (150) to the inviter, ledger key `referral:game:<game>:<season>`;
- one `game_buffs` row for the inviter: the game's declared kind and value, `source_key = invite:<game>:<season>`, unique per player and source;
- a notification (`invite.goal`).

The buff row is all the platform does. What it means inside the game is the game's rule: the game reads `game_buffs` for the player, game and season. For Quad the row is kind `rally`, value 1: one more charge in the battery and charges that return sooner, for that canvas (`GAMEPLAY.md` §7).

With no season open a game link records nothing for that game (a new account still gets its platform row). The page says so.

## 5. Integrity rules, and why

| Rule | Reason | Where it is enforced |
| --- | --- | --- |
| One inviter per account, set only when the account is created. | Otherwise credit could be re-sold or moved after the fact. | `platform_referrals.referred_user_id` is unique; only `inviteSignIn` with `created` writes it. |
| One inviter per player per game season; the first link followed wins. | Same reason, per season. | Unique `(game_id, instance_id, referred_user_id)`. |
| An existing account never becomes a platform invite. | The reward is for bringing someone new. | Only a sign-in that creates the account records one. |
| A player who has already played this season never counts for anyone. | The reward is for bringing someone in, not for being handed a link afterwards. | Refused when the link is followed, and checked again from the data at the first play: a row dated after the player's first play is closed as `void`, so a forged or late row cannot be paid. |
| Nobody invites themselves. | Free tickets. | Same account id is refused. |
| The same person under another address does not count. | `netid@rutgers.edu`, `netid@scarletmail.rutgers.edu` and `netid+anything@...` are one student. | Identity key (below): an invite between two accounts with the same key is refused, and so is an invited account that is not the oldest account of its key. An account with no key counts for nobody. |
| A suspended or banned inviter earns nothing. | Standing is checked when payment is due, not when the link was made. | At qualification the row closes as `void` and the inviter is paid nothing. It does not reopen if they are reinstated. The invited player still gets the welcome tickets: they did nothing wrong. |
| At most 30 new invites per inviter in any 24 hours, per kind (`INVITES_PER_DAY`). | A link posted where thousands see it should not mint tickets without bound. | Counted when an invite is recorded; past the ceiling the sign-in still succeeds and nothing is recorded. The ceiling is soft: sign-ins landing at the same instant can overshoot it by a few. |
| A code from another university, an unknown code or an unknown game is ignored without an error. | Sign-in must never fail, or reveal which codes exist, because of a link. | `inviterByCode` only finds members of the invited player's university. |
| No contact access, nothing sent on a player's behalf. | Sharing happens in the player's own apps. | The page offers the share sheet, an `sms:` link and the clipboard; the server sends nothing. |

**The identity key.** For each account: the mailbox name before any `+`, lowercased, per university, stored as `sha256(tenantId:mailbox)` in `User.identityKey`. It is written once at sign-in and backfilled by the migration for accounts that already existed. It is compared and never shown: no response, notification or log line carries it, the address it came from, or a phone number.

## 6. What is stored

| Where | What |
| --- | --- |
| `User.referralCode` | The permanent code in a player's links. |
| `User.identityKey` | Hash described above. DC3, like the address it is derived from. |
| `platform_referrals` | inviter, invited (unique), `pending`, `qualified` or `void`, when, and the game first played. |
| `game_referrals` | game, season, inviter, invited (unique per game and season), status, when. |
| `game_buffs` | The unlocked reward: player, game, season, kind, value, source key (unique per player). Its expiry is far in the future: the season in the row is what bounds it. |
| `ledger_entries`, `notifications`, `inventory_items` | The payments, messages and items above. |
| `daily_counters` (`invite_open`) | How many times each code's link was opened, per day, at the inviter's university. No visitor is recorded. Staff see only the total (`ANALYTICS.md` §13), except a campus ambassador's own count during their term, which their school's admins see on the desk (`AMBASSADORS.md` §4). |

Migration `20261208090000_invites` adds `User.identityKey` (nullable, indexed) and fills it. It is additive.

## 7. What a player sees

`GET /api/v1/invites` (account required, `no-store`) returns both links, lifetime numbers (qualified, waiting, tickets per friend), the milestone track with what is reached, the current game's season (`have`, `goal`, `unlocked`, the reward's tickets and name, and whether a season is open), and the public cards of invited players with whether each has played. It never returns an email address. Players blocked in either direction are left out of the list; they still count in the numbers.

`/invite` shows it: three seats that fill as friends play, what unlocks, the link with Share, Text a friend and Copy, a switch between the game link and the plain Afterclass link, the lifetime track, and the friends brought in. Sharing is optional and the page says so; nothing in any game is locked behind it.

The same link is offered in two more places: the last step of first-run setup (`/start`, Share, Text a friend and Copy), and Quad's game screen once the player's battery is spent, the end of a play session (`apps/web/src/canvas/session-share.tsx`: one button, a key at the foot of the board on a phone and a small panel at a desk, the share sheet where the browser has one, else the clipboard; both screens use `shareLink` in `apps/web/src/platform/share.ts`, which also falls back to the clipboard when a sheet cannot open). The prefilled line is short and true: "Play QUAD with me on Afterclass:" with the game link, "Come play on Afterclass with me:" with the plain one. A shared link unfurls into the invite's link preview (`apps/web/src/og/`). The invite card and the desk's session panel also link Afterclass's own Instagram and TikTok (@afterclass.lol).

Each completed share (the share sheet finished, a copy that worked, or Text a friend tapped) adds one to the day's `share` count for its surface (`invite`, `start`, `session`) through `POST /api/v1/shares`. The count is per school and surface and never names who shared (`ANALYTICS.md` §13). Closing the share sheet without sharing counts nothing.

The four notifications (`invite.welcome`, `invite.joined`, `invite.milestone`, `invite.goal`) each have a line in the inbox (`apps/web/src/app/(platform)/notifications/page.tsx`), and the tickets show in the locker's ticket history.

## 8. A new game declares its reward

One entry in `CAMPAIGNS` (`apps/api/src/platform/invites.ts`), keyed by the game's id:

- `season(deps, tenantId)`: the id of the season open at that university right now, or `null`;
- `reward`: `{ kind, value, label }`. `kind` and `value` go into `game_buffs` when a player reaches the goal; `label` is the name shown on `/invite`.

The game reports plays through `recordPlay` with its id and the season's id (it already does, for tickets and statistics), and reads `game_buffs` wherever its own rules use the reward. Nothing else changes: the link, the cookie, the counting, the payment and the page are shared.
