// apps/api — how a text leaves the building. The service only knows `TextTransport` (one `send`)
// and `Channel`; everything about the provider (its address, its error codes, the shape of its
// webhook events) stays in this file. A phone number passes through here and is never logged whole.
import { maskPhone } from './rules.js';

/**
 * Why a send did not happen.
 *  - `permanent`: about this recipient (not a mobile number, blocked, opted out). Never retried,
 *    and three in a row turn that player's texts off.
 *  - `transient`: anything else (network, rate limit, our own account or settings). Retried with
 *    backoff, and never held against the player.
 */
export class TextSendError extends Error {
  constructor(
    readonly kind: 'permanent' | 'transient',
    /** The provider's code, for the delivery record. Never contains the number. */
    readonly code: string,
    /** The carrier says this phone replied STOP. */
    readonly optedOut = false,
  ) {
    super(`text not sent (${kind}, ${code})`);
    this.name = 'TextSendError';
  }
}

export interface TextTransport {
  send(message: { readonly to: string; readonly body: string }): Promise<{ readonly providerId: string }>;
}

/** A way to reach a player. Texts are the only one today; `push` is named so that adding it is one more entry, not a redesign. */
export const CHANNELS = ['sms', 'push'] as const;
export type ChannelName = (typeof CHANNELS)[number];

export interface Channel {
  readonly name: ChannelName;
  /** `to` is the channel's own address for the player: a phone number for texts, a device token for push. */
  send(message: { readonly to: string; readonly body: string }): Promise<{ readonly providerId: string }>;
}

export function smsChannel(transport: TextTransport): Channel {
  return { name: 'sms', send: (message) => transport.send(message) };
}

// ---- Telnyx ------------------------------------------------------------------------------------

// Provider codes that are about the recipient: not routable (a landline), undeliverable, not a
// valid destination, blocked by a STOP, a number type or region that cannot be texted.
const RECIPIENT_CODES = new Set(['40001', '40008', '40012', '40300', '40301', '40309', '40310', '40319']);
// "Blocked (STOP)": the carrier already has this phone's opt-out, whether or not we saw the reply.
const OPTED_OUT_CODE = '40300';

export interface TelnyxOptions {
  readonly apiKey: string;
  /** The sending number, E.164. */
  readonly from: string;
  readonly messagingProfileId?: string;
  /** Tests pass a fake; nothing in a test ever reaches the real address. */
  readonly fetch?: typeof fetch;
}

/** Sends through the provider's REST API with plain `fetch`: one POST, ten seconds at most. */
export class TelnyxTransport implements TextTransport {
  readonly #options: TelnyxOptions;

  constructor(options: TelnyxOptions) {
    this.#options = options;
  }

  async send(message: { readonly to: string; readonly body: string }): Promise<{ readonly providerId: string }> {
    const { apiKey, from, messagingProfileId } = this.#options;
    let response: Response;
    try {
      response = await (this.#options.fetch ?? fetch)('https://api.telnyx.com/v2/messages', {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from, to: message.to, text: message.body, ...(messagingProfileId ? { messaging_profile_id: messagingProfileId } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Refused, reset or timed out. The cause is dropped on purpose: it can quote the request.
      throw new TextSendError('transient', 'network');
    }
    const payload = (await response.json().catch(() => null)) as { data?: { id?: unknown }; errors?: Array<{ code?: unknown }> } | null;
    if (response.ok) return { providerId: typeof payload?.data?.id === 'string' ? payload.data.id : '' };
    const code = String(payload?.errors?.[0]?.code ?? response.status).slice(0, 40);
    throw new TextSendError(RECIPIENT_CODES.has(code) ? 'permanent' : 'transient', code, code === OPTED_OUT_CODE);
  }
}

/** What a provider webhook event means to the service, with the provider's vocabulary left behind. */
export type ProviderEvent =
  | {
      readonly type: 'receipt'; readonly id: string; readonly providerId: string; readonly delivered: boolean; readonly errorCode?: string;
      /** The failure is about the recipient (see `TextSendError`). */
      readonly permanent: boolean;
      readonly optedOut: boolean;
      /** The number it was sent to, as the provider reports it. Used only to record a carrier opt-out. */
      readonly to?: string;
    }
  | { readonly type: 'inbound'; readonly id: string; readonly from: string; readonly text: string; readonly keyword?: 'stop' | 'start' | 'help'; readonly answered: boolean }
  | { readonly type: 'other'; readonly id: string };

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Read one Telnyx event. Null when it is not shaped like one (then it is refused, not guessed at). */
export function parseTelnyxEvent(body: unknown): ProviderEvent | null {
  const data = record(record(body)['data']);
  const id = data['id'];
  const type = data['event_type'];
  if (typeof id !== 'string' || id.length === 0 || id.length > 200 || typeof type !== 'string') return null;
  const payload = record(data['payload']);

  if (type === 'message.received') {
    const from = record(payload['from'])['phone_number'];
    if (typeof from !== 'string') return null;
    // On a toll-free number the provider answers STOP, START and HELP itself and says so here. Then
    // its reading of the keyword is the one that took effect, and the phone already got one reply.
    const auto = typeof payload['autoresponse_type'] === 'string' ? payload['autoresponse_type'].toLowerCase() : '';
    const keyword = auto === 'stop' || auto === 'start' || auto === 'help' ? auto : undefined;
    return { type: 'inbound', id, from, text: typeof payload['text'] === 'string' ? payload['text'].slice(0, 500) : '', ...(keyword ? { keyword } : {}), answered: keyword !== undefined };
  }

  if (type === 'message.finalized' || type === 'message.sent') {
    const providerId = payload['id'];
    const to = record(Array.isArray(payload['to']) ? payload['to'][0] : undefined);
    const status = to['status'];
    if (typeof providerId !== 'string') return null;
    const failed = status === 'sending_failed' || status === 'delivery_failed';
    // "sent" and "delivery_unconfirmed" say nothing final: the text stays as sent.
    if (status !== 'delivered' && !failed) return { type: 'other', id };
    const rawCode = failed && Array.isArray(payload['errors']) ? record(payload['errors'][0])['code'] : undefined;
    const errorCode = rawCode === undefined ? undefined : String(rawCode).slice(0, 40);
    return {
      type: 'receipt',
      id,
      providerId,
      delivered: status === 'delivered',
      ...(errorCode !== undefined ? { errorCode } : {}),
      permanent: errorCode !== undefined && RECIPIENT_CODES.has(errorCode),
      optedOut: errorCode === OPTED_OUT_CODE,
      ...(typeof to['phone_number'] === 'string' ? { to: to['phone_number'] } : {}),
    };
  }
  return { type: 'other', id };
}

// ---- Development -------------------------------------------------------------------------------

/**
 * Development only: prints the text instead of sending it, so the phone flow can be tried with no
 * provider. The number is masked; the body is shown, and it can hold a verification code, which is
 * why the composition root refuses to wire this in production.
 */
export class LogTextTransport implements TextTransport {
  readonly #log: (message: string) => void;
  #count = 0;

  constructor(log: (message: string) => void) {
    this.#log = log;
  }

  send(message: { readonly to: string; readonly body: string }): Promise<{ readonly providerId: string }> {
    this.#log(`text for ${maskPhone(message.to.slice(-4))} (not sent, development): ${message.body}`);
    return Promise.resolve({ providerId: `dev-${Date.now()}-${++this.#count}` });
  }
}
