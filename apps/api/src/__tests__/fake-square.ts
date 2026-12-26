// A Square that lives in the test: it answers the same addresses with the same shapes, so what runs is
// our real client (platform/square.ts). Every id and token in it is made up.
import { randomBytes } from 'node:crypto';
import { SquareRest } from '../platform/square.js';
import type { Registers } from '../platform/registers.js';

type Json = Record<string, unknown>;
export interface FakeOrder {
  id: string;
  closedAt: string;
  updatedAt?: string;
  location?: string;
  total: number;
  tax?: number;
  tip?: number;
  /** Catalog ids of the discounts on it. */
  discounts?: string[];
  returns?: { from: string; total: number; tax?: number };
  state?: string;
}

const usd = (amount: number): Json => ({ amount, currency: 'USD' });
const wire = (o: FakeOrder): Json => ({
  id: o.id, state: o.state ?? 'COMPLETED', location_id: o.location ?? 'L1', closed_at: o.closedAt, updated_at: o.updatedAt ?? o.closedAt,
  total_money: usd(o.total), total_tax_money: usd(o.tax ?? 0), total_tip_money: usd(o.tip ?? 0),
  ...(o.discounts ? { discounts: o.discounts.map((id, i) => ({ uid: `d${i}`, catalog_object_id: id, name: 'Afterclass' })) } : {}),
  ...(o.returns ? { returns: [{ source_order_id: o.returns.from, return_line_items: [{ total_money: usd(o.returns.total), total_tax_money: usd(o.returns.tax ?? 0) }] }], return_amounts: { total_money: usd(o.returns.total), tax_money: usd(o.returns.tax ?? 0), tip_money: usd(0) } } : {}),
});

export class FakeSquare {
  now: () => Date = () => new Date();
  merchantId = 'MERCHANT_ONE';
  codes = new Set<string>();
  access = new Set<string>();
  refreshes = new Set<string>();
  discounts: Array<{ id: string; name: string }> = [];
  locations = ['L1'];
  orders: FakeOrder[] = [];
  revoked: string[] = [];
  /** Answer everything with this status, until it is null again. */
  down: number | null = null;
  page = 2;
  calls: Array<{ path: string; body: Json | null }> = [];
  readonly issued: string[] = [];

  code(): string {
    const code = `code_${randomBytes(6).toString('hex')}`;
    this.codes.add(code);
    return code;
  }

  #grant(refresh?: string): Json {
    const access = `EAAA_fake_${randomBytes(8).toString('hex')}`;
    const kept = refresh ?? `EQAA_fake_${randomBytes(8).toString('hex')}`;
    this.access.add(access);
    this.refreshes.add(kept);
    this.issued.push(access, kept);
    return { access_token: access, refresh_token: kept, expires_at: new Date(this.now().getTime() + 30 * 86_400_000).toISOString(), merchant_id: this.merchantId, token_type: 'bearer' };
  }

  readonly fetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Json) : null;
    const bearer = new Headers(init?.headers).get('authorization') ?? '';
    this.calls.push({ path: url.pathname, body });
    const answer = (status: number, json: Json): Response => new Response(JSON.stringify(json), { status });
    if (this.down !== null) return answer(this.down, { errors: [] });
    if (url.pathname === '/oauth2/token') {
      if (body?.['grant_type'] === 'authorization_code') return this.codes.delete(String(body['code'])) ? answer(200, this.#grant()) : answer(401, { errors: [] });
      const refresh = String(body?.['refresh_token']);
      return this.refreshes.has(refresh) ? answer(200, this.#grant(refresh)) : answer(401, { errors: [] });
    }
    if (url.pathname === '/oauth2/revoke') {
      this.revoked.push(String(body?.['access_token']));
      this.signOut();
      return answer(200, { success: true });
    }
    if (!this.access.has(bearer.replace(/^Bearer /, ''))) return answer(401, { errors: [{ code: 'ACCESS_TOKEN_REVOKED' }] });
    if (url.pathname === '/v2/locations') return answer(200, { locations: this.locations.map((id) => ({ id })) });
    if (url.pathname === '/v2/catalog/search') {
      const query = (body?.['query'] as { exact_query: { attribute_value: string } }).exact_query.attribute_value.toLowerCase();
      return answer(200, { objects: this.discounts.filter((d) => d.name.toLowerCase() === query).map((d) => ({ type: 'DISCOUNT', id: d.id, discount_data: { name: d.name } })) });
    }
    if (url.pathname === '/v2/orders/search') {
      const q = body as { location_ids: string[]; cursor?: string; query: { filter: { date_time_filter: { updated_at: { start_at: string; end_at: string } } } } };
      if (q.location_ids.length > 10) return answer(400, { errors: [] });
      const { start_at: from, end_at: to } = q.query.filter.date_time_filter.updated_at;
      const all = this.orders.map(wire).filter((o) => o['state'] === 'COMPLETED' && q.location_ids.includes(String(o['location_id'])) && String(o['updated_at']) >= from && String(o['updated_at']) <= to);
      const at = Number(q.cursor ?? 0);
      return answer(200, { orders: all.slice(at, at + this.page), ...(at + this.page < all.length ? { cursor: String(at + this.page) } : {}) });
    }
    return answer(404, {});
  }) as typeof fetch;

  /** The owner takes the access back at Square. */
  signOut(): void {
    this.access.clear();
    this.refreshes.clear();
  }

  registers(): Registers {
    return {
      reader: new SquareRest({ appId: 'sandbox-app-made-up', secret: 'made-up-secret', environment: 'sandbox', fetch: this.fetch }),
      ring: { activeKeyId: 't1', keys: new Map([['t1', randomBytes(32)]]) },
    };
  }
}
