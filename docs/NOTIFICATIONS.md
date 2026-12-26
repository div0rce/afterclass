# Afterclass: Text Messages

One service sends every text for every game: `apps/api/src/platform/texts/`. Texts are optional,
off by default, and exist to bring a player back for something they asked to hear about. The aim is
players who come back, not messages sent.

This document must stay true of the code. Change both together.

| File | What is in it |
| --- | --- |
| `rules.ts` | Every rule as a pure function, and `decide`, the order they apply in |
| `service.ts` | `createTexts`: `request`, `tick`, verification, switches, webhook handling, stats |
| `messages.ts` | The words of every text, one builder per kind |
| `transport.ts` | The provider (Telnyx), the channel seam, the development log sender |
| `routes.ts` | The HTTP endpoints and the provider webhook |
| `packages/db/src/platform/texts.ts` | Storage: preferences, consent records, stop list, the message queue |

## 1. Two separate things: a verified phone, and consent

**Verifying a phone number is not consent to anything.** It proves the number is the player's, pays a
one-time reward, and turns nothing on.

**A new account must verify a phone number to finish first run** wherever a text provider is
configured (`POST /api/v1/account/onboarding/complete` answers 409 until then; `FRONTEND.md` §9b).
That requirement is about the account, not about messages: it still turns nothing on. Where no
provider is configured no code can be sent, so the step is absent and the rule does not apply.
Known limits of the rule: only US numbers can be verified (§2), so a student without one cannot
finish first run; the daily cap on codes (`TEXTS_VERIFY_DAILY_CAP`, §6) is also the most new
accounts that can finish in a day; and playing a game is not blocked on it.

Consent is given per category, by the player, on the settings screen that prints the disclosure
(`TEXT_DISCLOSURE` in `@quad/core`, versioned). The server refuses to turn a category on unless the
request carries `consent: true` and the version of the disclosure the screen showed.

| Category | Switch | What it covers | Promotional |
| --- | --- | --- | --- |
| `game` | Game reminders | Battery full, reward unlocked | no |
| `event` | Major events | A big event is about to start | no |
| `social` | Friends and guilds | A friend request or guild invitation while away | no |
| `release` | Weekly release | The new game of the week is open | **yes** |

- Every switch starts **off**. Each is independent.
- Every change writes an append-only consent record (`text_consents`): player, category, on or off,
  time, where it came from (`settings`, `stop_keyword`, `phone_removed`, `staff`, `delivery_failed`),
  and for an opt-in the disclosure version and the IP address it came from. The database refuses
  updates and deletes on that table.
- `release` is the promotional consent. It and `User.smsMarketingConsentAt` are written by one
  function and cannot disagree. `PATCH /api/v1/account { consents: { smsMarketing } }` can turn it
  off; turning it on from there answers 409 and points at the settings screen.
- The first opt-in on a number sends one confirmation: "Afterclass: texts are on. Msg & data rates may
  apply. Reply STOP to cancel, HELP for help."
- Removing the number turns every switch off, on the record.
- No number is ever collected from anyone but its owner: there is no "text a friend" feature.

## 2. Phone verification

`POST /api/v1/account/phone { phone }` texts a six-digit code. `POST /api/v1/account/phone/verify
{ code }` checks it. `DELETE /api/v1/account/phone` removes the number.

- US numbers only, stored as E.164. Toll-free, premium, Canadian and Caribbean `+1` codes are refused.
- Only a hash of the code is stored. It expires after 10 minutes and locks after 5 wrong tries.
- A try at a number that replied STOP sends nothing, answers 409, and still counts against the
  account's own limits below, so the answer cannot be used to probe numbers freely.
- Limits, all enforced in the database under one lock: 3 codes an hour and 5 a day per account,
  3 a day per number across all accounts, `TEXTS_VERIFY_IP_HOURLY` (30) an hour per IP address, and
  `TEXTS_VERIFY_DAILY_CAP` (200) a day for the whole platform. Codes have their own cap so that an
  attack on this endpoint cannot spend the message budget.
- A number that is already on another account answers 409 at the verify step and says nothing about
  whose it is.
- A number on the stop list cannot be added until that phone texts START.
- The reward (`rewards.phoneVerified`) is paid once per account, ever (ledger key `phone:verified`).
- With no provider configured both endpoints answer 503 "Texts are not available yet." and nothing is
  stored or queued.

## 3. Asking for a text

Game code never talks to the provider. It calls one function:

```ts
platform.texts.request({
  userId,
  ...batteryFull(3),          // { category, kind, body, path } from messages.ts
  dedupeKey: `quad:battery:${canvasId}:${spentAt}`, // one text per fill, whichever node asks
  expiresAt,                  // optional: after this the text is worthless
  significance,               // optional, 0 to 9: which goes first when a pass is full
});
```

It never throws and never sends. It writes one row to `text_messages`, queued or not, with the
reason, and returns `{ status, reason? }`. Sending is the dispatcher's job (§5).

### The decision, in order

The first rule that says no is the recorded reason.

| # | Reason | Rule |
| --- | --- | --- |
| 1 | `too_long` | The text with its link does not fit one 160-character GSM-7 segment, or has a character that alphabet lacks (emoji, curly quotes) |
| 2 | `no_phone` | No verified number |
| 3 | `stopped` | The phone replied STOP |
| 4 | `category_off` | The player did not turn this category on |
| 5 | `duplicate` | A text with this `dedupeKey` was already asked for (no second row is written) |
| 6 | `active` | Game reminders only: the player was on the site or playing in the last 10 minutes |
| 7 | `reminder_repeat` | Game reminders only: one reminder of a kind, then none until they have played again |
| 8 | `cap_category` | Already one text in this category in 24 hours |
| 9 | `cap_day` | Already two texts in 24 hours |
| 10 | `cap_week` | Already six texts in 7 days |
| 11 | `budget` | The daily or monthly budget would be passed (§6) |
| 12 | `quiet_hours` | Recorded as `expired`: the next allowed hour is after `expiresAt` |
| 13 | `holdout` | The player is in the group not texted for this kind (§8) |

Otherwise the text is `queued` for the next allowed moment. Also: `not_configured` (no provider; no
row is written), `invalid` (a malformed request; no row), `error` (the database failed; logged).

A request refused by rules 1 to 4 does not use up its `dedupeKey`, so the same occasion can be asked
again once the player is eligible.

### Hours and caps

- Allowed hours are local to the university (`TenantConfig.timeZone`, else `TEXTS_TIME_ZONE`):
  **10:00 to 19:00, and not before 12:00 on Sunday.** A text asked for outside them waits for the next
  opening; with an `expiresAt` it is dropped instead of arriving stale.
- Caps (per player): 1 per category per day, 2 per day, 6 per week. A text held out for measurement
  counts as if it had been sent, so both groups live under the same caps.
- Verification codes and replies to STOP, START and HELP are sent at once at any hour. They are not
  marketing and are not subject to the caps.

### Breaks (LiveOps)

A rival or promotional push (text, email or in-app) is not sent while the campus is on a break:
`promoPushesAllowed(tenantId, now)` in `@quad/config` says no during Thanksgiving, winter and spring
breaks (`LIVEOPS.md` §3). Each such sender asks before queueing and drops what it refuses. Game
reminders, social texts, verification codes and STOP/START/HELP replies are not promotional and do
not ask. Rival pushes, the weekly campus email (§12) and release alerts (§13) ask. Nothing sends a
promotional text but the release text (§13), and that pass makes the check before queueing anything.

### Social texts

A friend request or guild invitation always creates the in-app notification. It also asks for a
`social` text when the recipient has not been seen for two hours. Requests of the same kind within
15 minutes share one text ("ana and 2 others added you on Afterclass.").

### Writing a text

Add a builder to `messages.ts`. House rules: say what is waiting and where, name the game, no
greeting, no sign-off, plain keyboard characters, and short enough to fit one segment with the link.
`rules.test.ts` checks every builder at its longest. Every text ends with a tracked link (§8). Once
every 30 days, when there is room, " Reply STOP to cancel." is appended.

## 4. The provider and the webhook

Telnyx, over its REST API with `fetch` (no SDK). It is wired only when `TELNYX_API_KEY` and
`TELNYX_FROM_NUMBER` are both set and the platform has a host for links.

`POST /api/v1/texts/webhook/telnyx` receives delivery receipts and replies.

- Each event must carry the provider's Ed25519 signature over `<timestamp>|<raw body>`, checked
  against `TELNYX_PUBLIC_KEY`, with a timestamp within 5 minutes. Otherwise 401. With no key
  configured, 503.
- Each event id is handled once (`text_webhook_events`), however often it is delivered.
- **STOP** (also STOPALL, END, UNSUBSCRIBE, CANCEL, QUIT, REVOKE, OPT OUT, and anything starting with
  "stop"): the number goes on the stop list, every category goes off on the record, and one
  confirmation is sent: "You're unsubscribed from Afterclass texts. No more messages. Reply START to
  rejoin." A stop outranks the settings screen until the phone texts START.
- **START** (or UNSTOP) clears the stop. It turns nothing on.
- **HELP** (or INFO) is answered once: who we are, "Msg & data rates may apply", how to stop, and
  `AFTERCLASS_SUPPORT_EMAIL`.
- Anything else is ignored. At most three replies go to one number in an hour.
- On a toll-free number the provider answers these keywords itself and marks the event. Then we
  record the effect and do not send a second reply.
- A receipt marks the text `delivered` or `failed`. The provider's "blocked: recipient sent STOP"
  code is treated as a STOP.

## 5. The dispatcher and retries

`texts.tick(now)` runs every 30 seconds in the API process (`apps/api/src/index.ts`), one pass at a
time across processes (a Postgres advisory lock), and each text is taken with `FOR UPDATE SKIP
LOCKED`, so no text is sent twice. The serverless export has no timer and sends nothing.

Before sending, a pass re-checks what may have changed while the text waited: the number, the stop
list, the switch, the hours, the budget.

- A send that fails for a reason about us or the network (`transient`) is tried again after
  **1, 5 and 30 minutes**, then marked `failed`.
- A failure about the recipient (`permanent`: not a mobile number, unreachable, blocked) is never
  retried. **Three in a row turn that player's texts off**, on the record (`delivery_failed`). A
  delivered text resets the count.
- A pass sends at most 20 texts. Raise `SEND_BATCH` in `service.ts` when a release needs more than
  2,400 an hour.

## 6. Money

Nothing is sent without counting what it costs first.

| Key | Default | Meaning |
| --- | --- | --- |
| `TEXTS_COST_PER_SEGMENT_MICROS` | 9800 | Estimated all-in cost of one text, in millionths of a dollar |
| `TEXTS_DAILY_BUDGET_CENTS` | 300 | Most to spend in one UTC day |
| `TEXTS_MONTHLY_BUDGET_CENTS` | 4000 | Most to spend in one UTC month |
| `TEXTS_VERIFY_DAILY_CAP` | 200 | Verification codes per UTC day |

When a budget would be passed, texts are suppressed with reason `budget` (never queued for later)
and the API logs one warning that day. A waiting text counts as money already promised. One-segment
texts only, so the cost of a text is known before it is asked for.

The check and the spending happen under one database lock, so texts sent at the same moment cannot
all take the last room. A text sent at once (a confirmation or a reply) reserves its estimated cost
on its `sending` row before it goes; the reservation becomes the real cost when the provider
answers, and is given back if the send fails. The dispatcher holds the lock while it sends its one
text, so a reply asked for meanwhile waits and then sees that cost. A process that dies mid-send
keeps its reservation until the day (or month) turns. A reservation counts against the budget only:
the staff page's cost per kind leaves out rows still `sending`.

### What it costs

**These are estimates** from the provider's published prices on 2026-12-02: about $0.0098 per text
all-in on a toll-free number (message fee plus carrier fees), plus about $1.10 a month for the
number. Check the current price list before relying on them.

| Opted-in players | 2 texts each a month | 6 each | 15 each |
| --- | --- | --- | --- |
| 100 | $3.06 | $6.98 | $15.80 |
| 1,000 | $20.70 | $59.90 | $148.10 |
| 5,000 | $99.10 | $295.10 | $736.10 |
| 20,000 | $393.10 | $1,177.10 | $2,941.10 |

The default monthly budget ($40) covers about 4,000 texts. Raise it deliberately, with this table.

### Is there a free way to send them?

Looked into on 2026-12-03, from vendor and comparison pages, not from carrier or provider price
lists: **no option found is both free and fit for sending codes to students at large.**

| Option | What "free" means there | Why it does not carry the product |
| --- | --- | --- |
| Carrier email-to-text addresses | No charge | AT&T closed its gateway in June 2025, T-Mobile's stopped delivering in late 2024, Verizon drops much of what it gets and has announced its end. Also needs the player's carrier |
| Provider trials (Telnyx, Twilio and the like) | A small credit | Trial accounts text only numbers the account owner verified by hand |
| Firebase phone sign-in | First 10 texts a day unbilled | Needs a billing account; about $0.01 a text after that; verification only, no reminders |
| Hosted verification with a free allowance (some advertise about 1,000 codes) | Free for a first batch or a few months | Paid afterwards; verification only; another company handles every player's number |
| A personal phone as the gateway (self-hosted apps) | Uses the phone plan's own texts | A consumer line sending automated texts breaks carrier terms and gets blocked; no opt-out handling |

Any sender of automated texts to US numbers also has to register the number and the use case with
the carriers, whoever the provider is. The cheapest sound path stays the one above: one toll-free
number, about a cent a text, capped by the budgets in this section.

**Toll-free verification must be complete before any text can be sent.** The provider and the
carriers review the use case, the opt-in screen and the message samples. It takes 1 to 2 weeks.
Until then leave `TELNYX_API_KEY` unset: the site says "Texts are not available yet."

## 7. Before turning it on

1. Buy a toll-free number and finish toll-free verification (§6). Use the disclosure text, a
   screenshot of the settings screen, and the builders in `messages.ts` as samples.
2. In the provider's messaging profile, allow **US destinations only**. The code refuses non-US
   numbers too; this is the backstop.
3. Point the profile's webhook at `https://<platform host>/api/v1/texts/webhook/telnyx` and copy the
   account's public key into `TELNYX_PUBLIC_KEY`.
4. Set `AFTERCLASS_SUPPORT_EMAIL` to an address someone reads.
5. Have the disclosure wording in `TEXT_DISCLOSURE` reviewed by counsel. If a word changes, raise
   its `version`.
6. Set the keys in §10 and restart. The API logs "texts are on (provider configured)."

## 8. Measuring whether texts help

A player coming back after a text does not show the text brought them back: many would have come
anyway. So the service keeps a comparison group.

- **Holdout.** `TEXTS_HOLDOUT_PERCENT` (10) of players, chosen by a hash of player and kind, are not
  sent that kind of text. It is the same players every time. The check is the last rule, so a
  held-out text is one that would otherwise have gone; it is recorded with the time it would have.
- **Played within 24 hours.** About a day after each text went (or would have), the dispatcher
  records whether that player played since.
- **Tracked links.** Every text links to `https://<platform host>/t/<code>`. The first open is
  recorded and the browser is sent to the path stored with that text, which is always a path on our
  own site.

`GET /api/v1/staff/texts/stats?days=30` (admins only) reports, per kind of text: requested, queued,
sent, delivered, failed, expired, suppressed by reason, clicks and click rate, STOPs within a day,
estimated cost, and the comparison: the share who played within 24 hours among those texted and
among those held out, the difference, and the cost per extra returning player.

Limits of these numbers, which the response labels as an estimate:

- The difference is reported only when both groups have at least 30 judged texts, and it is still
  noisy at that size. Read it as a direction, not a measurement.
- Cost per returning player is null unless the difference is positive.
- Link previews and scanners open links too, so clicks overstate people.
- "Played" is any play on Afterclass in the following day, not necessarily in the game the text
  named. If the dispatcher was down, the window judged is longer than a day.
- The response contains counts only. No phone number is near the query.

## 9. Privacy and retention

- The phone number is treated like the email address: never in a response, a log line, a
  notification or a message row. The player sees its last four digits; staff see counts.
- Per-number limits use a hash of the number. A verification code's text is never stored.
- The words of every text are deleted after 90 days, with the rows that only say a player had
  texts off. Consent records are kept. Handled webhook event ids are dropped after 30 days.
- The stop list holds numbers with no account attached, because a STOP has to be honored whoever
  holds the number next.

## 10. Configuration

| Key | Default | |
| --- | --- | --- |
| `TELNYX_API_KEY` | unset | Secret. Unset means texts are off |
| `TELNYX_FROM_NUMBER` | unset | The sending number, like `+18335550100` |
| `TELNYX_PUBLIC_KEY` | unset | The webhook signing key (base64). Unset means the webhook answers 503 |
| `TELNYX_MESSAGING_PROFILE_ID` | unset | Optional |
| `AFTERCLASS_SUPPORT_EMAIL` | unset | Named in the HELP reply |
| `TEXTS_COST_PER_SEGMENT_MICROS`, `TEXTS_DAILY_BUDGET_CENTS`, `TEXTS_MONTHLY_BUDGET_CENTS`, `TEXTS_VERIFY_DAILY_CAP` | §6 | |
| `TEXTS_VERIFY_IP_HOURLY` | 30 | Codes per IP address per hour |
| `TEXTS_HOLDOUT_PERCENT` | 10 | 0 to 90 |
| `TEXTS_CAP_PER_CATEGORY_DAY`, `TEXTS_CAP_PER_DAY`, `TEXTS_CAP_PER_WEEK` | 1, 2, 6 | |
| `TEXTS_SEND_FROM_HOUR`, `TEXTS_SEND_UNTIL_HOUR`, `TEXTS_SUNDAY_FROM_HOUR` | 10, 19, 12 | Local hours |
| `TEXTS_RETRY_MINUTES` | `1,5,30` | |
| `TEXTS_TIME_ZONE` | `America/New_York` | For a university with no zone of its own |
| `TEXTS_DEV_LOG` | unset | `1` outside production prints texts to the API log instead of sending them |

A value that makes no sense keeps the default and logs a warning. Links are built on
`AFTERCLASS_SIGNIN_BASE_URL`, else `https://AFTERCLASS_PLATFORM_HOST`. Keep that host short: a long
one leaves less room in the segment and more texts are refused as `too_long`.

## 11. Adding a channel (native push)

The service decides *whether* to tell a player something; a channel is only *how*. `transport.ts`
names two channels, `sms` and `push`, and `push` has no sender there, so it can never be picked.

Push to an installed Afterclass exists, and is deliberately not a channel of this service: it has
its own storage, its own switch and one message (§14). The steps below are what it would take to
send *texts'* kinds over push as well, which nothing does today:

1. Store device tokens per player (a new table) with their own on/off record, the way
   `text_preferences` and `text_consents` do for texts.
2. Implement `Channel` (`send({ to, body })`) for the push provider and register it beside `sms` in
   `createTexts`.
3. In `deliver`, choose the channel per text: push when the player has a live token and the category
   on for push, otherwise SMS. The rules before it (dedupe, caps, hours, holdout) already apply to the
   request, not the channel, and need no change. Only the budget rule is specific to SMS.
4. Add a `channel` column to `text_messages` so the stats can be split.

Nothing in this service learns or scores: every decision above is a fixed rule that can be read in
`rules.ts`.

## 12. Rival pushes and the weekly campus email

Email and in-app, not texts. Code: `apps/api/src/platform/rivals.ts` (rules, passes, routes),
`packages/db/src/platform/rivals.ts` (counts and storage). ADR-0015: every number is counted from
stored play, each email kind has its own switch, on by default, and a one-click unsubscribe.

### What triggers a rival push

Judged once per closed **UTC day** (the day `game_days` counts), per campus, on Quad:

| Trigger | Rule |
| --- | --- |
| Passed | You were on Quad's weekly board (`quad.placed`, week) at the start of the day, and at least one player who ranked at or below you then (or was not on it) ranks above you at the end of it. Ranks are the board's own (`LEADERBOARDS.md` §3, §4): exclusions, unnamed and inactive accounts left out. Monday starts a new board, so nobody is passed on a Monday |
| Painted over | At least `PAINT_MIN` (10) of your pixels were painted over that day by other players. A cell counts when the event just before the placement on it was a placement by someone else; a moderator rollback in between breaks the chain, and a placement a rollback later took off counts for no one (`MODERATION.md` §9) |

The notice carries the true numbers: how many passed you, your rank before and after, how many
pixels were painted over and by how many players. The rank line says down, up or
still: a player who was passed can also have passed others and climbed. No names. The rival email's button
opens Quad (`/canvas`), the inbox line the weekly board (or Quad when only paint was lost). It goes out as **at most one inbox line
(`rival.push`) and at most one email per player per day**, together, both saying the same.

### The weekly campus email

After each UTC week (Monday 00:00 UTC) closes, each real player who scored that week at a campus that
is in the standing gets one email with the final campus standing (`LEADERBOARDS.md` §14) and their own
points. When fewer than two campuses scored, the standing is empty and **no weekly email is sent**.

### When and how often

- The timed pass (`runRivals`) runs every minute in the API process (`apps/api/src/index.ts`); the
  serverless export has no timer and sends nothing.
- A day's pushes go out only within 6 hours of the day closing (7 PM to 1 AM in New Brunswick); the
  weekly email only on the first day of the new week. A pass that comes later sends nothing stale.
- **Not on a break:** a campus-day on a LiveOps break (`promoPushesAllowed`, §Breaks) is marked done
  without sending, so nothing is saved for after the break; the weekly email skips a campus that is on
  a break when the week closes and still goes to the others.
- **Once per period, whatever happens:** a `rival_notices` row (player, `daily` or `weekly`, period)
  is inserted before anything is sent, with the inbox line in the same transaction. A second pass, a
  second server, or a pass that crashed and ran again finds the row and sends nothing. The email is
  sent after the row commits and `emailed_at` is stamped when the provider accepts it; a failed send
  is logged (address scrubbed) and not retried, so it is at most one.
- A campus-day or week is marked finished in `rival_runs` so later passes skip counting it.
- Load-test accounts are left out of every count (passers, painters, the painted, campus points and
  players) and are never sent anything (`TESTING.md` §8b).

### Switches and unsubscribe

| Switch (`PATCH /api/v1/account { mail }`) | Default | What it stops |
| --- | --- | --- |
| `rivalEmail` | on | The rival email |
| `rivalInbox` | on | The `rival.push` inbox line |
| `weeklyEmail` | on | The weekly campus email |

- All three are on the settings screen under "What we send you". Stored on `User` as the time each
  was turned off (`rivalEmailOffAt`, `rivalInboxOffAt`, `weeklyEmailOffAt`); null is on.
- Every rival and weekly email has an **Unsubscribe** link to `/unsubscribe?token=…`: one press, no
  sign-in, takes effect at once (the page takes a press rather than acting on load, because mail
  filters open the links they scan). It also has `List-Unsubscribe` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click` headers (RFC 8058), so mail apps show their own
  button, which posts to `POST /api/v1/email/unsubscribe?token=…` directly (form-urlencoded or
  multipart; the body is ignored). A mail app that opens that address with `GET` is redirected to the
  `/unsubscribe` page with the token. The rate limit (30 per 10 minutes) is per token, not per IP
  address: mail providers post these from a few shared addresses.
- The token is `<user id>.<kind>.<HMAC-SHA256(AFTERCLASS_HASH_SECRET, "mail-unsubscribe:<user id>:<kind>")>`,
  the same signed-token scheme as the school-request unsubscribe. It stops only that kind for that
  player. Without `AFTERCLASS_HASH_SECRET` no unsubscribe link can be signed, so **no rival or weekly
  email is sent** (the inbox line still is).
- That endpoint is the only state-changing route the CSRF check lets through without JSON and without
  an origin (`apps/api/src/plugins/csrf.ts`): it needs no cookie and can only turn one email off.

### Tests

- Unit (`apps/api/src/platform/rivals.test.ts`): who counts as passed (ties, newcomers, a tie broken),
  nothing for a player not on the board before, a single campus gives an empty standing, the wording
  with true numbers, the end of the day on the campus clock across daylight saving, token tampering.
- Integration (`apps/api/src/__tests__/platform-rivals.integration.test.ts`): real placements pass and
  paint over a player; one inbox line and one email, and none on a second pass or after the finished
  marker is lost; below the threshold and a stale day send nothing; load-test painters, painted and
  passers are left out; the one-click form post (urlencoded or multipart) with no cookie turns the
  email off at once (and a GET of that address goes to the page) while the inbox line still comes,
  then the inbox switch stops that too; no email without a signing key; the
  campus standing from real play, empty with one campus or when the other campus is load-test only;
  the weekly email once, to real players who scored, not to one who turned it off.
- Web (`apps/web/src/platform/rivalry.test.tsx`): the card draws nothing for fewer than two campuses
  and shows the server's numbers.

## 13. Release alerts

Inbox and email for the release-alert box; a text for the `release` text switch. Code: `apps/api/src/platform/releases.ts` (the pass),
`packages/db/src/platform/releases.ts` (storage), the schedule in `packages/config/src/games.ts`.
Decision: ADR-0018.

### Who gets one

A player who ticked **"Tell me when a new game comes out"** (first run or settings; stored as
`User.releaseEmailOptInAt`, `consents.releaseEmail` in the API) and has an active membership. The box
is unticked by default: nobody else gets anything, in the inbox or by email. Load-test accounts
(`User.isSynthetic`) never do.

### What they get, and how often

- When an enabled game in the lineup reaches its `releaseAt`, **one inbox line** (`release.out`: the
  game's name and tagline, opening the homepage) and, where mail can go, **one email** with the same
  words and a button to the homepage.
- **Once per game per player, whatever happens.** A `release_alerts` row (game, player) is inserted
  with the inbox line in one transaction before the email is sent. A second pass, a second server or a
  pass that ran again finds the row and sends nothing. `emailed_at` is stamped when the provider
  accepts the email.
- **Email falls back to the inbox.** A failed send is logged (address scrubbed) and not retried; the
  inbox line stands. Without `AFTERCLASS_HASH_SECRET` no email is sent (it could not carry an
  unsubscribe link), and the inbox line still is. With no mail provider configured the API's null
  transport accepts and drops the email.
- **Nothing before launch.** While `AFTERCLASS_WEEK1_AT` is unset, empty or invalid, no game has a
  `releaseAt` (pinned ones included), so the pass sends no inbox line, email or text and treats no game
  as released, however long it runs (ADR-0018 §2.7). Quad being playable in early access is not a release.
- **Fresh only.** Alerts go out in the 24 hours after `releaseAt`. A later pass, or a player who opts
  in after that, gets nothing for that game.
- **Not on a break.** The schedule never puts a release on a break (ADR-0018). A date an operator pins
  inside one in `AFTERCLASS_GAMES_FILE` is released without alerts: the pass checks
  `promoPushesAllowed` for the launch campus, both now and at the game's `releaseAt`, and sends
  nothing when either says no (so a release pinned in a break's last day stays silent after it).
- The pass (`runReleaseAlerts`) runs every minute in the API process (`apps/api/src/index.ts`) and takes
  at most 500 players per game per pass; the rest come on the next pass. The serverless export has no
  timer and sends nothing.
- **A text, on its own opt-in.** A player with the `release` text switch on ("Weekly release", §1), a
  verified number and no STOP gets one `weekly_release` text per game (`weeklyRelease`), whether or
  not they ticked the box. It goes through the text service like any other (caps, quiet hours,
  budget, holdout), keyed `release:<game id>` so it is sent once; it expires 24 hours after the
  release. Without a text provider nothing is queued.

### Stopping them

- Untick the box in settings: no more lines or emails. Turn the text switch off, or reply STOP, for texts.
- Every release email has an **Unsubscribe** link and `List-Unsubscribe` headers (§12, token kind
  `release`). It withdraws the same opt-in, so it stops the inbox lines too.

### Tests

- `apps/web/src/platform/games.test.ts`: the default schedule skips winter break; for every Week 01
  from November to January no release falls between the last fall final and the first spring class day.
- `apps/api/src/__tests__/platform-releases.integration.test.ts`: exactly one text for a player with
  the text switch on, and none for one with it off or a load-test account, over concurrent passes;
  exactly one inbox line and one email
  for an opted-in player when the pass runs three times at once and again later; nothing before the
  release, nothing for a player who did not opt in or a load-test account; nothing stale; the inbox
  line alone when mail fails (no retry) or there is no signing key; nothing for a release pinned
  inside winter break; the one-click unsubscribe withdraws the opt-in.
- `apps/api/src/platform/releases.test.ts`: a release pinned inside a break is not fresh even when the
  pass runs after the break ends.

## 14. Push to an installed app

A player who added Afterclass to their Home Screen can be told one thing: how yesterday's daily
game settled, at the time of day they played it. Code: `packages/core/src/push/` (rules and words), `apps/api/src/platform/push/`
(`service.ts`, `transport.ts`, `routes.ts`), `packages/db/src/platform/push.ts`, and in the web app
`src/platform/app.tsx`, `app-install.ts` and `public/sw.js` (`FRONTEND.md` §9g).

The iPhone app's web view has no web push. Until it has push through APNs (§11), it offers one local
reminder held on the phone instead, timed by the same `sendAt` rule and saying only "Today's is open."
(`IOS.md` §1). It is not a channel: the server neither sends it nor knows of it.

### The rules

- **One push a day at most.** `notify` takes the player's row in `push_sends` (primary key: player
  and campus day) before anything leaves. A second caller on the same day, or a second pass at the
  same moment, finds the row taken and sends nothing. The cap is the database's, not a counter read
  and then written.
- **One kind.** `daily.settled`: "Jan 5: 412" and "Your score settled. Top 12% at Rutgers. Today's
  is open.", the same score, rank and field the result page shows (`DAILY.md` §3). The player's own
  number leads. "Today's is open." is left out for a player who has already started today's game, and for
  everyone when the prompt bank cannot fill today (`DAILY.md` §2: no game that day).
  The words turn over three ways by the campus day (`settledMessage`), so no two days running read
  the same; the numbers never change with the wording. It opens `/daily`. No other code calls
  `notify`, and a new kind shares the same one-a-day row.
- **At the player's own time.** The push leaves 23.5 hours after the player finished yesterday's
  game (`sendAt`): the time of day they played, a little early. A day settles at midnight, so a
  time before that waits for it.
- **Quiet from 1 AM to 9 AM**, on the campus's clock. A time that falls in the first half of those
  hours moves back to 12:50 AM; the rest moves on to 9 AM. A push that was missed before them (the
  listener was down) waits for 9 AM too: nothing leaves in those hours.
- **Turning it on is not answered with a push.** A player who turns it on after their time has
  passed hears nothing that day and starts the next.
- **Asked only after a first result.** The page offers the ask on a finished daily game, under the
  score, with one line saying what it sends ("Tell me when my score settles.") and one saying how
  often ("One a day at most."). The browser's own permission prompt opens only on that tap. The
  server checks it again: `POST /api/v1/push` answers `409 not_yet` for an account that has never
  finished a game.
- **Off in one tap.** The switch under App in Settings turns push off on every device at once
  (`DELETE /api/v1/push` deletes the account's subscriptions), then unsubscribes this browser. Off
  is never refused, with or without keys configured: if the keys are taken away, an account that
  had push on still sees its switch, on, and can turn it off.
- **Each device asks for itself.** "On" is the account's. A second browser or phone is still
  offered the key on a finished game, and Settings has "Turn on for this device too"; adding one
  removes none of the others (five at most). Off takes every device, and the other browsers
  still hold their own subscriptions: each asks the server whether it is still one of the
  account's (`POST /api/v1/push/here`), drops its own when it is not, and is offered the key again.
- **Signing out takes it along.** Signing out of a browser removes that browser's subscription
  first (`POST /api/v1/push/leave`, then the browser's own unsubscribe); "sign out everywhere"
  deletes them all on the server. A phone that changes hands shows the next person nothing of the
  last one's. Ending one other device's session from Settings does not: that device's push stays
  until it signs out itself, push is turned off, or everything is signed out.
- **No old news.** Only the day that just ended is announced. A day settled late (after an outage)
  sends nothing. A push waits 12 hours at the push service for a phone that is off, then is dropped.
- **Who is skipped.** A load-test account, a game that was not counted, and a player with push off.
- A push is never promotional, so LiveOps breaks do not hold it, and it is not part of the texts
  holdout. It replaces no email and adds none.

Why that time: the hour a player played is the best evidence there is of an hour they can play, and
a fixed hour suits nobody in particular. The phone's own Focus and sleep settings still decide
whether it makes a sound.

### iPhone

iOS delivers web push only to a site added to the Home Screen (16.4 and later), and only after a
tap. In Safari the ask is therefore the install step: a drawn Share glyph and "Tap Share, then Add
to Home Screen." Opened from the Home Screen, the same place shows the ask. A browser with no push
at all shows nothing. The Home Screen app keeps its own sign-in, separate from Safari's, so a
player signs in once more there.

### Sending

No SDK. `transport.ts` encrypts the message for the one browser (RFC 8291, `aes128gcm`), signs the
request with the server's key pair (VAPID, RFC 8292) and posts it with `fetch`. `404` or `410` means
the browser dropped the subscription, and its row is deleted. Any other failure is logged (the kind
and how many devices, never an address or the words) and not retried: the day's row is already
taken, so a retry could not send twice, and a late "your score settled" is worth less than none.

Pushes never hold up money. The daily pass (every minute) settles and pays every campus first, then
asks the database which players of the day that just ended have push on, have not had today's push
and are due (`repo.push.untold`), and tells them eight at a time, each player's devices together.
Nothing rides on the pass that settled the day: a pass that stops part-way, or a listener that was
down at a player's time, is made up by the next one, while it is still the same campus day. A push
service gets ten seconds to answer. A day's scores are read once for all of its players.

A subscription's endpoint is an address the browser gives us, and the server posts to it, so it is
checked when stored and again when sent (`endpointProblem`): `https`, no port, and a host that is
one of the push services browsers use (Google's FCM, Apple, Mozilla, Windows). Anything else is
`422`, and redirects are refused. This is the control that keeps the route from being used to make
the server call an address of someone's choosing (`SECURITY.md` §15c).

### Storage and retention

| Table | Holds | Kept |
| --- | --- | --- |
| `push_subscriptions` | Per browser: the account, the endpoint and the two keys the browser made for it, when it was added and last sent to | Until push is turned off, that browser signs out, the browser drops it, or the account is deleted. Five per account; the oldest goes when a sixth is added |
| `push_sends` | Per account and campus day: that the day's one push was taken, and its kind | 14 days, pruned at most once an hour by the daily pass whether or not a game is on. Deleted with the account |

The words of a push are not stored. The push service carries them encrypted and cannot read them.

### What is counted

`daily_counters`, metric `app`, per campus day, no account on it (`ANALYTICS.md` §13.1):
`installed`, `push_on`, `push_off`, `push_sent`.

### Configuration

| Key | Default | |
| --- | --- | --- |
| `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY` | unset | The pair `node scripts/push-keys.mjs` prints. The private one is a secret. Unset, or not a pair, means push is not available: nothing is asked, stored or sent |
| `PUSH_CONTACT` | `mailto:AFTERCLASS_SUPPORT_EMAIL` | Who a push service can write to about our traffic: a `mailto:` or `https:` address. With neither set, push is not available |
| `PUSH_DEV_LOG` | unset | `1` outside production: a throwaway key pair is made at start and pushes are printed to the API log instead of sent |

Make the pair once and keep it: changing it silently ends every subscription made under the old one.

### Tests

- `apps/api/src/platform/push-rules.test.ts`: which endpoints and keys are accepted, the message's
  words, the size of a payload.
- `apps/api/src/platform/push/transport.test.ts`: a message decrypts with the browser's keys and
  only them, the signed header's shape and expiry, `410` reads as gone, a bad key pair or contact
  means no transport.
- `apps/api/src/__tests__/platform-push.integration.test.ts`: refused before a first result, on and
  off, one push per player for a settled day with the result page's own score and placing, none on a later pass and no second kind the same day, nothing for a day
  settled late, a gone browser is forgotten, five devices at most, rows deleted with the account,
  every score paid before the first push leaves, a refusal logged without an address, a kept
  subscription shown and turned off without keys, and the prune running with no game on.
- `apps/web/src/platform/app-install.test.ts`, `apps/web/src/app/manifest.test.ts`,
  `scripts/e2e-platform.mjs` (the manifest and its icons answer, the worker registers under the
  page policy, the ask appears only on a finished game, on and off in one tap each).

## 15. Save and win back

One inbox line (`offer.back`) and one email to a player who is about to stop paying, stopped, or left a checkout. Code: `apps/api/src/platform/winback.ts` (words, pass), `packages/db/src/platform/winback.ts` (who is due, storage), `packages/core/src/platform/winback.ts` (halves, times). Decision: ADR-0039.

| Kind | Due when | Says |
| --- | --- | --- |
| `leaving` | Afterclass+ is active and set to end, 12 hours to 3 days from now | The last day, that nothing more is charged, what stays theirs, their own renewal price |
| `unpaid` | An Afterclass+ checkout was opened 25 hours to 4 days ago and nothing came of it. Stripe takes a payment for 24 hours, so "nothing was charged" is true by then | That nothing was charged, what a month brings, Stripe's price |
| `store_unpaid` | A store checkout ran out 25 hours to 4 days ago, the player has not gone back for it, and they can still buy it | The thing by name, that nothing was charged, its price |
| `ended` | The last membership ended 14 to 21 days ago and they have none | The day it ended, what is still theirs, Stripe's price |

- **Who:** known to be 18 or older, active, not load-test, not banned, with the switch on, who paid for nothing in the last 7 days.
- **How often:** one of any kind in 30 days. When several fit, the first in the table goes.
- **When:** 11 AM to 8 PM on the campus clock, never on a LiveOps break, while the surface's money gate is open and Stripe has a price. The pass looks every 10 minutes.
- **Half get nothing.** The player's half is fixed (`winbackArm`). A `winbacks` row is written for both, with the inbox line in the same transaction, before any email; so two servers send one, and a failed email is not retried. W-01 (`EXPERIMENTS.md`) is read from those rows; afterwards everyone gets the message, or nobody does.
- **Never in one:** a discount, a countdown, a stock count, a price of the player's own. `winback.test.ts` holds the words to it.
- **Stopping it:** the `offers` switch in Settings, or the one-click unsubscribe in the email (token kind `offer`, §12). Either stops the line and the email. Billing emails about a failing card are not part of it (`PAYMENTS.md` §6a). `winback.on` 0 in the reward table stops it for everyone.
- **Kept** a year, then deleted; deleted with the account.
- **Tests:** `apps/api/src/__tests__/platform-winback.integration.test.ts`, `apps/api/src/platform/winback.test.ts`; every kind is in the email catalogue.
