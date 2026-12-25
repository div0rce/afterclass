'use client';

// The locker: what you own, what everyone sees you wearing, and where your tickets came from and went.
import '@/platform/shop.css';
import '@/platform/locker.css';
import { useState, type ReactElement } from 'react';
import Link from 'next/link';
import type { art, platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { Sprite } from '@/platform/pixels';
import { usePlayer } from '@/platform/player';
import { Empty, Gate, Notice, Pills, Room, Section, Tickets } from '@/platform/ui';
import { BigCard, KIND_LABEL, KINDS, Tile, wearing } from '@/platform/wardrobe';


const HOW: Readonly<Record<string, string>> = { purchase: 'Bought', reward: 'Earned', grant: 'A gift', creator: 'Made by you' };

/** Kinds that are owned but not worn here, and what happens with them instead. */
const NOT_WORN: Readonly<Partial<Record<art.ItemKind, string>>> = {
  emblem: 'A crew flies an emblem. If you lead one, choose it on the crew page.',
  collectible: 'Collectibles are for keeping. Pin them to the board in your room.',
  furniture: 'Furniture goes in your room.',
  wall: 'Wall pieces hang in your room.',
  floor: 'Floors are laid in your room.',
  wallpaper: 'Wallpaper goes up in your room.',
};

const day = (at: string): string => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const moment = (at: string): string => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** A change the player just made, shown before the server has answered. */
interface Pending {
  readonly slot: string;
  readonly item: platform.LockerItem | null;
}

/** The card without whatever sits in `slot`. */
function without(card: platform.PlayerCard, banner: art.ItemArt | undefined, slot: string): { card: platform.PlayerCard; banner: art.ItemArt | undefined } {
  const { frame, title, ...rest } = card;
  return {
    card: { ...rest, ...(frame && slot !== 'frame' ? { frame } : {}), ...(title && slot !== 'title' ? { title } : {}) },
    banner: slot === 'banner' ? undefined : banner,
  };
}

/** What a ledger line was, in a player's words. */
function lineTitle(line: platform.LedgerLine): string {
  const memo = line.memo ?? '';
  if (line.kind === 'shop.purchase') return `Bought ${memo}`;
  if (line.kind === 'shop.refund') return `Refund: ${memo}`;
  if (line.kind === 'creator.sale') return `Sold ${memo}`;
  if (line.kind === 'guild.create') return `Started the crew ${memo}`;
  if (line.kind === 'achievement') return `Unlocked ${memo}`;
  if (line.kind === 'adjustment') return memo ? `Adjustment: ${memo}` : 'Adjustment';
  if (line.kind === 'phone.verified') return 'Verified your phone';
  // An entry with no words of its own never shows its internal key.
  return memo || 'Tickets';
}

function History(): ReactElement {
  const wallet = useApi<platform.WalletResponse>('/api/v1/wallet');
  const first = useApi<platform.WalletHistoryResponse>('/api/v1/wallet/history?limit=10');
  const [more, setMore] = useState<{ readonly lines: readonly platform.LedgerLine[]; readonly next: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lines = [...(first.data?.data ?? []), ...(more?.lines ?? [])];
  const next = more ? more.next : (first.data?.page.nextCursor ?? null);

  async function loadMore(): Promise<void> {
    if (!next) return;
    setBusy(true);
    setError('');
    const res = await api<platform.WalletHistoryResponse>('GET', `/api/v1/wallet/history?limit=10&before=${encodeURIComponent(next)}`);
    setBusy(false);
    if (res.ok && res.data) setMore({ lines: [...(more?.lines ?? []), ...res.data.data], next: res.data.page.nextCursor });
    else setError(res.message);
  }

  return (
    <Section
      title="Ticket history"
      action={
        wallet.data ? (
          <span className="lk-today">
            <Tickets amount={wallet.data.balance} />
            <span>
              {wallet.data.today.earned} of {wallet.data.today.cap} earned by playing today
            </span>
          </span>
        ) : null
      }
    >
      <Gate loading={first.data === undefined} error={first.error} bones={['rows 5 58']}>
        {lines.length === 0 ? (
          <Empty icon="ticket" title="No tickets yet" action={<Link className="ac-btn" href="/arcade">Find a game</Link>}>
            Play a game to earn your first tickets. Everything you earn and spend is listed here.
          </Empty>
        ) : (
          <>
            <ol className="ac-rows lk-history">
              {lines.map((line) => (
                <li key={line.id} className="ac-row">
                  <span className="lk-what">
                    <strong>{lineTitle(line)}</strong>
                    <span className="ac-dim ac-small">{moment(line.at)}</span>
                  </span>
                  <span className="ac-row-end lk-sum">
                    <span className={line.amount > 0 ? 'lk-in' : 'lk-out'}>
                      <Tickets amount={line.amount} sign />
                    </span>
                    <span className="ac-dim ac-small">Balance {line.balance.toLocaleString('en-US')}</span>
                  </span>
                </li>
              ))}
            </ol>
            {error ? <Notice tone="bad">{error}</Notice> : null}
            {next ? (
              <div className="ac-actions">
                <button type="button" className="ac-btn ac-btn--quiet" onClick={() => void loadMore()} disabled={busy}>
                  {busy ? 'Loading…' : 'Load more'}
                </button>
              </div>
            ) : null}
          </>
        )}
      </Gate>
    </Section>
  );
}

export default function LockerPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const loaded = useApi<platform.LockerResponse>(player ? '/api/v1/locker' : null);
  // The server's answer to the last change replaces what was loaded.
  const [answer, setAnswer] = useState<platform.LockerResponse | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [kind, setKind] = useState<art.ItemKind>('frame');
  const [error, setError] = useState('');
  const locker = answer ?? loaded.data ?? null;

  async function toggle(item: platform.LockerItem, on: boolean): Promise<void> {
    if (!item.slot || pending) return;
    setError('');
    setPending({ slot: item.slot, item: on ? item : null }); // the card changes at once
    const path = `/api/v1/locker/equipped/${encodeURIComponent(item.slot)}`;
    const res = on ? await api<platform.LockerResponse>('PUT', path, { itemId: item.id }) : await api<platform.LockerResponse>('DELETE', path);
    setPending(null);
    if (res.ok && res.data) {
      setAnswer(res.data);
      void refresh(); // the face in the top bar is the same card
    } else {
      setError(res.message);
    }
  }

  const wornIn = (slot: string): string | undefined => (pending?.slot === slot ? pending.item?.id : locker?.equipped[slot]);
  const shown = !locker
    ? null
    : !pending
      ? { card: locker.card, banner: locker.banner }
      : pending.item
        ? wearing(locker.card, locker.banner, pending.item)
        : without(locker.card, locker.banner, pending.slot);
  const owned = locker ? locker.items[kind] : [];
  const worn = locker ? Object.values(locker.items).flat().filter((item) => item.slot && wornIn(item.slot) === item.id) : [];

  return (
    <Room room="locker" lede="What you own, and what everyone sees you wearing.">
      <Gate loading={player === undefined || (player !== null && loaded.data === undefined)} error={loaded.error} signedOut={player === null}>
        {locker && shown ? (
          <>
            <Section
              title="Your card"
              action={
                <Link className="ac-btn ac-btn--small ac-btn--quiet" href="/character">
                  Style your character
                </Link>
              }
            >
              <div className="lk-top">
                <BigCard card={shown.card} banner={shown.banner} caption="This is how other players see you." />
                <div className="ac-card">
                  <h3>Wearing now</h3>
                  {worn.length === 0 ? (
                    <p className="ac-dim">Nothing yet. Pick something below to put it on.</p>
                  ) : (
                    <ul className="lk-worn">
                      {worn.map((item) => (
                        <li key={item.id}>
                          <span>
                            <span className="ac-dim ac-small">{KIND_LABEL[item.kind]}</span>
                            <strong>{item.name}</strong>
                          </span>
                          <button type="button" className="ac-btn ac-btn--quiet ac-btn--small" onClick={() => void toggle(item, false)}>
                            Take off
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </Section>

            <Section title="What you own">
              <Pills label="Kinds of item" options={KINDS} value={kind} onChange={setKind} />
              {error ? <Notice tone="bad">{error}</Notice> : null}
              {NOT_WORN[kind] && owned.length > 0 ? <p className="ac-dim">{NOT_WORN[kind]}</p> : null}
              {owned.length === 0 ? (
                <Empty icon="chest" title={`No ${KINDS.find((tab) => tab.value === kind)?.label.toLowerCase() ?? 'items'} yet`} action={<Link className="ac-btn" href="/shop">Go to the shop</Link>}>
                  What you buy or earn shows up here.
                </Empty>
              ) : (
                <ul className="wr-grid">
                  {owned.map((item) => {
                    const on = item.slot !== undefined && wornIn(item.slot) === item.id;
                    return (
                      <li key={item.id}>
                        <Tile item={item} {...(item.slot ? { onClick: () => void toggle(item, !on), pressed: on } : {})}>
                          {on ? (
                            <span className="lk-on">
                              <Sprite name="check" size={14} /> Wearing
                            </span>
                          ) : (
                            <span className="ac-dim">
                              {HOW[item.source] ?? 'Yours'} · {day(item.at)}
                            </span>
                          )}
                        </Tile>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Section>

            <History />
          </>
        ) : null}
      </Gate>
    </Room>
  );
}
