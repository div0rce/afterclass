'use client';

// apps/web — what the shop and the locker share: an item on a tile, the word for its rarity, and a
// player card drawn large enough to try things on.
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import type { art, platform } from '@quad/core';
import { Avatar, ItemArt, Pixels } from './pixels';

export const KIND_LABEL: Readonly<Record<art.ItemKind, string>> = {
  avatar: 'Avatar',
  frame: 'Frame',
  banner: 'Banner',
  title: 'Title',
  collectible: 'Collectible',
  emblem: 'Crew emblem',
  reticle: 'Quad reticle',
  furniture: 'Furniture',
  wall: 'Wall piece',
  floor: 'Floor',
  wallpaper: 'Wallpaper',
};

/** The kinds in the order shelves and the locker show them, named in the plural. */
export const KINDS: ReadonlyArray<{ readonly value: art.ItemKind; readonly label: string }> = [
  { value: 'frame', label: 'Frames' },
  { value: 'banner', label: 'Banners' },
  { value: 'title', label: 'Titles' },
  { value: 'reticle', label: 'Reticles' },
  { value: 'emblem', label: 'Emblems' },
  { value: 'collectible', label: 'Collectibles' },
  { value: 'furniture', label: 'Furniture' },
  { value: 'wall', label: 'Wall pieces' },
  { value: 'floor', label: 'Floors' },
  { value: 'wallpaper', label: 'Wallpaper' },
];

/** How a thing in the locker was come by, from its `source`. */
export const HOW: Readonly<Record<string, string>> = { purchase: 'Bought', reward: 'Earned', grant: 'A gift', creator: 'Made by you' };

/** Kinds that are owned but not worn, and what happens with them instead. */
export const NOT_WORN: Readonly<Partial<Record<art.ItemKind, string>>> = {
  emblem: 'A crew flies an emblem. If you lead one, choose it on the crew page.',
  collectible: 'Collectibles are for keeping. Pin them to the board in your room.',
  furniture: 'Furniture goes in your room.',
  wall: 'Wall pieces hang in your room.',
  floor: 'Floors are laid in your room.',
  wallpaper: 'Wallpaper goes up in your room.',
};

/** What stands before a ledger line's memo, by its kind. */
export const LEDGER: Readonly<Record<string, string>> = {
  'shop.purchase': 'Bought',
  'shop.refund': 'Refund:',
  'creator.sale': 'Sold',
  'guild.create': 'Started the crew',
  achievement: 'Unlocked',
  adjustment: 'Adjustment:',
};

/** What a ledger line was, in a player's words (`Entry.words` in apps/ios/Afterclass/Locker.swift says the same). */
export function lineTitle(line: Pick<platform.LedgerLine, 'kind' | 'memo'>): string {
  const memo = line.memo ?? '';
  if (line.kind === 'phone.verified') return 'Verified your phone';
  if (line.kind === 'adjustment' && !memo) return 'Adjustment';
  const before = LEDGER[line.kind];
  // An entry with no words of its own never shows its internal key.
  return before ? `${before} ${memo}` : memo || 'Tickets';
}

export type Shelf = platform.ShopShelf | 'all';

export const SHELF_LABEL: Readonly<Record<Shelf, string>> = {
  all: 'Everything',
  featured: 'Featured',
  new: 'New',
  limited: 'Limited',
  community: 'Made by students',
  game: 'Game skins',
  profile: 'Profile',
  guild: 'Crew',
  collectibles: 'Collectibles',
};
/** Shelves in the order they are offered. Featured items have the window to themselves. */
export const SHELVES: readonly Shelf[] = ['all', 'new', 'limited', 'profile', 'game', 'guild', 'collectibles', 'community'];

/** Rarity is said in a word and echoed in a color, never color alone. Unknown words read as common. */
export const RARITY: Readonly<Record<string, { readonly label: string; readonly color: string }>> = {
  common: { label: 'Common', color: '#a3a8c8' },
  uncommon: { label: 'Uncommon', color: '#3ddc84' },
  rare: { label: 'Rare', color: '#51e9f4' },
  epic: { label: 'Epic', color: '#c77dff' },
  legendary: { label: 'Legendary', color: '#ffd635' },
};

export function rarityOf(rarity: string): { readonly label: string; readonly color: string } {
  return RARITY[rarity] ?? { label: 'Common', color: '#a3a8c8' };
}

interface Wearable {
  readonly kind: art.ItemKind;
  readonly art: art.ItemArt;
}

/** A card (and banner) as it would look with this item on. Kinds that are not worn change nothing. */
export function wearing(
  card: platform.PlayerCard,
  banner: art.ItemArt | undefined,
  item: Wearable,
): { readonly card: platform.PlayerCard; readonly banner: art.ItemArt | undefined } {
  if (item.kind === 'frame') return { card: { ...card, frame: item.art }, banner };
  if (item.kind === 'title' && item.art.type === 'title') return { card: { ...card, title: item.art.text }, banner };
  if (item.kind === 'banner') return { card, banner: item.art };
  return { card, banner };
}

/** A player card at full size: banner, their face in its frame, name, title and guild tag. */
export function BigCard({ card, banner, caption }: { readonly card: platform.PlayerCard; readonly banner?: art.ItemArt | undefined; readonly caption?: string }): ReactElement {
  return (
    <figure className="wr-card">
      {/* A drawn banner fills the strip and crops, the way a profile flies it. */}
      <div className="wr-card-banner" {...(banner?.type === 'pixels' ? { style: { background: banner.palette[0] ?? '#141838' } } : {})}>
        {banner?.type === 'pixels' ? <Pixels art={banner} cover /> : banner ? <ItemArt art={banner} /> : null}
      </div>
      <div className="wr-card-body">
        <Avatar card={card} size={84} />
        <div className="wr-card-text">
          <strong>
            {card.displayName ?? `@${card.handle}`}
            {card.guildTag ? <span className="ac-tag" title={`Crew tag: ${card.guildTag}`}>{card.guildTag}</span> : null}
          </strong>
          {card.displayName ? <span className="ac-dim">@{card.handle}</span> : null}
          {card.title ? <span className="ac-title">{card.title}</span> : null}
        </div>
      </div>
      {caption ? <figcaption>{caption}</figcaption> : null}
    </figure>
  );
}

/** An item on a tile. The whole tile is one button; `children` is the line under the name. */
export function Tile({
  item,
  onClick,
  pressed,
  children,
}: {
  readonly item: Wearable & { readonly name: string; readonly rarity: string };
  readonly onClick?: () => void;
  /** For a tile that toggles (worn or not). */
  readonly pressed?: boolean;
  readonly children?: ReactNode;
}): ReactElement {
  const rarity = rarityOf(item.rarity);
  const inner = (
    <>
      <span className={`wr-art wr-art--${item.kind}`}>
        <ItemArt art={item.art} />
      </span>
      <span className="wr-tile-text">
        <span className="wr-rarity">{rarity.label}</span>
        <span className="wr-name">{item.name}</span>
        {children ? <span className="wr-line">{children}</span> : null}
      </span>
    </>
  );
  const style = { '--rarity': rarity.color } as CSSProperties;
  return onClick ? (
    <button type="button" className="wr-tile" style={style} onClick={onClick} {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}>
      {inner}
    </button>
  ) : (
    <div className="wr-tile" style={style}>
      {inner}
    </div>
  );
}
