// Afterclass — how a player gets to every page without typing its address (docs/FRONTEND.md §9c, "The way
// in"; the list for reading is docs/WAYS_IN.md, written from here). One row a page.
//
//   site   the way in on the site: the page it stands on (`from`, or '*' for a key that is on every screen),
//          what is pressed there (`by`), how many presses that takes (`taps`, one unless said), and where the
//          code draws it (`at`: files, each with a piece of text it must hold).
//   app    the same in the iPhone app, when the page it stands on is drawn in Swift there. Left out, the app
//          shows the site's own page and its link. `never`: a page the app has no use for, and why.
//   when   the way in stands only then (a game that is on, a list with a row in it).
//   press  what a browser has to press on `from` before the link is on the page.
//   who    'visitor' or 'staff' when only they are shown it.
//
// A page with `start` is where somebody begins, with no press at all. A page with `link` opens only from a
// link: the reason, and the code that sends the link (`sent`).
//
// apps/web/src/platform/ways-in.test.ts holds every row to the code and fails for a page with no row.
// scripts/e2e-layout.mjs presses the site's ways in a browser.

const WEB = 'apps/web/src/';
const IOS = 'apps/ios/Afterclass/';
const SHELL = `${WEB}platform/shell.tsx`;
const BAR = `${IOS}Bar.swift`;
const ROOMS = `${WEB}platform/rooms.ts`;
const DOORS = `${WEB}platform/room-doors.ts`;
const DOORS_APP = `${IOS}Rules/Doors.swift`;
const COUNTERS = `${WEB}platform/shop-counters.ts`;
const COUNTERS_APP = `${IOS}Rules/Counters.swift`;
const GAMES = 'packages/config/src/platform.ts';
const LANDING = `${WEB}platform/landing.tsx`;
const ARCADE_APP = `${IOS}Arcade.swift`;
const DESK = `${WEB}platform/desk.tsx`;
const FOOT = `${WEB}platform/socials.tsx`;
const SETTINGS_APP = `${IOS}Settings.swift`;
/** The rows that close the app's Settings: its own screens have no footer. */
const LEGAL_APP = [SETTINGS_APP, 'ForEach(Legal.all) { page in row(page.name, icon: nil) { router.open(page.path) } }'];
const YOU = `${WEB}app/(platform)/you/page.tsx`;
const YOU_APP = `${IOS}You.swift`;
const PROFILE = `${WEB}platform/profile-page.tsx`;
const PROFILE_APP = `${IOS}Profile.swift`;

/** What the things in the dorm are called in a way in (room-doors.ts `PLACES`). */
const THINGS = { laptop: 'the laptop', board: 'the corkboard', window: 'the window', you: 'yourself' };

/** A door of the dorm (docs/ROOM.md §13): the thing is pressed, then the door. A key in the room lists them all. */
const door = (page, place, label, more = {}) => ({
  page,
  site: { from: '/room', by: `${THINGS[place]}, then ${label}`, taps: 2, press: 'button[aria-label="What\'s here"]', at: [[DOORS, `href: '${page}', label: ${label.includes("'") ? `"${label}"` : `'${label}'`}, place: '${place}'`], [`${WEB}platform/room-places.tsx`, '<Link className="rp-key" href={door.href}']], ...more },
  app: { at: [[DOORS_APP, `place: .${place}, `], [DOORS_APP, `path: "${page}"`], [`${IOS}RoomKeys.swift`, 'open(door.path)']] },
});

/** A game on the arcade's shelf: its cover, while the game is on for the campus. */
const game = (page, name, when = `${name} is on for the campus`) => ({
  page,
  site: { from: '/arcade', by: `${name}'s cover`, when, at: [[GAMES, `path: '${page}'`], [LANDING, '<a href={url} className="ac-cover"']] },
  app: { at: [[ARCADE_APP, 'router.open(address)']] },
});

/** A counter of the shop (docs/FRONTEND.md §9d-3): one row at the top of it. */
const counter = (page, room, label, more = {}) => ({
  page,
  site: { from: '/shop', by: `${label}, in the row of counters`, at: [[COUNTERS, `room: '${room}', label: '${label}'`], [`${WEB}platform/shop-row.tsx`, 'href={ROOMS[c.room].href}']], ...more },
  app: { at: [[COUNTERS_APP, `path: "${page}"`], [`${IOS}ShopRow.swift`, 'router.along(to: counter.path)']] },
});

/** A door of the staff desk. */
const desk = (page, label, more = {}) => ({
  page,
  site: { from: '/admin', by: label, who: 'staff', at: [[DESK, `href: '${page}', label: '${label}'`], [DESK, 'className="ad-door" href={door.href}']], ...more },
});

/** One row of a list: there once the list has a row. */
const row = (page, from, by, when, at, more = {}) => ({ page, site: { from, by, when, at, ...more } });

export const WAYS_IN = [
  // ---- Where somebody begins ------------------------------------------------------------------------------
  { page: '/feed', site: { start: 'Where Afterclass opens for a player, and the first tab.', at: [[`${WEB}app/(platform)/page.tsx`, "redirect(tagged('/feed', params))"], [ROOMS, "export const TABS: readonly RoomKey[] = ['feed', 'games', 'room'];"]] }, app: { at: [[`${IOS}Rules/MainTab.swift`, 'case feed, arcade, room']] } },
  { page: '/', site: { start: 'Where a visitor lands, and the mark in the bar.', at: [[SHELL, 'className="ac-bar-mark" href="/"']] }, app: { never: 'The app opens on the feed, or on first run; its Arcade tab is this page.' } },
  { page: '/start', site: { start: 'Where an account that has not finished first run is sent.', at: [[`${WEB}auth/auth-client.ts`, '`/start?next=${encodeURIComponent(next)}`']] }, app: { at: [[`${IOS}Rules/Setup.swift`, 'static func leads(to path: String) -> Bool { path == Self.path || path == "/signin" }']] } },

  // ---- On every screen: the tabs and the bar ---------------------------------------------------------------
  { page: '/arcade', site: { from: '*', by: 'the Arcade tab', at: [[ROOMS, "games: { href: '/arcade'"], [SHELL, 'href={ROOMS[key].href}']] }, app: { at: [[`${IOS}Rules/MainTab.swift`, 'case feed, arcade, room']] } },
  { page: '/room', site: { from: '*', by: 'the Room tab', at: [[ROOMS, "room: { href: '/room'"], [SHELL, 'href={ROOMS[key].href}']] }, app: { at: [[`${IOS}Rules/MainTab.swift`, 'case feed, arcade, room']] } },
  { page: '/you', site: { from: '*', by: 'your face, in the bar', at: [[SHELL, 'className="ac-me" href="/you"']] }, app: { at: [[BAR, 'router.open("/you")']] } },
  { page: '/shop', site: { from: '*', by: 'your tickets, in the bar', at: [[SHELL, 'className="ac-bar-tix" href="/shop"']] }, app: { at: [[BAR, 'router.open("/shop")']] } },
  { page: '/notifications', site: { from: '*', by: 'the bell, in the bar', at: [[SHELL, 'href="/notifications"']] }, app: { at: [[BAR, 'router.open("/notifications")']] } },
  { page: '/signin', site: { from: '*', by: 'Sign in, in the bar', who: 'visitor', at: [[SHELL, '<SignInLink className="ac-btn ac-btn--small ac-btn--paper" />'], [`${WEB}platform/ui.tsx`, 'href="/signin"']] }, app: { at: [[BAR, 'router.open("/signin")']] } },

  // ---- The arcade's games --------------------------------------------------------------------------------
  { page: '/canvas', site: { from: '/arcade', by: "Quad's cover", when: 'Quad is on for the campus', at: [[GAMES, "id: 'quad', slug: 'quad'"], [LANDING, '<a href={url} className="ac-play">']] }, app: { at: [[`${IOS}Rules/Lineup.swift`, 'parts.path = "/canvas"'], [ARCADE_APP, 'router.open(address)']] }, back: "the arcade, by Quad's own key" },
  game('/bracket', 'The Bracket'),
  game('/valentine', 'Valentine'),
  game('/squirrels', 'Squirrels'),
  game('/list', 'Not on the List'),
  game('/bus', 'Last Bus'),
  game('/exam', 'Eyes Down'),
  game('/sandwich', 'Fat Sandwich'),
  game('/party', 'Pregame'),
  game('/ground', 'Common Ground'),
  game('/deadline', 'Drunk Deadline', 'Drunk Deadline is on and the player counts as 18 or over'),
  { page: '/blackout', site: { from: '/feed', by: "the event's card", when: 'it is a night of the event', at: [[`${WEB}platform/feed-stored.tsx`, "'/blackout'}>"]] }, app: { at: [[`${IOS}FeedCards.swift`, 'router.open(href)']] } },

  // ---- What the dorm opens --------------------------------------------------------------------------------
  door('/daily', 'laptop', 'Daily'),
  door('/rps', 'laptop', 'RPS'),
  door('/guilds', 'board', 'Crews'),
  door('/events', 'board', 'Events'),
  door('/hunt', 'board', 'The Hunt'),
  door('/whats-on', 'board', "What's on", { when: 'the campus has its clubs or halls on' }),
  door('/drops', 'board', 'Drops'),
  door('/friends', 'window', 'Friends'),
  door('/passing', 'window', 'Passing'),
  door('/invite', 'window', 'Invite'),
  door('/home', 'window', 'Shared room', { when: 'shared rooms are on' }),
  door('/locker', 'you', 'Locker'),
  door('/character', 'you', 'Character'),
  door('/achievements', 'you', 'Badges'),
  door('/scores', 'you', 'Scores'),
  door('/wrapped', 'you', 'Wrapped'),
  { page: '/home/room', site: { from: '/home', by: 'the room itself', when: 'the player is in a shared room', at: [[`${WEB}platform/household.tsx`, 'href="/home/room"']] } },

  // ---- The shop's counters --------------------------------------------------------------------------------
  counter('/store', 'store', 'Season'),
  counter('/market', 'market', 'Resale', { when: 'the resale market is open' }),
  counter('/workshop', 'workshop', 'Workshop'),
  counter('/plus', 'plus', 'Plus'),

  // ---- From You -------------------------------------------------------------------------------------------
  { page: '/settings', site: { from: '/you', by: 'the gear, then Settings', taps: 2, at: [[PROFILE, 'className="ac-menu-out ac-menu-item" href="/settings"']] }, app: { at: [[PROFILE_APP, 'Button("Settings") { router.open("/settings") }']] } },
  { page: '/admin', site: { from: '/you', by: 'the gear, then Staff desk', taps: 2, who: 'staff', at: [[PROFILE, 'className="ac-menu-out ac-menu-item" href="/admin"']] }, app: { at: [[PROFILE_APP, 'router.open("/admin")']] } },
  { page: '/ambassadors', site: { from: '/you', by: 'Ambassadors, at the foot', at: [[YOU, '<Link href={ROOMS.ambassadors.href}>Ambassadors</Link>']] }, app: { at: [[YOU_APP, 'Button("Ambassadors") { router.open("/ambassadors") }']] } },
  { page: '/schools', site: { from: '/you', by: 'Add your campus, at the foot', at: [[YOU, '<Link href={ROOMS.schools.href}>Add your campus</Link>']] }, app: { at: [[YOU_APP, 'Button("Add your campus") { router.open("/schools") }']] } },
  // The site's footer is on every page but the feed and the shop. The app's own screens have none, so its Settings hold the same pages under About.
  { page: '/terms', site: { from: '/you', by: 'Terms, in the footer', at: [[FOOT, '<Link href="/terms">Terms</Link>']] }, app: { from: '/settings', by: 'Terms, under About', at: [[SETTINGS_APP, 'Legal(name: "Terms", path: "/terms")'], LEGAL_APP] } },
  { page: '/privacy', site: { from: '/you', by: 'Privacy, in the footer', at: [[FOOT, '<Link href="/privacy">Privacy</Link>']] }, app: { from: '/settings', by: 'Privacy policy, under About', at: [[SETTINGS_APP, 'Legal(name: "Privacy policy", path: "/privacy")'], LEGAL_APP] } },
  { page: '/partners', site: { from: '/you', by: 'Sponsor us, in the footer', at: [[FOOT, '<Link href="/partners">Sponsor us</Link>']] }, app: { from: '/settings', by: 'Sponsor us, under About', at: [[SETTINGS_APP, 'Legal(name: "Sponsor us", path: "/partners")'], LEGAL_APP] } },
  { page: '/policy', site: { from: '/terms', by: 'content policy, in the Terms', at: [[`${WEB}app/(platform)/terms/page.tsx`, '<a href="/policy">content policy</a>']] }, app: { from: '/settings', by: 'Content policy, under About', at: [[SETTINGS_APP, 'Legal(name: "Content policy", path: "/policy")'], LEGAL_APP] } },
  { page: '/partners/deal', site: { from: '/partners', by: 'Find your deal', at: [[`${WEB}platform/partners.tsx`, '<Link className="pt-kitlink" href="/partners/deal">']] } },
  // The kit is linked once its numbers are real ones: a campus under the floor shows no count, and no link.
  { page: '/partners/media-kit', site: { from: '/partners', by: 'Our numbers', when: 'the campus has enough players to show a count', at: [[`${WEB}platform/partners.tsx`, '<Link className="pt-kitlink" href="/partners/media-kit">'], [`${WEB}platform/partners.tsx`, "if (!kit || !('exact' in kit.players)) return null;"]] } },

  // ---- One row of a list ----------------------------------------------------------------------------------
  { page: '/u/[handle]', site: { from: '/feed', by: "a player's face on a card", when: 'a card has a player on it', at: [[`${WEB}platform/feed-card.tsx`, 'className="fd-who" href={`/u/${encodeURIComponent(p.handle)}`}']] }, app: { at: [[`${IOS}FeedCards.swift`, 'router.open("/u/\\($0.handle.escaped)")']] } },
  { page: '/room/[handle]', site: { from: '/friends', by: "a friend's room", when: 'the player has a friend', at: [[`${WEB}app/(platform)/friends/page.tsx`, 'href={`/room/${seg(f.card.handle)}`}']] }, app: { at: [[`${IOS}Friends.swift`, 'Button("Visit room") { router.open("/room/\\(handle.escaped)") }']] } },
  { page: '/guilds/[slug]', site: { from: '/guilds', by: 'a crew', when: 'the campus has a crew', at: [[`${WEB}platform/guild-ui.tsx`, 'className="ac-row ac-guild-row" href={`/guilds/${seg(guild.slug)}`}']] }, app: { at: [[`${IOS}Crews.swift`, 'router.open(crew.path)']] } },
  row('/events/[slug]', '/events', 'an event', 'the campus has an event', [[`${WEB}platform/events.tsx`, '<EventCard event={event} now={now} href={`/events/${seg(event.slug)}`} />']]),
  row('/schools/[slug]', '/schools', 'a school', 'a school has been asked for', [[`${WEB}platform/schools.tsx`, 'className="ac-row ac-school" href={`/schools/${s.slug}`}']]),
  row('/rps/[id]', '/rps', 'a tournament', 'a tournament is listed', [[`${WEB}platform/rps.tsx`, '<Link href={`/rps/${t.id}`} className="rps-card-link">']]),
  row('/party/[code]', '/party', 'Start a room, or a code typed in', 'a room is started or joined', [[`${WEB}platform/party.tsx`, 'router.push(`/party/${res.data.code}`)']]),
  row('/ambassadors/certificate/[term]', '/ambassadors', 'a finished term', 'the player has finished a term as an ambassador', [[`${WEB}platform/ambassadors.tsx`, 'href={`/ambassadors/certificate/${p.term}`}']]),

  // ---- Quad's own pages, on the game's address -------------------------------------------------------------
  { page: '/archives', site: { from: '/canvas', by: "Archive, in Quad's bar", at: [[`${WEB}components/main-nav.ts`, "{ label: 'Archive', href: '/archives'"]] }, app: { at: [[`${IOS}QuadScreen.swift`, 'Button("Archive") { router.open("https://\\(host)/archives") }']] }, back: "Quad's bar" },
  { ...row('/archives/[term]', '/archives', 'a season', 'a season has ended', [[`${WEB}app/archives/page.tsx`, 'href={`/archives/${encodeURIComponent(a.term)}`}']]), back: "the archive, by the line over the board" },
  { ...row('/archives/[term]/replay', '/archives/[term]', 'Replay', 'a season has ended', [[`${WEB}app/archives/[term]/page.tsx`, 'href={`/archives/${encodeURIComponent(term)}/replay`}']]), back: 'the season, by its own key' },

  // ---- The staff desk ------------------------------------------------------------------------------------
  { ...desk('/admin/[section]', 'Reports'), page: '/admin/[section]', site: { from: '/admin', by: 'a door of the desk', who: 'staff', at: [[DESK, "href: '/admin/reports', label: 'Reports'"], [DESK, 'className="ad-door" href={door.href}']] } },
  desk('/admin/events', 'Events'),
  desk('/admin/money', 'Money gates'),
  desk('/admin/schools', 'Schools'),
  desk('/admin/sponsors', 'Sponsors'),
  desk('/admin/bracket', 'Bracket'),
  desk('/admin/valentine', 'Valentine'),
  desk('/admin/daily', 'Daily'),
  desk('/admin/drops', 'Drops'),
  desk('/admin/bar', 'Hit bar'),
  { page: '/admin/events/[slug]', site: { from: '/admin/events', by: 'an event', who: 'staff', when: 'an event has been set up', at: [[`${WEB}platform/desk-events.tsx`, '<EventCard event={event} now={now} href={`/admin/events/${seg(event.slug)}`} />']] } },
  { ...desk('/moderation', 'Quad reports'), back: 'the staff desk, by its own key' },
  { ...desk('/moderation/quad', 'Quad rules'), back: 'the staff desk, by its own key' },

  // ---- Opened only from a link ----------------------------------------------------------------------------
  { page: '/feed/round/[game]', site: { link: "The picture in a card of the iPhone app's feed, which holds the page there. On the site a round is played in the feed itself.", sent: [['packages/core/src/feed/reel.ts', '/feed/round/${offer.game}']] }, app: { at: [[`${IOS}RoundHall.swift`, 'https://\\(site.root)\\(round.href)']] } },
  { page: '/signin/confirm', site: { link: 'The link in the sign-in email.', sent: [['apps/api/src/auth/mail.ts', "new URL('/signin/confirm', baseUrl)"]] } },
  { page: '/schools/confirm', site: { link: 'The link in the email that checks a request for a school.', sent: [['apps/api/src/platform/schools.ts', "link('/schools/confirm', token)"]] } },
  { page: '/schools/unsubscribe', site: { link: "The link that stops a school's launch notice, in that email.", sent: [['apps/api/src/platform/schools.ts', "link('/schools/unsubscribe'"]] } },
  { page: '/unsubscribe', site: { link: 'The unsubscribe link at the foot of our emails.', sent: [['apps/api/src/platform/rivals.ts', "new URL('/unsubscribe', platform.siteUrl)"]] } },
  { page: '/partners/plan/[token]', site: { link: "A shop's own page for its plan: the address is the secret, sent to the shop alone.", sent: [['apps/api/src/platform/sponsor-plans.ts', '/partners/plan/${token}`']] } },
  { page: '/d/[code]', site: { link: 'A drop: its printed code or its tag is scanned at the place itself.', sent: [['packages/core/src/drops/index.ts', '/d/${code}?r=${rotating}`']] } },
];

/** The row for a route, or nothing. */
export const wayTo = (route) => WAYS_IN.find((w) => w.page === route) ?? null;

/** Whether an address is one of a route's: `[part]` stands for any one part. */
export function isPage(route, pathname) {
  const want = route.split('/');
  const have = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).split('/');
  return want.length === have.length && want.every((part, i) => (/^\[.+\]$/.test(part) ? have[i] !== '' : part === have[i]));
}

/** The route an address belongs to: the one with the fewest `[part]`s wins, so /schools/confirm is never a school. */
export function routeOf(pathname, routes = WAYS_IN.map((w) => w.page)) {
  const stars = (route) => route.split('[').length - 1;
  return [...routes].sort((a, b) => stars(a) - stars(b)).find((route) => isPage(route, pathname)) ?? null;
}

/**
 * The way in on one side: the site's, or the app's where the app has its own. `null` for a page the app never
 * shows. The app's row may name only where its code is; the rest is the site's.
 */
export function wayOn(side, row) {
  if (side === 'site' || !row.app) return row.site;
  if (row.app.never) return null;
  return row.site.link || row.site.start ? { ...row.site, at: row.app.at ?? row.site.at } : { ...row.site, when: row.site.when, press: undefined, ...row.app };
}

/**
 * Every press from a cold start to a page, on one side: the ways passed through, first to last. Throws for a
 * page that cannot be walked to: no row, a row that leads to itself, or one that hangs from a page with no way in.
 */
export function walkTo(side, route, rows = WAYS_IN) {
  const steps = [];
  let here = route;
  for (;;) {
    const found = rows.find((w) => w.page === here);
    if (!found) throw new Error(`${here} has no row in scripts/ways-in.mjs (on the way to ${route})`);
    const way = wayOn(side, found);
    if (way === null) throw new Error(`${here} is never shown in the app (on the way to ${route})`);
    if (way.link) throw new Error(`${here} opens only from a link (on the way to ${route})`);
    steps.unshift({ page: here, ...way });
    if (way.start || way.from === '*') return steps;
    if (steps.some((s, i) => i > 0 && s.page === way.from) || way.from === here) throw new Error(`${route}: the way in goes round in a circle through ${way.from}`);
    if (steps.length > 12) throw new Error(`${route}: the way in never reaches a tab`);
    here = way.from;
  }
}

/** How many presses a walk takes: a start is none, a key of the bar is one. */
export const tapsOf = (steps) => steps.reduce((sum, s) => sum + (s.start ? 0 : (s.taps ?? 1)), 0);
