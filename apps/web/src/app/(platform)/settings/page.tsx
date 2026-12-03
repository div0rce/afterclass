'use client';

// Settings: your name, who can see you, what we may send you, and where you are signed in.
import { useEffect, useState, type ReactElement } from 'react';
import { useRouter } from 'next/navigation';
import { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { usePlayer, type Player } from '@/platform/player';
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
          { value: 'public', label: 'Everyone at your university', detail: 'Your stats, achievements and guild are visible.' },
          { value: 'friends', label: 'Friends only', detail: 'Everyone else sees just your name and avatar.' },
          { value: 'private', label: 'Only you', detail: 'Even friends see just your name and avatar.' },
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

function Messages({ player }: { readonly player: Player }): ReactElement {
  const { saved, save } = useSave();
  return (
    <Section title="What we send you">
      <div className="ac-card">
        <label className="ac-check">
          <input
            type="checkbox"
            checked={player.consents.releaseEmail}
            onChange={(e) => void save({ consents: { releaseEmail: e.target.checked } }, e.target.checked ? 'You will get an email when a game comes out.' : 'No more release emails.')}
          />
          <span>
            Email me when a new game comes out
            <small>One short email a week, at most. Sign-in links are sent either way.</small>
          </span>
        </label>
        {saved ? <Notice tone={saved.tone}>{saved.text}</Notice> : null}
      </div>
    </Section>
  );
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
function Texts(): ReactElement | null {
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
      <Section title="Phone and texts">
        <Notice tone="bad">{loaded.error || 'Could not load your text settings.'}</Notice>
      </Section>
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
    <Section title="Phone and texts">
      <div className="ac-card ac-form">
        <p>Texts are optional. Afterclass plays the same without them, and adding a number does not sign you up for anything.</p>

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
        <p>Signing in on a new phone or laptop keeps you signed in there for 30 days. If you lost a device or used a shared computer, sign out of all of them at once.</p>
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

export default function SettingsPage(): ReactElement {
  const { player } = usePlayer();
  return (
    <Room room="settings" lede="Your name, your privacy, and where you are signed in.">
      <Gate loading={player === undefined} signedOut={player === null}>
        {player ? (
          <div className="ac-cols ac-cols--even">
            <div className="ac-stack">
              <Profile player={player} />
              <Privacy player={player} />
            </div>
            <div className="ac-stack">
              <Messages player={player} />
              <Texts />
              <Sessions />
            </div>
          </div>
        ) : null}
      </Gate>
    </Room>
  );
}
