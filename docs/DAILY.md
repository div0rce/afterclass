# The Daily Game

Five prompts a day, the same five for everyone on a campus. A player has ten seconds to type one answer to each. An answer scores by how few other players gave it: the rarest correct answer is worth the most. The day opens and closes at the campus's midnight, and each account gets one go.

The game stays behind its game registry entry (`daily` in `packages/config/src/platform.ts`). The entry has no `enabled`, so the game is off in production until the games file turns it on with `{"daily": {"enabled": true}}`. While it is off, every route below answers `404` and the settle job does nothing. Its name on screen is "Campus Rarity"; the name is one string in the registry.

Code:
- `packages/core/src/daily/index.ts`: the rules and the API types. It is pure.
- `apps/api/src/platform/daily.ts`: routes, the finish, and the settle job.
- `packages/db/src/platform/daily.ts`: storage.
- `apps/web/src/platform/daily.tsx`: the `/daily` room.

## 1. A day

1. The first request of a campus day picks the day's prompts: four approved fact prompts and one approved opinion prompt that have never run, oldest approval first, the opinion last. If the bank cannot fill a day, the day is closed and nothing is made up. The feed's first card and the arcade's band know it too: neither offers a game that is not there.
2. `start` sends prompt 1 and starts its clock. The clock is the server's. The page shows a picture of it.
3. An answer is taken until 10 seconds after the prompt was sent, plus 2 seconds for the network. A later answer counts as no answer. The 10 is a setting: `"seconds"` on the game's entry in `AFTERCLASS_GAMES_FILE` (`{ "daily": { "enabled": true, "seconds": 15 } }`), a whole number from 5 to 60, read when the API starts. Anything else is 10. The page takes the number from the API, so the two cannot disagree.
4. The next prompt is sent only by answering the last one. If a prompt times out with no answer, the next is held until the player asks for it, so nobody loses a prompt while the tab is in the background.
5. After the fifth prompt the game is finished and shows a provisional score.
6. At the campus's midnight the day settles: every answer is scored on the day's full count, and the score is final.

Asking for the state again never restarts a clock, sends a later prompt, or shows a prompt twice with fresh time.

## 2. Reading an answer

The typed answer is lowercased, stripped of accents, punctuation, a leading "the" and extra spaces, and cut to 60 characters. It matches a listed answer when it equals the answer's name or one of its aliases. Otherwise it matches the single closest name or alias within a typo allowance: none under 5 characters, one under 9, two from there. A typo in a digit is never forgiven, and a typed answer equally close to two listed answers matches neither.

An answer that matches nothing scores 0 and goes to the review queue (§6). The player is told it was not on the list.

## 3. Scoring

For a prompt answered by `n` counted players, an answer given by `c` of them is worth

    points = round(10 + 90 × ln(n / c) / ln(n))

so an answer everyone gave is worth 10 and an answer one player gave is worth 100. With 150 players, an answer 2 gave is worth 88, 10 gave 59 and 50 gave 30. One player alone scores 100. No answer, a late answer and an unlisted answer score 0. A day is worth at most 500.

A player counts for a prompt once they have been sent it, whether or not they answered.

**Provisional score.** Before the day settles, early counts are small, so a finished game is scored against a smoothed share: `(c + 20 × q) / (n + 20)`, where `q` is one over the number of listed answers. The first answer of the morning is therefore not called unique. The result page says the score is not final.

**Settle.** One job (`runDaily`, every minute) settles each campus day that has ended. In one transaction under the day's lock it deletes unclaimed guest games, closes games left open, scores every answer with `settleDay`, stores each prompt's player count, answer counts, entropy and top answer's share, and marks the day settled. A day settles once. Paying the score is a second step read from what was stored, so a job that stops between the two is finished by the next run.

`settleDay` is checked against an independent scorer over 400 generated days (`daily-settle.test.ts`) and again through the database (`platform-daily.integration.test.ts`).

**The entropy check.** When a day settles, each of its prompts is measured on the listed answers its counted players gave: the spread in bits of entropy, `H = −Σ p log₂ p`, and the top answer's share. A prompt passes at 3 bits or more (as spread as eight equally common answers) with its top answer under 40%. The settle sets the prompt's status from that (`checkPrompt`): one that passed becomes `proven`, one that failed becomes `retired`, and one given fewer than 30 listed answers keeps its status, because 3 bits needs eight different answers and a quiet day would otherwise retire every prompt. The 30 is this build's number; the plan names the bar and not a floor. A prompt staff retired while its day was open stays retired. The measures are stored on the prompt for staff.

## 4. What a game pays

| When | Tickets | Ledger kind | Key |
| --- | --- | --- | --- |
| Finishing the day's game | 30 | `daily.play` | `dailygame:play:<day>` |
| The day settles | up to 20, in proportion to the score out of 500, rounded down | `daily.score` | `dailygame:score:<day>` |

Both amounts are in the reward table (`daily.play`, `daily.scoreMax`). A finished game is one play for the platform (`recordPlay`, game `daily`, score 1), so it counts toward the streak, the day's tasks and the active-player counts exactly once. The game's own points never enter season points or guild scores: its boards are read from the stored games.

A game that was started and never finished is scored at the settle and shown on its player's record, and earns no play.

## 5. Guests

A visitor with no account may play today's five at a campus named in the link (`/daily?campus=<slug>`). There is no default campus. The game is stored under a hash of a random token that only the visitor's browser holds.

- A guest game is never counted: not in a prompt's players, a board, a rank or any counter but `guest_started` and `guest_finished`.
- It earns nothing.
- If the visitor signs in with a campus account on the same campus day, the page claims the game for the account once. It is then counted, ranked and paid like any other. An account that has already played cannot claim one.
- Unclaimed guest games are deleted when the day settles.

A guest sees the day's prompts, so an account holder could look before playing a ranked game. Guest play is a product decision recorded in ADR-0029, with that cost stated.

## 6. The prompt bank and the review queue

Admins write prompts as drafts: a kind (fact or opinion), the text, and a list of answers, each with aliases. A draft is refused when two of its answers would read as the same answer. A prompt can be approved only with at least 12 answers. Approved prompts are asked in the order they were approved. The staff list says how many more days the bank can fill.

A prompt is `draft`, `approved`, `proven` or `retired`. Staff move it between draft, approved and retired until it runs. No prompt is asked twice: once it has run, staff can retire it and nothing else, and only the entropy check (§3) can make it `proven`. What the check made of a prompt's day (`proven`, `retired` for failed, or `thin` for too few answers) is stored on the prompt apart from its status (`daily_prompts.checked`), so a prompt staff retire later still reads as its day measured it.

**The proven bank.** The proven prompts are the bank that carries over. Two ways out of it, both an admin's:

- **Use again** (`POST /api/v1/staff/daily/prompts/{id}/reuse`) copies a proven prompt into a new draft with the same text, answers and spellings, including any answer the review queue added. It is a new prompt that waits for approval like any other, and the one that ran keeps its record. One copy of a prompt waits at a time: the look for a waiting copy and the new draft are one step under a lock, so two requests at once make one draft.
- **Save the bank as a file** (`GET /api/v1/staff/daily/proven`) gives every proven prompt as a draft, in the shape the bank takes drafts in. **Bring in a saved bank** on the same page reads such a file and sends it as drafts, in requests of at most 200 drafts that each fit the route's 1 MiB. A file holds up to 5,000 prompts, which is also the most the save writes, and a request that fails part way says how many drafts were added. A prompt lists at most 400 answers and an answer holds at most 20 other spellings, in a draft and after the review queue has added to either, so a saved bank always passes the check on the way back in. This is how a bank moves to the next year or the next campus: a person reads each draft before approving it, since a list of one campus's buildings is a model for another campus and not its answer.

The staff page is `/admin/daily` (`apps/web/src/platform/desk-daily.tsx`). It opens on the bank as a strip of days, filled as far as the approved prompts reach, with the launch bar (20 days, the plan's 100 prompts) marked. Under it are the review queue and the prompts by status; a prompt that has run shows its players, bits, top answer's share and what the check made of it, and the Proven list states the bar and holds the two file keys. Last is a table of the game's recent days in counts (§8). A new prompt is typed with its answers one a line and other spellings after a bar (`Busch Dining Hall | busch`); the form runs `draftProblem` before it sends. A moderator reads the bank and decides reviews; writing, approving and retiring are an admin's. Retiring asks first.

Prompts never touch grief, health or named individuals. That is a rule for the people approving them; the code enforces the list size and nothing about the subject.

**Review.** Every typed answer that matched nothing is grouped by prompt and text, with a count of players. Staff either dismiss it or accept it, as an alias of a listed answer or as a new answer. Accepting before the day settles re-reads every waiting answer on that prompt; the players it helps see "You were right. We added it." After the settle a decision changes the list for the record and no score.

## 7. Boards and the campus's answers

For a settled day:
- `GET /api/v1/daily/board` ranks that day's scores for the campus, the viewer's friends, or the viewer's guild. Only players a board may show appear (`LEADERBOARDS.md`).
- `GET /api/v1/daily/days/:day` gives each prompt and how many players gave each answer. Counts only: nobody's answer is shown by name.

A share is the day, one square per prompt by its points (90+ 🟪, 70+ 🟦, 40+ 🟩, above 0 🟨, 0 ⬛), the score and the place: "Top N% at <campus>", in the better half only. It never contains an answer.

The place is `1 +` the number of counted players who scored higher, as a share of the field, rounded up (`placeAmong`, `topPercent`). The share is sent and said only in the better half (`topShare`): "Top 100%" is last place. Below it the page and the app say the place itself ("#9 of 12 at <campus>"), and the share text and the push leave it out.

- **Before the day settles** the field is the counted players who have finished, each at their provisional score, and the line reads "Top N% at <campus> so far". It is sent only once five have finished (`PLACE_MIN_PLAYERS`): under that the first to finish would be the top 100%, which says nothing. A guest and a load-test account are in nobody's field and get no place.
- **Once settled** the field is every counted player of the day and the line is final. The page shows a player's own latest settled day above what the campus said, with its tiles, score, place and a Share key.

The link shared is the daily page at the player's campus with `utm_source=daily&utm_medium=share`.

## 8. What is counted

One counter a day per campus and step, metric `daily` (`ANALYTICS.md` §13.1): `started`, `finished`, `shared`, `guest_started`, `guest_finished`, `claimed`, `synthetic`. A load-test account is scored as one more player against the real ones, appears on no board, is counted only under `synthetic`, and is paid nothing. `shared` counts a share of today's game or of the player's own earlier day (`{day}`), on the day the share happened.

**Where a game came from.** The page keeps the campaign tags of the link it was opened with (in the tab's `sessionStorage`, read before the arrival counter takes them off the address) and sends them with the start that makes a new game, once. The API counts that game under metric `daily_source`, key `source/medium`, when the source is one of `daily`, `qr`, `chalk` or `invite`; any other tag is dropped, so a key is never free text. `daily/share` is therefore the number of games, guest or account, begun from a shared result. A load-test game is not counted. A visitor who signs in before starting, in a new tab, loses the tags and is counted without a source.

Staff read both metrics a day a row at `GET /api/v1/staff/daily/days` (`?days=`, 7 by default, 60 at most), shown at the foot of the staff page: started, finished, shared, from a share, guests.

## 9. Campus isolation and deletion

Every prompt, day, game and count names its campus, and every read does too. A staff member of one campus gets `404` for another campus's prompt. A player's games and answers are deleted with their account (`PRIVACY.md`).

## The page

The page follows [DESIGN.md](DESIGN.md). Each state is one stage in the room's green:

- **Start.** The name, the crowd (everyone saying the same thing, and one who is not) and one Start key.
- **No game today** (or not open on this campus). The same crowd asleep, the one who always has something to say asleep with them, "No game today. Back tomorrow." and a key to the arcade. Yesterday's answers and standings stay under it.
- **Playing.** The game is the whole screen while it runs: the stage fills the space between the bar and the tab bar, and yesterday's answers and standings wait until the game is over. From the first prompt to the result the game is in play ([FRONTEND.md](FRONTEND.md) §9h): the bars are put away, Back asks instead of leaving, and a cross at the top left of the stage is the way out. It asks first, and says what is true at that moment: "The prompt on the clock gets no answer." while a prompt is up, "The rest wait for you until midnight." between two (`quitCost`). Leaving stops no clock and ends nothing (§1): the game waits where it was. The clock is the stage: the seconds left as a giant number, the field draining from the top, the whole stage red for the last three tenths of the clock (three seconds of ten). A box per prompt shows where the player is. The prompt sits directly over the answer box, so both stay in view above a phone's keyboard. The answer box is the player's speech bubble: its tail points at the player, drawn among the waiting campus at the foot of the stage (`AskScene` in `daily-art.tsx`, cut at one scale so the player stands at the same place on every screen). An opinion prompt carries a stamp.
- **Done.** The score as a giant number and a tile per prompt on a tray, over the crowd, on a counter that holds the day's line (the place so far once five have finished, else the players so far), the Share key and what the game paid. A tile's color is the answer's tier (`daily.tier`), the same steps as the shared squares. Under the stage, one row per prompt: the tile, the answer and, once the day settles, how many said it.

**Played where its key is** (`daily-here.tsx`). The Today card on the feed and the Daily tile in the arcade do not send the player to another page. One tap opens the game over the screen they are on and is itself the start: the first prompt is asked for at once and the answer box takes the keyboard. A player's very first game is the one exception: it opens on three picture cards that say how it works, with no clock running, and their last key, "Play", is the start ([FRONTEND.md](FRONTEND.md) §9b-3). The stage stands in place, dots and crowd drawn, while the prompt is on its way. The cross, Escape and the back gesture all close it on the exact screen it was opened from. In the middle of a game each of the three asks first, with the same two lines as the page; "Keep playing" puts the player back on the prompt with its clock still running. Leaving in the middle stops no clock (§1), and the feed's key then says "Keep going". When a game finishes, the account is read again at once, so its tickets, streak and anything it unlocked show without a visit elsewhere. The key is still a link to `/daily`: a new tab, a shared result and a visitor with no campus get the page, with its Start key, yesterday's answers and the standings. A phone's keyboard opens only for a focus made inside a touch, so the tap focuses a hidden box first and each answer holds it until the next prompt's box is drawn.

A signed-in player whose game is finished and not yet settled sees one more key under Share: a bell and "Tell me when my score settles." (`NOTIFICATIONS.md` §14, `FRONTEND.md` §9g). A player who turned it on gets one push the next day, at the time of day they played, with the score and where it placed.

A page left open is asked again when the player comes back to it (focus, or the back button), so one left on yesterday's result opens today's game. A game in play is never loaded over.

The homepage shows the game as one band with the same crowd while the game is on.
