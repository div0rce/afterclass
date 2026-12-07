'use client';

// apps/web — Avalanche (docs/AVALANCHE.md): the Daily Chain and practice against the bot. Both run the
// engine in @quad/core, the same code the API replays a Daily Chain attempt with, so what this board
// shows after a pick is what the server stores. The day's puzzle, its best score and the list come
// from GET /api/v1/avalanche/chain; each pick is sent as it is made, and the server's answer wins.
import './avalanche.css';
import { useEffect, useState, type CSSProperties, type ReactElement } from 'react';
import { avalanche as engine, type platform } from '@quad/core';
import { api, useApi } from './api';
import { countdownParts } from './countdown';
import { usePlayer } from './player';
import { shareLink } from './share';
import { Empty, Gate, Notice, Pills, PlayerChip, Room, Section, SignInLink } from './ui';

type Mode = 'chain' | 'practice';

/** Stones drawn in a pit before it just shows the number. */
const DRAWN = 12;

function Stones({ n }: { readonly n: number }): ReactElement {
  return (
    <span className="av-stones" aria-hidden="true">
      {Array.from({ length: Math.min(n, DRAWN) }, (_, i) => (
        <span key={i} className="av-stone" style={{ '--i': i } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * The board: the other side across the top (its pits run right to left), yours along the bottom, your
 * store on the right. `path` is where the last pick dropped stones: each of those cups pulses in turn.
 */
function Board({
  board,
  canPick,
  onPick,
  path = [],
  seq = 0,
  them,
}: {
  readonly board: readonly number[];
  readonly canPick: (pit: number) => boolean;
  readonly onPick: (pit: number) => void;
  readonly path?: readonly number[];
  /** Counts picks, so a cup hit by two picks in a row pulses again. */
  readonly seq?: number;
  readonly them: string;
}): ReactElement {
  const order = new Map<number, number>();
  path.forEach((cup, i) => {
    if (!order.has(cup)) order.set(cup, i);
  });
  const hit = (cup: number): { 'data-hit'?: string; style?: CSSProperties } =>
    order.has(cup) ? { 'data-hit': seq % 2 ? 'b' : 'a', style: { '--d': `${(order.get(cup) ?? 0) * 45}ms` } as CSSProperties } : {};
  const top = [13, 12, 11, 10, 9, 8];
  const bottom = [1, 2, 3, 4, 5, 6];
  return (
    <div className="av-board" role="group" aria-label="Avalanche board">
      <div className="av-store av-store--them" {...hit(0)}>
        <span className="av-count">{board[0]}</span>
        <span className="av-label">{them}</span>
      </div>
      {top.map((cup) => (
        <div key={cup} className="av-cup av-cup--them" {...hit(cup)} aria-label={`${them}, pit ${cup - 7}: ${board[cup]} stones`}>
          <Stones n={board[cup] ?? 0} />
          <span className="av-count">{board[cup]}</span>
        </div>
      ))}
      {bottom.map((pit) => {
        const live = canPick(pit);
        return (
          <button
            key={pit}
            type="button"
            className="av-cup av-cup--you"
            {...hit(pit)}
            disabled={!live}
            onClick={() => onPick(pit)}
            aria-label={`Your pit ${pit}: ${board[pit]} stones${live ? '. Pick it' : ''}`}
          >
            <Stones n={board[pit] ?? 0} />
            <span className="av-count">{board[pit]}</span>
          </button>
        );
      })}
      <div className="av-store av-store--you" {...hit(7)}>
        <span className="av-count">{board[7]}</span>
        <span className="av-label">You</span>
      </div>
    </div>
  );
}

const RULES = (
  <ul className="av-rules">
    <li>Pick one of your pits. Its stones drop one by one, left to right along your row, into your store, then along the top.</li>
    <li>Last stone in your store: pick again.</li>
    <li>Last stone in a pit that had stones: they all lift and keep going. That is the avalanche.</li>
    <li>Last stone in an empty pit: the turn is over.</li>
  </ul>
);

/** "5h 12m": until campus midnight, when the next puzzle replaces this one. */
function Until({ endsAt, onEnd }: { readonly endsAt: string; readonly onEnd: () => void }): ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const t = countdownParts(endsAt, now);
  useEffect(() => {
    if (t.done) onEnd();
  }, [t.done, onEnd]);
  return (
    <time dateTime={endsAt}>
      {t.days * 24 + t.hours}h {String(t.minutes).padStart(2, '0')}m
    </time>
  );
}

function ShareResult({ view }: { readonly view: engine.ChainResponse }): ReactElement | null {
  const invites = useApi<platform.InvitesResponse>('/api/v1/invites');
  const [said, setSaid] = useState('');
  const attempt = view.attempt;
  if (!attempt?.done) return null;
  const link = invites.data ? `${invites.data.links.platform}/avalanche` : null;
  async function share(): Promise<void> {
    if (!link || !attempt) return;
    const r = await shareLink('chain', engine.chainShareText(view.day, attempt.score, view.best, attempt.picks.length), link, true);
    setSaid(r === 'copied' ? 'Copied. Paste it anywhere.' : r === 'failed' ? `Copy this link: ${link}` : '');
  }
  return (
    <div className="av-share">
      <button type="button" className="ac-btn" disabled={!link} onClick={() => void share()}>
        Share your result
      </button>
      <span role="status">{said}</span>
    </div>
  );
}

/** One account's Daily Chain: a different account (signed in from another tab) starts it afresh. */
function DailyChain(): ReactElement {
  const { player } = usePlayer();
  return <AccountChain key={player ? `${player.university.slug}:${player.card.handle}` : String(player)} />;
}

function AccountChain(): ReactElement {
  const { player } = usePlayer();
  const loaded = useApi<engine.ChainResponse>(player ? '/api/v1/avalanche/chain' : null);
  // The latest answer to a pick (or the pick itself, until the answer comes). A load for a new day wins.
  const [posted, setPosted] = useState<engine.ChainResponse | null>(null);
  const [path, setPath] = useState<readonly number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (player === null) {
    return (
      <Empty icon="snow" title="Sign in for the Daily Chain" action={<SignInLink />}>
        One board for your whole campus, one try a day. Practice is open to everyone.
      </Empty>
    );
  }
  const shown = posted && (!loaded.data || posted.day === loaded.data.day) ? posted : (loaded.data ?? null);
  if (!shown) return <Gate loading={loaded.data === undefined} error={loaded.error}>{null}</Gate>;

  const picks = shown.attempt?.picks ?? [];
  const now = engine.replayChain(shown.board, picks);
  const board = now?.board ?? shown.board;
  const done = shown.attempt?.done ?? false;
  const banked = board[7] ?? 0;

  async function pick(pit: number): Promise<void> {
    if (!shown || busy || done) return;
    setBusy(true);
    setError('');
    const s = engine.sow(board, 0, pit);
    // Show the pick at once; the server's answer replaces it.
    setPath(s.path);
    setPosted({ ...shown, attempt: { picks: [...picks, pit], score: s.board[7] ?? 0, done: false } });
    const r = await api<engine.ChainResponse>('POST', '/api/v1/avalanche/chain/picks', { day: shown.day, index: picks.length, pit });
    setBusy(false);
    if (r.ok && r.data) setPosted(r.data);
    else {
      setError(r.message);
      setPosted(null);
      loaded.reload();
    }
  }

  return (
    <>
      <div className="av-hud">
        <p>
          <span className="av-big">{banked}</span>
          <span className="ac-dim"> of a possible {shown.best} banked</span>
        </p>
        <p className="ac-dim ac-small">
          {picks.length} {picks.length === 1 ? 'pick' : 'picks'} · new board in <Until endsAt={shown.endsAt} onEnd={loaded.reload} />
        </p>
      </div>
      <Board board={board} path={path} seq={picks.length} them="Top" canPick={(p) => !done && !busy && (board[p] ?? 0) > 0} onPick={(p) => void pick(p)} />
      {error ? <Notice tone="bad">{error}</Notice> : null}
      {done ? (
        <div className="ac-card av-result">
          <h3>
            {banked === shown.best ? 'Perfect chain.' : `${banked} of ${shown.best}.`} {picks.length} {picks.length === 1 ? 'pick' : 'picks'}.
          </h3>
          {shown.solution ? <p className="ac-dim ac-small">The best line today: {shown.solution.join(' → ')}</p> : null}
          <ShareResult view={shown} />
        </div>
      ) : (
        <p className="ac-dim ac-small">{picks.length === 0 ? 'One try. Your first pick starts it, and the turn ends when a stone lands in an empty pit.' : 'Keep the chain going.'}</p>
      )}
      <Section title="Today at your school" action={<span className="ac-dim ac-small">{shown.players} finished</span>}>
        {shown.top.length === 0 ? (
          <p className="ac-dim">Nobody has finished today&apos;s board yet.</p>
        ) : (
          <ol className="ac-rows">
            {shown.top.map((row) => (
              <li key={row.card.handle} className={shown.you?.card.handle === row.card.handle ? 'ac-row ac-row--you' : 'ac-row'}>
                <span className="ac-rank">
                  <span className="ac-sr">Rank </span>
                  {row.rank}
                </span>
                <PlayerChip card={row.card} size={32} sub={`${row.picks} ${row.picks === 1 ? 'pick' : 'picks'}`} />
                <span className="ac-row-end">
                  <span className="ac-score">
                    {row.score}
                    <span className="ac-sr"> stones</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}

const LEVELS: ReadonlyArray<{ readonly value: engine.Level; readonly label: string }> = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
];

function Practice(): ReactElement {
  const [level, setLevel] = useState<engine.Level>('medium');
  const [game, setGame] = useState<engine.Game>(() => engine.newGame());
  const [path, setPath] = useState<readonly number[]>([]);
  const [seq, setSeq] = useState(0);
  const botTurn = !game.over && game.toMove === 1;

  // The bot picks one pit at a time, a beat apart, so its chain can be followed.
  useEffect(() => {
    if (!botTurn) return undefined;
    const id = setTimeout(() => {
      const next = engine.move(game, engine.botPick(game, level));
      setPath(next.path);
      setSeq((n) => n + 1);
      setGame(next);
    }, 650);
    return () => clearTimeout(id);
  }, [botTurn, game, level]);

  const you = game.board[7] ?? 0;
  const bot = game.board[0] ?? 0;
  const status = game.over
    ? you > bot
      ? `You win, ${you} to ${bot}.`
      : you < bot
        ? `The bot wins, ${bot} to ${you}.`
        : `A tie at ${you}.`
    : botTurn
      ? 'The bot is picking…'
      : 'Your pick.';

  return (
    <>
      <div className="av-hud">
        <Pills label="Bot level" options={LEVELS} value={level} onChange={(l) => {
          setLevel(l);
          setGame(engine.newGame());
          setPath([]);
        }} />
        <p className="av-turn" role="status">{status}</p>
      </div>
      <Board
        board={game.board}
        path={path}
        seq={seq}
        them="Bot"
        canPick={(p) => !game.over && game.toMove === 0 && (game.board[p] ?? 0) > 0}
        onPick={(p) => {
          const next = engine.move(game, p);
          setPath(next.path);
          setSeq((n) => n + 1);
          setGame(next);
        }}
      />
      <button type="button" className="ac-btn ac-btn--quiet av-new" onClick={() => {
        setGame(engine.newGame());
        setPath([]);
      }}>
        New game
      </button>
    </>
  );
}

export function Avalanche(): ReactElement {
  const [mode, setMode] = useState<Mode>('chain');
  return (
    <Room room="avalanche" lede="Mancala where one pick can keep going.">
      <Pills
        label="Mode"
        options={[
          { value: 'chain', label: 'Daily Chain' },
          { value: 'practice', label: 'Practice' },
        ]}
        value={mode}
        onChange={setMode}
      />
      <Section>{mode === 'chain' ? <DailyChain /> : <Practice />}</Section>
      <details className="ac-fold">
        <summary>How it plays</summary>
        {RULES}
      </details>
    </Room>
  );
}
