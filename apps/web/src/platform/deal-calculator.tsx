'use client';

// apps/web — the shop deal calculator (docs/SPONSORS.md §8.3). An owner moves three controls and reads
// one line: the percent off and the smallest order it should need. The picture is that line's reason:
// an order today and an order with the deal, stacked to scale on the counter, so the part the shop
// keeps can be compared by eye. Nothing typed here leaves the page except in the email the owner sends.
import './deal-calculator.css';
import { useId, useState } from 'react';
import type { ReactElement } from 'react';
import { platform } from '@quad/core';
import { useApi } from './api';
import { PARTNER_CONTACT } from './partners';
import { roomStyle } from './ui';

const { SHOP_DEAL_INPUTS } = platform;

/** Dollars as a menu writes them: whole when they are whole. */
export const dollars = (cents: number): string => `$${cents % 100 === 0 ? cents / 100 : (cents / 100).toFixed(2)}`;

const dealText = (offPct: number, minimumCents: number): string => `${offPct}% off ${dollars(minimumCents)} or more`;

function Stack({ order, tallest, says }: { readonly order: platform.ShopDealOrder; readonly tallest: number; readonly says: string }): ReactElement {
  const share = (cents: number) => ({ height: `${(cents / tallest) * 100}%` });
  return (
    <div className="sdl-order">
      <div className="sdl-stack" aria-hidden="true">
        {order.offCents > 0 ? <i data-part="off" style={share(order.offCents)} /> : null}
        <i data-part="food" style={share(order.foodCents)} />
        <i data-part="keep" style={share(order.keepCents)} />
      </div>
      <p className="sdl-keeps">
        <span>{says}</span>
        <b>{dollars(order.keepCents)}</b>
      </p>
    </div>
  );
}

function Control({
  label,
  value,
  shown,
  range,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly shown: string;
  readonly range: { readonly min: number; readonly max: number; readonly step: number };
  readonly onChange: (value: number) => void;
}): ReactElement {
  const id = useId();
  return (
    <div className="sdl-control">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{shown}</output>
      <input id={id} type="range" min={range.min} max={range.max} step={range.step} value={value} aria-valuetext={shown} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

/** The calculator, given the plan's prices. No price from Stripe, no line about what the plan costs. */
export function DealCalculator({ prices }: { readonly prices: platform.PlanPricesResponse | null | undefined }): ReactElement {
  const [usualCents, setUsual] = useState<number>(SHOP_DEAL_INPUTS.usualCents.start);
  const [foodPct, setFood] = useState<number>(SHOP_DEAL_INPUTS.foodPct.start);
  const [offPct, setOff] = useState<number>(SHOP_DEAL_INPUTS.offPct.start);
  const deal = platform.shopDeal({ usualCents, foodPct, offPct });
  const month = prices?.month?.currency === 'usd' ? prices.month : null;
  const cover = deal && !deal.steep && month ? platform.ordersToCover(deal, month.amountCents) : null;
  const text = deal ? dealText(offPct, deal.minimumCents) : '';
  const mail = `mailto:${PARTNER_CONTACT}?subject=${encodeURIComponent('My shop in Afterclass')}&body=${encodeURIComponent(`The deal I want: ${text}.\n\nMy shop: `)}`;
  return (
    <>
      <section className="sdl-stage">
        <h1 className="sdl-deal" aria-live="polite">
          {deal && !deal.steep ? (
            <>
              {offPct}% off <span>{dollars(deal.minimumCents)} or more</span>
            </>
          ) : (
            <>
              Too steep <span>Go lower</span>
            </>
          )}
        </h1>
        {deal ? (
          <div className="sdl-counter">
            <Stack order={deal.today} tallest={Math.max(deal.today.menuCents, deal.withDeal.menuCents)} says="You keep now" />
            <Stack order={deal.withDeal} tallest={Math.max(deal.today.menuCents, deal.withDeal.menuCents)} says="With the deal" />
          </div>
        ) : null}
        <ul className="sdl-key">
          <li data-part="keep">Yours</li>
          <li data-part="food">Food</li>
          <li data-part="off">Off</li>
        </ul>
      </section>
      <div className="sdl-controls">
        <Control label="A usual order" value={usualCents} shown={dollars(usualCents)} range={SHOP_DEAL_INPUTS.usualCents} onChange={setUsual} />
        <Control label="Food cost" value={foodPct} shown={`${foodPct}%`} range={SHOP_DEAL_INPUTS.foodPct} onChange={setFood} />
        <Control label="Percent off" value={offPct} shown={`${offPct}%`} range={SHOP_DEAL_INPUTS.offPct} onChange={setOff} />
        {cover !== null && month ? (
          <p className="sdl-cover">
            <b>{cover}</b> {cover === 1 ? 'order' : 'orders'} from new customers {cover === 1 ? 'covers' : 'cover'} the {platform.planPriceText(month)} month.
          </p>
        ) : null}
        {deal && !deal.steep ? (
          <a className="ac-btn ac-btn--wide sdl-send" href={mail}>
            Email us this deal
          </a>
        ) : null}
        <p className="sdl-fine">An estimate from your numbers: after food, before wages and card fees. The percent comes off your normal menu price.</p>
      </div>
    </>
  );
}

export function ShopDeal(): ReactElement {
  const prices = useApi<platform.PlanPricesResponse>('/api/v1/partners/plans').data;
  return (
    <div className="ac-room sdl" style={roomStyle('partners')}>
      <title>Find your deal · Afterclass</title>
      <DealCalculator prices={prices} />
    </div>
  );
}
