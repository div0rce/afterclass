'use client';

// apps/web — the campus ambassador room (docs/AMBASSADORS.md). A player applies with a sentence or
// two; once staff approve, the page shows their ordinary invite link and the true counts behind it,
// the campus board for the term, and a certificate for each finished term. Every number comes from
// the API, which reads it from the invite records; nothing here is estimated or rounded up.
import './invite.css';
import './ambassadors.css';
import { useState, type ReactElement } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { platform } from '@quad/core';
import { api, useApi } from './api';
import { ShareLink } from './invite';
import { Sprite } from './pixels';
import { usePlayer } from './player';
import { Empty, Gate, Notice, PlayerChip, Room, Section, Tickets } from './ui';

type Page = platform.AmbassadorsResponse;

const count = (n: number): string => n.toLocaleString('en-US');
const dateOf = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });

/** The three numbers, each exactly what the API counted. */
export function Numbers({ numbers }: { readonly numbers: platform.AmbassadorNumbers }): ReactElement {
  const tiles: ReadonlyArray<readonly [string, number, string]> = [
    ['Link opens', numbers.opens, 'Times it was opened'],
    ['Signed up', numbers.signups, 'New accounts'],
    ['Played', numbers.played, 'Played at least once'],
  ];
  return (
    <dl className="amb-numbers">
      {tiles.map(([label, n, what]) => (
        <div key={label} className={label === 'Played' ? 'amb-number amb-number--lead' : 'amb-number'}>
          <dt>{label}</dt>
          <dd>{count(n)}</dd>
          <dd className="amb-number-what">{what}</dd>
        </div>
      ))}
    </dl>
  );
}

function Apply({ data, done }: { readonly data: Page; readonly done: () => void }): ReactElement {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const length = reason.trim().length;
  return (
    <form
      className="ac-card ac-form amb-apply"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        const res = await api('POST', '/api/v1/ambassadors/apply', { reason: reason.trim() });
        setBusy(false);
        if (res.ok) done();
        else setError(res.message);
      }}
    >
      <h2 className="amb-h">Apply for {data.term.name}</h2>
      <label className="ac-field">
        <span>Why you? A sentence or two is plenty.</span>
        <textarea className="ac-input" value={reason} onChange={(event) => setReason(event.target.value)} minLength={10} maxLength={500} rows={4} required placeholder="I run the board game club and half my floor already plays Quad." />
        <span className="ac-hint">Only staff at your university read this. {length > 0 ? `${length} of 500.` : ''}</span>
      </label>
      {error ? <Notice tone="bad">{error}</Notice> : null}
      <button type="submit" className="ac-btn ac-btn--wide" disabled={busy || length < 10}>
        Send my application
      </button>
    </form>
  );
}

function Mine({ data, reload }: { readonly data: Page; readonly reload: () => void }): ReactElement {
  const me = data.me;
  if (!me) return <Apply data={data} done={reload} />;
  if (me.status === 'pending') {
    return (
      <div className="ac-card amb-state">
        <Sprite name="clock" size={28} />
        <div>
          <h2 className="amb-h">Application sent</h2>
          <p className="ac-dim">Staff at your university will read it. You get a notification either way.</p>
        </div>
      </div>
    );
  }
  if (me.status === 'declined' || me.status === 'removed') {
    return (
      <div className="ac-card amb-state">
        <Sprite name="lock" size={28} />
        <div>
          <h2 className="amb-h">{me.status === 'declined' ? `Not this term` : 'Your ambassadorship ended'}</h2>
          <p className="ac-dim">You can apply again for the next term. Every ticket you earned is still yours.</p>
        </div>
      </div>
    );
  }
  return (
    <section className="ac-card amb-live">
      <div className="amb-live-head">
        <span className="amb-badge">
          <Sprite name="crown" size={16} /> Ambassador
        </span>
        <span className="ac-dim ac-small">
          {data.term.name} · counting through {dateOf(new Date(Date.parse(data.term.endsAt) - 1).toISOString())}
        </span>
      </div>
      {me.numbers ? <Numbers numbers={me.numbers} /> : null}
      {me.link ? <ShareLink link={me.link} surface="invite" message="Come play on Afterclass with me:" /> : null}
      <p className="ac-dim ac-small">
        This is your usual invite link. A sign-up counts when someone makes an account through it while you are an ambassador, and plays before the term ends.
      </p>
    </section>
  );
}

function Reward({ data }: { readonly data: Page }): ReactElement {
  const { reward } = data;
  return (
    <p className="amb-reward">
      <Tickets amount={reward.tickets} sign />{' '}
      <span>
        for each student who signs up through your link and plays, on top of the usual invite tickets, up to {count(reward.termCap)} a term
        {reward.item ? `, and the ${reward.item.name} frame with the first` : ''}.
      </span>
    </p>
  );
}

function Board({ data }: { readonly data: Page }): ReactElement {
  return (
    <Section title={`${data.term.name} at your campus`}>
      {data.board.length === 0 ? (
        <Empty icon="trophy" title="No ambassadors yet this term">
          Approved ambassadors show here, ranked by students they brought who played.
        </Empty>
      ) : (
        <ol className="ac-rows amb-board">
          {data.board.map((row, i) => (
            <li key={row.card.handle} className={row.me ? 'ac-row amb-row amb-row--me' : 'ac-row amb-row'}>
              <span className="amb-rank">{i + 1}</span>
              <PlayerChip card={row.card} sub={row.me ? 'You' : undefined} />
              <span className="ac-row-end amb-played">
                <b>{count(row.played)}</b> played
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

function Past({ data }: { readonly data: Page }): ReactElement | null {
  if (data.past.length === 0) return null;
  return (
    <Section title="Your past terms">
      <ul className="ac-rows">
        {data.past.map((p) => (
          <li key={p.term} className="ac-row">
            <span className="ac-player-text amb-grow">
              <span className="ac-player-name">{p.name}</span>
              <span className="ac-player-sub">
                {count(p.played)} {p.played === 1 ? 'student' : 'students'} who played
              </span>
            </span>
            {p.certificate ? (
              <Link className="ac-btn ac-btn--small" href={`/ambassadors/certificate/${p.term}`}>
                Certificate
              </Link>
            ) : (
              <span className="ac-dim ac-small">{p.played === 0 ? 'No certificate' : 'After the term'}</span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Rules({ data }: { readonly data: Page }): ReactElement {
  return (
    <Section title="How it works">
      <div className="ac-card">
        <Reward data={data} />
        <ul className="amb-rules">
          {data.rules.map((rule) => (
            <li key={rule}>
              <Sprite name="check" size={16} />
              <span>{rule}</span>
            </li>
          ))}
        </ul>
        <p className="ac-dim ac-small">
          The full rules are in the <Link href="/terms#ambassadors">terms</Link>. After a term with at least one student who played, you get a certificate with your numbers and a line for your resume.
        </p>
      </div>
    </Section>
  );
}

export function Ambassadors(): ReactElement {
  const { player } = usePlayer();
  const loaded = useApi<Page>(player ? '/api/v1/ambassadors' : null);
  const data = loaded.data;
  return (
    <Room room="ambassadors" title="Campus ambassadors" lede="Bring your campus to Afterclass. Tickets and a frame for every student who plays.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={loaded.error}>
        {data ? (
          <>
            <div className="ac-cols ac-cols--even">
              <Mine data={data} reload={loaded.reload} />
              <Rules data={data} />
            </div>
            <Board data={data} />
            <Past data={data} />
          </>
        ) : null}
      </Gate>
    </Room>
  );
}

/** A line the player can paste: copied with the clipboard, or selected by hand where that fails. */
function ResumeLine({ line }: { readonly line: string }): ReactElement {
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <div className="amb-resume">
      <input className="ac-input" readOnly value={line} aria-label="Resume line" onFocus={(e) => e.currentTarget.select()} />
      <button
        type="button"
        className="ac-btn"
        onClick={() =>
          void navigator.clipboard.writeText(line).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? <Sprite name="check" size={16} /> : null}
        {copied ? 'Copied' : 'Copy'}
      </button>
      {copied === false ? <Notice tone="bad">Could not copy. Press and hold the line to copy it yourself.</Notice> : null}
    </div>
  );
}

export function Certificate(): ReactElement {
  const { term } = useParams<{ term: string }>();
  const { player } = usePlayer();
  const loaded = useApi<platform.AmbassadorCertificate>(player ? `/api/v1/ambassadors/certificate/${encodeURIComponent(term)}` : null);
  const cert = loaded.data;
  const image = `/ambassadors/certificate/${encodeURIComponent(term)}/image`;
  return (
    <Room room="ambassadors" title="Certificate" lede="Your term as a campus ambassador, in true numbers.">
      <Gate loading={player === undefined || (player !== null && cert === undefined)} signedOut={player === null}>
        {cert ? (
          <>
            <p className="ad-crumbs amb-noprint">
              <Link href="/ambassadors">Campus ambassadors</Link>
            </p>
            <article className="amb-cert" aria-label={`Certificate: ${cert.termName}`}>
              <p className="amb-cert-mark">AFTERCLASS</p>
              <p className="amb-cert-small">This certifies that</p>
              <h2 className="amb-cert-name">{cert.card.displayName ?? `@${cert.card.handle}`}</h2>
              <p className="amb-cert-role">Campus Ambassador</p>
              <p className="amb-cert-where">
                {cert.university} · {cert.termName} · {dateOf(`${cert.from}T12:00:00Z`)} to {dateOf(`${cert.to}T12:00:00Z`)}
              </p>
              <p className="amb-cert-big">
                <b>{count(cert.numbers.played)}</b> {cert.numbers.played === 1 ? 'student brought in who played' : 'students brought in who played'}
              </p>
              <p className="amb-cert-small">
                {count(cert.numbers.signups)} signed up through their link · opened {count(cert.numbers.opens)} {cert.numbers.opens === 1 ? 'time' : 'times'}
              </p>
            </article>
            <Section title="For your resume">
              <div className="ac-card amb-noprint">
                <ResumeLine line={cert.resumeLine} />
                <div className="inv-actions">
                  <button type="button" className="ac-btn ac-btn--quiet" onClick={() => window.print()}>
                    Print
                  </button>
                  <a className="ac-btn ac-btn--quiet" href={image} download={`afterclass-ambassador-${term}.png`}>
                    Download image
                  </a>
                </div>
              </div>
            </Section>
          </>
        ) : (
          <Empty
            icon="lock"
            title="No certificate for this term"
            action={
              <Link className="ac-btn" href="/ambassadors">
                Back to ambassadors
              </Link>
            }
          >
            A certificate is issued after a term ends, to an ambassador with at least one student who signed up through their link and played.
          </Empty>
        )}
      </Gate>
    </Room>
  );
}
