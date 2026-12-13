'use client';

// apps/web — phone and texts: add a number, then choose which texts to get. One component, shown
// in settings and as a step of first run.
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { platform } from '@quad/core';
import { api, useApi } from './api';
import { usePlayer } from './player';
import { SurfaceView } from './surface-view';
import { Notice, Section } from './ui';

type Saved = { readonly tone: 'good' | 'bad'; readonly text: string } | null;

/** In settings it is a titled section; in first run the step already has the heading. */
function Frame({ bare, children }: { readonly bare: boolean; readonly children: ReactNode }): ReactElement {
  // Counted once per showing, in settings and in first run alike (panel.texts, ADR-0024).
  const body = (
    <>
      <SurfaceView id="panel.texts" />
      {children}
    </>
  );
  return bare ? body : <Section title="Phone and texts">{body}</Section>;
}

type TextPrefs = platform.NotificationPreferencesResponse;
/** Seconds before another code can be asked for from this page (the server has its own, stricter limits). */
const RESEND_AFTER = 60;

/**
 * Phone and texts. A number is added in two steps (number, then the code we text it), and adding
 * one signs the player up for nothing: each kind of text is its own switch, off until they turn it
 * on under the disclosure printed above the switches. Once a number is verified the page only ever
 * gets its last four numbers back from the server.
 */
export function Texts({ bare = false }: { readonly bare?: boolean }): ReactElement | null {
  const { refresh } = usePlayer();
  const loaded = useApi<TextPrefs>('/api/v1/notifications/preferences');
  const [changed, setChanged] = useState<TextPrefs | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Saved>(null);
  const [sentAt, setSentAt] = useState(0);
  const [now, setNow] = useState(0);
  const prefs = changed ?? loaded.data;
  const wait = sentAt ? Math.max(0, RESEND_AFTER - Math.floor((now - sentAt) / 1000)) : 0;

  // Tick once a second only while the resend countdown is running.
  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [wait, now]);

  if (prefs === undefined) return null;
  if (!prefs) {
    return (
      <Frame bare={bare}>
        <Notice tone="bad">{loaded.error || 'Could not load your text settings.'}</Notice>
      </Frame>
    );
  }

  async function send(method: 'POST' | 'PUT' | 'DELETE', path: string, body: unknown, done: (next: TextPrefs) => string): Promise<boolean> {
    setBusy(true);
    const res = await api<TextPrefs>(method, path, body);
    setBusy(false);
    if (res.ok && res.data) {
      setChanged(res.data);
      setNote({ tone: 'good', text: done(res.data) });
    } else {
      setNote({ tone: 'bad', text: res.message });
    }
    return res.ok;
  }

  async function sendCode(): Promise<void> {
    const ok = await send('POST', '/api/v1/account/phone', { phone }, (next) => `We texted a code to ${next.phone.pending?.masked ?? 'your phone'}.`);
    if (!ok) return;
    setEditing(false);
    setCode('');
    setSentAt(Date.now());
    setNow(Date.now());
  }

  async function verify(): Promise<void> {
    const ok = await send('POST', '/api/v1/account/phone/verify', { code }, (next) =>
      next.rewarded ? `Number verified. You earned ${next.rewarded} tickets. No texts are on until you choose them below.` : 'Number verified. No texts are on until you choose them below.',
    );
    if (!ok) return;
    setPhone('');
    setCode('');
    await refresh();
  }

  async function remove(): Promise<void> {
    if (await send('DELETE', '/api/v1/account/phone', undefined, () => 'Number removed. Every text is off.')) await refresh();
  }

  function flip(category: platform.TextCategory, on: boolean): void {
    const label = platform.TEXT_CATEGORY_INFO[category].label;
    void send(
      'PUT',
      '/api/v1/notifications/preferences',
      { texts: { [category]: on }, ...(on ? { consent: true, disclosure: platform.TEXT_DISCLOSURE.version } : {}) },
      () => `${label}: ${on ? 'on' : 'off'}.`,
    ).then((ok) => (ok && category === 'release' ? refresh() : undefined));
  }

  const { verified, masked, pending } = prefs.phone;
  const entering = !verified && (editing || !pending);
  const offline = !prefs.available;
  const notice = note ? <Notice tone={note.tone}>{note.text}</Notice> : null;

  return (
    <Frame bare={bare}>
      <div className="ac-card ac-form">
        {bare ? null : (
          <p>Texts are optional. Afterclass plays the same without them, and adding a number does not sign you up for anything.</p>
        )}

        {offline && !verified ? <Notice>Texts are not available yet.</Notice> : null}

        {!offline && entering ? (
          <form
            className="ac-form"
            onSubmit={(e) => {
              e.preventDefault();
              void sendCode();
            }}
          >
            <label className="ac-field">
              <span>Mobile number</span>
              <input
                className="ac-input"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="(201) 555-0123"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                maxLength={32}
                required
              />
              <span className="ac-hint">US numbers only. We text a 6-digit code to check the number is yours.</span>
            </label>
            <div className="ac-actions">
              <button type="submit" className="ac-btn" disabled={busy || wait > 0}>
                {busy ? 'Sending…' : wait > 0 ? `Text me a code (${wait}s)` : 'Text me a code'}
              </button>
              {pending ? (
                <button type="button" className="ac-btn ac-btn--quiet" onClick={() => setEditing(false)}>
                  I have a code
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {!offline && !verified && pending && !editing ? (
          <form
            className="ac-form"
            onSubmit={(e) => {
              e.preventDefault();
              void verify();
            }}
          >
            <label className="ac-field">
              <span>Code we texted to {pending.masked}</span>
              <input
                className="ac-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9 ]{6,8}"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                maxLength={8}
                autoFocus
                required
              />
              <span className="ac-hint">It works for 10 minutes. Never share it with anyone.</span>
            </label>
            <div className="ac-actions">
              <button type="submit" className="ac-btn" disabled={busy}>
                {busy ? 'Checking…' : 'Verify number'}
              </button>
              {phone ? (
                <button type="button" className="ac-btn ac-btn--quiet" disabled={busy || wait > 0} onClick={() => void sendCode()}>
                  {wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code'}
                </button>
              ) : null}
              <button type="button" className="ac-btn ac-btn--quiet" onClick={() => setEditing(true)}>
                Use a different number
              </button>
            </div>
          </form>
        ) : null}

        {verified ? (
          <>
            <div className="ac-actions">
              <p style={{ margin: 0, flex: '1 1 12rem' }}>
                Your number: <strong>{masked}</strong>
              </p>
              <button type="button" className="ac-btn ac-btn--quiet ac-btn--small" disabled={busy} onClick={() => void remove()}>
                Remove number
              </button>
            </div>
            {/* Above the switches: it is where the eye is after verifying, and "below" stays true. */}
            {notice}
            {prefs.stopped ? <Notice>This number replied STOP, so every text is off. Text START to our number to allow texts again.</Notice> : null}
            <fieldset style={{ border: 0, margin: 0, padding: 0 }} disabled={busy}>
              <legend className="ac-legend" style={{ padding: 0 }}>
                Text me about
              </legend>
              <p className="ac-hint" id="text-terms" style={{ margin: '6px 0 8px' }}>
                {platform.TEXT_DISCLOSURE.text} See our <a href="/terms">Terms</a> and <a href="/privacy">Privacy</a>.
              </p>
              {platform.TEXT_CATEGORIES.map((category) => (
                <label key={category} className="ac-check">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-describedby="text-terms"
                    checked={prefs.texts[category]}
                    disabled={!prefs.texts[category] && (prefs.stopped || offline)}
                    onChange={(e) => flip(category, e.target.checked)}
                  />
                  <span>
                    {platform.TEXT_CATEGORY_INFO[category].label}
                    <small>{platform.TEXT_CATEGORY_INFO[category].about}</small>
                  </span>
                </label>
              ))}
            </fieldset>
          </>
        ) : null}

        {verified ? null : notice}
      </div>
    </Frame>
  );
}
