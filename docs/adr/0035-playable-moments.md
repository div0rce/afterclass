# ADR-0035: Playable Moments: What a Finished Game Leaves for the Next Player

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (every finished game becomes something another player can play, 2026-12-25) · **Linked docs:** ADR-0015, ADR-0030, `docs/MOMENTS.md`, `docs/FEED.md` §7.14, `docs/API.md`, `docs/DATABASE.md`, `docs/PRIVACY.md`

## 1. Context

The feed shows what happened and offers things to play, but the two are apart: a card about another player's game is news to read. The product owner asked for the opposite of an upload button: finishing a game should itself make something the next player can play, with a line that comes from what really happened.

The games do not share a way to say what happened. Quad writes an event for every placement. The daily game, quick matches and brackets store rows, each in its own shape. No service watches plays as they happen; the detector in `scripts/first` reads exports offline and has no path into the product.

## 2. Decision

1. **One contract, `@quad/core` `moments`.** A moment is a game, a type (`beat`, `ghost`, `replay`, `turf`), an owner, a subject, measured facts, and an end.
2. **A game offers a moment after it commits.** Best-effort and safe to repeat. Not read from an event stream: only one game has one.
3. **A game sends numbers and never words.** The line is worked out by one pure function from the facts and the stored tries, so a card cannot claim what was not counted. A claim about who beat a moment is only about players who tried it.
4. **Who is shown what is decided in one read** for every game: hide-me, blocks, under 18, inactive and load-test accounts. A try sent by id passes the same read.
5. **One try per player per moment**, judged on the server from the game's own rows. What the reader has to find out is never sent with the card.
6. **No publish step and no second privacy switch.** "Hide me from the feed" covers moments.
7. **A new kind of card in the mix**, picked and learned from like the others.

## 3. Consequences

+ A new game joins the feed with one entry of words, one judge and one call after its commit.
+ Every number on a card can be traced to a row.
− Two tables and one more read when a mix is dealt. The read is bounded (60 moments) and indexed.
− Quad's ground is read from the canvas, at most every five minutes for a campus, so a card can be a few minutes behind.
− A daily try is decided on the provisional score, which settling can move a little.

## 4. Alternatives Considered

- **Players publish their own clips or challenges:** rejected; it asks for work, brings text and pictures to moderate, and most players never would.
- **Detect moments from one event log for all games:** rejected for now; it means rewriting three games' storage to say what each already knows when it commits.
- **Write the line with a language model:** rejected; it can say something that did not happen.
- **Store the finished line with the moment:** rejected; the strongest line depends on the reader and on tries that come later.

## 5. Affected Docs / Contracts

New `@quad/core` module `moments`; mix kind `moment`; catch-up cards `held` and `tried`. New tables `moments`, `moment_tries` (migration `20270210090000_moments`, additive). New route `POST /api/v1/moments/:id/try`. `quick` accepts a named hand to meet. `MOMENTS.md`, `FEED.md`, `API.md`, `DATABASE.md`, `PRIVACY.md` and `/privacy`, `ANALYTICS.md`.
