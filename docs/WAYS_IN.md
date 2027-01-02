# Ways in

How a player gets to every page without typing its address: what is pressed from where Afterclass opens, how many presses that is, and where the back key leads. Written from `scripts/ways-in.mjs` by `apps/web/src/platform/ways-in.test.ts`. Do not edit: change the list there, then run that test with `-u`. The rule, and what holds it, is in [FRONTEND.md](FRONTEND.md) §9c.

A press on a tab or on a key of the bar counts as one; a page where Afterclass opens counts as none. "The same" in the app column means the iPhone app takes the same way.

| Page | The way in | Presses | In the iPhone app | Presses | Back |
| --- | --- | --- | --- | --- | --- |
| `/feed` | Where Afterclass opens for a player, and the first tab. | 0 | The same |  | No key: a tab, or a screen with its own way on |
| `/` | Where a visitor lands, and the mark in the bar. | 0 | Not shown. The app opens on the feed, or on first run; its Arcade tab is this page. |  | No key: a tab, or a screen with its own way on |
| `/start` | Where an account that has not finished first run is sent. | 0 | The same |  | No key: a tab, or a screen with its own way on |
| `/arcade` | the Arcade tab | 1 | The same |  | No key: a tab, or a screen with its own way on |
| `/room` | the Room tab | 1 | The same |  | No key: a tab, or a screen with its own way on |
| `/you` | your face, in the bar | 1 | The same |  | No key: a tab, or a screen with its own way on |
| `/shop` | your tickets, in the bar | 1 | The same |  | `/room` |
| `/notifications` | the bell, in the bar | 1 | The same |  | `/room` |
| `/signin` | Sign in, in the bar | 1 | The same |  | No key: a tab, or a screen with its own way on |
| `/canvas` | the Arcade tab › Quad's cover. Only while Quad is on for the campus | 2 | The same |  | the arcade, by Quad's own key |
| `/bracket` | the Arcade tab › The Bracket's cover. Only while The Bracket is on for the campus | 2 | The same |  | `/arcade` |
| `/valentine` | the Arcade tab › Valentine's cover. Only while Valentine is on for the campus | 2 | The same |  | `/arcade` |
| `/squirrels` | the Arcade tab › Squirrels's cover. Only while Squirrels is on for the campus | 2 | The same |  | `/arcade` |
| `/list` | the Arcade tab › Not on the List's cover. Only while Not on the List is on for the campus | 2 | The same |  | `/arcade` |
| `/bus` | the Arcade tab › Last Bus's cover. Only while Last Bus is on for the campus | 2 | The same |  | `/arcade` |
| `/exam` | the Arcade tab › Eyes Down's cover. Only while Eyes Down is on for the campus | 2 | The same |  | `/arcade` |
| `/sandwich` | the Arcade tab › Fat Sandwich's cover. Only while Fat Sandwich is on for the campus | 2 | The same |  | `/arcade` |
| `/party` | the Arcade tab › Pregame's cover. Only while Pregame is on for the campus | 2 | The same |  | `/arcade` |
| `/ground` | the Arcade tab › Common Ground's cover. Only while Common Ground is on for the campus | 2 | The same |  | `/arcade` |
| `/deadline` | the Arcade tab › Drunk Deadline's cover. Only while Drunk Deadline is on and the player counts as 18 or over | 2 | The same |  | `/arcade` |
| `/blackout` | `/feed` › the event's card. Only while it is a night of the event | 1 | The same |  | `/arcade` |
| `/daily` | the Room tab › the laptop, then Daily | 3 | The same |  | `/arcade` |
| `/rps` | the Room tab › the laptop, then RPS | 3 | The same |  | `/arcade` |
| `/guilds` | the Room tab › the corkboard, then Crews | 3 | The same |  | `/room` |
| `/events` | the Room tab › the corkboard, then Events | 3 | The same |  | `/room` |
| `/hunt` | the Room tab › the corkboard, then The Hunt | 3 | The same |  | `/arcade` |
| `/whats-on` | the Room tab › the corkboard, then What's on. Only while the campus has its clubs or halls on | 3 | The same |  | `/arcade` |
| `/drops` | the Room tab › the corkboard, then Drops | 3 | The same |  | `/room` |
| `/friends` | the Room tab › the window, then Friends | 3 | The same |  | `/room` |
| `/passing` | the Room tab › the window, then Passing | 3 | The same |  | `/room` |
| `/invite` | the Room tab › the window, then Invite | 3 | The same |  | `/room` |
| `/home` | the Room tab › the window, then Shared room. Only while shared rooms are on | 3 | The same |  | `/room` |
| `/locker` | the Room tab › yourself, then Locker | 3 | The same |  | `/room` |
| `/character` | the Room tab › yourself, then Character | 3 | The same |  | `/room` |
| `/achievements` | the Room tab › yourself, then Badges | 3 | The same |  | `/room` |
| `/scores` | the Room tab › yourself, then Scores | 3 | The same |  | `/room` |
| `/wrapped` | the Room tab › yourself, then Wrapped | 3 | The same |  | `/room` |
| `/home/room` | the Room tab › the window, then Shared room › the room itself. Only while shared rooms are on, and the player is in a shared room | 4 | The same |  | No key: a tab, or a screen with its own way on |
| `/store` | your tickets, in the bar › Season, in the row of counters | 2 | The same |  | `/shop` |
| `/market` | your tickets, in the bar › Resale, in the row of counters. Only while the resale market is open | 2 | The same |  | `/shop` |
| `/workshop` | your tickets, in the bar › Workshop, in the row of counters | 2 | The same |  | `/shop` |
| `/plus` | your tickets, in the bar › Plus, in the row of counters | 2 | The same |  | `/shop` |
| `/settings` | your face, in the bar › the gear, then Settings | 3 | The same |  | `/you` |
| `/admin` | your face, in the bar › the gear, then Staff desk | 3 | The same |  | `/you` |
| `/ambassadors` | your face, in the bar › Ambassadors, at the foot | 2 | The same |  | `/you` |
| `/schools` | your face, in the bar › Add your campus, at the foot | 2 | The same |  | `/you` |
| `/terms` | your face, in the bar › Terms, in the footer | 2 | your face, in the bar › the gear, then Settings › Terms, under About | 4 | `/you` |
| `/privacy` | your face, in the bar › Privacy, in the footer | 2 | your face, in the bar › the gear, then Settings › Privacy policy, under About | 4 | `/you` |
| `/partners` | your face, in the bar › Sponsor us, in the footer | 2 | your face, in the bar › the gear, then Settings › Sponsor us, under About | 4 | `/arcade` |
| `/policy` | your face, in the bar › Terms, in the footer › content policy, in the Terms | 3 | your face, in the bar › the gear, then Settings › Content policy, under About | 4 | `/terms` |
| `/partners/deal` | your face, in the bar › Sponsor us, in the footer › Find your deal | 3 | your face, in the bar › the gear, then Settings › Sponsor us, under About › Find your deal | 5 | `/partners` |
| `/partners/media-kit` | your face, in the bar › Sponsor us, in the footer › Our numbers. Only while the campus has enough players to show a count | 3 | your face, in the bar › the gear, then Settings › Sponsor us, under About › Our numbers. Only while the campus has enough players to show a count | 5 | `/partners` |
| `/u/[handle]` | `/feed` › a player's face on a card. Only while a card has a player on it | 1 | The same |  | `/you` |
| `/room/[handle]` | the Room tab › the window, then Friends › a friend's room. Only while the player has a friend | 4 | The same |  | No key: a tab, or a screen with its own way on |
| `/guilds/[slug]` | the Room tab › the corkboard, then Crews › a crew. Only while the campus has a crew | 4 | The same |  | `/guilds` |
| `/events/[slug]` | the Room tab › the corkboard, then Events › an event. Only while the campus has an event | 4 | The same |  | `/events` |
| `/schools/[slug]` | your face, in the bar › Add your campus, at the foot › a school. Only while a school has been asked for | 3 | The same |  | `/schools` |
| `/rps/[id]` | the Room tab › the laptop, then RPS › a tournament. Only while a tournament is listed | 4 | The same |  | `/rps` |
| `/party/[code]` | the Arcade tab › Pregame's cover › Start a room, or a code typed in. Only while Pregame is on for the campus, and a room is started or joined | 3 | The same |  | `/party` |
| `/ambassadors/certificate/[term]` | your face, in the bar › Ambassadors, at the foot › a finished term. Only while the player has finished a term as an ambassador | 3 | The same |  | `/ambassadors` |
| `/archives` | the Arcade tab › Quad's cover › Archive, in Quad's bar. Only while Quad is on for the campus | 3 | The same |  | Quad's bar |
| `/archives/[term]` | the Arcade tab › Quad's cover › Archive, in Quad's bar › a season. Only while Quad is on for the campus, and a season has ended | 4 | The same |  | the archive, by the line over the board |
| `/archives/[term]/replay` | the Arcade tab › Quad's cover › Archive, in Quad's bar › a season › Replay. Only while Quad is on for the campus, and a season has ended, and a season has ended | 5 | The same |  | the season, by its own key |
| `/admin/[section]` | your face, in the bar › the gear, then Staff desk › a door of the desk | 4 | The same |  | `/admin` |
| `/admin/events` | your face, in the bar › the gear, then Staff desk › Events | 4 | The same |  | `/admin` |
| `/admin/money` | your face, in the bar › the gear, then Staff desk › Money gates | 4 | The same |  | `/admin` |
| `/admin/schools` | your face, in the bar › the gear, then Staff desk › Schools | 4 | The same |  | `/admin` |
| `/admin/sponsors` | your face, in the bar › the gear, then Staff desk › Sponsors | 4 | The same |  | `/admin` |
| `/admin/bracket` | your face, in the bar › the gear, then Staff desk › Bracket | 4 | The same |  | `/admin` |
| `/admin/valentine` | your face, in the bar › the gear, then Staff desk › Valentine | 4 | The same |  | `/admin` |
| `/admin/daily` | your face, in the bar › the gear, then Staff desk › Daily | 4 | The same |  | `/admin` |
| `/admin/drops` | your face, in the bar › the gear, then Staff desk › Drops | 4 | The same |  | `/admin` |
| `/admin/bar` | your face, in the bar › the gear, then Staff desk › Hit bar | 4 | The same |  | `/admin` |
| `/admin/events/[slug]` | your face, in the bar › the gear, then Staff desk › Events › an event. Only while an event has been set up | 5 | The same |  | `/admin/events` |
| `/moderation` | your face, in the bar › the gear, then Staff desk › Quad reports | 4 | The same |  | the staff desk, by its own key |
| `/moderation/quad` | your face, in the bar › the gear, then Staff desk › Quad rules | 4 | The same |  | the staff desk, by its own key |
| `/feed/round/[game]` | Only from a link. The picture in a card of the iPhone app's feed, which holds the page there. On the site a round is played in the feed itself. |  | The same |  | `/you` |
| `/signin/confirm` | Only from a link. The link in the sign-in email. |  | The same |  | No key: a tab, or a screen with its own way on |
| `/schools/confirm` | Only from a link. The link in the email that checks a request for a school. |  | The same |  | `/schools` |
| `/schools/unsubscribe` | Only from a link. The link that stops a school's launch notice, in that email. |  | The same |  | `/schools` |
| `/unsubscribe` | Only from a link. The unsubscribe link at the foot of our emails. |  | The same |  | `/arcade` |
| `/partners/plan/[token]` | Only from a link. A shop's own page for its plan: the address is the secret, sent to the shop alone. |  | The same |  | `/partners` |
| `/d/[code]` | Only from a link. A drop: its printed code or its tag is scanned at the place itself. |  | The same |  | `/drops` |
