'use client';

// apps/web — the front door. One university email, one emailed link (or the code beside it, typed
// here), and you are signed in to every Afterclass game. No password exists to steal or forget.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ReactNode } from 'react';
import type { platform } from '@quad/core';
import { afterSignIn, cleanCode, codeMessage, confirmMessage, isLikelyEmail, PENDING_KEY, pendingSince, requestMessage, retainSignInToken } from '@/auth/auth-client';
import { api } from './api';
import { usePlayer } from './player';
import { Notice, Room } from './ui';

const PENDING_EVENT = 'signin:pending';

function watchPending(changed: () => void): () => void {
  window.addEventListener(PENDING_EVENT, changed);
  return () => window.removeEventListener(PENDING_EVENT, changed);
}

function readPending(): boolean {
  try {
    return pendingSince(window.sessionStorage.getItem(PENDING_KEY), Date.now());
  } catch {
    return false; // no storage (private mode): the field simply is not restored
  }
}

function remember(on: boolean): void {
  try {
    if (on) window.sessionStorage.setItem(PENDING_KEY, String(Date.now()));
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to do: the code still works in this page.
  }
  window.dispatchEvent(new Event(PENDING_EVENT));
}

export function SignIn({ next, placeholder = 'you@school.edu', children }: { readonly next: string; readonly placeholder?: string; readonly children?: ReactNode }): ReactElement {
  const { player } = usePlayer();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [code, setCode] = useState('');
  // A mail is on its way from this tab, though the page may no longer know the address (it was reloaded).
  const pending = useSyncExternalStore(watchPending, readPending, () => false);

  // Already signed in (here or in another tab): carry on to where they were headed.
  useEffect(() => {
    if (!player) return;
    remember(false); // signed in some other way (the link): the code this tab waited for is spent
    window.location.replace(afterSignIn({ onboarded: player.onboarded, next }, next));
  }, [player, next]);

  async function send(event?: React.FormEvent): Promise<void> {
    event?.preventDefault();
    const address = email.trim();
    if (!isLikelyEmail(address)) {
      setProblem(requestMessage(422));
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api('POST', '/api/v1/auth/verify/request', { email: address, next });
    setBusy(false);
    if (res.status === 202) {
      setSentTo(address);
      setCode('');
      remember(true);
    } else setProblem(requestMessage(res.status));
  }

  // The code from the mail, typed in the browser that asked: for a mail that opens somewhere else.
  async function enter(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const digits = cleanCode(code);
    if (!digits) {
      setProblem(codeMessage(422));
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api<platform.ConfirmSignInResponse>('POST', '/api/v1/auth/verify/code', { code: digits });
    if (res.ok && res.data) {
      remember(false);
      window.location.replace(afterSignIn(res.data, next));
      return;
    }
    setBusy(false);
    setProblem(codeMessage(res.status));
  }

  const sent = sentTo !== '' || pending;

  return (
    <Room room="account" title={sent ? 'Check your email' : 'Sign in'} icon={sent ? 'mail' : 'person'} lede="One account for every Afterclass game.">
      <div className="ac-door">
        <div className="ac-card">
          {sent ? (
            <>
              <p>
                We sent a link and a code to {sentTo ? <strong>{sentTo}</strong> : 'your email'}. Open the link, or type the code here. Both work once and expire in
                a few minutes.
              </p>
              <form className="ac-form" onSubmit={(e) => void enter(e)} noValidate>
                <label className="ac-field">
                  <span>Code</span>
                  <input
                    className="ac-input ac-input--code"
                    type="text"
                    name="code"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    autoComplete="one-time-code"
                    inputMode="numeric"
                    pattern="[0-9 ]*"
                    maxLength={7}
                    placeholder="000000"
                    aria-label="Six-digit code from the email"
                  />
                </label>
                <button type="submit" className="ac-btn ac-btn--wide" disabled={busy}>
                  {busy ? 'One moment…' : 'Sign in'}
                </button>
              </form>
              <div className="ac-actions">
                {sentTo ? (
                  <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void send()}>
                    {busy ? 'Sending…' : 'Send it again'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="ac-link"
                  onClick={() => {
                    setSentTo('');
                    setProblem('');
                    remember(false);
                  }}
                >
                  Use a different email
                </button>
              </div>
            </>
          ) : (
            <form className="ac-form" onSubmit={(e) => void send(e)} noValidate>
              <label className="ac-field">
                <span>University email</span>
                <input
                  className="ac-input"
                  type="email"
                  name="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={placeholder}
                  required
                />
                <span className="ac-hint">We email you a link. There is no password.</span>
              </label>
              <button type="submit" className="ac-btn ac-btn--wide" disabled={busy}>
                {busy ? 'Sending…' : 'Email me a sign-in link'}
              </button>
              <p className="ac-hint">
                By signing in you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>. Only your username is
                ever shown to other players, never your email.
              </p>
            </form>
          )}
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
        </div>
        <div className="ac-stack">
          {children}
          <p className="ac-dim">Your username, tickets, friends and crew come with you into every one of them.</p>
        </div>
      </div>
    </Room>
  );
}

export function ConfirmSignIn({ fallback }: { readonly fallback: string }): ReactElement {
  const [problem, setProblem] = useState('');
  const token = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const first = token.current === undefined;
    const value = retainSignInToken(token.current, window.location.search);
    token.current = value;
    // Take the one-time code out of the address bar (and so out of history) straight away. The ref
    // keeps it across React's development double-run, which must neither lose it nor post it twice.
    if (first && window.location.search) window.history.replaceState({}, '', window.location.pathname);
    if (!first) return;
    void (async () => {
      if (!value) {
        setProblem(confirmMessage(422));
        return;
      }
      const res = await api<platform.ConfirmSignInResponse>('POST', '/api/v1/auth/verify/confirm', { token: value });
      if (res.ok && res.data) {
        remember(false); // the link spent the token the code shared
        window.location.replace(afterSignIn(res.data, fallback));
      } else setProblem(confirmMessage(res.status));
    })();
  }, [fallback]);

  return (
    <Room room="account" title={problem ? "That link didn't work" : 'Signing you in'} icon={problem ? 'cross' : 'check'}>
      {problem ? (
        <div className="ac-card">
          <Notice tone="bad">{problem}</Notice>
          <div className="ac-actions">
            <a className="ac-btn" href="/signin">
              Get a new link
            </a>
          </div>
        </div>
      ) : (
        <p className="ac-loading" role="status">
          One moment…
        </p>
      )}
    </Room>
  );
}
