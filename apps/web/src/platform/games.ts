// apps/web — the game registry as the platform pages read it (server-only data). Afterclass is the parent
// platform; each GAME lives on its own subdomain. Games are a separate axis from UNIVERSITY tenants
// (@quad/config TENANTS): a game is "what you play", a tenant is "whose campus it is".
//
// The dates (Week 01, break-aware weekly slots, operator overrides) come from `@quad/config/games` and
// the arcade's order and words from `@quad/config/lineup`; the API reads both too.
export { arcadeGameEnabled, dailyGameEnabled, dailyPromptSeconds, duelGameEnabled, launchAt, loadGames, loadWeeks, pairGameEnabled, weekSlots, withStatus, type GameDefinition, type GameRun, type GameStatus, type ScheduledGame, type WeekSlot } from '@quad/config/games';
export { adultCovers, announced, arcade, endOf, formatRelease, isEarlyAccess, laterCount, lineup, openArcade, openDuels, openRooms, readArcade, shelf, valentineAnnounced, WEEKS_AHEAD, type ComingWeek, type DuelGame, type Lineup, type QuickGame, type ShelfEntry, type SoonGame } from '@quad/config/lineup';
