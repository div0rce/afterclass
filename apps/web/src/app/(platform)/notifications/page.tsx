'use client';

// The inbox: what happened while you were away, each line a way back into it. Opening the page
// marks everything read, so the bell clears.
import { useEffect, useRef, type ReactElement } from 'react';
import Link from 'next/link';
import { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { Sprite, type SpriteName } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { ROOMS, type RoomKey } from '@/platform/rooms';
import { ordinal, seg, timeAgo } from '@/platform/social';
import { Empty, Gate, Room, roomStyle } from '@/platform/ui';

type Data = platform.NotificationEntry['data'];

interface Line {
  /** The room this belongs to: its icon and its color mark the line. */
  readonly room: RoomKey;
  readonly icon?: SpriteName;
  readonly text: string;
  readonly href: string;
  /** Something waits on the player: the row names what they will do where it leads. */
  readonly action?: string;
}

/** Rival push: passing others while being passed can still move a player up, so say which way. */
const rankLine = (rank: number, was: number): string =>
  rank > was ? `You are #${rank} now, down from #${was}` : rank < was ? `You are #${rank} now, up from #${was}` : `You are still #${rank}`;

const text = (data: Data, key: string, otherwise = ''): string => (typeof data[key] === 'string' || typeof data[key] === 'number' ? String(data[key]) : otherwise);
const who = (data: Data): string => (data['handle'] ? `@${text(data, 'handle')}` : 'Someone');
const tickets = (data: Data): string => (Number(data['tickets']) > 0 ? ` (+${Number(data['tickets']).toLocaleString('en-US')} tickets)` : '');
const guildOf = (data: Data): string => text(data, 'guild', 'a crew');
const guildPage = (data: Data): string => (data['slug'] ? `/guilds/${seg(text(data, 'slug'))}` : '/guilds');

const eventOf = (data: Data): string => text(data, 'title', 'An event');
const eventPage = (data: Data): string => (data['slug'] ? `/events/${seg(text(data, 'slug'))}` : '/events');
/** "Fall 2026" from a term label the server stored ("F26"). */
const termName = (data: Data): string => platform.termByLabel(text(data, 'term'))?.name ?? 'this term';
const note = (data: Data): string => (data['note'] ? `. Staff said: ${text(data, 'note')}` : '');

const GUILD_ROLE: Readonly<Record<string, string>> = { owner: 'the owner', officer: 'an officer', member: 'a member' };

/** How each kind of notification reads. A game or system adds its own kind with one line here. */
const LINES: Readonly<Record<string, (data: Data) => Line>> = {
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
  'guild.removed': (d) => ({ room: 'guilds', text: `You were removed from ${guildOf(d)}`, href: '/guilds' }),
  'guild.role': (d) => ({ room: 'guilds', icon: 'crown', text: `You are now ${GUILD_ROLE[text(d, 'role')] ?? 'a member'} of ${guildOf(d)}`, href: guildPage(d) }),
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
  'streak.comeback': (d) => ({ room: 'you', icon: 'flame', text: `Welcome back${tickets(d)}`, href: '/you' }),
  achievement: (d) => ({
    room: 'achievements',
    text: `Achievement unlocked: ${text(d, 'name', 'a new one')}${Number(d['tickets']) > 0 ? ` (+${Number(d['tickets']).toLocaleString('en-US')} tickets)` : ''}`,
    href: '/achievements',
  }),
};

function lineOf(entry: platform.NotificationEntry): Line {
  return LINES[entry.type]?.(entry.data) ?? { room: 'notifications', text: 'Something new on Afterclass', href: '/arcade' };
}

export default function NotificationsPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const inbox = useApi<platform.NotificationsResponse>(player ? '/api/v1/notifications' : null);
  const marked = useRef(false);
  const unread = inbox.data?.unread ?? 0;
  // Seeing the list is reading it. The rows keep their "new" mark until the next visit.
  useEffect(() => {
    if (marked.current || unread === 0) return;
    marked.current = true;
    void api('POST', '/api/v1/notifications/read').then(refresh);
  }, [unread, refresh]);
  const items = inbox.data?.items ?? [];
  // The bell already knows how many are new, so the line under the title is right from the first frame.
  const fresh = inbox.data?.unread ?? player?.unread ?? 0;

  return (
    <Room room="notifications" lede={fresh > 0 ? `${fresh} new since you last looked.` : 'Friends, crews and rewards, as they happen.'}>
      <Gate loading={player === undefined || (player !== null && inbox.data === undefined)} signedOut={player === null} error={inbox.error}>
        {items.length === 0 ? (
          <Empty
            icon="bell"
            title="Nothing yet"
            action={
              <Link className="ac-btn ac-btn--paper" href="/friends">
                Find your friends
              </Link>
            }
          >
            Friend requests, crew invitations and rewards show up here.
          </Empty>
        ) : (
          <ul className="ac-rows">
            {items.map((entry) => {
              const line = lineOf(entry);
              return (
                <li key={entry.id}>
                  {/* An invite link sets a cookie on the way through, so it is a full page load. */}
                  <a className={entry.read ? 'ac-row ac-note' : 'ac-row ac-row--you ac-note'} href={line.href} style={roomStyle(line.room)}>
                    <span className="ac-note-icon">
                      <Sprite name={line.icon ?? ROOMS[line.room].icon} size={20} />
                    </span>
                    <span className="ac-player-text">
                      <span className="ac-note-text">{line.text}</span>
                      <span className="ac-player-sub">
                        <time dateTime={entry.at}>{timeAgo(entry.at)}</time>
                        {entry.read ? null : <span className="ac-note-new"> · New</span>}
                      </span>
                    </span>
                    {/* Every row leads somewhere: a named step where one waits, a chevron otherwise. */}
                    <span className={line.action ? 'ac-row-end ac-note-go ac-note-go--act' : 'ac-row-end ac-note-go'} aria-hidden={line.action ? undefined : true}>
                      {line.action ?? '›'}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        )}
      </Gate>
    </Room>
  );
}
