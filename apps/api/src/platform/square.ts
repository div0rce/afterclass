// apps/api — the only file that talks to Square (docs/SPONSORS.md §19). Plain `fetch` against Square's
// REST API, read only: the three scopes below let us see finished orders, the shop's discounts and its
// locations, and change nothing. Square's shapes stay here; the rest sees `RegisterReader`.
import { platform as contracts } from '@quad/core';

export interface RegisterTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAt: Date;
}

/** One finished order, as much of it as counting needs. No customer, card or item is read out of it. */
export interface RegisterOrder {
  readonly id: string;
  readonly closedAt: Date;
  /** What was paid for the goods: after discounts, before tax and tip. */
  readonly cents: number;
  readonly discountIds: readonly string[];
  /** What this order took back, by the order it took it back from. */
  readonly returns: ReadonlyArray<{ readonly orderId: string; readonly cents: number }>;
}

/** A kind of register. Everything that counts sales is written against this, not against Square. */
export interface RegisterReader {
  readonly kind: contracts.RegisterKind;
  /** The register's own sign-in page, where the owner says yes. `state` comes back with the answer. */
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<RegisterTokens & { readonly merchantId: string }>;
  refresh(refreshToken: string): Promise<RegisterTokens>;
  /** Give the access back. */
  revoke(accessToken: string): Promise<void>;
  /** The discounts the shop has named Afterclass. */
  discountIds(accessToken: string): Promise<string[]>;
  /** Every finished order that changed from `from` to `to`, both included. */
  orders(accessToken: string, from: Date, to: Date): Promise<RegisterOrder[]>;
}

/** `status` 0: no answer. 401 and 403: the shop's sign-in no longer works. Never carries what was sent. */
export class RegisterError extends Error {
  constructor(readonly status: number) {
    super(`the register answered ${status}`);
    this.name = 'RegisterError';
  }
  get signedOut(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

export const SQUARE_SCOPES = ['ORDERS_READ', 'ITEMS_READ', 'MERCHANT_PROFILE_READ'] as const;
const HOSTS = { production: 'https://connect.squareup.com', sandbox: 'https://connect.squareupsandbox.com' } as const;
export type SquareEnvironment = keyof typeof HOSTS;
export const isSquareEnvironment = (v: unknown): v is SquareEnvironment => v === 'production' || v === 'sandbox';
const VERSION = '2025-01-23';
const PAGE = 500;
/** SearchOrders takes at most ten locations at once. */
const LOCATIONS_AT_ONCE = 10;

type Json = Record<string, unknown>;
const isRecord = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isRecord) : []);
/** A Square money object in US cents; anything missing is nothing. */
const cents = (v: unknown): number => (isRecord(v) && typeof v['amount'] === 'number' && Number.isInteger(v['amount']) ? v['amount'] : 0);

/** What came back in one return order, split over the orders it came from. */
function returnsOf(order: Json): RegisterOrder['returns'] {
  const from = list(order['returns']).filter((r) => str(r['source_order_id']));
  const amounts = isRecord(order['return_amounts']) ? order['return_amounts'] : {};
  const whole = Math.max(0, cents(amounts['total_money']) - cents(amounts['tax_money']) - cents(amounts['tip_money']));
  return from.map((r) => ({
    orderId: r['source_order_id'] as string,
    // One source, as nearly every return has: Square's own total. Several: each one's lines.
    cents: from.length === 1 ? whole : list(r['return_line_items']).reduce((sum, l) => sum + Math.max(0, cents(l['total_money']) - cents(l['total_tax_money'])), 0),
  }));
}

/** An order as Square sends it, or null when it is not a finished sale or return in dollars. */
export function readSquareOrder(order: Json): RegisterOrder | null {
  const id = str(order['id']);
  const closedAt = new Date(str(order['closed_at']) ?? Number.NaN);
  if (!id || order['state'] !== 'COMPLETED' || Number.isNaN(closedAt.getTime())) return null;
  const total = order['total_money'];
  if (isRecord(total) && total['currency'] !== 'USD') return null;
  return {
    id, closedAt,
    cents: Math.max(0, cents(total) - cents(order['total_tax_money']) - cents(order['total_tip_money'])),
    discountIds: list(order['discounts']).flatMap((d) => str(d['catalog_object_id']) ?? []),
    returns: returnsOf(order),
  };
}

export class SquareRest implements RegisterReader {
  readonly kind = 'square' as const;
  readonly #appId: string;
  readonly #secret: string;
  readonly #host: string;
  readonly #fetch: typeof fetch;

  constructor(options: { appId: string; secret: string; environment: SquareEnvironment; fetch?: typeof fetch }) {
    this.#appId = options.appId;
    this.#secret = options.secret;
    this.#host = HOSTS[options.environment];
    this.#fetch = options.fetch ?? fetch;
  }

  async #call(path: string, authorization: string | null, body?: Json): Promise<Json> {
    let response: Response;
    try {
      response = await this.#fetch(`${this.#host}${path}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'square-version': VERSION, ...(authorization ? { authorization } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      // The cause is dropped on purpose: it can quote the request, tokens included.
      throw new RegisterError(0);
    }
    if (!response.ok) throw new RegisterError(response.status);
    const parsed: unknown = await response.json().catch(() => null);
    if (!isRecord(parsed)) throw new RegisterError(502);
    return parsed;
  }

  authorizeUrl(state: string): string {
    return `${this.#host}/oauth2/authorize?${new URLSearchParams({ client_id: this.#appId, scope: SQUARE_SCOPES.join(' '), session: 'false', state })}`;
  }

  async #token(grant: Json): Promise<RegisterTokens & { merchantId: string | null }> {
    const got = await this.#call('/oauth2/token', null, { client_id: this.#appId, client_secret: this.#secret, ...grant });
    const accessToken = str(got['access_token']);
    const refreshToken = str(got['refresh_token']);
    const expiresAt = new Date(str(got['expires_at']) ?? Number.NaN);
    if (!accessToken || !refreshToken || Number.isNaN(expiresAt.getTime())) throw new RegisterError(502);
    return { accessToken, refreshToken, expiresAt, merchantId: str(got['merchant_id']) };
  }

  async exchange(code: string): Promise<RegisterTokens & { merchantId: string }> {
    const { merchantId, ...tokens } = await this.#token({ grant_type: 'authorization_code', code });
    if (!merchantId) throw new RegisterError(502);
    return { ...tokens, merchantId };
  }

  async refresh(refreshToken: string): Promise<RegisterTokens> {
    const { accessToken, refreshToken: next, expiresAt } = await this.#token({ grant_type: 'refresh_token', refresh_token: refreshToken });
    return { accessToken, refreshToken: next, expiresAt };
  }

  async revoke(accessToken: string): Promise<void> {
    await this.#call('/oauth2/revoke', `Client ${this.#secret}`, { client_id: this.#appId, access_token: accessToken, revoke_only_access_token: false });
  }

  async discountIds(accessToken: string): Promise<string[]> {
    const got = await this.#call('/v2/catalog/search', `Bearer ${accessToken}`, {
      object_types: ['DISCOUNT'],
      query: { exact_query: { attribute_name: 'name', attribute_value: contracts.REGISTER_DISCOUNT } },
    });
    return list(got['objects']).flatMap((o) => (isRecord(o['discount_data']) && contracts.isRegisterDiscount(o['discount_data']['name']) ? (str(o['id']) ?? []) : []));
  }

  async orders(accessToken: string, from: Date, to: Date): Promise<RegisterOrder[]> {
    const bearer = `Bearer ${accessToken}`;
    const locations = list((await this.#call('/v2/locations', bearer))['locations']).flatMap((l) => str(l['id']) ?? []);
    const found: RegisterOrder[] = [];
    for (let at = 0; at < locations.length; at += LOCATIONS_AT_ONCE) {
      let cursor: string | null = null;
      do {
        const got: Json = await this.#call('/v2/orders/search', bearer, {
          location_ids: locations.slice(at, at + LOCATIONS_AT_ONCE),
          limit: PAGE,
          ...(cursor ? { cursor } : {}),
          query: {
            filter: { state_filter: { states: ['COMPLETED'] }, date_time_filter: { updated_at: { start_at: from.toISOString(), end_at: to.toISOString() } } },
            sort: { sort_field: 'UPDATED_AT', sort_order: 'ASC' },
          },
        });
        for (const o of list(got['orders'])) {
          const read = readSquareOrder(o);
          if (read) found.push(read);
        }
        const next = str(got['cursor']);
        if (next && next === cursor) throw new RegisterError(502);
        cursor = next;
      } while (cursor);
    }
    return found;
  }
}
