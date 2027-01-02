'use client';

// apps/web — party rooms at /party and /party/[code] (docs/PARTY.md). Art first (docs/DESIGN.md): the
// page is a table seen from above, and every player in the room is a phone lying on it, lit while its
// owner has the room open. The room's code is the one big thing on the page and its QR sits in the
// middle of the table, so the next person scans the host's screen and sits down.
//
// The page holds one picture of the room, the newest the server sent. It never works anything out for
// itself: a tap is a request, and what the table shows is what came back.
import './party.css';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { party } from '@quad/core';
import { Name } from './party-name';
import { api, useApi } from './api';
import { setPref, usePref } from './feed-juice';
import { DueEnding, DueScreen } from './due';
import { FirealarmEnding, FirealarmScreen } from './firealarm';
import { KitchenEnding, KitchenScreen } from './kitchen';
import { QuitKey, useInPlay } from './in-play';
import { bleed } from './native';
import { NoiseEnding, NoiseScreen } from './noise';
import { OntrialEnding, OntrialScreen } from './ontrial';
import { PassbackEnding, PassbackScreen } from './passback';
import { Avatar, Sprite } from './pixels';
import { usePlayer } from './player';
import { Qr } from './qr';
import { ReadroomEnding, ReadroomScreen } from './readroom';
import { SnitchEnding, SnitchScreen } from './snitch';
import { SpacebusEnding, SpacebusScreen } from './spacebus';
import { SignInLink, roomStyle } from './ui';
import { WrongstopEnding, WrongstopScreen, nameFor } from './wrongstop';

type View = party.RoomView;
type Seen = { readonly in: true; readonly room: View } | { readonly in: false; readonly door: party.RoomDoor };

/** Fewest places the table is laid with, so an empty room still reads as a table waiting for people. */
export const MIN_SEATS = 6;
/** How long a wave shows. */
export const WAVE_MS = 900;

/** Where seat `i` of `count` sits around the table, as percentages of the table's box. Seat 0 is at the bottom, nearest the player. */
export function seatAt(i: number, count: number, radius = 39): { readonly x: number; readonly y: number; readonly turn: number } {
  const angle = Math.PI / 2 + (2 * Math.PI * i) / count;
  const round = (n: number): number => Math.round(n * 100) / 100;
  return { x: round(50 + radius * Math.cos(angle)), y: round(50 + radius * Math.sin(angle)), turn: round((angle * 180) / Math.PI - 90) };
}

/** Places laid: one for every member and one more to fill, never fewer than `MIN_SEATS` or more than the room holds. */
export function seatCount(members: number, room: number): number {
  return Math.min(room, Math.max(MIN_SEATS, members + 1));
}

/** The table with the viewer's own phone nearest them: members in order, starting from the viewer. */
export function fromYou<T extends { readonly handle: string }>(members: readonly T[], you: string): T[] {
  const at = members.findIndex((m) => m.handle === you);
  return at <= 0 ? [...members] : [...members.slice(at), ...members.slice(0, at)];
}

/** The newer of two pictures of one room. A frame that arrives late never replaces a later one. */
export function newer(have: View | null, got: View): View {
  return have && have.code === got.code && have.seq > got.seq ? have : got;
}

/** The address a QR or a shared link carries. */
export function roomUrl(origin: string, code: string): string {
  return `${origin}/party/${code}`;
}

/** The one line under the table. */
export function lineFor(room: View): string {
  const others = room.members.length - 1;
  if (room.game) return room.you.playing ? '' : "You're in the next one.";
  if (others === 0) return 'Scan to sit down.';
  // More at the table than any game seats: a grayed key alone would not say why.
  const most = Math.max(0, ...room.games.map((g) => g.maxPlayers));
  if (room.games.length && room.members.length > most) return `Games here seat ${most}. ${room.members.length} at the table.`;
  if (room.you.host) return room.games.length ? 'Pick a game.' : `${room.members.length} at the table.`;
  const host = room.members.find((m) => m.host)?.handle ?? '';
  return `@${host} picks the game.`;
}

/** The part of EventSource the room uses. */
export type Source = Pick<EventSource, 'onmessage' | 'onerror' | 'close'>;

export interface Watching {
  readonly onRoom: (room: View) => void;
  readonly onWave: (handle: string) => void;
  readonly onGone: (reason: 'closed' | 'removed') => void;
  /** The stream broke: read the room again to learn why. */
  readonly onLost: () => void;
}

/** Follow a room's live stream; returns the way to stop. */
export function watch(code: string, to: Watching, open: (url: string) => Source = (url) => new EventSource(url)): () => void {
  const source = open(`/api/v1/party/rooms/${code}/stream`);
  let over = false;
  source.onmessage = (event) => {
    if (over) return;
    let frame: party.RoomFrame;
    try {
      frame = JSON.parse(event.data as string) as party.RoomFrame;
    } catch {
      return;
    }
    if (frame.type === 'room') to.onRoom(frame.room);
    else if (frame.type === 'wave') to.onWave(frame.handle);
    else if (frame.type === 'gone') {
      over = true;
      source.close();
      to.onGone(frame.reason);
    }
  };
  source.onerror = () => {
    if (over) return;
    over = true;
    source.close();
    to.onLost();
  };
  return () => {
    over = true;
    source.close();
  };
}

// ---- The table -------------------------------------------------------------------------------------

function Phone({ member, taken, seat, count, you, waving, onPress, label }: { readonly member: party.MemberView | null; readonly taken?: boolean; readonly seat: number; readonly count: number; readonly you: boolean; readonly waving: boolean; readonly onPress?: (() => void) | undefined; readonly label?: string | undefined }): ReactElement {
  const at = seatAt(seat, count);
  const style = { '--x': `${at.x}%`, '--y': `${at.y}%`, '--turn': `${at.turn}deg` } as CSSProperties;
  // A seat somebody has, seen from the door: a phone lying face down, since a room names nobody to a passer-by.
  if (!member && taken)
    return (
      <li className="pty-seat" data-taken="" style={style} aria-hidden="true">
        <span className="pty-tap">
          <span className="pty-phone" />
        </span>
      </li>
    );
  if (!member) return <li className="pty-seat" data-empty="" style={style} aria-hidden="true" />;
  const body = (
    <>
      <span className="pty-phone">
        <span className="pty-screen">
          <Avatar card={member.card} size={28} />
        </span>
        {member.host ? <Sprite name="crown" size={16} className="pty-crown" /> : null}
      </span>
      <span className="pty-handle"><Name of={you ? 'you' : `@${member.handle}`} /></span>
    </>
  );
  return (
    <li className="pty-seat" style={style} data-here={member.here} data-you={you} data-waving={waving}>
      {onPress ? (
        <button type="button" className="pty-tap" onClick={onPress} aria-label={label}>
          {body}
        </button>
      ) : (
        <span className="pty-tap">{body}</span>
      )}
    </li>
  );
}

function Table({ members, taken = 0, you, room, waving, onPress, children }: { readonly members: readonly party.MemberView[]; readonly taken?: number; readonly you: string; readonly room: number; readonly waving: ReadonlySet<string>; readonly onPress?: (member: party.MemberView) => (() => void) | undefined; readonly children?: ReactElement | null }): ReactElement {
  const seated = fromYou(members, you);
  const count = seatCount(Math.max(seated.length, taken), room);
  return (
    <div className="pty-table" data-crowd={members.length > 8}>
      <ol className="pty-seats">
        {Array.from({ length: count }, (_, i) => {
          const m = seated[i] ?? null;
          return <Phone key={m ? m.handle : `empty-${i}`} member={m} taken={i < taken} seat={i} count={count} you={!!m && m.handle === you} waving={!!m && waving.has(m.handle)} onPress={m ? onPress?.(m) : undefined} label={m ? (m.handle === you ? 'Wave' : `Remove @${m.handle}`) : undefined} />;
        })}
      </ol>
      <div className="pty-middle">{children}</div>
    </div>
  );
}

function Code({ code, as: Tag = 'h1' }: { readonly code: string; readonly as?: 'h1' | 'p' }): ReactElement {
  return (
    <Tag className="pty-code" aria-label={`Room ${[...code].join(' ')}`}>
      {[...code].map((c, i) => (
        <span key={i} aria-hidden="true">
          {c}
        </span>
      ))}
    </Tag>
  );
}

/** The table with nobody at it: what shows while the first answer is on its way. */
function Waiting(): ReactElement {
  return (
    <section className="pty-stage" aria-busy="true" role="status" aria-label="Loading">
      <Table members={[]} you="" room={party.MAX_MEMBERS} waving={new Set()} />
    </section>
  );
}

function Shut({ title, line, children }: { readonly title: string; readonly line?: string; readonly children?: ReactElement }): ReactElement {
  return (
    <section className="pty-stage" data-state="shut">
      <Table members={[]} you="" room={party.MAX_MEMBERS} waving={new Set()} />
      <h1 className="pty-name">{title}</h1>
      {line ? <p className="pty-line">{line}</p> : null}
      {children}
    </section>
  );
}

// ---- /party ----------------------------------------------------------------------------------------

export function PartyHomeRoom(): ReactElement {
  const { player } = usePlayer();
  const router = useRouter();
  const home = useApi<party.PartyHome>(player ? '/api/v1/party' : null);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const code = party.readCode(typed);

  const openRoom = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const res = await api<{ code: string }>('POST', '/api/v1/party/rooms');
    if (res.ok && res.data) router.push(`/party/${res.data.code}`);
    else {
      setNote(res.message);
      setBusy(false);
    }
  };
  const sit = (event: FormEvent): void => {
    event.preventDefault();
    if (code) router.push(`/party/${code}`);
    else setNote('A code is four letters.');
  };

  const me: party.MemberView[] = player?.card ? [{ handle: player.card.handle, card: player.card, host: false, here: true, playing: false }] : [];
  return (
    <div className="ac-room pty" style={roomStyle('party')}>
      <title>Pregame · Afterclass</title>
      {player === undefined || (player && home.data === undefined && !home.error) ? (
        <Waiting />
      ) : player === null ? (
        <Shut title="Pregame" line="Every phone in the room. One game.">
          <SignInLink className="pty-key" />
        </Shut>
      ) : home.error ? (
        <Shut title="Pregame" line={home.error}>
          <button type="button" className="pty-key" onClick={home.reload}>
            Try again
          </button>
        </Shut>
      ) : home.data && !home.data.open ? (
        <Shut title="Pregame" line="Rooms aren't open on your campus yet.">
          <Link className="pty-key" href="/arcade">
            See what&apos;s on
          </Link>
        </Shut>
      ) : (
        <section className="pty-stage">
          <h1 className="pty-name">Pregame</h1>
          <Table members={me} you={me[0]?.handle ?? ''} room={party.MAX_MEMBERS} waving={new Set()} />
          <button type="button" className="pty-key" onClick={() => void openRoom()} disabled={busy}>
            Open a room
          </button>
          <form className="pty-enter" onSubmit={sit}>
            <input
              className="pty-input"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value.toUpperCase().slice(0, party.CODE_LENGTH + 1));
                setNote('');
              }}
              aria-label="Room code"
              placeholder="CODE"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              maxLength={party.CODE_LENGTH + 1}
            />
            <button type="submit" className="pty-key pty-key--quiet" disabled={!code}>
              Sit down
            </button>
          </form>
          {note ? (
            <p className="pty-note" role="alert">
              {note}
            </p>
          ) : null}
          {home.data?.rooms.length ? (
            <ul className="pty-back">
              {home.data.rooms.map((r) => (
                <li key={r.code}>
                  <Link href={`/party/${r.code}`}>
                    Back to {r.code}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      )}
    </div>
  );
}

// ---- /party/[code] ---------------------------------------------------------------------------------

/**
 * The screens of the games a room can play, by game id. A game the page has no screen for (an older
 * page, a newer server) says so and offers a reload.
 */
export const SCREENS: Readonly<Record<string, (props: { readonly room: View; readonly move: (move: unknown) => Promise<string> }) => ReactElement>> = {
  kitchen: KitchenScreen,
  passback: PassbackScreen,
  spacebus: SpacebusScreen,
  readroom: ReadroomScreen,
  due: DueScreen,
  snitch: SnitchScreen,
  firealarm: FirealarmScreen,
  ontrial: OntrialScreen,
  wrongstop: WrongstopScreen,
  noise: NoiseScreen,
};
/** What a game shows of its end in the lobby, above the results. A game without one shows the results alone. */
export const ENDINGS: Readonly<Record<string, (props: { readonly room: Pick<View, 'members'>; readonly last: NonNullable<View['last']> }) => ReactElement>> = {
  kitchen: KitchenEnding,
  passback: PassbackEnding,
  spacebus: SpacebusEnding,
  readroom: ReadroomEnding,
  due: DueEnding,
  snitch: SnitchEnding,
  firealarm: FirealarmEnding,
  ontrial: OntrialEnding,
  wrongstop: WrongstopEnding,
  noise: NoiseEnding,
};

/** How the last game ended: the game's own ending where it draws one, or else who came where. */
export function Ended({ last, room = { members: [] } }: { readonly last: NonNullable<View['last']>; readonly room?: Pick<View, 'members'> }) {
  const Ending = ENDINGS[last.gameId];
  if (Ending) return <Ending room={room} last={last} />;
  if (last.together) return null;
  return (
    <ol className="pty-results">
      {last.results.map((r) => (
        <li key={r.handle} data-place={r.place}>
          <span className="pty-place">{r.place}</span>
          <span className="pty-who"><Name of={`@${r.handle}`} /></span>
          <span className="pty-score">{r.score}</span>
        </li>
      ))}
    </ol>
  );
}
/** What each game is called on its key. Wrong Stop goes by the campus's own name for it, where it has one. */
export const GAME_NAMES: Readonly<Record<string, string>> = {
  kitchen: 'Order Up',
  passback: 'Pass It Back',
  spacebus: 'Space Bus',
  readroom: 'Read the Room',
  due: 'Due at 11:59',
  snitch: 'Snitch',
  firealarm: 'Fire Alarm',
  ontrial: 'On Trial',
  wrongstop: 'Wrong Stop',
  noise: 'Noise Complaint',
};

/** The key that starts a game: the one just played can be had again in one tap. */
export function startLabel(room: Pick<View, 'last'>, id: string, campus?: string): string {
  const name = id === 'wrongstop' ? nameFor(campus) : (GAME_NAMES[id] ?? id);
  return room.last?.gameId === id ? `${name} again` : name;
}

/** The games in the order the host sees them: the one just played last, so "the next game" is the first key. */
export function gameOrder(room: Pick<View, 'last' | 'games'>): View['games'] {
  return [...room.games].sort((a, b) => Number(a.id === room.last?.gameId) - Number(b.id === room.last?.gameId));
}

/**
 * Whether a game in the room is a round in play (in-play.tsx). A night game is not: it runs for hours under
 * everything else with phones in pockets, and walking away from its page leaves nobody (docs/PARTY.md §4).
 */
export const heldIn = (gameId: string): boolean => party.GAMES[gameId]?.night !== true;

/**
 * The frame every game is played in: the whole phone, safe areas kept clear. The one thing the room lays
 * over a game is the key in the corner, and everything that is not the game is behind it.
 */
function Play({ room, children, onStop, onLeave }: { readonly room: View; readonly children: ReactElement; readonly onStop: () => void; readonly onLeave: () => void }): ReactElement {
  const menu = useRef<HTMLDialogElement>(null);
  const sound = usePref('sound');
  const openMenu = (): void => {
    if (menu.current && !menu.current.open) menu.current.showModal();
  };
  // A game cannot be left by accident (in-play.tsx): the room's own menu is the way out, and the browser's
  // back opens it. A night game holds nobody, since nothing is lost by looking at something else.
  useInPlay(heldIn(room.game?.id ?? ''), openMenu);
  useEffect(() => {
    bleed(true);
    return () => bleed(false);
  }, []);
  // A phone lying on a table mid-game stays awake where its browser allows that.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    let over = false;
    const keep = (): void => {
      if (document.visibilityState !== 'visible') return;
      void navigator.wakeLock?.request('screen').then(
        (got) => {
          if (over) void got.release();
          else lock = got;
        },
        () => undefined,
      );
    };
    keep();
    document.addEventListener('visibilitychange', keep);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', keep);
      void lock?.release();
    };
  }, []);
  return (
    <section className="pty-play">
      <div className="pty-play-in">
        {children}
        <button type="button" className="pty-menu" aria-label="Menu" data-quit="" onClick={openMenu}>
          <span />
          <span />
          <span />
        </button>
      </div>
      <dialog ref={menu} className="pty-ask" aria-label="Menu">
        <Code code={room.code} as="p" />
        <div className="pty-menu-keys">
          <button type="button" className="pty-key" onClick={() => menu.current?.close()}>
            Keep playing
          </button>
          <button type="button" className="pty-key pty-key--quiet" aria-pressed={sound} onClick={() => setPref('sound', !sound)}>
            {sound ? 'Sound is on' : 'Sound is off'}
          </button>
          {/* Both ask first, with what it costs: one stray press here would end the game for the whole room. */}
          {room.you.host ? <QuitKey aside className="pty-key pty-key--quiet" label="End game" cost="The game ends for everyone here." onQuit={onStop} /> : null}
          <QuitKey aside className="pty-key pty-key--quiet" label="Leave" cost="You are out of this game." onQuit={onLeave} />
        </div>
      </dialog>
    </section>
  );
}

type Phase = { readonly at: 'loading' } | { readonly at: 'door'; readonly door: party.RoomDoor } | { readonly at: 'in' } | { readonly at: 'gone'; readonly why: 'closed' | 'removed' | 'none' | 'off' } | { readonly at: 'error'; readonly message: string };

/**
 * What an answer about the room makes of the page. Null is no news and worth asking again: to somebody already
 * in, a busy server or a dropped line says nothing about the room, and must not take the game off their phone.
 */
export function phaseFrom(res: Pick<Awaited<ReturnType<typeof api<Seen>>>, 'ok' | 'status' | 'data' | 'details' | 'message'>, inside: boolean): Phase | null {
  if (res.ok && res.data) return res.data.in ? { at: 'in' } : { at: 'door', door: res.data.door };
  if (res.status === 404) return { at: 'gone', why: res.details?.['reason'] === 'not_released' ? 'off' : 'none' };
  return inside ? null : { at: 'error', message: res.message };
}

export function PartyRoom(): ReactElement {
  const { code: raw } = useParams<{ code: string }>();
  const code = party.readCode(raw);
  const { player } = usePlayer();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>({ at: 'loading' });
  const [room, setRoom] = useState<View | null>(null);
  const [waving, setWaving] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  const [turn, setTurn] = useState(0);
  const [awake, setAwake] = useState(true);
  const asked = useRef<HTMLDialogElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;

  const take = useCallback((next: View) => setRoom((have) => newer(have, next)), []);

  // Read the room: inside it, at its door, or nowhere. It goes by who is asking: the player's whole record is
  // read anew at every glance at the phone, and a room is not.
  const who = player?.card.handle;
  const seat = useRef(false);
  useEffect(() => {
    seat.current = phase.at === 'in';
  }, [phase]);
  useEffect(() => {
    if (!who || !code) return undefined;
    let active = true;
    let again: ReturnType<typeof setTimeout> | undefined;
    void api<Seen>('GET', `/api/v1/party/rooms/${code}`).then((res) => {
      if (!active) return;
      const next = phaseFrom(res, seat.current);
      if (res.ok && res.data?.in) take(res.data.room);
      if (next) setPhase(next);
      else again = setTimeout(() => setTurn((t) => t + 1), 5_000);
    });
    return () => {
      active = false;
      clearTimeout(again);
    };
  }, [who, code, take, turn]);

  // A locked phone lets go of the room, so the table sees it dark at once, and takes its seat again on waking.
  useEffect(() => {
    const look = (): void => setAwake(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  // Inside: follow it live.
  const inside = phase.at === 'in';
  useEffect(() => {
    if (!inside || !code || !awake) return undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (run: () => void, ms: number): void => {
      const t = setTimeout(() => {
        timers.delete(t);
        run();
      }, ms);
      timers.add(t);
    };
    const stop = watch(code, {
      onRoom: take,
      onWave: (handle) => {
        setWaving((w) => new Set(w).add(handle));
        later(() => setWaving((w) => new Set([...w].filter((h) => h !== handle))), WAVE_MS);
      },
      onGone: (why) => {
        setRoom(null);
        setPhase({ at: 'gone', why });
      },
      // A dropped connection: read the room again in a moment, which reopens the stream if it is still there.
      onLost: () => later(() => setTurn((t) => t + 1), 1_500),
    });
    return () => {
      stop();
      timers.forEach(clearTimeout);
    };
  }, [inside, code, take, turn, awake]);

  useEffect(() => {
    const d = asked.current;
    if (removing && d && !d.open) d.showModal();
  }, [removing]);
  useEffect(() => {
    const d = sheet.current;
    if (big && d && !d.open) d.showModal();
  }, [big]);

  const act = async (what: string, payload?: unknown): Promise<string> => {
    if (!code) return '';
    const res = await api<{ room?: View }>('POST', `/api/v1/party/rooms/${code}/${what}`, payload);
    if (res.ok && res.data?.room) take(res.data.room);
    setNote(res.ok ? '' : res.message);
    return res.ok ? '' : res.message;
  };
  const sit = async (): Promise<void> => {
    setBusy(true);
    const res = await api<{ room: View }>('POST', `/api/v1/party/rooms/${code ?? ''}/join`);
    setBusy(false);
    if (res.ok && res.data) {
      take(res.data.room);
      setPhase({ at: 'in' });
    } else if (res.status === 404) setPhase({ at: 'gone', why: 'none' });
    else setNote(res.message);
  };
  const leave = async (): Promise<void> => {
    setBusy(true);
    await act('leave');
    router.push('/party');
  };
  const share = async (): Promise<void> => {
    const url = roomUrl(origin, code ?? '');
    try {
      if (navigator.share) await navigator.share({ url });
      else {
        await navigator.clipboard.writeText(url);
        setNote('Link copied.');
      }
    } catch {
      // The share sheet was closed: nothing to say.
    }
  };

  const title = `${code ?? 'Pregame'} · Afterclass`;
  let stage: ReactElement;
  if (!code) {
    stage = (
      <Shut title="No room here" line="A code is four letters.">
        <Link className="pty-key" href="/party">
          Open a room
        </Link>
      </Shut>
    );
  } else if (player === null) {
    stage = (
      <section className="pty-stage" data-state="shut">
        <Code code={code} />
        <Table members={[]} you="" room={party.MAX_MEMBERS} waving={new Set()} />
        <p className="pty-line">Sign in to sit down.</p>
        <SignInLink className="pty-key" />
      </section>
    );
  } else if (player === undefined || phase.at === 'loading') {
    stage = <Waiting />;
  } else if (phase.at === 'error') {
    stage = (
      <Shut title="Pregame" line={phase.message}>
        <button type="button" className="pty-key" onClick={() => setTurn((t) => t + 1)}>
          Try again
        </button>
      </Shut>
    );
  } else if (phase.at === 'gone') {
    const line = phase.why === 'removed' ? 'The host took you out of this room.' : phase.why === 'closed' ? 'Everyone left.' : phase.why === 'off' ? "Rooms aren't open on your campus yet." : 'No room has that code.';
    stage = (
      <Shut title={phase.why === 'closed' ? 'Room closed' : phase.why === 'removed' ? 'You are out' : 'No room here'} line={line}>
        <Link className="pty-key" href={phase.why === 'off' ? '/arcade' : '/party'}>
          {phase.why === 'off' ? "See what's on" : 'Open a room'}
        </Link>
      </Shut>
    );
  } else if (phase.at === 'door') {
    const { door } = phase;
    const full = door.members >= door.room;
    stage = (
      <section className="pty-stage">
        <Code code={door.code} />
        <Table members={[]} taken={door.members} you="" room={door.room} waving={new Set()} />
        <p className="pty-line">{full ? 'This room is full.' : `@${door.host}'s room. ${door.members} here.`}</p>
        <button type="button" className="pty-key" onClick={() => void sit()} disabled={busy || full}>
          Sit down
        </button>
        {note ? (
          <p className="pty-note" role="alert">
            {note}
          </p>
        ) : null}
      </section>
    );
  } else if (!room) {
    stage = <Waiting />;
  } else {
    const Screen = room.game ? SCREENS[room.game.id] : undefined;
    const line = lineFor(room);
    const press = (m: party.MemberView): (() => void) | undefined => {
      if (m.handle === room.you.handle) return () => void act('wave');
      return room.you.host ? () => setRemoving(m.handle) : undefined;
    };
    stage = room.game && Screen ? (
      <Play room={room} onStop={() => void act('stop')} onLeave={() => void leave()}>
        <Screen room={room} move={(move) => act('move', { move })} />
      </Play>
    ) : (
      <section className="pty-stage" data-after={!room.game && room.last !== null}>
        <Code code={room.code} />
        {!room.game && room.last ? <Ended last={room.last} room={room} /> : null}
        {!room.game && room.you.host && room.games.length ? (
          <div className="pty-games" data-many={room.games.length > 3}>
            {gameOrder(room).map((g) => (
              <button key={g.id} type="button" className="pty-key" disabled={room.members.length < g.minPlayers || room.members.length > g.maxPlayers} onClick={() => void act('start', { game: g.id })}>
                {startLabel(room, g.id, player?.university.slug)}
              </button>
            ))}
          </div>
        ) : null}
        <Table members={room.members} you={room.you.handle} room={room.room} waving={waving} onPress={press}>
          {room.game ? null : (
            <button type="button" className="pty-qr" onClick={() => setBig(true)} aria-label="Make the code bigger">
              <Qr text={roomUrl(origin, room.code)} label={`Scan to join room ${room.code}`} />
            </button>
          )}
        </Table>
        {room.game ? (
          <>
            <p className="pty-line">This game needs a newer Afterclass.</p>
            <button type="button" className="pty-key" onClick={() => window.location.reload()}>
              Reload
            </button>
          </>
        ) : line ? (
          <p className="pty-line">{line}</p>
        ) : null}
        {note ? (
          <p className="pty-note" role="alert">
            {note}
          </p>
        ) : null}
        <div className="pty-row">
          {room.game ? null : (
            <button type="button" className="pty-key pty-key--quiet" onClick={() => void share()}>
              Send the link
            </button>
          )}
          {room.game && room.you.host ? (
            <button type="button" className="pty-key pty-key--quiet" onClick={() => void act('stop')}>
              End game
            </button>
          ) : null}
          <button type="button" className="pty-key pty-key--quiet" onClick={() => void leave()} disabled={busy}>
            Leave
          </button>
        </div>
        {removing ? (
          <dialog ref={asked} className="pty-ask" aria-label={`Remove @${removing}`} onClose={() => setRemoving(null)}>
            <p>
              Remove @{removing}? They can&apos;t come back to this room.
            </p>
            <div className="pty-row">
              <button
                type="button"
                className="pty-key"
                onClick={() => {
                  void act('remove', { handle: removing });
                  asked.current?.close();
                }}
              >
                Remove
              </button>
              <button type="button" className="pty-key pty-key--quiet" onClick={() => asked.current?.close()}>
                Keep
              </button>
            </div>
          </dialog>
        ) : null}
        {big ? (
          <dialog ref={sheet} className="pty-sheet" aria-label={`The code for room ${room.code}`} onClose={() => setBig(false)}>
            <Qr text={roomUrl(origin, room.code)} label={`Scan to join room ${room.code}`} />
            <p className="pty-code" aria-hidden="true">
              {[...room.code].map((c, i) => (
                <span key={i}>{c}</span>
              ))}
            </p>
            <button type="button" className="pty-key" onClick={() => sheet.current?.close()}>
              Done
            </button>
          </dialog>
        ) : null}
      </section>
    );
  }

  return (
    <div className="ac-room pty" style={roomStyle('party')}>
      <title>{title}</title>
      {stage}
    </div>
  );
}
