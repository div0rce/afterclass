// The provider adapter, against a fake `fetch`. Nothing here opens a connection.
import { describe, expect, it } from 'vitest';
import { LogTextTransport, TelnyxTransport, TextSendError, parseTelnyxEvent } from './transport.js';

function fakeFetch(status: number, payload: unknown): { fetch: typeof fetch; calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fake: typeof fetch = (url, init) => {
    calls.push({ url: String(url), init: init ?? {} });
    return Promise.resolve(new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } }));
  };
  return { fetch: fake, calls };
}

const failure = async (work: Promise<unknown>): Promise<TextSendError> => {
  try {
    await work;
  } catch (err) {
    if (err instanceof TextSendError) return err;
  }
  throw new Error('expected a TextSendError');
};

describe('sending through the provider', () => {
  it('posts one message with the key, the sending number and the profile, and returns the provider id', async () => {
    const { fetch, calls } = fakeFetch(200, { data: { id: 'msg_abc' } });
    const transport = new TelnyxTransport({ apiKey: 'KEY_test', from: '+18335550100', messagingProfileId: 'profile_1', fetch });
    expect(await transport.send({ to: '+12015550123', body: 'hello' })).toEqual({ providerId: 'msg_abc' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe('https://api.telnyx.com/v2/messages');
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.headers).toMatchObject({ authorization: 'Bearer KEY_test' });
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ from: '+18335550100', to: '+12015550123', text: 'hello', messaging_profile_id: 'profile_1' });
    expect(calls[0]?.init.signal).toBeInstanceOf(AbortSignal);
  });

  it('calls a failure about the recipient permanent, and a STOP at the carrier an opt-out', async () => {
    const landline = await failure(new TelnyxTransport({ apiKey: 'k', from: '+18335550100', fetch: fakeFetch(400, { errors: [{ code: '40001' }] }).fetch }).send({ to: '+12015550123', body: 'x' }));
    expect(landline).toMatchObject({ kind: 'permanent', code: '40001', optedOut: false });
    const stopped = await failure(new TelnyxTransport({ apiKey: 'k', from: '+18335550100', fetch: fakeFetch(400, { errors: [{ code: 40300 }] }).fetch }).send({ to: '+12015550123', body: 'x' }));
    expect(stopped).toMatchObject({ kind: 'permanent', code: '40300', optedOut: true });
  });

  it('calls everything else transient: our key, their rate limit, their outage, the network', async () => {
    for (const [status, payload, code] of [[401, { errors: [{ code: '10009' }] }, '10009'], [429, { errors: [{ code: '40011' }] }, '40011'], [503, 'down', '503']] as const) {
      const err = await failure(new TelnyxTransport({ apiKey: 'k', from: '+18335550100', fetch: fakeFetch(status, payload).fetch }).send({ to: '+12015550123', body: 'x' }));
      expect(err).toMatchObject({ kind: 'transient', code });
    }
    const offline: typeof fetch = () => Promise.reject(new Error('connect ECONNREFUSED while sending to +12015550123'));
    const err = await failure(new TelnyxTransport({ apiKey: 'k', from: '+18335550100', fetch: offline }).send({ to: '+12015550123', body: 'x' }));
    expect(err).toMatchObject({ kind: 'transient', code: 'network' });
    // Whatever the cause said, the error that travels on names no number.
    expect(`${err.message} ${String(err.cause ?? '')}`).not.toMatch(/2015550123/);
  });

  it('the development transport prints the words and only the end of the number', async () => {
    const lines: string[] = [];
    const sent = await new LogTextTransport((m) => lines.push(m)).send({ to: '+12015550123', body: 'Afterclass code: 123456.' });
    expect(sent.providerId).toMatch(/^dev-/);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('•••• 0123');
    expect(lines[0]).not.toContain('2015550123');
  });
});

describe('reading provider events', () => {
  const event = (event_type: string, payload: unknown, id = 'evt_1') => ({ data: { id, event_type, payload } });

  it('reads a text from a phone, and notes when the provider already answered the keyword', () => {
    expect(parseTelnyxEvent(event('message.received', { from: { phone_number: '+12015550123' }, text: 'Stop' }))).toEqual({ type: 'inbound', id: 'evt_1', from: '+12015550123', text: 'Stop', answered: false });
    expect(parseTelnyxEvent(event('message.received', { from: { phone_number: '+12015550123' }, text: 'STOP', autoresponse_type: 'STOP' }))).toEqual({
      type: 'inbound', id: 'evt_1', from: '+12015550123', text: 'STOP', keyword: 'stop', answered: true,
    });
  });

  it('reads a delivery receipt: delivered, failed for good, failed because the phone said STOP', () => {
    expect(parseTelnyxEvent(event('message.finalized', { id: 'msg_1', to: [{ phone_number: '+12015550123', status: 'delivered' }] }))).toEqual({
      type: 'receipt', id: 'evt_1', providerId: 'msg_1', delivered: true, permanent: false, optedOut: false, to: '+12015550123',
    });
    expect(parseTelnyxEvent(event('message.finalized', { id: 'msg_1', to: [{ phone_number: '+12015550123', status: 'delivery_failed' }], errors: [{ code: '40008' }] }))).toMatchObject({
      type: 'receipt', delivered: false, errorCode: '40008', permanent: true, optedOut: false,
    });
    expect(parseTelnyxEvent(event('message.finalized', { id: 'msg_1', to: [{ status: 'sending_failed' }], errors: [{ code: '40300' }] }))).toMatchObject({ permanent: true, optedOut: true });
    expect(parseTelnyxEvent(event('message.finalized', { id: 'msg_1', to: [{ status: 'delivery_failed' }], errors: [{ code: '40011' }] }))).toMatchObject({ delivered: false, permanent: false });
  });

  it('acknowledges what says nothing final and refuses what is not an event', () => {
    expect(parseTelnyxEvent(event('message.sent', { id: 'msg_1', to: [{ status: 'sent' }] }))).toEqual({ type: 'other', id: 'evt_1' });
    expect(parseTelnyxEvent(event('message.finalized', { id: 'msg_1', to: [{ status: 'delivery_unconfirmed' }] }))).toEqual({ type: 'other', id: 'evt_1' });
    expect(parseTelnyxEvent(event('10dlc.brand.update', {}))).toEqual({ type: 'other', id: 'evt_1' });
    for (const junk of [null, 'text', [], {}, { data: {} }, { data: { id: 'evt_1' } }, { data: { id: '', event_type: 'message.received' } }, event('message.received', {}), event('message.finalized', {})]) {
      expect(parseTelnyxEvent(junk)).toBeNull();
    }
  });
});
