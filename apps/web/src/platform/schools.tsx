'use client';

// apps/web — "Add your school". Find a university, see how many of its students asked for
// Afterclass, and add yourself with one university email. None of it needs an account.
// The numbers shown are the server's count of confirmed addresses; nothing here adds to them.
import { useEffect, useRef, useState, type FormEvent, type ReactElement } from 'react';
import Link from 'next/link';
import type { platform } from '@quad/core';
import { isLikelyEmail, retainSignInToken } from '@/auth/auth-client';
import { api, useApi, type ApiResult } from './api';
import { Empty, Gate, Notice, Room, Section } from './ui';

type School = platform.SchoolView;

const num = (n: number): string => n.toLocaleString('en-US');
const students = (n: number): string => `${num(n)} ${n === 1 ? 'student' : 'students'}`;

/** Where a school stands, in one sentence. Never a date and never a promise. */
export function standing(s: School, asked = false): string {
  if (s.status === 'live') return `${s.name} is on Afterclass.`;
  if (s.status === 'approved') return `${s.name} is approved. No opening date is set.`;
  // The viewer just asked: their own request is not counted until they confirm it.
  if (asked) return 'You asked. Confirm your address to be counted.';
  if (s.count >= s.threshold) return `Enough students asked. We are reviewing ${s.name}.`;
  if (s.count === 0) return `Nobody from ${s.name} has asked yet. Be the first.`;
  return `${students(s.count)} asked so far. We review ${s.name} at ${num(s.threshold)}.`;
}

/** The same, short enough for a search row. */
export function shortStanding(s: School): string {
  if (s.status === 'live') return 'Live';
  return s.count > 0 ? `${students(s.count)} in` : 'Be the first';
}

function Share({ school }: { readonly school: School }): ReactElement {
  const [copied, setCopied] = useState(false);
  async function share(): Promise<void> {
    const url = `${window.location.origin}/schools/${school.slug}`;
    try {
      if ('share' in navigator) await navigator.share({ title: `Afterclass at ${school.name}`, url });
      else {
        await (navigator as Navigator).clipboard.writeText(url);
        setCopied(true);
      }
    } catch {
      // The share sheet was closed, or the browser refused the clipboard: nothing to report.
    }
  }
  return (
    <>
      <button type="button" className="ac-btn ac-btn--quiet" onClick={() => void share()}>
        {copied ? 'Link copied' : 'Share'}
      </button>
      <span className="ac-sr" role="status">
        {copied ? 'Link copied' : ''}
      </span>
    </>
  );
}

/** Confirmed students against the review mark: a bar, and the same numbers in words. */
function Progress({ school }: { readonly school: School }): ReactElement {
  return (
    <div className="ac-stack">
      <p className="ac-tally">
        <strong>{num(school.count)}</strong> of {students(school.threshold)}
      </p>
      <progress className="ac-meter" value={Math.min(school.count, school.threshold)} max={school.threshold} aria-label={`Students who asked for Afterclass at ${school.name}`} />
      <p className="ac-hint">Only confirmed university emails are counted. A request is not a promise to open.</p>
    </div>
  );
}

/** One email, one optional tick. `target` is a school from the search, or the name someone typed. */
function RequestForm({ target, onSent }: { readonly target: School | string; readonly onSent?: (sent: boolean) => void }): ReactElement {
  const listed = typeof target === 'string' ? null : target;
  const name = typeof target === 'string' ? target : target.name;
  const [email, setEmail] = useState('');
  const [notify, setNotify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sentTo, setSentTo] = useState('');
  useEffect(() => onSent?.(sentTo !== ''), [sentTo, onSent]);

  async function send(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    const address = email.trim();
    if (!isLikelyEmail(address)) {
      setProblem('Enter your university email address.');
      return;
    }
    setBusy(true);
    setProblem('');
    const res = await api('POST', '/api/v1/schools/interest', { school: listed ? listed.slug : { name }, email: address, notify });
    setBusy(false);
    if (res.status === 202) setSentTo(address.slice(address.lastIndexOf('@') + 1).toLowerCase());
    else setProblem(res.message);
  }

  if (sentTo) {
    return (
      <Section title={`Check your ${sentTo} inbox`}>
        <div className="ac-card" role="status">
          <p>
            We sent a link to confirm your address. Open it within 24 hours and you are counted for <strong>{name}</strong>.
          </p>
          <p className="ac-hint">Nothing there? Look in spam. An address that is already counted is not emailed again.</p>
          <div className="ac-actions">
            <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void send()}>
              {busy ? 'Sending…' : 'Send it again'}
            </button>
            <button type="button" className="ac-link" onClick={() => setSentTo('')}>
              Use a different email
            </button>
          </div>
          {problem ? <Notice tone="bad">{problem}</Notice> : null}
        </div>
      </Section>
    );
  }

  const domains = listed?.domains ?? [];
  return (
    <Section title={listed ? 'Count me in' : `Ask for ${name}`}>
      <form className="ac-card ac-form" onSubmit={(e) => void send(e)} noValidate>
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
            placeholder={`you@${domains[0] ?? 'yourschool.edu'}`}
            required
          />
          <span className="ac-hint">{domains.length ? `Use your ${domains.join(' or ')} address.` : 'Use the address your school gave you.'}</span>
        </label>
        <label className="ac-check">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />
          <span>
            Email me when Afterclass opens at {name}
            <small>One email. Your address is deleted once it is sent.</small>
          </span>
        </label>
        <button type="submit" className="ac-btn ac-btn--wide" disabled={busy}>
          {busy ? 'Sending…' : 'Count me in'}
        </button>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <p className="ac-hint">
          We email you a link to confirm you study there, then keep only a scrambled form of the address so you count once. The address itself is kept
          only if you tick the box. <a href="/privacy">Privacy policy</a>
        </p>
      </form>
    </Section>
  );
}

/** /schools: one field. Results as you type; a school nobody listed can be asked for by name. */
export function SchoolSearch(): ReactElement {
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ readonly q: string; readonly schools: readonly School[]; readonly error: string } | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let active = true;
    const term = q.trim();
    // Wait for a pause in typing; the first load (nothing typed) goes straight away.
    const timer = setTimeout(
      () =>
        void api<platform.SchoolsResponse>('GET', `/api/v1/schools?q=${encodeURIComponent(term)}`).then((res) => {
          if (!active) return;
          const schools = res.data?.schools ?? [];
          setFound({ q: term, schools, error: res.ok ? '' : res.message });
          // Nothing matched: offer to ask for the name as typed, and keep offering while they type on.
          if (res.ok && schools.length === 0 && term.length >= 3) setAsking(true);
        }),
      term ? 250 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q]);

  const name = q.trim().replace(/\s+/g, ' ');
  const searching = (found?.q.length ?? 0) >= 2;
  const schools = found?.schools ?? [];
  const summary = !found ? '' : schools.length ? `${num(schools.length)} ${schools.length === 1 ? 'school' : 'schools'} shown.` : searching ? 'No school matches.' : '';

  return (
    <Room room="schools" title="Add your school" lede="Don't see your school? Bring Afterclass to your campus.">
      <div className="ac-school-find">
        <Section>
          <label className="ac-field">
            <span>Find your school</span>
            <input
              className="ac-input"
              type="search"
              name="q"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={80}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder="Type its name"
              aria-controls="ac-school-results"
            />
          </label>
          <p className="ac-sr" role="status">
            {summary}
          </p>
          {found?.error ? <Notice tone="bad">{found.error}</Notice> : null}
          {!found ? (
            <p className="ac-loading" role="status">
              Loading…
            </p>
          ) : null}
          <ul id="ac-school-results" className="ac-rows" aria-label={searching ? 'Matching schools' : 'On Afterclass, and most asked for'}>
            {schools.map((s) => (
              <li key={s.slug}>
                <Link className="ac-row ac-school" href={`/schools/${s.slug}`}>
                  <span>{s.name}</span>
                  <span className={`ac-row-end ac-school-state${s.status === 'live' ? ' ac-school-state--live' : ''}`}>{shortStanding(s)}</span>
                </Link>
              </li>
            ))}
          </ul>
          {found && searching && schools.length === 0 && !found.error ? <p className="ac-dim">No school matches “{found.q}”.</p> : null}
          {name.length >= 3 && !asking && schools.length > 0 ? (
            <p>
              <button type="button" className="ac-link" onClick={() => setAsking(true)}>
                My school is not listed
              </button>
            </p>
          ) : null}
        </Section>
        {asking && name.length >= 3 ? <RequestForm target={name} /> : null}
        {asking && name.length < 3 ? <p className="ac-dim">Type the full name of your school above to ask for it.</p> : null}
      </div>
    </Room>
  );
}

/** /schools/[slug]: one school. `name` is what the server already knew, so the title never flickers. */
export function SchoolPage({ slug, name }: { readonly slug: string; readonly name: string | null }): ReactElement {
  const { data, error, status } = useApi<platform.SchoolResponse>(`/api/v1/schools/${encodeURIComponent(slug)}`);
  const school = data?.school;
  const [asked, setAsked] = useState(false);

  if (!school) {
    return (
      <Room room="schools" title={status === 404 ? 'School not found' : (name ?? 'Add your school')}>
        {status === 404 ? (
          <Empty
            icon="eye"
            title="We couldn't find that school"
            action={
              <Link className="ac-btn" href="/schools">
                Search schools
              </Link>
            }
          >
            It may be listed under another name.
          </Empty>
        ) : (
          <Gate loading={data === undefined} error={error || 'Something went wrong. Try again.'}>
            {null}
          </Gate>
        )}
      </Room>
    );
  }

  const live = school.status === 'live';
  // A campus plays on its own host, reached the same way this page was (scheme and port included).
  const play = live && school.playHost ? `${window.location.protocol}//${school.playHost}${window.location.port ? `:${window.location.port}` : ''}` : '/signin';
  return (
    <Room room="schools" title={school.name} lede={standing(school, asked)}>
      {/* On a phone: the count, then the form, then sharing. On a desk the form sits beside the other two. */}
      <div className="ac-school-page">
        <div className="ac-card">
          {live ? <p>Sign in with your {school.name} email and you are in.</p> : <Progress school={school} />}
          {school.recognized ? null : <p className="ac-hint">A student added this school. We have not checked it yet.</p>}
          {live ? (
            <div className="ac-actions">
              <a className="ac-btn" href={play}>
                Play now
              </a>
            </div>
          ) : null}
        </div>
        {live ? null : <RequestForm target={school} onSent={setAsked} />}
        <div className="ac-actions">
          <Share school={school} />
          <Link className="ac-link" href="/schools">
            All schools
          </Link>
        </div>
      </div>
    </Room>
  );
}

/** Keep the token from a mailed link and take it out of the address bar (and so out of history). */
export function useMailedToken(): { readonly current: string | null | undefined } {
  const token = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    token.current = retainSignInToken(token.current, window.location.search);
    if (window.location.search) window.history.replaceState({}, '', window.location.pathname);
  }, []);
  return token;
}

/**
 * /schools/confirm. Counting takes one press rather than happening on load: mail filters open the
 * links they scan, and an address must not be counted because a filter looked at its mail.
 */
export function ConfirmSchool(): ReactElement {
  const token = useMailedToken();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ApiResult<platform.SchoolResponse> | null>(null);

  async function confirm(): Promise<void> {
    setBusy(true);
    setResult(await api<platform.SchoolResponse>('POST', '/api/v1/schools/interest/confirm', { token: token.current ?? '' }));
    setBusy(false);
  }

  const school = result?.data?.school;
  if (school) {
    return (
      <Room room="schools" title="You're counted" icon="check" lede={`You're counted for ${school.name}.`}>
        <div className="ac-card" role="status">
          {school.status === 'live' ? <p>{standing(school)} Sign in with the same email to play.</p> : <Progress school={school} />}
          <div className="ac-actions">
            <Share school={school} />
            <Link className="ac-link" href={`/schools/${school.slug}`}>
              See {school.name}
            </Link>
          </div>
        </div>
      </Room>
    );
  }
  if (result) {
    return (
      <Room room="schools" title="That link didn't work" icon="cross">
        <div className="ac-card">
          <Notice tone="bad">{result.message}</Notice>
          <div className="ac-actions">
            <Link className="ac-btn" href="/schools">
              Find your school
            </Link>
          </div>
        </div>
      </Room>
    );
  }
  return (
    <Room room="schools" title="Confirm your request" icon="mail" lede="One press and you are counted.">
      <div className="ac-card">
        <p>This confirms the university email you asked with. You are counted once, and your address is never shown to anyone.</p>
        <div className="ac-actions">
          <button type="button" className="ac-btn" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'Confirming…' : 'Count me in'}
          </button>
        </div>
      </div>
    </Room>
  );
}

/** /schools/unsubscribe: the link in our mail. One press, for the same reason confirming takes one. */
export function UnsubscribeSchool(): ReactElement {
  const token = useMailedToken();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<boolean | null>(null);

  async function stop(): Promise<void> {
    setBusy(true);
    const res = await api('POST', '/api/v1/schools/interest/unsubscribe', { token: token.current ?? '' });
    setBusy(false);
    setDone(res.ok);
  }

  return (
    <Room room="schools" title={done ? 'No more email' : 'Stop the email'} icon={done ? 'check' : 'mail'}>
      <div className="ac-card">
        {done ? (
          <p role="status">We deleted your address and will not email you about this. If you confirmed your request, you still count for your school.</p>
        ) : (
          <>
            <p>One press deletes your address from the request list. You will not get the email about your school opening.</p>
            <div className="ac-actions">
              <button type="button" className="ac-btn" disabled={busy} onClick={() => void stop()}>
                {busy ? 'Deleting…' : 'Delete my address'}
              </button>
            </div>
            {done === false ? <Notice tone="bad">That did not go through. Try again.</Notice> : null}
          </>
        )}
        <div className="ac-actions">
          <Link className="ac-link" href="/schools">
            All schools
          </Link>
        </div>
      </div>
    </Room>
  );
}
