'use client';

// apps/web — the front door: two screens of first run (first.tsx), so signing in and getting started are
// the same thing. One university email, one emailed code typed here (a browser's mail also carries a link),
// and you are signed in to every Afterclass game. No password exists to steal or forget.
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { afterSignIn, cleanCode, codeMessage, confirmMessage, isLikelyEmail, PENDING_KEY, pendingSince, requestMessage, retainSignInToken } from '@/auth/auth-client';
import { api } from './api';
import { feel } from './feed-juice';
import { Bones, First, Keys } from './first';
import { Notice } from './ui';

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

/** Whether this tab is waiting for a code, noted so a reload still shows where to type it. */
export function markPending(on: boolean): void {
  try {
    if (on) window.sessionStorage.setItem(PENDING_KEY, String(Date.now()));
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to do: the code still works in this page.
  }
  window.dispatchEvent(new Event(PENDING_EVENT));
}

/** A mail is on its way from this tab, though the page may no longer know the address (it was reloaded). */
export const usePending = (): boolean => useSyncExternalStore(watchPending, readPending, () => false);

/** Asks for a code. Answers with what went wrong, or an empty string when it is on its way. */
async function request(address: string, next: string | null): Promise<string> {
  if (!isLikelyEmail(address)) return requestMessage(422);
  const res = await api('POST', '/api/v1/auth/verify/request', { email: address, ...(next ? { next } : {}) });
  return res.status === 202 ? '' : requestMessage(res.status);
}

export function EmailStep({ email, placeholder, next, back, onEmail, onSent }: {
  readonly email: string;
  readonly placeholder: string;
  readonly next: string | null;
  readonly back: (() => void) | string;
  readonly onEmail: (value: string) => void;
  readonly onSent: () => void;
}): ReactElement {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');

  async function send(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setBusy(true);
    setProblem('');
    const wrong = await request(email.trim(), next);
    setBusy(false);
    setProblem(wrong);
    if (wrong) return;
    feel('tap');
    onSent();
  }

  return (
    <form className="st-step" onSubmit={(e) => void send(e)} noValidate>
      <input
        className="ac-input st-field"
        type="email"
        name="email"
        value={email}
        onChange={(e) => {
          onEmail(e.target.value);
          setProblem('');
        }}
        autoComplete="email"
        inputMode="email"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="send"
        placeholder={placeholder}
        aria-label="University email"
        data-first
        required
      />
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Keys back={back}>
        <button type="submit" className="st-key" disabled={busy}>
          {busy ? 'Sending…' : 'Email me a code'}
        </button>
      </Keys>
      <p className="st-fine">
        By going on you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.
      </p>
    </form>
  );
}

const BOXES = [0, 1, 2, 3, 4, 5] as const;

/** The six digits: one real field, so a phone can fill it in from the mail, drawn as six boxes. */
function CodeField({ code, busy, onCode }: { readonly code: string; readonly busy: boolean; readonly onCode: (digits: string) => void }): ReactElement {
  return (
    <label className="st-code">
      <span className="ac-sr">Six-digit code from the email</span>
      <input
        type="text"
        name="code"
        value={code}
        onChange={(e) => onCode(e.target.value.replace(/\D/g, '').slice(0, BOXES.length))}
        autoComplete="one-time-code"
        inputMode="numeric"
        enterKeyHint="go"
        readOnly={busy}
        data-first
      />
      <span className="st-boxes" aria-hidden="true">
        {BOXES.map((i) => (
          <span key={i} {...(i === Math.min(code.length, 5) ? { 'data-here': '' } : {})}>
            {code[i] ?? ''}
          </span>
        ))}
      </span>
    </label>
  );
}

export function CodeStep({ sentTo, next, onBack, onIn }: {
  /** Where the code went, when this page still knows. */
  readonly sentTo: string;
  readonly next: string | null;
  readonly onBack: () => void;
  /** Signed in. The step stays as it is, busy, until the next one takes its place. */
  readonly onIn: (answer: platform.ConfirmSignInResponse) => void;
}): ReactElement {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'in' | 'again' | null>(null);
  const [problem, setProblem] = useState('');
  const [again, setAgain] = useState(false);

  async function enter(typed: string): Promise<void> {
    const digits = cleanCode(typed);
    if (!digits) {
      setProblem(codeMessage(422));
      return;
    }
    setBusy('in');
    setProblem('');
    const res = await api<platform.ConfirmSignInResponse>('POST', '/api/v1/auth/verify/code', { code: digits });
    if (res.ok && res.data) {
      markPending(false);
      feel('right');
      onIn(res.data);
      return;
    }
    setBusy(null);
    setCode('');
    setProblem(codeMessage(res.status));
  }

  async function send(): Promise<void> {
    setBusy('again');
    setProblem('');
    const wrong = await request(sentTo, next);
    setBusy(null);
    setProblem(wrong);
    if (wrong) return;
    markPending(true);
    setCode('');
    setAgain(true);
  }

  return (
    <form
      className="st-step"
      onSubmit={(e) => {
        e.preventDefault();
        void enter(code);
      }}
      noValidate
    >
      {sentTo ? <p className="st-hint st-sent">{sentTo}</p> : null}
      <CodeField
        code={code}
        busy={busy !== null}
        onCode={(digits) => {
          setCode(digits);
          setProblem('');
          // The sixth digit is the last thing to say: there is nothing left to press.
          if (digits.length === BOXES.length && digits !== code) void enter(digits);
        }}
      />
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <Keys back={onBack}>
        <button type="submit" className="st-key" disabled={busy !== null}>
          {busy === 'in' ? 'One moment…' : 'Sign in'}
        </button>
      </Keys>
      <p className="st-fine" role="status">
        {again ? 'Sent again. ' : 'Nothing yet? '}
        {sentTo ? (
          <button type="button" className="st-link" disabled={busy !== null} onClick={() => void send()}>
            {busy === 'again' ? 'Sending…' : 'Send it again'}
          </button>
        ) : (
          <button type="button" className="st-link" onClick={onBack}>
            Use a different email
          </button>
        )}
      </p>
    </form>
  );
}

/** The mailed link, opened: the same lounge while it is checked, and the way to a new code when it is spent. */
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
        markPending(false); // the link spent the token the code shared
        window.location.replace(afterSignIn(res.data, fallback));
      } else setProblem(confirmMessage(res.status));
    })();
  }, [fallback]);

  return (
    <First
      view={{
        screen: 'link',
        title: problem ? 'That link is spent.' : 'Signing you in.',
        lounge: { channel: { on: 'boards' }, seat: problem ? 'open' : 'nobody' },
        body: problem ? (
          <div className="st-step">
            <Notice tone="bad">{problem}</Notice>
            <Keys>
              <a className="st-key" href="/signin">
                Get a code
              </a>
            </Keys>
          </div>
        ) : (
          <Bones />
        ),
      }}
    />
  );
}
