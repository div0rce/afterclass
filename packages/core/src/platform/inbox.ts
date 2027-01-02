// @quad/core — how each line of the inbox reads: one sentence, the room it belongs to and where it
// leads. The server puts it on every entry, so the web page and the iPhone app show the same words and
// neither keeps a copy. A game or system adds its own kind with one line here.
import { termByLabel } from './ambassadors.js';

type Data = Readonly<Record<string, string | number | boolean>>;

/** One inbox line, ready to draw. `room` and `icon` are names the client knows; an unknown one falls back. */
export interface InboxLine {
  /** The room this belongs to: its icon and its color mark the line. */
  readonly room: string;
  /** An icon of its own, when the room's would say less. */
  readonly icon?: string;
  readonly text: string;
  /** A path on the platform root. */
  readonly href: string;
  /** Something waits on the player: the row names what they will do where it leads. */
  readonly action?: string;
}

const seg = encodeURIComponent;
/** 1st, 2nd, 3rd, 11th. */
export function ordinal(n: number): string {
  const tail = n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${tail}`;
}

/** Rival push: passing others while being passed can still move a player up, so say which way. */
const rankLine = (rank: number, was: number): string =>
  rank > was ? `You are #${rank} now, down from #${was}` : rank < was ? `You are #${rank} now, up from #${was}` : `You are still #${rank}`;

const text = (data: Data, key: string, otherwise = ''): string => (typeof data[key] === 'string' || typeof data[key] === 'number' ? String(data[key]) : otherwise);
const who = (data: Data): string => (data['handle'] ? `@${text(data, 'handle')}` : 'Someone');
const tickets = (data: Data): string => (Number(data['tickets']) > 0 ? ` (+${Number(data['tickets']).toLocaleString('en-US')} tickets)` : '');
const guildOf = (data: Data): string => text(data, 'guild', 'a crew');
const guildPage = (data: Data): string => (data['slug'] ? `/guilds/${seg(text(data, 'slug'))}` : '/guilds');

/** Places by id, as an inbox line says them. One nobody listed here still reads. */
const RIDE_TO: Readonly<Record<string, string>> = { airport: 'the airport', train: 'the train', 'new-york': 'New York' };
const rideTo = (data: Data): string => RIDE_TO[text(data, 'place')] ?? 'where you’re going';

const eventOf = (data: Data): string => text(data, 'title', 'An event');
const eventPage = (data: Data): string => (data['slug'] ? `/events/${seg(text(data, 'slug'))}` : '/events');
/** "Fall 2026" from a term label the server stored ("F26"). */
const termName = (data: Data): string => termByLabel(text(data, 'term'))?.name ?? 'this term';
const note = (data: Data): string => (data['note'] ? `. Staff said: ${text(data, 'note')}` : '');

const GUILD_ROLE: Readonly<Record<string, string>> = { owner: 'the owner', officer: 'an officer', member: 'a member' };

/** How each kind of notification reads. A game or system adds its own kind with one line here. */
const LINES: Readonly<Record<string, (data: Data) => InboxLine>> = {
  'friend.request': (d) => ({ room: 'friends', text: `${who(d)} wants to be friends`, href: '/friends', action: 'Accept' }),
  'friend.accepted': (d) => ({ room: 'friends', text: `${who(d)} is now your friend`, href: d['handle'] ? `/u/${seg(text(d, 'handle'))}` : '/friends' }),
  'game.invite': (d) => ({
    room: 'games',
    text: `${who(d)} invited you to play ${text(d, 'game', 'a game')}`,
    href: d['code'] && d['gameId'] ? `/r/${seg(text(d, 'code'))}/${seg(text(d, 'gameId'))}` : '/arcade',
    action: 'Play',
  }),
  'guild.request': (d) => ({ room: 'guilds', text: `${who(d)} asked to join ${guildOf(d)}`, href: guildPage(d), action: 'Review' }),
  'guild.accepted': (d) => ({ room: 'guilds', text: `You are in ${guildOf(d)}`, href: guildPage(d) }),
  'guild.invite': (d) => ({ room: 'guilds', text: `${who(d)} invited you to ${guildOf(d)}`, href: guildPage(d), action: 'Join' }),
  'household.invite': (d) => ({ room: 'household', text: `${who(d)} wants to be your roommate here`, href: '/home', action: 'Answer' }),
  'ground.dawn': (d) => ({ room: 'ground', text: `${who(d)} took their turn. See how night ${text(d, 'day')} went`, href: '/ground', action: 'Play' }),
  'household.joined': (d) => ({ room: 'household', text: `${who(d)} moved in`, href: '/home' }),
  'household.whole': (d) => ({ room: 'household', icon: 'star', text: `Your whole list is done. ${text(d, 'percent')}% more tickets from playing for ${text(d, 'days')} days`, href: '/home' }),
  'guild.removed': (d) => ({ room: 'guilds', text: `You were removed from ${guildOf(d)}`, href: '/guilds' }),
  'guild.role': (d) => ({ room: 'guilds', icon: 'crown', text: `You are now ${GUILD_ROLE[text(d, 'role')] ?? 'a member'} of ${guildOf(d)}`, href: guildPage(d) }),
  'club.decided': (d) => ({ room: 'guilds', text: d['kind'] === 'crew' ? `Staff could not confirm ${guildOf(d)} is a real club or house` : `${guildOf(d)} is marked as a ${d['kind'] === 'house' ? 'house' : 'club'}. You can post events now`, href: guildPage(d) }),
  // Ride share (docs/RIDES.md §5). The ride's own page has the rest; a car or a number is never in a line here.
  'ride.asked': (d) => ({ room: 'rides', text: `${who(d)} asked for a seat to ${rideTo(d)}`, href: '/rides/share', action: 'Answer' }),
  'ride.yes': (d) => ({ room: 'rides', icon: 'check', text: `${who(d)} said yes. You have a seat to ${rideTo(d)}`, href: '/rides/share' }),
  'ride.no': (d) => ({ room: 'rides', text: `${who(d)} can't take you to ${rideTo(d)}`, href: '/rides/share', action: 'Find another' }),
  'ride.joined': (d) => ({ room: 'rides', text: `${who(d)} is in your ride to ${rideTo(d)}`, href: '/rides/share' }),
  'ride.left': (d) => ({ room: 'rides', text: `${who(d)} left your ride to ${rideTo(d)}`, href: '/rides/share' }),
  'ride.cancelled': (d) => ({ room: 'rides', text: `Your ride to ${rideTo(d)} was called off`, href: '/rides/share', action: 'Find another' }),
  'ride.late': (d) => ({ room: 'rides', text: `${who(d)} is ${text(d, 'minutes')} minutes late for your ride to ${rideTo(d)}`, href: '/rides/share' }),
  'guild.disbanded': (d) => ({ room: 'guilds', text: `${guildOf(d)} was disbanded`, href: '/guilds' }),
  'invite.welcome': (d) => ({ room: 'invite', text: `Welcome. ${who(d)} invited you${tickets(d)}`, href: '/locker' }),
  'invite.joined': (d) => ({ room: 'invite', text: `${who(d)} joined through your link and played${tickets(d)}`, href: '/invite' }),
  'invite.milestone': (d) => ({
    room: 'invite',
    text: `${text(d, 'count')} ${Number(d['count']) === 1 ? 'friend you invited now plays' : 'friends you invited now play'}${d['item'] ? `. You earned ${text(d, 'item')}` : ''}${tickets(d)}`,
    href: '/invite',
  }),
  'ambassador.approved': (d) => ({ room: 'ambassadors', icon: 'crown', text: `You are a campus ambassador for ${termName(d)}. Your link is counting`, href: '/ambassadors' }),
  'ambassador.declined': (d) => ({ room: 'ambassadors', text: `Your ambassador application for ${termName(d)} was not accepted`, href: '/ambassadors' }),
  'ambassador.removed': (d) => ({ room: 'ambassadors', text: `Your ambassadorship for ${termName(d)} was ended by staff`, href: '/ambassadors' }),
  'ambassador.signup': (d) => ({ room: 'ambassadors', icon: 'crown', text: `A student you brought played${d['item'] ? `. You earned ${text(d, 'item')}` : ''}${tickets(d)}`, href: '/ambassadors' }),
  'plus.grant': (d) => ({ room: 'plus', icon: 'plus', text: `Your Afterclass+ month is paid${d['item'] ? `. You got ${text(d, 'item')}` : ''}${tickets(d)}`, href: '/plus' }),
  'plus.payment_failed': () => ({ room: 'plus', icon: 'plus', text: 'Your Afterclass+ payment did not go through. Update your card to keep it', href: '/plus' }),
  // The store (docs/PAYMENTS.md §11): what a payment bought, and what a refund or dispute took back.
  'catalogue.paid': (d) => ({
    room: 'store',
    text: `Payment received for ${text(d, 'product', 'your purchase')}${d['item'] ? `. You got ${text(d, 'item')}` : ''}${tickets(d)}`,
    href: '/store',
  }),
  'catalogue.revoked': (d) => ({
    room: 'store',
    text: `${d['product'] ? `Your ${text(d, 'product')}` : 'A purchase'} was ${d['reason'] === 'dispute' ? 'disputed' : 'refunded'}, so what it gave was taken back${
      Number(d['tickets']) > 0 ? ` (−${Number(d['tickets']).toLocaleString('en-US')} tickets)` : ''
    }`,
    href: '/store',
  }),
  'invite.goal': (d) => ({ room: 'invite', text: `Invite goal reached. Your reward is unlocked${tickets(d)}`, href: '/invite' }),
  'event.started': (d) => ({ room: 'events', text: `${eventOf(d)} has started. You are in`, href: eventPage(d) }),
  'event.results': (d) => ({
    room: 'events',
    icon: 'trophy',
    text: `Results are in for ${eventOf(d)}${Number(d['rank']) > 0 ? `. You placed ${ordinal(Number(d['rank']))}` : ''}`,
    href: eventPage(d),
  }),
  'event.prize': (d) => ({ room: 'events', icon: 'trophy', text: `You won a prize in ${eventOf(d)}${tickets(d)}`, href: eventPage(d) }),
  'event.cancelled': (d) => ({ room: 'events', text: `${eventOf(d)} was cancelled`, href: eventPage(d) }),
  'workshop.approve': (d) => ({ room: 'workshop', icon: 'check', text: `${text(d, 'name', 'Your drawing')} was approved. It is in the shop`, href: '/workshop' }),
  'workshop.reject': (d) => ({ room: 'workshop', text: `${text(d, 'name', 'Your drawing')} was not approved${note(d)}`, href: '/workshop' }),
  'workshop.remove': (d) => ({ room: 'workshop', text: `${text(d, 'name', 'Your drawing')} was taken out of the shop${note(d)}`, href: '/workshop' }),
  'market.sold': (d) => ({ room: 'market', icon: 'ticket', text: `${text(d, 'name', 'Your item')} sold on the market for ${text(d, 'price')}. You got ${text(d, 'earned')} after the ${text(d, 'fee')} ticket fee`, href: '/market' }),
  'streak.freeze': (d) => ({
    room: 'you',
    icon: 'snow',
    text: `${Number(d['used']) === 1 ? 'A freeze' : `${text(d, 'used')} freezes`} kept your streak going: ${text(d, 'days')} days. ${text(d, 'left')} left`,
    href: '/you',
  }),
  'streak.earned': (d) => ({ room: 'you', icon: 'snow', text: `${text(d, 'days')}-day streak. You earned a freeze (${text(d, 'held')} held)`, href: '/you' }),
  // Rival push (docs/NOTIFICATIONS.md §12): at most one a day, every number counted from that day's play.
  'rival.push': (d) => {
    const parts = [
      Number(d['passed']) > 0 ? `${text(d, 'passed')} ${Number(d['passed']) === 1 ? 'player' : 'players'} passed you on Quad's weekly board. ${rankLine(Number(d['rank']), Number(d['was']))}` : '',
      Number(d['painted']) > 0 ? `${text(d, 'painted')} of your pixels ${Number(d['painted']) === 1 ? 'was' : 'were'} painted over` : '',
    ].filter(Boolean);
    return { room: 'scores', icon: 'trophy', text: parts.join('. ') || 'Your Quad standing changed', href: Number(d['passed']) > 0 ? '/scores?board=quad.placed&period=week' : '/canvas', action: 'Play' };
  },
  // Release alert (docs/NOTIFICATIONS.md §13): one per new game, to players who asked.
  'release.out': (d) => ({ room: 'games', text: `${text(d, 'name', 'A new game')} is out. ${text(d, 'tagline')}`.trim(), href: '/arcade', action: 'Play' }),
  // Save and win back (docs/NOTIFICATIONS.md §15). No price here: the page it opens shows Stripe's.
  'offer.back': (d) => {
    if (d['kind'] === 'store_unpaid') return { room: 'store', text: `You left ${text(d, 'name', 'something in the store')} at the checkout. Nothing was charged`, href: '/store' };
    const words =
      d['kind'] === 'leaving' ? `Your Afterclass+ ends ${text(d, 'day', 'soon')}. You can still keep it`
      : d['kind'] === 'ended' ? `Your Afterclass+ ended ${text(d, 'day', 'this month')}. You can turn it back on`
      : 'You left Afterclass+ at the checkout. Nothing was charged';
    return { room: 'plus', icon: 'plus', text: words, href: '/plus' };
  },
  'streak.comeback': (d) => ({ room: 'you', icon: 'flame', text: `Welcome back${tickets(d)}`, href: '/you' }),
  achievement: (d) => ({
    room: 'achievements',
    text: `Achievement unlocked: ${text(d, 'name', 'a new one')}${Number(d['tickets']) > 0 ? ` (+${Number(d['tickets']).toLocaleString('en-US')} tickets)` : ''}`,
    href: '/achievements',
  }),
};

/** The line for one stored notification. A kind nobody described yet still reads and leads somewhere. */
export function inboxLine(type: string, data: Data): InboxLine {
  return (Object.hasOwn(LINES, type) ? LINES[type]?.(data) : undefined) ?? { room: 'notifications', text: 'Something new on Afterclass', href: '/arcade' };
}
