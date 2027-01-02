// @quad/core — the surfaces a view is counted for (docs/ANALYTICS.md §13.1, ADR-0024). Every page under
// apps/web/src/app has one id here, by route, plus the cards that count their own showing. The ids are
// the only keys a `surface_view` counter can hold: a fixed list, so a counter can never carry a person
// (ANALYTICS-INV-5). docs/meta/surfaces.json lists the same ids and CI checks the two agree.

/** The daily_counters metric a view adds one to. */
export const SURFACE_VIEW_METRIC = 'surface_view';

/** A page, by its route under apps/web/src/app (`[x]` is one path segment). */
export const PAGE_SURFACES = [
  { id: 'home', route: '/' },
  { id: 'achievements', route: '/achievements' },
  { id: 'arcade', route: '/arcade' },
  { id: 'desk', route: '/admin' },
  { id: 'desk.section', route: '/admin/[section]' },
  { id: 'desk.events', route: '/admin/events' },
  { id: 'desk.event', route: '/admin/events/[slug]' },
  { id: 'desk.money', route: '/admin/money' },
  { id: 'desk.schools', route: '/admin/schools' },
  { id: 'desk.sponsors', route: '/admin/sponsors' },
  { id: 'desk.drops', route: '/admin/drops' },
  { id: 'desk.bracket', route: '/admin/bracket' },
  { id: 'desk.valentine', route: '/admin/valentine' },
  { id: 'desk.daily', route: '/admin/daily' },
  { id: 'desk.bar', route: '/admin/bar' },
  { id: 'ambassadors', route: '/ambassadors' },
  { id: 'ambassadors.certificate', route: '/ambassadors/certificate/[term]' },
  { id: 'events', route: '/events' },
  { id: 'event', route: '/events/[slug]' },
  { id: 'friends', route: '/friends' },
  { id: 'guilds', route: '/guilds' },
  { id: 'guild', route: '/guilds/[slug]' },
  { id: 'invite', route: '/invite' },
  { id: 'locker', route: '/locker' },
  { id: 'character', route: '/character' },
  { id: 'market', route: '/market' },
  { id: 'notifications', route: '/notifications' },
  { id: 'partners', route: '/partners' },
  { id: 'partners.deal', route: '/partners/deal' },
  { id: 'partners.media-kit', route: '/partners/media-kit' },
  { id: 'partners.plan', route: '/partners/plan/[token]' },
  { id: 'plus', route: '/plus' },
  { id: 'privacy', route: '/privacy' },
  { id: 'drop', route: '/d/[code]' },
  { id: 'drops', route: '/drops' },
  { id: 'hunt', route: '/hunt' },
  { id: 'daily', route: '/daily' },
  { id: 'feed', route: '/feed' },
  { id: 'room', route: '/room' },
  { id: 'room.visit', route: '/room/[handle]' },
  { id: 'rps', route: '/rps' },
  { id: 'bracket', route: '/bracket' },
  { id: 'blackout', route: '/blackout' },
  { id: 'squirrels', route: '/squirrels' },
  { id: 'bus', route: '/bus' },
  { id: 'exam', route: '/exam' },
  { id: 'sandwich', route: '/sandwich' },
  { id: 'ground', route: '/ground' },
  { id: 'deadline', route: '/deadline' },
  { id: 'valentine', route: '/valentine' },
  { id: 'rps.tournament', route: '/rps/[id]' },
  { id: 'party', route: '/party' },
  { id: 'party.room', route: '/party/[code]' },
  { id: 'schools', route: '/schools' },
  { id: 'school', route: '/schools/[slug]' },
  { id: 'schools.confirm', route: '/schools/confirm' },
  { id: 'schools.unsubscribe', route: '/schools/unsubscribe' },
  { id: 'scores', route: '/scores' },
  { id: 'settings', route: '/settings' },
  { id: 'shop', route: '/shop' },
  { id: 'signin', route: '/signin' },
  { id: 'signin.confirm', route: '/signin/confirm' },
  { id: 'start', route: '/start' },
  { id: 'store', route: '/store' },
  { id: 'terms', route: '/terms' },
  { id: 'profile', route: '/u/[handle]' },
  { id: 'unsubscribe', route: '/unsubscribe' },
  { id: 'workshop', route: '/workshop' },
  { id: 'wrapped', route: '/wrapped' },
  { id: 'you', route: '/you' },
  { id: 'archives', route: '/archives' },
  { id: 'archive', route: '/archives/[term]' },
  { id: 'archive.replay', route: '/archives/[term]/replay' },
  { id: 'canvas', route: '/canvas' },
  { id: 'moderation', route: '/moderation' },
  { id: 'moderation.quad', route: '/moderation/quad' },
  { id: 'passing', route: '/passing' },
  { id: 'household', route: '/home' },
  { id: 'household.room', route: '/home/room' },
  { id: 'policy', route: '/policy' },
  { id: 'list', route: '/list' },
  { id: 'whats-on', route: '/whats-on' },
  { id: 'desk.clubs', route: '/admin/clubs' },
] as const;

/**
 * Cards, panels and game screens that count their own showing, apart from the page they sit on: the
 * streak card (You), the rivalry card (homepage), the phone and texts panel (settings, first run), the App
 * panel (settings: the push switch and how to install) and the Quad practice round, counted once per opening.
 */
export const CARD_SURFACES = ['card.streak', 'card.rivalry', 'panel.texts', 'panel.app', 'screen.tutorial'] as const;

export type ViewSurface = (typeof PAGE_SURFACES)[number]['id'] | (typeof CARD_SURFACES)[number];

const IDS: readonly string[] = [...PAGE_SURFACES.map((s) => s.id), ...CARD_SURFACES];
export const isViewSurface = (raw: unknown): raw is ViewSurface => typeof raw === 'string' && IDS.includes(raw);

// A route with fewer `[x]` segments wins, so /schools/confirm is never read as /schools/[slug].
const MATCHERS = [...PAGE_SURFACES]
  .map((s) => ({ id: s.id, parts: s.route.split('/').filter(Boolean), params: (s.route.match(/\[/g) ?? []).length }))
  .sort((a, b) => a.params - b.params);

/** The page surface a browser path is on, or null for a path no page serves. */
export function surfaceOf(pathname: string): ViewSurface | null {
  const parts = pathname.split('?')[0]!.split('/').filter(Boolean);
  const hit = MATCHERS.find((m) => m.parts.length === parts.length && m.parts.every((p, i) => p.startsWith('[') || p === parts[i]));
  return hit?.id ?? null;
}
