# Feed (what the campus did since you last looked)

The feed is a page at `/feed`. It opens on today's game, then shows what happened on the reader's campus since they last caught up: who finished the daily five, who knocked whom out, who found a drop. It never ends on a screen of its own: for a signed-in reader the mix (§7) carries on from the last piece of news. The product decision is ADR-0030.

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
| `quick.won` | A quick match (§7.6) ends with a winner. A draw writes nothing | The campus day and the match, with the player who lost |

A guest's game and a load-test account's play write nothing. A new kind is one entry in `@quad/core` `feed.KINDS`, one writer and one card.

## 3. The catch-up

1. **Today first.** The first card is always today's daily game for this reader (waiting or done) with their streak from the stored streak. On a day with no daily (the game is not offered at this campus, or the prompt bank could not fill the day: `hasGame`, which reads and never picks) it is the arcade instead, "Pick a game.", and never says five are up. Waiting, it says so with the streak: "Today's five are up. Day 6 of your streak.", or, with no streak yet, how it is won: "Say what nobody else says." It says they are up only when the day has its prompts, so the key never opens on "No game today"; a day with none is `off`. The key ("Give me five") plays the game right there, over the feed (`DAILY.md`, The page). Once they have played, it carries their five points and the provisional score, as the daily game stored them.
2. **Then what is stored.** After Today come the stored cards (§3a): what happened to the reader, then what the whole campus is told. None of them is an event in `feed_events`; each is read from the rows that already hold the thing, at the moment the feed is read.
3. **This week's game.** The page adds one card for the featured game, the one leading the arcade (Quad until launch is set, `MULTI_TENANCY.md` §12a), when it can be played now (the game registry, `src/platform/games.ts`), after the reader's own cards: its cover, how long is left when the game has a stored end, and where the reader's crew stands on the week's board when it has a score ("Ends in 3 days. Night Owls #2 of 7"). It is not sent by the API and takes no place in the cap.
4. **The window** runs from the reader's last catch-up to now, and never more than 7 days back.
5. **Folding.** Events of one kind about one thing, at the same closeness, are one card: "@ana, @ben and 4 more finished the daily five". The count is the number of events in the fold. A card names 3 handles at most. A knockout is never folded.
6. **Order.** What happened to the reader comes first, whatever its age. The rest are ordered by closeness × freshness × kind:

   | Factor | Values |
   |---|---|
   | Closeness | You 4, a friend 3, someone in your guild 2, the campus 1 |
   | Freshness | Halves every 12 hours |
   | Kind | Knockout 1.0, drop found 0.7, campus counts (who finished the daily five, who won quick matches) 0.5 |

7. **The cap.** 12 cards at most from the API, then the mix (§7). Today is one; the stored cards take at most 8, the reader's own before the campus's, so 3 places are always left for news.
8. **Caught up is a fact, not a screen.** There is no card that says so and nothing to stop at. A signed-in reader's first card of the mix carries a small "Caught up" tag ("Nothing new yet" when there was no news), which gives way to the run counter (§7.11) once a run is on. The page tells the server when the end of the catch-up has been on screen (`POST /api/v1/feed/seen` with the `until` the feed gave), and the next catch-up starts at that time, not at the time of the call: news that came while the page sat open is still new. It never moves back.

The order is `feed.catchUp` in `@quad/core`: a pure function, so the same events give the same cards on a reload.

## 3a. The stored cards

In this order. Each is left out when there is nothing stored to draw it from, and a card whose read fails is left out without failing the feed.

**Yours** (a signed-in reader only):

| Card | Says | Read from |
|---|---|---|
| `settled` | The reader's own game on the full count (score, the five points, rank, players), their rarest scored answer and how many gave it ("You were 1 of 3 who said Annex"), and how many of the friends who played they outscored ("You beat 4 of 6 friends"). The place rides on the scene ("Top 18%"). With no scored answer the line is the place: "You topped the campus yesterday", "Top 18% on campus yesterday" | The latest settled day inside the window, for a reader who played it |
| `territory` | "You lost the top-left of Quad", then "12 pixels, 3 painters": the reader's cells on the current canvas that another player painted over since they last caught up, and the ninth of the canvas the middle of them falls in | Quad Pulse's changed-cells query (ADR-0022). The card only counts; the canvas shows where, so the P-01 holdout still reads clean |
| `stamped` | "3 people stamped your wall", then who: every stamp left on the reader's room (`ROOM.md` §8) since they last caught up, with up to three of the visitors by handle, the newest first, and the newest four stamps drawn on the card's wall. One stamp names its visitor in the line ("@sam stamped your wall"). A stamp from a player the reader has a block with is left out of the count and off the card, however many stamps there are, and so is a load-test account's; a visitor §4 keeps unnamed is counted and not named. The card opens the reader's room | `room_stamps` of the reader's room |
| `added` | "You were right. We added it.", with the answer and its points: the first answer the reader typed that was not on the list, was added before the day settled, and scored | The settled result's `addedLate` answers (`DAILY.md` §6) |
| `shared` | "You and @sam both said Livi": up to three players who gave the reader's answer to the settled day's opinion prompt, friends first, then the reader's crew, then whoever answered first, and how many did in all. Only for the opinion prompt, never a fact prompt | `daily_plays` of that day. It names nobody §4 keeps unnamed; with nobody left to name there is no card |
| `standing` | "Night Owls is #2 of 7 crews this week": the reader's guild among the guilds with a score this week, ties sharing a place | The guild board's own scores (`GUILDS.md`), active guilds only, with the game they are scored in (`gameId`). The page draws it on This week's card when that card is the same game, and as its own card otherwise |
| `club` | What the reader's own club or house has on today or tomorrow (`CLUBS.md` §2): the event's title, then the club, the day and time on the campus clock and the place, with a key to `/whats-on`. Two at most, the soonest first. Each event is told the day before and again on its day, to members only | `club_events` of the reader's crew |
| `held` | "4 players went for yours. 1 beat it.": the reader's newest playable moment (`MOMENTS.md` §7) that other players tried since they last caught up, with up to three of the players who beat it, named by the rules of §4 | `moment_tries` decided inside the window |
| `tried` | "You beat @ana.", "You didn't get past @ana." or "You and @ana finished level.": a try of the reader's that was left open (a daily score, a Squirrels win, a Last Bus score, an Eyes Down GPA, a Fat Sandwich, ground on Quad) and has been decided since they last caught up. An owner §4 keeps unnamed is no card | `moment_tries` of the reader |
| `wrapped` | "Your Spring 2027 Wrapped is here" (`WRAPPED.md` §4a), with the first of the reader's own cards as its small line ("41 days you showed up") and a key that opens `/wrapped` | The same read as the page (`wrappedFor`): the term and the reader's own counts. Told once, to a reader whose last catch-up was on a campus day before the day the cards open; a term the reader did nothing in is no card |

**The campus's** (a visitor sees them too):

| Card | Says | Read from |
|---|---|---|
| `said` | How the campus split on the settled day's opinion prompt: the prompt, the four most given answers with their real counts and the upvotes each has had since (§7.9), and how many more answers there were. A visitor sees it without the keys | The settled day |
| `result` | A finished week of Quad: "86 players placed 4,210 pixels", the player who placed the most by handle (left off when §4 keeps them unnamed), and the week's timelapse playing in the card | A canvas archived inside the window, and its stored totals. Once the reader has caught up past the hour it ended, it is not news again |
| `hunt` | The Hunt's Friday result (`DROPS.md`): "41 players found a spot", then how many found them all and the crew that found the most, with the week's finds counted on the card's map. Its key opens `/hunt`, keeping `?campus=` for a visitor. Told once, in the catch-up that follows the settling; a week in which nobody found a spot is not told. Reading the feed settles a hunt that has ended, as reading the Hunt's own page does | The settled season's stored result (`drop_seasons.result`) |
| `bracket` | A campus bracket that finished (`BRACKET.md`): "The Yard won the bracket" and "1,204 votes from 310 players". Its key opens `/bracket`, keeping `?campus=` for a visitor. It names no player, so a visitor is told too. Told once, in the catch-up that follows the final; a bracket nobody voted in is not told, and neither is one where the bracket is off, since its page would not open | `repo.bracket.result`: the winner and the two counts stamped when the final closed |
| `blackout` | The launch week's event (`BLACKOUT.md`), with tonight's brightest hall drawn in the card. While it is on: "Busch is the brightest", "Busch and Livingston are tied" or "Every hall is dark", one card a night. Once, after it: "Busch won Blackout", in the catch-up that follows the stored result; a last night nobody came to is not told. Its key opens `/blackout`, keeping `?campus=` for a visitor. It names no player | The same read as the page: each side's players on the night, and the stored result once it is over |
| `roomweek` | The campus's room of the week (`ROOM.md` §9b): "@ana has the room of the week" and a key to visit it, or "Your room is the room of the week" for its owner. Told once, to a signed-in reader who last caught up before the week began on the campus clock; a visitor is not told. An owner who is hidden, under 18 or behind a door set to Nobody has no room of the week, and one with a block between them and the reader is no card, because the card is the name | `room_weeks`, by the same checked read as the room page |
| `event` | The next published event that starts within 7 days: its title and time, and "Sign up" while sign-ups are open | `events` |
| `note` | One line from the campus's staff, with a page of this site to open when the note has one | `feed_notes`, the newest that is showing |

`settled`, `added`, `shared` and `said` carry `yesterday`: whether the day is the campus day before today. A campus can skip a day, so the latest settled day may be older; the card then names its date ("on Jan 16") and never says "yesterday". A settled day is never played again from the feed.

An `added` or `shared` card about a day older than yesterday carries that date as its poster word ("Jan 15").

**The timelapse** (`GET /api/v1/feed/timelapse/:term`, `feed.TimelapseResponse`) is the archived canvas at up to 12 evenly spaced moments of its own event log, the last being how the week ended; a week with fewer placements shows each one. A frame is one byte a cell (an index into the response's palette, 0 for empty), and a canvas wider than 128 cells is sampled by a whole step. It is public to its campus like the archive it is read from. A finished week never changes, so the API makes a film once and keeps the newest few in memory, and the reader's browser keeps it for a day (`Cache-Control: private`: the campus can come from the session, so a shared cache never holds one). The card holds on the finished canvas between plays; with reduced motion it shows only that.

**A staff note** is the only text on the feed a person typed. An admin writes it for their own campus from the LiveOps desk (`/admin/liveops`): one line of at most 80 characters, an optional link that must be a page of this site (never another site), and a window of at most 14 days. Too long is refused, not cut. Players see one note at a time, the newest showing; an admin can take one down, and every note and both actions are kept (`staff_actions`: `feed.note`, `feed.note.end`). A note outlives the account that wrote it. With a note or an event, a player who knows nobody still has five cards on day two: Today, the settled day, what the campus said, this week, and one of those.

## 4. Who is never named

1. **A player who turned on "Hide me from the feed".** The switch is in Settings. A hidden player is still counted and ranked on boards; no card on anyone's feed names them, as the one who did a thing or the one it was done to.
2. **Anyone the reader has a block with**, in either direction. Nobody else's feed changes.
3. **A player who said they are under 18** (first run or Settings, `PROFILES.md` §5a). They are counted, not named: boards rank them by handle and staff totals include them, and on the feed they are in a card's count ("@ben and 1 more finished the daily five") and never among its names. A card that could name only them is not made, and a knockout, which names both players, is not made when either is under 18. Their stored quick-match hand is not served to another player.
4. **An account still under the name it was created with** (`user_` and hex digits, `API.md` §12a "A name first"). Nobody picked that name, so no card says it; the player is named from the moment they pick one.
5. **Load-test accounts**, accounts that are not active, and accounts without a handle.
6. **A deleted account.** Its events are deleted with it.

A drop is shown **an hour after the claim**, by the drop's name and item, never its place. A card says someone found it; it never says where anyone is now. For the catch-up window a drop counts from the hour it could be shown, so one claimed just before a reader caught up still reaches them.

**Every card that names a player carries a flag** for a signed-in reader, on the card's edge under the players. It files a report on that player to the staff desk (`POST /api/v1/reports/content`, `MODERATION.md`). On a card that names more than one, the flag asks which: the players' faces become the choice.

## 5. What is not here

No following, no comments, no reactions, no free text. A card holds handles, a drop's name and numbers. There is nothing a player can write, so there is nothing to moderate beyond the handle rules that already apply.

## 7. The endless mix

After the catch-up the scroll carries on with things to do, for a signed-in player, with no stop between the two. News has a right order and is ranked by the fixed rule in §3. Things to do have none, so this part learns from what the campus and the player do.

### 7.1 The cards

| Kind | What it is | Starting rate | Worth | Shown again |
|---|---|---|---|---|
| `pixel` | "Your pixel is ready": Quad is open at the campus with a canvas that takes pixels, and the longest cooldown has passed since the player's last pixel | 25% | 1.0 | 1 card in any 10 |
| `board` | The player's place on a game's board of the week and the player next to them: "3 pixels behind @ben". One for each game with a weekly board (§7.16) | 15% | 0.8 | Once a day per board |
| `earlier` | News from before the catch-up's window, up to two weeks old, drawn as the catch-up draws it | 10% | 0.3 | Once |
| `crew` | "Crew or event": a guild with an open seat, busiest this week first, for a player who is in none; or a published event that starts inside a week, the soonest first (sent as a card of kind `event`). The two take turns and share the kind's counts | 10% | 0.6 | A guild or an event once in 3 days |
| `match` | A quick match played in the card (§7.6), while the player has hands left today | 25% | 1.0 | 3 a day, more only when no other card is left |
| `call` | "Call it" (§7.12): two answers of one settled prompt of the last 14 days, and which did more players say | 50% | 0.7 | Each pair once |
| `room` | A friend's room the reader may walk into (`repo.rooms.doors`, `ROOM.md` §2a): the friend at their door by handle, the window lit when they played today, and a key to the room. Friends who played today come first, whether or not they have one of the 24 floors of the reader's building. Every such friend is read, however many there are, so a card served for one is still theirs on a reload after other friends have played. A friend the feed never names (§4: hidden, under 18, not active, a load-test account), who has a block with the reader or whose door is shut is never on the card, and a room is never shown to a player who is not its owner's friend | 20% | 0.8 | A friend once in 3 days |
| `hint` | A drop that is out now, has a hint staff wrote, and that the reader has not claimed (`repo.drops.liveHints`, `DROPS.md` §11): the hint as the card's line, the drop's name under it, and a key to the drops page. Never the place, the code or who found it. The newest drop first | 10% | 0.6 | A drop once a day |
| `said` | A settled split of the last 14 days the player has not upvoted on, voted on in the card (§7.9). The most evenly split first | 30% | 0.6 | Each split once |
| `moment` | Something another player's finished game left to be played (§7.14, `MOMENTS.md`): a daily score, a Squirrels win, a Last Bus score, an Eyes Down GPA, a Fat Sandwich or a try at a house to beat, a winning hand to meet, a bracket match to pick up from where it turned, ground on Quad to take | 35% | 1.0 | Never again once shown, for 90 days |
| `game` | The reader's own next step in a game that is open (§7.15): today's run not played yet, an upgrade they have the coins for, the next cook, tonight's trouble, a partner waiting in a camp, or a game they have never played | 30% | 1.0 | One card a game a day |

Every card is something that exists when it is sent: a board the player is on, a guild with a seat, news that happened. A board card never names a player who is hidden or has a block with the reader.

### 7.2 What counts

- **Shown:** at least half the card was on screen for one second.
- **Done:** the player tapped the card's own thing (the key, or the news).
- **Show less:** on every card. It halves that kind for the player for 14 days and counts as two showings with nothing done. On a game's own card (§7.15) it is about that game and not about the kind: the game's card rests for 14 days and its other cards stand behind other games'. "Reset my feed" lifts every one.

- **Flicked past:** the card was on screen at least 200 ms (`FLICK_MS`) and left before it counted as shown. It is no showing and moves no campus count, but it counts against its kind for the rest of the campus day exactly as a showing with nothing done does (§7.3), so the reader's next cards already answer it.

Time on screen is stored with each card (the longest reported, at most two minutes). The page reports it for any card that was on screen 200 ms or more.

**Four cards a request** (`MIX_PAGE`). The page asks again two cards before the end, so what the reader did with one card can change the cards three or four later, inside one visit.

### 7.3 The score

For each kind, counts of shown and done are kept for the campus and read for the player, apart for four situations: day or night (night is 8 pm to 6 am, campus time) and new or not (the first 7 days).

1. **Campus rate:** done ÷ shown, started from the table as if the kind had been shown 50 times.
2. **The player's spread:** the campus rate counted as 20 showings, plus their own. With "Tailor my feed" off, their own are left out.
3. **A draw:** a rate drawn from that spread (Thompson sampling on a Beta spread), so a kind barely shown sometimes wins and is found out.
4. **Score:** the draw × worth × fatigue. Fatigue is 0.7 for each time the kind was shown or flicked past today and not done, and 0.5 under "show less".

**Then which game.** A kind that is about games (`game`, `moment`, `board`) holds one card for each game it could show, and the same counting picks between them (`pickGame`):

- **Each game's own rate.** Shown and done are kept for the campus by kind and game (`feed_game_counts`), and read for the player. A game's rate starts from its kind's as if it had been shown 50 times, so a game nobody has seen starts level with the rest, and then it is drawn like a kind's. Somebody the reader knows counts half as much again (`KNOWN_BOOST`).
- **A new game gets a fair number of showings.** Until the campus has been shown a game's own card 40 times (`GAME_FLOOR`), it takes every other `game` card, the one shown least first. No code names a new game: it is switched on, and it is there.
- **No game takes over the reel** (§7.4).

On the starting arm the order the cards came in decides, and the floor holds there too. So what the two arms of M-01 differ in is learning and nothing else.

One slot in ten is picked at random among the kinds allowed there, and then among its games, and stored as random, for an unbiased read. The generator is seeded by player, campus day and slot, and a slot is stored once filled, so a page that loads again gets the same cards.

**Learning is off until `feed.learnFrom`** in the reward table (20270201: Feb 1, 2027). Before that day, and for half of players from it (by a fixed hash of the account), the starting rates decide and nothing is drawn. Each stored card carries its arm, `learned` or `start`, so the two can be compared (`EXPERIMENTS.md` M-01).

**What "done" should come to mean.** A done says a card was played; it does not say the reader stayed. The measure the big reels rank on is whether the next card was reached (the research is linked from the PR that added §7.10 to §7.12). The stored rows already hold it: a card whose next slot was shown the same visit. It is read from Feb 1 beside done ÷ shown before any rate is changed to it; changing what the score learns from is a change to this section.

### 7.4 Variety

Fixed rules, checked before the score:

- Two cards of one kind never sit together, and at most 2 of a kind are in any 6. A call may take 3 of any 6, every other slot: it is the card that does not run out (`IN_SIX`).
- After two cards with nothing to play, the next is a game played in place when one may be shown.
- After four cards about nobody the reader knows, the next is about a friend or guildmate when there is one.
- The same game is never on two cards in a row, and on at most 2 of any 6 (`GAME_IN_SIX`), whatever kinds of card they are, while there is anything else to show. A pixel is a Quad card here.
- An item is never shown twice inside its "shown again" time.
- A quick match takes at most 3 slots a day (`MATCH_A_DAY`) while any other card can be shown.

Three kinds are fillers, in this order, when these rules leave no other card: a call; then the reader's next step in a game they have not had a card about today; then a quick match, past its three a day, for as long as the player has hands left. So on a campus where little has happened yet the reel still carries on for as long as there is something real to play, and each game has one such card a day, so it ends. No other kind is repeated to fill a slot. With calls on the starting table the reel reads play, news, play: a call or a game on every other card and something that happened between them.

When the rules leave no card, the mix ends: "That's everything for today", with the time until the campus day turns over. It never repeats a card to look endless.

### 7.5 The starter run

A player who has never been sent a mix before today has no counts, and a table of guesses is a poor first impression. Their first cards below the line are a tour of what there is to play, in a fixed order: a pixel, a game, a call, a game, a moment, a game, a quick match, the campus vote, a room, a crew (`STARTER` in `packages/core/src/feed/mix.ts`). Quad is the game the app puts forward, so its pixel is first, ahead of any other game, and the run's moment is a Quad one when the campus has one to show. The three game cards are three different games the reader has never played, each on its own cover with its own first play behind the key. Calls and the vote stand between them because they are answered in one tap. An entry with nothing to show at the campus is left out, and one with only the last card's game to show waits while another has something else (§7.4). After the run the normal pick takes over, already holding a showing of each. The run is ten slots at most and is not counted as random. Shown cards are kept 90 days, so an empty record alone could be an old player coming back: the run is only for an account made in the last 90 days.

### 7.6 The quick match

Rock paper scissors, played in the card. A player picks a hand of three throws and locks it (`POST /api/v1/quick`). It is judged at once, throw against throw, against the hand another player of the campus locked earlier; the hand that takes more throws wins, and the same number is a draw. The rules are `judge` in `packages/core/src/quick/index.ts`.

- **The other side is always a real player.** There is no bot and no made-up hand. The hand met is the newest stored hand of another player who is active, has a handle, is not a load-test account, has not turned on "Hide me from the feed" and has no block with the player either way. A hand nobody has met yet goes first.
- **When no hand is there to meet, the card says so.** The player's hand is stored and waits; the next player who locks one meets it. Nothing is shown as a result until there is one.
- **A stored hand is met once by each player.** A player who has seen a hand never meets it again, so nobody can learn a hand and come back to beat it. A player's newest hand is the one others meet.
- **A match somebody won is news** (`quick.won`, §2), by handle. A campus day's quick matches fold into one card: "@ana, @ben and 2 more won quick matches". The reader's own fold into another, which comes first: "You won 2 of 3 quick matches", with the players they met. This is how a player whose hand was waiting hears how it went.
- **20 hands a day for each player** (`quick.perDay` in the rewards file, at most 50; 0 turns the quick match off). The mix offers one card for each hand left. At zero the card says "That's every hand for today".
- **It is also the RPS room's own game** (`RPS.md` §4): the same card at `/rps`, one hand after another, with the same hands a day.
- **Nothing is paid and nothing is staked.** A quick match gives no tickets, no points and no place on a board.

### 7.7 One card to a screen

The feed page is a reel: each card is the height of the screen between the bar and the tab bar less 28 px, so the top edge of the next card always shows under it (`--fd-peek`), and the page scrolls inside itself with a stop on every card (`scroll-snap`, `scroll-snap-stop: always`), so a swipe always lands on the next card and never between two or two cards on. One push of a mouse wheel or trackpad turns one card. The arrow keys, Page Up, Page Down, Space, J and K do the same, and on a wide screen two keys beside the reel turn it. A short flick that travelled far enough to mean it and fell back to the card it began on is turned to the next card. On a phone a card runs edge to edge; on a wide screen the reel is a column in the middle. The page itself cannot scroll on `/feed` and shows no footer there: the screen is the whole page. The mix asks for its next cards two cards before the reader reaches the last one, so the next card is there when they swipe, and keeps asking while the server has slots left but sent no card. Games are played in the card: a quick match never leaves the feed, and the next quick match is held back until the one before it is thrown, so two open matches never sit together. With "reduce motion" on, a turn jumps to the next card without the slide.

### 7.8 What a card looks like

Every card is a drawn scene in the color of the game it is about, standing on an ink counter that carries one line, at most one small line and at most one key (`DESIGN.md`). The scene is drawn in code from what the card is about (`src/platform/feed-art.tsx`): the players named are drawn from their handles, a knockout shows the winner and the player who is out, a drop shows the item found, the settled day shows the score and its five points, the campus split shows real bars, this week's game shows its cover, a quick match shows the player met and both hands once it is judged. The poster word behind the scene ("Daily", "Said", "Out") is artwork. It is sized so five letters fill the card's width; a card with a longer word sets `--fd-word` smaller to keep it on one line (first run's "Arcade", `FRONTEND.md` §9b, which is built from the same reel and cards). The players a card names are links on its top edge, to their profiles. Nothing on a card is a number or a name the API did not send. While the feed loads, the first card already stands there with today's scene and three blank bars where its line, small line and key will be, at the height the page is about to measure (`--fd-fit`), so the landing changes no color and moves nothing.

### 7.9 The campus vote

"What the campus said" can be voted on in the card: each answer has a key, and a signed-in player upvotes one (`POST /api/v1/feed/said`).

- **One upvote for each player and settled day, and the first one stands.** A second press changes nothing and answers the upvote that stands.
- **Only an answer the card shows can be upvoted**: one of the four most given answers of that day's opinion prompt at the player's own campus. The server builds the card and checks the answer against it.
- **The counts are real.** Each key shows the upvotes stored for its answer, from counted players only: a load-test account's upvote is stored for it and counted for nobody.
- **In the mix** the card is a settled split from the last 14 days the player has not upvoted on, read from the newest four such days, and a split with one answer is never offered: there is nothing to choose. Among several, the one the campus split most evenly comes first (`evenness`, the entropy of the shares over the most it could be), measured over every answer given and not only the four the card shows.
- **Nothing is written.** There is no text to moderate: every answer comes from an approved list.

### 7.10 Sound and touch

A reel that answers a thumb feels alive; one that does not feels like a page. Every sound is made in the browser from a few notes (`src/platform/feed-juice.ts`): there is no audio file and nothing is fetched. A card coming to rest, a tap, a right call, a miss and a mark each have one, all short and quiet.

- **Sound starts after the first tap or key**, as browsers require, and never before.
- **Touch:** a phone that can vibrate gives a short tick on a tap and a pattern on a result. An iPhone's browser cannot vibrate; from Safari 18 it gives one system tick, inside a tap only. In the iPhone app a result is the phone's own success or error feel ([IOS.md](IOS.md) §1), and a tap is the app's.
- **One switch, "Sound", on every mix card's gear**, kept on the device (`ac.feed.sound`). Off means silent and still.
- **Reduce motion** leaves sound as the switch says and drops every slide and shake.

### 7.11 The run and the next card

- **A run** is how many calls and quick matches the reader has got right in a row this visit. A miss or a lost match sets it back to zero; a vote or a drawn match leaves it as it is. It shows as a sticker on the top corner of the reel (the column of cards, not the page, on a wide screen) from the first one, with pips to the next mark (3, 5, 10, 15, 20, 30, then every ten). It is counted on the page from results the reader has just been shown, lives for the visit and is stored nowhere: it is no streak, closing the page costs nothing that is kept, and it pays nothing.
- **The next card comes by itself** 1.8 seconds after a card is played (`AUTO_MS`), with a thin line across the card's foot showing the time left. Touching the card stops it. It never moves a card that was not played, never starts a game, and is off with reduce motion.
- **One switch, "Next card by itself"**, beside Sound, kept on the device (`ac.feed.auto`). Off, a played card shows a "Next" key instead.

Nothing here stands between a reader and leaving: no card asks them to stay, the tab bar is always on screen, and there is no count of what they would "miss".

### 7.12 Call it

Two answers of one settled prompt stand side by side under the prompt, and the reader taps the one more players said. The two real counts then rise to their heights, the card says "Right", "Close" (a miss by a tenth of both counts or less) or "Miss", and one line gives both numbers: "Right. 74 said Pizza, 61 said Wings."

- **Every number is the stored count** of counted players who gave that answer that day, the same counts the settled day and the campus split read (`repo.daily.counts`). Nothing is rounded up or made up, and a day that has not settled is never asked about.
- **Never a level pair.** Two answers the same number of players gave are no call, because there would be no right side. A prompt with one answer given gives none.
- **Where the pairs come from:** every prompt, fact or opinion, of the settled days of the last 14 (`CALL_DAYS`), the newest 6 days that still hold a pair this reader has not met (`CALL_LOOK`), and of one prompt its 8 most given answers (`CALL_ANSWERS`). One prompt gives up to 28 pairs, so a week of play gives a reader hundreds of calls, which is what lets the mix carry on without repeating.
- **Each pair once.** A pair is named by its day, prompt and both answers; a reader who met it is not asked it again for 90 days. Which answer stands on the left is fixed by the pair, so the larger is on neither side more often. Each reader meets pairs in their own fixed order (`callOrder`), mixed across days and prompts.
- **Nothing is staked or paid.** A call gives no tickets, no points and no place on a board, so the counts travel with the card and the result needs no request. Making a call marks the card done.
- **No names.** A call shows answers from an approved list and two counts. It names no player.

### 7.13 The calm reel

A player who once answered that they are under 18 (`age: 'minor'` on the account, `PROFILES.md`) reads the same feed with two defaults turned down:

- **"Next card by itself" starts off.** A played card shows its "Next" key. The switch is still theirs: turned on, it stays on for that device.
- **No run is counted or shown.** A call still says Right, Close or Miss.

Everything else is the same reel: the same cards, sound, and the same end when the day's cards run out. Only that answer turns them down; going past the 18 and over line (ADR-0059) does not undo it. The page reads the answer from the signed-in account (`GET /api/v1/account`); nothing about it is stored by the feed.

### 7.14 A moment

What a moment is, who is shown one and what its line may claim are in `MOMENTS.md`; this is how it sits in the reel.

- **The card.** The other player stands behind the counter with the number to beat on a plate. The line is the hook the numbers earned; under it, what there is to do. A Quad moment draws the canvas in nine parts with theirs lit.
- **Played in the card** (a hand, a match): the reader picks the throws and sends them. The other side's throws arrive with the result, never before. The result says what happened and how many players tried, counts toward the run (§7.11), and the next card comes.
- **Played in its own game** (the daily, Quad): the key opens the game and opens the try. How it went is a `tried` card in the next catch-up (§3a).
- **Left out** when the card could not be played from here: a game the page does not know, or Quad where its address is not known.
- **Once.** A moment is sent to a reader once, and tried once.

### 7.15 Your own next step

Every game on the platform that is open is offered to every player who may be told about it, with the one thing in it they have not done yet. It is one list (`apps/api/src/platform/turns.ts`), built from the registry, and three places choose from it: the feed's `game` cards, the "what next" card on the arcade page ([ADR-0021](adr/0021-decision-contract.md)), and the line under a finished round.

| Turn | Said when | The line |
|---|---|---|
| `new` | They have never finished a round of it | The game's own tagline |
| `today` | It has one run a day for the whole campus and they have not played today's | "You haven't caught today's bus." |
| `buy` | They have the coins for an upgrade | "You have the coins for Bag." |
| `save` | They do not, and there is a nearest one | "40 coins to Bag." |
| `cook` | It has a ladder | "Night Shift is next." with today's special |
| `night` | It is different each night, and tonight's is not beaten | "Tonight: the tabs won't sit still." |
| `twist` | It has a rule of the day | "Today: Chonk day. Wild chonks all match." |
| `camp` | It is their turn in Common Ground | "Your partner took their turn." only when another player has |
| `rest` | They are between two camps | "12 days and still standing." |
| `plain` | Nothing new to say, and it is open | The tagline |

- **The card shows the game's cover held by its top**, where its name is: a short screen cuts the foot of the drawing and never the name. The look check's walk of these cards measures it at 375 by 667, and the app's own check does for the iPhone.
- **The card is whole without its drawing.** A screen reader is not told of the cover, so a key that does not name the game ("Take yours") is read with the name after it (`turns.keySaid`), on the site and in the app. A board card opens the board it is about, on its week (`feed.boardHref`).
- **The line under a result is one player's.** When the account changes while it is on screen it starts over.
- **Words come from the stored number or are not said.** They are written once, in `packages/core/src/turns`, and the site and the iPhone app show the same ones. An upgrade nobody can afford is not called theirs, a computer is never called a partner who waits, and a day that is over has no line.
- **Nothing left, no card.** Tonight's trouble beaten, or a turn already taken in a camp: that game is off the list until there is something to do.
- **Order.** Somebody waiting first, then what can be done now, then the rest. Equal turns are mixed by the player and the day, so no game stands first for everybody.
- **Passed over, it rests.** A game whose card was on screen on three days of the last seven (`REST_AFTER`, `REST_DAYS`) and never opened from it has no card until those days are behind it. A player who is waited for in a camp is told all the same.
- **Under a finished round** (`GET /api/v1/next/game?after=<game>`): one quiet line, below the round's own keys, with the next game's name, its line and "Play". First somebody waiting, then a game not played today. It never opens by itself and stands in front of nothing. A visitor's rounds are kept nowhere, so a visitor is offered nothing. Nothing on it is for sale.
- **A game for adults** is on the list only for a player who counts as 18 or over (ADR-0059), and in the iPhone app only when its own switch says so (ADR-0062).
- **No game is forgotten.** `turns.test.ts` goes through the registry and fails for a game that is not offered by the mix, by a moment and by "what next", unless `ELSEWHERE` says in words why not. `platform-turns.integration.test.ts` plays each game to a scored result and finds its card in a feed.

### 7.16 A board for every game

A `board` card reads the week's board of each game that has one (`weekBoards` in `scores.ts`), where it read only Quad's. The closest race comes first: the gap measured against the score it is a gap in, since a point in one game is not a point in another. A board of a game the reader may not be told about is never read for them.

## 8. What it stores

| Table | Holds | Kept |
|---|---|---|
| `feed_events` | Campus, kind, the player, the player it was done to (knockouts), what it was about, the round, the time | Until either account is deleted |
| `feed_prefs` | Per player: when they last caught up, the hide-me switch and the tailor switch | Until the account is deleted |
| `feed_shows` | Per player: each card the mix sent (campus day, slot, kind, item, the game it was about, arm, situation), whether it was seen, done or turned down, and the time on screen | 90 days, or until the account is deleted |
| `feed_mutes` | Per player: a kind, or one game (`game:<id>`), under "show less", and until when | Until it lapses, is reset, or the account is deleted |
| `feed_counts` | Per campus, kind and situation: shown and done. No account on it. Load-test accounts add nothing | Kept |
| `feed_game_counts` | Per campus, kind and game: shown and done, which is what each game's rate is learned from (§7.3). No account on it. Load-test accounts add nothing | Kept |
| `daily_votes` | Per player and settled campus day: the answer they upvoted | Until the account, the campus or the answer is deleted |
| `feed_notes` | Per campus: a staff note's line, link, window, when it was taken down, and the id of the admin who wrote it. No player on it | Kept |
| `quick_plays` | Per player: each hand locked (campus day, three throws, time) | 90 days, or until the account is deleted |
| `sponsor_shows` | Per player: each sponsored card served (campus day, slot, placement) and whether it was seen (§11) | 7 days, or until the account is deleted |
| `quick_matches` | Each match: the two players, the two hands, how it went, the time | 90 days, or until either account is deleted |
| `moments`, `moment_tries` | What finished games left to be played, and each player's one try at each (`MOMENTS.md` §2) | 90 days after the moment ends, or until the account is deleted |

Counters per campus day, with no account on them (`ANALYTICS.md` §13.1): `feed/opened`, `feed/caught_up`, `feed_mix/shown` and `feed_mix/done`.

## 9. API

| Route | Who | Does |
|---|---|---|
| `GET /api/v1/feed` | Anyone at a campus | The cards (`feed.FeedResponse`): `today`, then the stored cards (§3a), then the news. `?campus=<slug>` for a visitor |
| `GET /api/v1/feed/timelapse/:term` | Anyone at a campus | A finished week of Quad as frames (§3a). 404 for a week that is not archived or has no placements |
| `GET /api/v1/staff/feed/notes` | Staff | The campus's last 50 notes (`feed.NoteRow`) |
| `POST /api/v1/staff/feed/notes` | Admin | `{ "line", "href"?, "startsAt"?, "endsAt" }`. 201 with the note; 422 for a line over 80 characters, a link that is not a page of this site, or a window that is over, backwards or longer than 14 days |
| `POST /api/v1/staff/feed/notes/:id/end` | Admin | Takes a note down. 204; 404 for another campus's note or one already down |
| `POST /api/v1/feed/seen` | Account | `{ "until" }`: marks the catch-up read up to the time the feed gave. 204 |
| `GET /api/v1/feed/me` | Account | Both switches as they stand (`feed.FeedPrefs`), for Settings |
| `POST /api/v1/feed/said` | Account | `{ "day", "answer" }`: upvotes one answer of a settled split (§7.9). Answers the upvote that stands and the split with its upvotes (`feed.SaidVote`). 404 for a day that is not settled or an answer the card does not show, 422 for anything else |
| `PUT /api/v1/feed/me` | Account | `{ "hidden"?: boolean, "tailor"?: boolean }`. Answers both as they stand |
| `GET /api/v1/feed/mix` | Account | The next cards (`feed.MixResponse`). `?from=<slot>` carries on; without it, from the first card of today not yet seen. `next: null` with `opensAt` when nothing is left |
| `POST /api/v1/feed/mix/:id` | Account, own card | `{ "ms"?, "done"?, "less"? }` (`feed.MixMark`). 204 |
| `GET /api/v1/next/game` | Account | What to play after a round (§7.15): `?after=<game>`. `{ next }` (`turns.NextGameResponse`), null when nothing else is open. Not stored |
| `POST /api/v1/feed/reset` | Account | Lifts every "show less". 204 |
| `POST /api/v1/feed/sponsor/:id/seen` | Account, own card | A sponsored card was half on screen for a second (§11). Counts one view, once. 204 |
| `GET /api/v1/quick` | Account | Whether the quick match is on and the hands left today (`quick.QuickHome`), for the RPS room |
| `POST /api/v1/quick` | Account | `{ "moves": [three throws] }`. Locks a hand and answers how it went (`quick.QuickResponse`): `played` with both hands, the other player and the score, or `waiting`. 404 when off, 409 when today's hands are used, 422 for anything that is not three throws |
| `POST /api/v1/moments/:id/try` | Account | One try at a moment (`MOMENTS.md`). The body is the game's own: `{ "moves": [...] }` for a hand or a match, `{}` for one played in its game. Answers `moments.TryResponse`. 404 for a moment this player may not be shown or has tried, 409 when it cannot be played now, 422 for anything that is not a try at it |

## 10. Tests

`apps/api/src/platform/turns.test.ts` (every game in the registry is offered all three ways or says why not, the words of each turn, the order, the rest), `apps/api/src/platform/arms.test.ts` (each experiment splits players in half, and no two split them the same way), `apps/api/src/__tests__/platform-turns.integration.test.ts` (each game played to a result and found in a feed, the floor, the cap, "show less" of one game, 18 and over), `scripts/look/next-game.mjs` (the cards, the band and the line under a round, on a phone and a desktop). `apps/api/src/platform/feed-rules.test.ts` (closeness, score, window, folding, cap, stable order), `apps/api/src/platform/feed-mix-rules.test.ts` (variety, rates, the draw, who learns, the starter run, how evenly a campus split, and Call it: which pairs a prompt gives, never a level one, the order, the fillers), `apps/api/src/platform/quick-rules.test.ts` (judging, the stored form, the day's fold, the filler), `apps/api/src/__tests__/platform-feed.integration.test.ts`, `platform-feed-mix.integration.test.ts` and `platform-quick.integration.test.ts` (the real app and database), `platform-room.integration.test.ts` ("a friend's room in the feed": a friend with an open door, by handle only, never one who is hidden or under 18), `platform-drops-tags.integration.test.ts` ("a hint in the feed": only a drop out now and not claimed, never its place or code, once a day), `platform-daily.integration.test.ts` ("the day on the feed": today's result, the settled day and the campus split against the stored result; "upvoting what the campus said": one upvote each, only what the card shows, real counts, the split in the mix and the starter run, and a call's two counts against the stored plays, each pair once, none before the settle), `apps/web/src/platform/feed.test.ts` (the words on a card, and one open match at a time), `apps/web/src/platform/feed-play.test.ts` (how a call is judged and worded, a run's marks, the switches and their calm defaults), and for the stored cards `apps/api/src/platform/feed-stored.test.ts` and `feed-stored-rules.test.ts` (which answer is "you were right", a crew's place, what a note may be, how many fit, the part of a canvas, a film's moments and frames), `apps/api/src/__tests__/platform-feed-stored.integration.test.ts` (notes, events, crews, a finished week and its film, pixels painted over, through the real app and database), `platform-daily.integration.test.ts` ("what a settled day tells the reader in the feed") and `apps/web/src/platform/feed-stored.test.ts` (their words).

## 11. Sponsored cards

A sponsored card is a shop's card, paid for or given, in a slot that is fixed in advance. The rules, the pipeline and the counts are `SPONSORS.md` §11; this is how it sits in the feed.

- **It is never ranked.** Not above the line: it is not one of the catch-up's cards, is outside their cap of 12, and has no score. Not below it: it is not a kind of the mix, `pickSlot` never sees it, and it writes nothing to `feed_shows` or `feed_counts`, so it cannot teach the ranking anything.
- **Where.** `GET /api/v1/feed` carries it as `sponsored`, apart from `cards`; the page draws it as the fourth card when three come before it. `GET /api/v1/feed/mix` puts one after every seventh slot of the mix (`spotAfter`), as a card of kind `sponsor`: at most one in eight slots, never two together, never first after the line or first in a response. The gap is counted in slots, which are fixed per player and day, so a reload carries on the same sequence. A slot whose card can no longer be built is left out, so a reader may meet fewer than seven cards between two sponsored ones; a sponsored card is sent only when the card of its own slot was.
- **Who.** A signed-in reader who is not an Afterclass+ member, while the `sponsors` money gate is open. At most two cards from one sponsor in a campus day. With nothing to show, the slot is simply not there.
- **Which shop.** A draw weighted by the shares each shop bought, fixed by the reader, the day and the slot (`pickSponsor`). Nothing the reader did moves it.
- **How it looks.** One full screen like every card, in the feed's own room colour with a dashed frame: a drawn shopfront, a "Sponsored" sticker, "Sponsored · Presented by &lt;shop&gt;", the shop's line, and one key (Get this deal, or Visit). It has no "show less" and is not reported like a player's card.

## 12. The feed as the iPhone app is sent it

The app draws the reel in Swift ([IOS.md](IOS.md) §1k) and asks the same routes with `?as=reel`. The cards, their order, the limits and what is counted are the same; only the form differs. Each card comes finished (`feed.ReelCard` in `packages/core/src/feed/reel.ts`): its line, its small line, its key and where it leads, its tag, the players it names, and its scene as the name of one of the site's drawings with what is filled into it. The site and the server take their words from one file (`words.ts`), so the two apps say the same.

| Route | With `?as=reel` |
|---|---|
| `GET /api/v1/feed` | `feed.ReelResponse`: the catch-up in reading order, with this week's game and the sponsored card in their places, and the sticker for the first card after it |
| `GET /api/v1/feed/mix` | `feed.ReelMixResponse`: the cards, `next`, and the last card of the day once nothing is left. A card about a game that is not open is left out |
| `POST /api/v1/quick`, `/moments/:id/try`, `/feed/said` | The usual answer and `told`: what the played card says now |

A new kind of card is a case in `reel.ts` and a card in `native-reel.test.tsx`, which fails while the app would say anything the site does not.
