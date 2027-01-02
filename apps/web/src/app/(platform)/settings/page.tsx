'use client';

// Settings: your name, who can see you, what we may send you, and where you are signed in.
import { useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import { type feed, platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { AppSettings, RemindSetting } from '@/platform/app';
import { PassingSetting } from '@/platform/passing';
import { usePlayer, type Player } from '@/platform/player';
import { StartOver } from '@/platform/start-over';
import { Texts } from '@/platform/texts';
import { Gate, Notice, Room, Section } from '@/platform/ui';

type Saved = { readonly tone: 'good' | 'bad'; readonly text: string } | null;

function useSave(): { saved: Saved; busy: boolean; save: (patch: platform.UpdateAccountCommand, done?: string) => Promise<boolean> } {
  const { refresh } = usePlayer();
  const [saved, setSaved] = useState<Saved>(null);
  const [busy, setBusy] = useState(false);
  async function save(patch: platform.UpdateAccountCommand, done = 'Saved.'): Promise<boolean> {
    setBusy(true);
    const res = await api('PATCH', '/api/v1/account', patch);
    setBusy(false);
    setSaved(res.ok ? { tone: 'good', text: done } : { tone: 'bad', text: res.status === 409 && patch.handle ? `@${patch.handle} is taken. Try another.` : res.message });
    if (res.ok) await refresh();
    return res.ok;
  }
  return { saved, busy, save };
}

function Profile({ player }: { readonly player: Player }): ReactElement {
  const { saved, busy, save } = useSave();
  const [handle, setHandle] = useState(player.card.handle);
  const [displayName, setDisplayName] = useState(player.card.displayName ?? '');
  const [bio, setBio] = useState(player.bio ?? '');
  return (
    <Section title="Profile">
      <form
        className="ac-card ac-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ ...(handle.trim() !== player.card.handle ? { handle: handle.trim() } : {}), displayName, bio });
        }}
      >
        <label className="ac-field">
          <span>Username</span>
          <input className="ac-input" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={24} autoCapitalize="none" spellCheck={false} required />
          <span className="ac-hint">3 to 24 letters, numbers, underscores or hyphens. Your profile link changes with it.</span>
        </label>
        <label className="ac-field">
          <span>Display name (optional)</span>
          <input className="ac-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} />
        </label>
        <label className="ac-field">
          <span>Bio (optional)</span>
          <textarea className="ac-input" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={160} />
          <span className="ac-hint">{160 - bio.length} characters left.</span>
        </label>
        {saved ? <Notice tone={saved.tone}>{saved.text}</Notice> : null}
        <div className="ac-actions">
          <button type="submit" className="ac-btn" disabled={busy}>
            {busy ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </form>
    </Section>
  );
}

function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  readonly legend: string;
  readonly name: string;
  readonly value: T;
  readonly options: ReadonlyArray<{ readonly value: T; readonly label: string; readonly detail: string }>;
  readonly onChange: (value: T) => void;
}): ReactElement {
  return (
    <fieldset className="ac-card" style={{ border: 0, margin: 0 }}>
      <legend className="ac-legend">{legend}</legend>
      {options.map((o) => (
        <label key={o.value} className="ac-check">
          <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} />
          <span>
            {o.label}
            <small>{o.detail}</small>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

function Privacy({ player }: { readonly player: Player }): ReactElement {
  const { saved, save } = useSave();
  const { privacy } = player;
  return (
    <Section title="Privacy">
      <Choice
        legend="Who can see your profile"
        name="profile"
        value={privacy.profileVisibility}
        onChange={(profileVisibility) => void save({ privacy: { profileVisibility } })}
        options={[
          { value: 'public', label: 'Everyone at your university', detail: 'Your stats, achievements and crew are visible.' },
          { value: 'friends', label: 'Friends only', detail: 'Everyone else sees just your name and character.' },
          { value: 'private', label: 'Only you', detail: 'Even friends see just your name and character.' },
        ]}
      />
      <Choice
        legend="Who can send you friend requests"
        name="requests"
        value={privacy.friendRequestPolicy}
        onChange={(friendRequestPolicy) => void save({ privacy: { friendRequestPolicy } })}
        options={[
          { value: 'everyone', label: 'Anyone at your university', detail: 'You still choose which requests to accept.' },
          { value: 'nobody', label: 'Nobody', detail: 'You can still send requests yourself.' },
        ]}
      />
      <Choice
        legend="Who sees what you have been up to"
        name="activity"
        value={privacy.activityVisibility}
        onChange={(activityVisibility) => void save({ privacy: { activityVisibility } })}
        options={[
          { value: 'friends', label: 'Friends', detail: 'Friends see which game you last played, and on which day.' },
          { value: 'nobody', label: 'Nobody', detail: 'Nothing about when or what you play shows on anyone’s friends list.' },
        ]}
      />
      {saved ? <Notice tone={saved.tone}>{saved.text}</Notice> : null}
      <p className="ac-hint">Your email address and phone number are never shown to other players, whatever you choose here.</p>
    </Section>
  );
}

/** Mail that is on until turned off (docs/NOTIFICATIONS.md §12). Each email also carries its own unsubscribe link. */
const MAIL: ReadonlyArray<{ readonly key: keyof platform.MailSwitches; readonly label: string; readonly detail: string; readonly on: string; readonly off: string }> = [
  {
    key: 'rivalEmail',
    label: 'Email me when someone passes me or paints over my pixels',
    detail: 'One email a day at most, only on a day it happened, with the real numbers.',
    on: 'Rival emails are on.',
    off: 'No more rival emails.',
  },
  {
    key: 'rivalInbox',
    label: 'Show the same in my notifications',
    detail: 'One line in your notifications on a day it happened.',
    on: 'Rival notifications are on.',
    off: 'No more rival notifications.',
  },
  {
    key: 'weeklyEmail',
    label: 'Email me the weekly campus standing',
    detail: 'Sent after a week you played, only when two or more campuses played.',
    on: 'The weekly email is on.',
    off: 'No more weekly emails.',
  },
  {
    key: 'offers',
    label: 'Tell me when my Afterclass+ is ending or I left a checkout',
    detail: 'One notification and one email a month at most. Card problems are always emailed.',
    on: 'Membership and checkout messages are on.',
    off: 'No more membership and checkout messages.',
  },
];

function Messages({ player }: { readonly player: Player }): ReactElement {
  const { saved, save } = useSave();
  return (
    <Section title="What we send you">
      <div className="ac-card">
        <label className="ac-check">
          <input
            type="checkbox"
            checked={player.consents.releaseEmail}
            onChange={(e) => void save({ consents: { releaseEmail: e.target.checked } }, e.target.checked ? 'You will hear when a game comes out.' : 'No more new-game alerts.')}
          />
          <span>
            Tell me when a new game comes out
            <small>One notification and one email per new game, never during a break. Sign-in links are sent either way.</small>
          </span>
        </label>
        {MAIL.map((m) => (
          <label key={m.key} className="ac-check">
            <input
              type="checkbox"
              checked={player.mail[m.key]}
              onChange={(e) => void save({ mail: { [m.key]: e.target.checked } }, e.target.checked ? m.on : m.off)}
            />
            <span>
              {m.label}
              <small>{m.detail}</small>
            </span>
          </label>
        ))}
        {saved ? <Notice tone={saved.tone}>{saved.text}</Notice> : null}
      </div>
    </Section>
  );
}

/** The feed's own switches (docs/FEED.md §4, §7.2): who is named, what the mix learns from, and a clean start. */
/**
 * Graduation year, the Instagram handle, and the age answer of an account that said it is under 18 (docs/PROFILES.md "Details"). The handle
 * field is there only for an account that is 18 or older; the server decides the same again.
 */
function About({ player }: { readonly player: Player }): ReactElement {
  const { saved, busy, save } = useSave();
  const { details } = player;
  const offer = useApi<platform.OnboardingResponse>('/api/v1/account/onboarding');
  const [instagram, setInstagram] = useState(details.instagram ?? '');
  // A year picked in an earlier term stays in the list after the list has moved on.
  const years = [...new Set([...(details.graduationYear ? [details.graduationYear] : []), ...(offer.data?.years ?? [])])].sort();
  const adult = details.age === 'adult';
  return (
    <Section title="About you">
      <div className="ac-card ac-form">
        <label className="ac-field">
          <span>Graduation year</span>
          <select className="ac-input" value={details.graduationYear ?? ''} disabled={busy} onChange={(e) => void save({ graduationYear: Number(e.target.value) })}>
            {details.graduationYear ? null : <option value="">Pick a year</option>}
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {/* Afterclass is 18 and over (ADR-0059), so only an account that said otherwise still has an answer to change. */}
        {details.age === 'minor' ? (
          <Choice
            legend="Are you 18 or older?"
            name="adult"
            value={details.age ?? ''}
            onChange={(age) => {
              void save({ adult: age === 'adult' });
            }}
            options={[
              { value: 'adult', label: '18 or older', detail: 'You can add an Instagram handle below.' },
              { value: 'minor', label: 'Under 18', detail: 'You are still counted and ranked. No feed card names you.' },
            ]}
          />
        ) : null}
        {adult ? (
          <form
            className="ac-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save({ instagram: instagram.trim() || null }, instagram.trim() ? 'Your Instagram is on your profile.' : 'Your Instagram is off your profile.');
            }}
          >
            <label className="ac-field">
              <span>Instagram (optional)</span>
              <input className="ac-input" value={instagram} onChange={(e) => setInstagram(e.target.value)} maxLength={31} autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="@yourhandle" />
              <span className="ac-hint">Off unless you add one. Only signed-in students see it, on your profile.</span>
            </label>
            <div className="ac-actions">
              <button type="submit" className="ac-btn" disabled={busy || instagram.trim().replace(/^@/, '').toLowerCase() === (details.instagram ?? '')}>
                {busy ? 'Saving…' : instagram.trim() ? 'Save Instagram' : 'Remove Instagram'}
              </button>
            </div>
          </form>
        ) : null}
        {saved ? <Notice tone={saved.tone}>{saved.text}</Notice> : null}
      </div>
    </Section>
  );
}

function Feed(): ReactElement | null {
  const loaded = useApi<feed.FeedPrefs>('/api/v1/feed/me');
  const [prefs, setPrefs] = useState<feed.FeedPrefs | null>(null);
  const [note, setNote] = useState<Saved>(null);
  const now = prefs ?? loaded.data ?? null;
  if (!now) return null;
  const set = async (patch: Partial<feed.FeedPrefs>, done: string): Promise<void> => {
    const res = await api<feed.FeedPrefs>('PUT', '/api/v1/feed/me', patch);
    if (res.ok && res.data) setPrefs(res.data);
    setNote(res.ok ? { tone: 'good', text: done } : { tone: 'bad', text: res.message });
  };
  const reset = async (): Promise<void> => {
    const res = await api('POST', '/api/v1/feed/reset', {});
    setNote(res.ok ? { tone: 'good', text: 'Your feed is reset.' } : { tone: 'bad', text: res.message });
  };
  return (
    <Section title="Feed">
      <div className="ac-card">
        <label className="ac-check">
          <input type="checkbox" checked={now.hidden} onChange={(e) => void set({ hidden: e.target.checked }, e.target.checked ? 'No feed card names you now.' : 'Feed cards can name you again.')} />
          <span>
            Hide me from the feed
            <small>You are still counted and ranked on boards. No card on anyone&apos;s feed names you.</small>
          </span>
        </label>
        <label className="ac-check">
          <input type="checkbox" checked={now.tailor} onChange={(e) => void set({ tailor: e.target.checked }, e.target.checked ? 'Your feed learns from what you play.' : 'Your feed uses the campus only.')} />
          <span>
            Tailor my feed to what I play
            <small>Off, the cards after the catch-up follow what the whole campus plays, not you.</small>
          </span>
        </label>
        {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
        <div className="ac-actions">
          <button type="button" className="ac-btn ac-btn--quiet" onClick={() => void reset()}>
            Reset my feed
          </button>
        </div>
      </div>
    </Section>
  );
}

function Sessions(): ReactElement {
  const router = useRouter();
  const { refresh } = usePlayer();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  async function everywhere(): Promise<void> {
    setBusy(true);
    const res = await api('POST', '/api/v1/auth/signout-all');
    if (res.ok) {
      await refresh();
      router.push('/');
    } else {
      setBusy(false);
      setProblem(res.message);
    }
  }
  return (
    <Section title="Signed-in devices">
      <div className="ac-card">
        <p>Lost a phone, or used a shared computer? Sign out everywhere at once.</p>
        {problem ? <Notice tone="bad">{problem}</Notice> : null}
        <div className="ac-actions">
          <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void everywhere()}>
            {busy ? 'Signing out…' : 'Sign out everywhere'}
          </button>
        </div>
      </div>
    </Section>
  );
}

/** Delete the account (docs/PRIVACY.md §6). Two steps, and the username typed out: it cannot be undone. */
function Leave({ player }: { readonly player: Player }): ReactElement {
  const router = useRouter();
  const { refresh } = usePlayer();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const handle = player.card.handle;
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === handle.toLowerCase();
  async function leave(e: { preventDefault(): void }): Promise<void> {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setProblem('');
    const res = await api('DELETE', '/api/v1/account', { confirm: typed });
    if (res.ok) {
      await refresh();
      router.push('/');
      return;
    }
    setBusy(false);
    setProblem(res.message);
  }
  return (
    <Section title="Delete account">
      <div className="ac-card">
        <p>
          Deletes your email, username, room, friends, daily games and settings, and ends Afterclass+. Pixels you placed and your ticket history stay,
          with no name on them. <a href="/privacy">What stays and why</a>
        </p>
        {open ? (
          <form className="ac-form" onSubmit={(e) => void leave(e)} noValidate>
            <label className="ac-field">
              <span>Type your username, {handle}, to delete it for good</span>
              <input
                className="ac-input"
                type="text"
                name="confirm"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </label>
            {problem ? <Notice tone="bad">{problem}</Notice> : null}
            <div className="ac-actions">
              <button type="submit" className="ac-btn ac-btn--bad" disabled={!matches || busy}>
                {busy ? 'Deleting…' : 'Delete my account'}
              </button>
              <button
                type="button"
                className="ac-btn ac-btn--quiet"
                disabled={busy}
                onClick={() => {
                  setOpen(false);
                  setTyped('');
                  setProblem('');
                }}
              >
                Keep it
              </button>
            </div>
          </form>
        ) : (
          <div className="ac-actions">
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => setOpen(true)}>
              Delete account
            </button>
          </div>
        )}
      </div>
    </Section>
  );
}

export default function SettingsPage(): ReactElement {
  const { player } = usePlayer();
  return (
    <Room room="settings" lede="Your name, your privacy, and where you are signed in.">
      <Gate loading={player === undefined} signedOut={player === null}>
        {player ? (
          <div className="ac-cols ac-cols--even">
            <div className="ac-stack">
              <StartOver player={player} />
              <Profile player={player} />
              <About player={player} />
              <Privacy player={player} />
              <PassingSetting />
              <Feed />
            </div>
            <div className="ac-stack">
              <Messages player={player} />
              <AppSettings />
              <RemindSetting />
              <Texts />
              <Sessions />
              <Leave player={player} />
            </div>
          </div>
        ) : null}
      </Gate>
    </Room>
  );
}
