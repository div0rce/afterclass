'use client';

// The shop: spend tickets on things to wear, for your room, and on streak freezes. One screen of shelves
// (platform/shopfront.tsx) and the tray a thing comes up on (platform/shop-tray.tsx).
import { useEffect, useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { useApi } from '@/platform/api';
import { usePlayer } from '@/platform/player';
import { ShopTray } from '@/platform/shop-tray';
import { ShopRow } from '@/platform/shop-row';
import { Bare, Store, askedFor } from '@/platform/shopfront';
import { useReport } from '@/platform/social';
import { roomStyle } from '@/platform/ui';

export default function ShopPage(): ReactElement {
  const { player, refresh } = usePlayer();
  const shop = useApi<platform.ShopResponse>('/api/v1/shop');
  const wallet = useApi<platform.WalletResponse>(player ? '/api/v1/wallet' : null);
  const streak = useApi<platform.StreakResponse>(player ? '/api/v1/streak' : null);
  const [open, setOpen] = useState<string | null>(null);
  const reporting = useReport();
  // Read the clock once: "2 days left" stays put while the page is open.
  const [now] = useState(() => Date.now());

  // Anything locked elsewhere leads to its own shelf here (`/shop#<item>`), and the ice on the streak card
  // to the freeze. Read once the shelves are in: what is not sold opens the shop and nothing more.
  const [asked, setAsked] = useState<ReturnType<typeof askedFor>>(null);
  const stocked = shop.data?.items;
  useEffect(() => {
    if (!stocked) return undefined;
    const look = (): void => {
      const found = askedFor(window.location.hash, stocked);
      if (!found) return;
      setAsked(found);
      if (found.item) setOpen(found.item);
    };
    const frame = requestAnimationFrame(look);
    window.addEventListener('hashchange', look);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('hashchange', look);
    };
    // Once: a purchase reloads the shelves, and must not open the same thing again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stocked === undefined || stocked === null]);

  const changed = (): void => {
    shop.reload();
    wallet.reload();
    streak.reload();
    void refresh();
  };

  const items = shop.data?.items ?? [];
  const freeze = streak.data ? { price: streak.data.freezePrice, held: streak.data.freezes, max: streak.data.maxFreezes } : null;
  return (
    <div className="sp" style={roomStyle('shop')}>
      <title>Shop · Afterclass</title>
      <h1 className="ac-sr">Shop</h1>
      <ShopRow here="shop" />
      {shop.data === undefined ? (
        <Bare />
      ) : shop.data === null ? (
        <Bare line={shop.error || "The shop didn't open."} onRetry={shop.reload} />
      ) : items.length === 0 && !freeze ? (
        <Bare line="Being stocked. Come back soon." />
      ) : (
        <Store items={items} freeze={freeze} player={player ?? null} tickets={player ? (wallet.data?.balance ?? player.tickets) : null} now={now} show={asked?.aisle ?? null} onOpen={setOpen} />
      )}
      {open ? (
        <ShopTray
          key={open}
          open={open}
          items={items}
          freeze={freeze}
          player={player ?? null}
          wallet={wallet.data ?? null}
          now={now}
          onClose={() => setOpen(null)}
          onChange={changed}
          onReport={(item) => reporting.report('item', item.id, item.name)}
        />
      ) : null}
      {reporting.dialog}
    </div>
  );
}
