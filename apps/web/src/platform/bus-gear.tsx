'use client';

// apps/web — what a player has earned in Last Bus (docs/LAST_BUS.md §3): the line with how far they got
// on it, and the shelf of upgrades with their real prices. Nothing here is for sale: the only coins are
// the ones this game's runs brought in.
import type { ReactElement } from 'react';
import { bus, runs } from '@quad/core';

const SHOP = bus.RULES.shop as runs.Shop<bus.State>;
const many = (n: number): string => n.toLocaleString('en-US');

/** What each upgrade is called and does, in the fewest words. */
export const GEAR: Readonly<Record<bus.Gear, { readonly name: string; readonly does: string; readonly art: ReactElement }>> = {
  arms: {
    name: 'Arms', does: 'Shove harder',
    art: <><path d="M6 27V15c0-3 2-5 5-5h12c3 0 5 2 5 5v8c0 4-3 7-7 7h-8" fill="#f2c9a1" /><path d="M11 10v9M16 10v9M21 10v9" fill="none" /><path d="M4 27h11v5H4z" fill="var(--lb-campus)" /></>,
  },
  bag: {
    name: 'Bag', does: 'Hit more people',
    art: <><path d="M12 8c0-5 8-5 8 0" fill="none" /><path d="M6 15c0-4 3-7 7-7h6c4 0 7 3 7 7v14H6z" fill="#37c8ab" /><path d="M10 20h12v9H10z" fill="#f7f4ea" /><path d="M10 14h12" fill="none" /></>,
  },
  shoes: {
    name: 'Shoes', does: 'Walk faster',
    art: <><path d="M4 11h9l6 7 7 2c3 1 4 3 4 6H4z" fill="#ffcf40" /><path d="M4 26h26v4H4z" fill="#f7f4ea" /><path d="M14 17l4-3M18 20l4-3" fill="none" /></>,
  },
  nerve: {
    name: 'Nerve', does: 'Lose it sooner',
    art: <><circle cx="16" cy="19" r="11" fill="#ff7a59" /><path d="M9 15l5 2M23 15l-5 2" fill="none" /><ellipse cx="16" cy="24" rx="4" ry="3" fill="#5b1420" /><path d="M8 7c-2-2 1-3-1-5M16 6c-2-2 1-3-1-5M24 7c-2-2 1-3-1-5" fill="none" /></>,
  },
};

/** The stops as a strip: how far this run got, and the furthest yet. */
export function LineStrip({ at, best }: { readonly at: number; readonly best: number }): ReactElement {
  const end = bus.LINE.length;
  return (
    <p className="lb-line" role="img" aria-label={`${at} of ${end} stops${best > at ? `. Your furthest is ${best}` : ''}`}>
      {bus.LINE.map((l, i) => (
        <i key={l.name} {...(i < at ? { 'data-on': '' } : {})} {...(i === best - 1 ? { 'data-best': '' } : {})} />
      ))}
    </p>
  );
}

/** How much more the next upgrade in reach takes, or null when one can be had now or none is left. */
export function toGo(gear: runs.Gear): { readonly id: bus.Gear; readonly more: number } | null {
  const next = bus.SHOP.flatMap(({ id }) => {
    const cost = runs.nextCost(SHOP, gear.kit, id);
    return cost === null ? [] : [{ id, more: cost - gear.coins }];
  }).sort((a, b) => a.more - b.more)[0];
  return next && next.more > 0 ? next : null;
}

export function Shelf({ gear, busy, onBuy }: { readonly gear: runs.Gear; readonly busy: string | null; readonly onBuy: (id: bus.Gear) => void }): ReactElement {
  const near = toGo(gear);
  return (
    <section className="lb-shelf" aria-label="Upgrades">
      <h2>
        <span className="lb-coin" aria-hidden="true" />
        <b>{many(gear.coins)}</b>
        <span className="ac-sr"> coins</span>
        {near ? <small>{`${many(near.more)} more for ${GEAR[near.id].name}`}</small> : null}
      </h2>
      <ul>
        {bus.SHOP.map(({ id, costs }) => {
          const has = gear.kit[id] ?? 0;
          const cost = runs.nextCost(SHOP, gear.kit, id);
          const can = cost !== null && gear.coins >= cost;
          const { name, does, art } = GEAR[id];
          return (
            <li key={id}>
              <button type="button" disabled={!can || busy !== null} data-item={id} {...(can ? { 'data-can': '' } : {})} aria-label={`${name}. ${does}. Level ${has} of ${costs.length}. ${cost === null ? 'Full' : `${many(cost)} coins`}`} onClick={() => onBuy(id)}>
                <svg viewBox="0 0 34 34" width="40" height="40" aria-hidden="true">{art}</svg>
                <strong>{name}</strong>
                <span>{does}</span>
                <span className="lb-pips" aria-hidden="true">
                  {costs.map((c, i) => (
                    <i key={c} {...(i < has ? { 'data-on': '' } : {})} />
                  ))}
                </span>
                <em>{cost === null ? 'Full' : <><span className="lb-coin" aria-hidden="true" />{many(cost)}</>}</em>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
