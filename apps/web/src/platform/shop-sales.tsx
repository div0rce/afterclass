'use client';

// apps/web — a shop's two numbers on its own page (docs/SPONSORS.md §19): deals students activated, and
// sales its register rang up with the Afterclass discount. They are counted by different things and
// are never added together. Under them, the one thing to do about the register.
import './shop-sales.css';
import type { ReactElement } from 'react';
import { platform } from '@quad/core';

const MONTH = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const monthName = (month: string): string => MONTH.format(new Date(`${month}-15T00:00:00Z`));
const count = (n: number): string => n.toLocaleString('en-US');
const sold = (s: platform.RegisterSales): string => `${s.orders === 1 ? 'sale' : 'sales'}, ${platform.salesDollars(s.cents)}`;

/** What the owner is told about their register, and the key that does something about it. */
export function registerAsk(r: platform.ShopRegister): { readonly say: string; readonly key: string | null } {
  const name = platform.REGISTER_LABEL[r.kind];
  switch (r.state) {
    case 'off':
      return { say: `See what they spend. Connect ${name} once and it counts itself.`, key: `Connect ${name}` };
    case 'no_discount':
      return { say: `Last step: in ${name}, make a discount named ${platform.REGISTER_DISCOUNT}. Your cashier taps it for each deal.`, key: null };
    case 'lost':
      return { say: `${name} signed us out.`, key: `Connect ${name} again` };
    case 'on':
      return { say: '', key: null };
  }
}

/** What an owner back from the register's own page is told when it did not connect. */
export function registerSaid(came: string): string {
  if (came === 'no') return 'Not connected. You can do it any time.';
  if (came === 'taken') return 'That account already counts for another shop here. Connect this shop’s own.';
  return 'That did not go through. Try connecting again.';
}

export function ShopSales({ months, register, busy, onConnect, onDisconnect }: {
  readonly months: readonly platform.ShopMonth[];
  readonly register: platform.ShopRegister | null;
  readonly busy: boolean;
  readonly onConnect: () => void;
  readonly onDisconnect: () => void;
}): ReactElement | null {
  const [now, before] = months;
  if (!now) return null;
  const ask = register ? registerAsk(register) : null;
  return (
    <section className="shs" aria-label="Your numbers">
      <h2 className="shs-month">{monthName(now.month)}</h2>
      <dl className="shs-pair">
        <div className="shs-slip" data-kind="activated">
          <dt>{now.activated === 1 ? 'deal activated' : 'deals activated'}</dt>
          <dd>{count(now.activated)}</dd>
        </div>
        {now.sales ? (
          <div className="shs-slip" data-kind="sold">
            <dt>{sold(now.sales)}</dt>
            <dd>{count(now.sales.orders)}</dd>
          </div>
        ) : null}
      </dl>
      {before ? (
        <p className="shs-before">
          {monthName(before.month)}: {count(before.activated)} activated{before.sales ? `, ${count(before.sales.orders)} ${sold(before.sales)}` : ''}
        </p>
      ) : null}
      {ask?.say ? <p className="shs-say">{ask.say}</p> : null}
      {ask?.key ? (
        <button type="button" className="ac-btn ac-btn--wide" disabled={busy} onClick={onConnect}>
          {ask.key}
        </button>
      ) : null}
      {register && register.state !== 'off' ? (
        <button type="button" className="shs-quiet" disabled={busy} onClick={onDisconnect}>
          Disconnect {platform.REGISTER_LABEL[register.kind]}
        </button>
      ) : null}
    </section>
  );
}
