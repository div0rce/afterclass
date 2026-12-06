'use client';

// apps/web — the invite room. The promise is the same in every game: "Invite three friends. Unlock
// a reward." Sharing happens in the player's own apps (the share sheet, messages, the clipboard):
// Afterclass never asks for a contact and never sends anything itself.
import './invite.css';
import { useState, useSyncExternalStore, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from './api';
import { Avatar, ItemArt, Sprite } from './pixels';
import { usePlayer } from './player';
import { countShare } from './share';
import { Socials } from './socials';
import { Empty, Gate, Notice, Pills, PlayerChip, Room, Section, Tickets } from './ui';

type Invites = platform.InvitesResponse;
type Game = NonNullable<Invites['game']>;

const never = (): (() => void) => () => undefined;

/** A link and the three ways to hand it over: the share sheet, a text message, the clipboard. */
export function ShareLink({ link, message, surface }: { readonly link: string; readonly message: string; readonly surface: platform.ShareSurface }): ReactElement {
  // Only the browser knows; the server says no so the first paint matches.
  const canShare = useSyncExternalStore(never, () => typeof navigator.share === 'function', () => false);
  const [copied, setCopied] = useState<boolean | null>(null);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      countShare(surface);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="inv-share">
      <input className="ac-input inv-link" readOnly value={link} aria-label="Your invite link" onFocus={(e) => e.currentTarget.select()} />
      <div className="inv-actions">
        {canShare ? (
          // Dismissing the share sheet rejects the promise; that is not an error, and not a share.
          <button
            type="button"
            className="ac-btn"
            onClick={() =>
              void navigator
                .share({ text: message, url: link })
                .then(() => countShare(surface))
                .catch(() => undefined)
            }
          >
            Share
          </button>
        ) : null}
        {/* Opens the phone's own messages with the text ready. The player picks who, and sends it. */}
        <a className={canShare ? 'ac-btn ac-btn--quiet' : 'ac-btn'} href={`sms:?&body=${encodeURIComponent(`${message} ${link}`)}`} onClick={() => countShare(surface)}>
          Text a friend
        </a>
        <button type="button" className="ac-btn ac-btn--quiet" onClick={() => void copy()}>
          {copied ? <Sprite name="check" size={16} /> : null}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {copied === false ? <Notice tone="bad">Could not copy. Press and hold the link to copy it yourself.</Notice> : null}
      <span className="ac-sr" role="status">
        {copied ? 'Link copied.' : ''}
      </span>
    </div>
  );
}

/** Three seats. A friend takes one when they follow the link, and fills it when they play. */
function Slots({ game, friends }: { readonly game: Game; readonly friends: Invites['friends'] }): ReactElement {
  const played = friends.filter((f) => f.season === 'played');
  const waiting = friends.filter((f) => f.season === 'waiting');
  return (
    <ol className="inv-slots">
      {Array.from({ length: game.goal }, (_, seat) => {
        const filled = seat < game.have;
        const friend = filled ? played[seat] : waiting[seat - game.have];
        const state = filled ? 'played' : friend ? 'waiting' : 'open';
        return (
          <li key={seat} className={`inv-slot inv-slot--${state}`}>
            {friend ? (
              <Avatar card={friend.card} size={56} />
            ) : (
              <span className="inv-slot-face">
                <Sprite name={filled ? 'check' : 'plus'} size={24} />
              </span>
            )}
            <strong>{friend ? `@${friend.card.handle}` : filled ? 'A friend' : 'Open seat'}</strong>
            {state === 'open' ? null : <span className="inv-slot-state">{state === 'played' ? 'Playing' : 'Yet to play'}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function Goal({ game, friends }: { readonly game: Game; readonly friends: Invites['friends'] }): ReactElement {
  return (
    <section className="ac-card inv-goal" aria-label={`${game.name}: ${Math.min(game.have, game.goal)} of ${game.goal} friends`}>
      <div className="inv-goal-head">
        <h2>{game.name}</h2>
        <span className="inv-count">
          {Math.min(game.have, game.goal)} of {game.goal}
        </span>
      </div>
      <Slots game={game} friends={friends} />
      <p className={game.unlocked ? 'inv-unlock inv-unlock--done' : 'inv-unlock'}>
        <Sprite name={game.unlocked ? 'check' : 'lock'} size={18} />
        <span>{game.unlocked ? 'Unlocked:' : 'Unlocks:'}</span>
        <Tickets amount={game.reward.tickets} sign />
        <span>
          and {game.reward.label} in {game.name}
        </span>
      </p>
      <p className="ac-dim ac-small">
        {game.open
          ? 'A friend counts when they follow your link and then play, new to Afterclass or not. The seats empty again every season.'
          : `${game.name} is between seasons. Your link starts counting when the next one opens.`}
      </p>
    </section>
  );
}

function Track({ invites }: { readonly invites: Invites }): ReactElement {
  const { lifetime, milestones } = invites;
  return (
    <Section title="Lifetime track">
      <div className="ac-card">
        <p className="inv-tally">
          <strong>{lifetime.qualified}</strong> {lifetime.qualified === 1 ? 'friend' : 'friends'} joined Afterclass through you
          {lifetime.waiting > 0 ? <span className="ac-dim"> · {lifetime.waiting} yet to play</span> : null}
        </p>
        <ol className="inv-track">
          {milestones.map((m) => (
            <li key={m.count} className={m.reached ? 'inv-stop is-lit' : 'inv-stop'}>
              <span className="inv-node" aria-hidden="true">
                {m.reached ? <Sprite name="check" size={20} /> : m.count}
              </span>
              <span className="inv-prize">
                <span className="inv-prize-at">
                  {m.count} {m.count === 1 ? 'friend' : 'friends'}
                  {m.reached ? <span className="ac-sr"> (reached)</span> : null}
                </span>
                <Tickets amount={m.tickets} sign />
                {m.item ? (
                  <span className="inv-item">
                    {/* A title is its own words; drawn this small it would only repeat them, cut short. */}
                    {m.item.art.type === 'title' ? null : (
                      <span className="inv-item-art">
                        <ItemArt art={m.item.art} />
                      </span>
                    )}
                    {m.item.name}
                    <span className="ac-dim ac-small">{m.item.kind}</span>
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
        <p className="ac-dim ac-small inv-each">
          Every new player who joins through your link and plays: <Tickets amount={lifetime.perFriend} sign /> for you, <Tickets amount={lifetime.welcome} sign /> for them.
        </p>
      </div>
    </Section>
  );
}

function Friends({ invites }: { readonly invites: Invites }): ReactElement {
  const game = invites.game?.name ?? 'the game';
  return (
    <Section title="Friends you brought in">
      {invites.friends.length === 0 ? (
        <Empty icon="mail" title="Nobody yet">
          Friends appear here once they follow your link and sign in.
        </Empty>
      ) : (
        <ul className="ac-rows">
          {invites.friends.map((f) => {
            const hasPlayed = f.lifetime === 'played' || f.season === 'played';
            const how = f.lifetime ? 'New to Afterclass' : `Joined you in ${game}`;
            return (
              <li key={f.card.handle} className="ac-row">
                <PlayerChip card={f.card} sub={how} />
                <span className="ac-row-end">
                  <span className={hasPlayed ? 'inv-badge inv-badge--played' : 'inv-badge'}>{hasPlayed ? 'Playing' : 'Yet to play'}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function YourLink({ invites }: { readonly invites: Invites }): ReactElement {
  const { links, game } = invites;
  const [which, setWhich] = useState<'game' | 'platform'>(links.game ? 'game' : 'platform');
  const useGame = which === 'game' && links.game !== undefined;
  const link = useGame ? (links.game as string) : links.platform;
  const name = game?.name ?? 'the game';
  return (
    <Section title="Your link">
      <div className="ac-card">
        {links.game ? (
          <Pills
            label="Which link to share"
            value={which}
            onChange={setWhich}
            options={[
              { value: 'game', label: `${name} link` },
              { value: 'platform', label: 'Afterclass link' },
            ]}
          />
        ) : null}
        <p className="ac-dim">
          {useGame
            ? `Drops a friend straight into ${name}. Fills a seat above, and moves your lifetime track when they are new.`
            : 'Brings a friend to Afterclass itself. Moves your lifetime track when they are new and play any game.'}
        </p>
        <ShareLink key={link} link={link} surface="invite" message={useGame ? `Play ${name} with me on Afterclass:` : 'Come play on Afterclass with me:'} />
        <p className="ac-dim ac-small">Sharing is up to you. Nothing in any game is locked behind it, and we never see your contacts.</p>
        <Socials />
      </div>
    </Section>
  );
}

export function Invite(): ReactElement {
  const { player } = usePlayer();
  const invites = useApi<Invites>(player ? '/api/v1/invites' : null);
  const data = invites.data;
  return (
    <Room room="invite" title="Invite three friends." lede="Unlock a reward. Every game.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={invites.error}>
        {data ? (
          <>
            {data.game ? <Goal game={data.game} friends={data.friends} /> : null}
            <div className="ac-cols ac-cols--even">
              <YourLink invites={data} />
              <Track invites={data} />
            </div>
            <Friends invites={data} />
          </>
        ) : null}
      </Gate>
    </Room>
  );
}
