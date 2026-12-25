# Blackout

The launch week's event. Every hall starts dark, and the people who show up light it. It runs four nights, Tuesday to Friday of the week classes start, beside Quad, which is that week's game.

Code: rules in `packages/core/src/blackout/`, the campus's halls and first day in `packages/config/src/tenants.ts` (`launch`), storage in `packages/db/src/platform/blackout.ts`, routes in `apps/api/src/platform/blackout.ts`, the page in `apps/web/src/platform/blackout.tsx`, one hall in `blackout-hall.tsx`, the pictures from `scripts/build-blackout-art.mjs`.

It is an event, not a game: it has no board, no score of a player's own, and it pays nothing. It is off until an operator turns it on (`{ "blackout": { "enabled": true } }` in `AFTERCLASS_GAMES_FILE`); until then, and at a campus with no halls configured, every route answers 404 and the feed says nothing about it. An operator may pin another first day to rehearse it (`"firstDay": "2027-01-12"`); unpinned, it is the campus's launch day.

## 1. What lights a window

1. **The first night, having an account is enough.** Every account made by the end of that campus day counts.
2. **Every other night, being active that day is.** Playing anything counts, in any game, once a player.
3. **Nobody owns a window.** Each night starts dark, and the windows go to whoever is there. A hall with 37 windows and 37 active players is full, whoever they are and whoever was there the night before.
4. A player past the last window still counts for their campus. The page says the house is full and points at no window.
5. Load-test accounts and closed accounts never count.
6. Every number is a real count, read when it is asked for (ADR-0015). Nothing is rounded up, seeded or held back.

## 2. The halls

1. One hall stands for each part of campus the launch chalks (`launch.chalk`). A campus may list more than one for a part: the next appears when the one before it is full. We start with one each, because the launch's goal is 150 players and spread over every hall on campus each would look empty.
2. Which windows light, and in what order, is the same for everyone on a night and different every night (`lightOrder`). More people coming only ever adds windows, so a lit one stays lit until midnight.
3. A signed-in player whose window is on is shown which one it is. Nobody else is told whose it is, and the API never names a player.

## 3. The side a player lights

1. A player picks a part of campus once for the week, before or during it. **A pick cannot be changed.**
2. Until they pick, they count for one given to them by their account's id, spread evenly.
3. **It is a campus they choose, never where they live.** The hall a player set for their room (ADR-0037) is private, is not read here, and must not be: a lit window would say where somebody sleeps.

## 4. Who wins

1. The brightest part of campus on the last night, by players, not by windows: the halls are different sizes. A tie is shared. A last night nobody came to is won by nobody.
2. The result is kept ten minutes after the last midnight, by the first read after it. The first one stored stands.

## 5. The pictures

`scripts/build-blackout-art.mjs` draws each hall with the same code that draws a player's own (`world/draw.ts`): once with every light off, and once as a sheet of its lit windows. It writes the PNGs to `apps/web/public/blackout/` and where each window goes to `blackout-halls.json`. Run it with `node --experimental-strip-types` (the drawing code is TypeScript, which Node before 22.18 only reads with that flag) after changing one of the halls or the drawing code. `apps/web/src/platform/blackout-art.test.ts` draws them again and fails when what is committed is not what the code draws, and when a campus's config names a hall that was not drawn, or gives it another number of windows.

## 6. What is stored, and deletion

A pick (`blackout_sides`: which part of campus, and when) and the final result (`blackout_results`: players a side, and the winners). The nights are counted from accounts and `active_days`, which exist for other reasons. A player's pick is deleted with their account; the result names nobody. Every row belongs to one campus.

## The page

`/blackout` (docs/DESIGN.md): the screen is one hall at night. Swipe, or press a campus on the counter, for the next. The counter under it holds the four campuses with tonight's players, one line and one key. Lit windows come on one by one when the page opens; with reduced motion they are simply on. An open page asks for the count again every minute, at midnight, and after the last night until the result is kept.

States: not on here, soon (signed in, picked, signed out), on (window lit, full house, not lit yet, side not picked, signed out), over (won, tied, nobody came), loading, error.

The feed carries one card a night, and one when it is won (`FEED.md` §3a).
