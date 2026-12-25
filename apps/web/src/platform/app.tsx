'use client';

// apps/web — the installed app and its one push, the parts a player sees (docs/FRONTEND.md §9g,
// docs/NOTIFICATIONS.md §14):
//   Installed  counts this browser once when Afterclass first opens from a Home Screen
//   PushAsk    on a finished daily game: one key, one line saying what it sends
//   AppSettings  in Settings: the switch that turns it off in one tap, and how to install
//   RemindAsk, RemindSetting  the same two places inside the iPhone app, which has no web push: one
//                reminder held on the phone itself (native.ts, docs/IOS.md §1)
// The browser's own permission question appears only when the player taps the key or the switch.
import './app.css';
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { push } from '@quad/core';
import { api, useApi } from './api';
import { BLOCKED_LINE, INSTALLED_KEY, isStandalone, pushSupport, subscribedHere, turnOff, turnOn, WORKER_PATH, type PushSupport } from './app-install';
import { pref } from './feed-juice';
import { feel, inShell, notifyState, pressAnswers, REMIND_BLOCKED, REMIND_LINE, remindAfter, remindOn, turnRemindOff, turnRemindOn, type Allowed } from './native';
import { SurfaceView } from './surface-view';
import { Notice, Section } from './ui';

/** Chrome's offer to install, kept from the moment the browser makes it until the player taps Install. */
interface InstallOffer extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ readonly outcome: 'accepted' | 'dismissed' }>;
}
let offer: InstallOffer | null = null;
const watchers = new Set<() => void>();
const setOffer = (next: InstallOffer | null): void => {
  offer = next;
  for (const tell of watchers) tell();
};
const watchOffer = (tell: () => void): (() => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};

function reportInstalled(): void {
  try {
    if (window.localStorage.getItem(INSTALLED_KEY)) return;
  } catch {
    return; // storage refused: better uncounted than counted on every page
  }
  // Counted for a signed-in player only; a visitor's browser tries again once they have signed in.
  void api('POST', '/api/v1/app/installed').then((res) => {
    if (!res.ok) return;
    try {
      window.localStorage.setItem(INSTALLED_KEY, '1');
    } catch {
      // counted once more next time at worst
    }
  });
}

/** Mounted once, on every page: keeps the browser's install offer, and counts an installed app once. */
export function Installed(): null {
  useEffect(() => {
    const keep = (event: Event): void => setOffer(event as InstallOffer);
    const done = (): void => {
      setOffer(null);
      reportInstalled();
    };
    window.addEventListener('beforeinstallprompt', keep);
    window.addEventListener('appinstalled', done);
    if (isStandalone()) reportInstalled();
    // In the iPhone app a key answers the finger: one light tap per press of a button (docs/FEED.md §7.10 for the feed's).
    const press = (event: Event): void => {
      if (event.target instanceof Element && pressAnswers(event.target, pref('sound'))) feel('tap');
    };
    if (inShell()) document.addEventListener('click', press);
    return () => {
      window.removeEventListener('beforeinstallprompt', keep);
      window.removeEventListener('appinstalled', done);
      document.removeEventListener('click', press);
    };
  }, []);
  return null;
}

const never = (): (() => void) => () => undefined;

/** What this browser can do, known only after the page is on the screen (the server cannot tell). */
function useSupport(): PushSupport | null {
  return useSyncExternalStore(never, pushSupport, () => null);
}

/**
 * The account's push state from the server, and whether this browser is one of its devices (`here`,
 * null until the browser has answered). The two differ on a second device, which gets its own key.
 */
function usePush(): { state: push.PushState | null; here: boolean | null; set: (next: push.PushState | null, here: boolean) => void } {
  const loaded = useApi<push.PushState>('/api/v1/push');
  const [changed, setChanged] = useState<push.PushState | null>(null);
  const [here, setHere] = useState<boolean | null>(null);
  const state = changed ?? loaded.data ?? null;
  useEffect(() => {
    let live = true;
    void subscribedHere().then((is) => {
      if (live) setHere((known) => known ?? is);
    });
    return () => {
      live = false;
    };
  }, []);
  const set = (next: push.PushState | null, isHere: boolean): void => {
    setChanged(next);
    setHere(isHere);
  };
  // A browser with push on keeps its worker current: the file may have changed since it was installed.
  useEffect(() => {
    if (state?.on && 'serviceWorker' in navigator) void navigator.serviceWorker.register(WORKER_PATH, { scope: '/' }).catch(() => undefined);
  }, [state?.on]);
  return { state, here, set };
}

/** A bell, drawn like the rest: flat shapes, ink outline. It swings once when push comes on. */
function Bell({ on }: { readonly on: boolean }): ReactElement {
  return (
    <svg className="pw-bell" data-on={on ? '' : undefined} viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
      <g className="pw-bell-body">
        <path d="M16 4c-5 0-8 4-8 9v6l-3 4h22l-3-4v-6c0-5-3-9-8-9Z" fill="var(--pw-bell, #ffd635)" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        <rect x="14" y="1" width="4" height="4" fill="currentColor" />
      </g>
      <path d="M12 26a4 4 0 0 0 8 0Z" fill="currentColor" />
    </svg>
  );
}

/** Safari's way in, as the two things to tap: the Share square, then "Add to Home Screen". */
function InstallSteps(): ReactElement {
  return (
    <p className="pw-steps">
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
        <path d="M7 10H5v11h14V10h-2" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        <path d="M12 15V3m-4 4 4-4 4 4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <span>
        Tap Share, then <strong>Add to Home Screen</strong>.
      </span>
    </p>
  );
}

/**
 * The ask, on a finished game whose score has not settled yet: the first moment a push has something
 * to say. One key and one line. Absent when push is off on the server, already on, or this browser has none.
 */
export function PushAsk(): ReactElement | null {
  const support = useSupport();
  const { state, here, set } = usePush();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [justOn, setJustOn] = useState(false);
  if (!state?.available || !state.publicKey || !state.earned || support === null || support === 'none' || here === null) return null;
  // On for the account and in this browser: nothing left to ask. On elsewhere only: this one is still offered.
  if (state.on && here) {
    return justOn ? (
      <p className="pw-ask pw-ask--on" role="status">
        <Bell on />
        <span>
          On. <small>{push.ASK_DETAIL} Off in Settings.</small>
        </span>
      </p>
    ) : null;
  }
  if (support === 'install') {
    return (
      <div className="pw-ask pw-ask--steps">
        <Bell on={false} />
        <span>
          {push.ASK_LINE}
          <InstallSteps />
        </span>
      </div>
    );
  }
  if (support === 'blocked') return <p className="pw-ask pw-ask--quiet">{BLOCKED_LINE}</p>;
  const key = state.publicKey;
  const tap = async (): Promise<void> => {
    setBusy(true);
    const result = await turnOn(key);
    setBusy(false);
    if (result.ok) {
      setJustOn(true);
      set(result.state, true);
    } else setNote(result.message);
  };
  return (
    <>
      <button type="button" className="pw-ask pw-ask--key" disabled={busy} onClick={() => void tap()}>
        <Bell on={false} />
        <span>
          {push.ASK_LINE} <small>{push.ASK_DETAIL}</small>
        </span>
      </button>
      {note ? (
        <p className="pw-ask pw-ask--quiet" role="status">
          {note}
        </p>
      ) : null}
    </>
  );
}

/** Settings: the push switch (off in one tap, on every device) and how to put Afterclass on a Home Screen. */
export function AppSettings(): ReactElement | null {
  const support = useSupport();
  const { state, here, set } = usePush();
  const install = useSyncExternalStore(watchOffer, () => offer, () => null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ readonly tone: 'good' | 'bad'; readonly text: string } | null>(null);
  if (support === null || !state) return null;
  const canInstall = install !== null;
  const showSteps = support === 'install';
  // Off is always there for an account with push on, even when the server has no keys just now.
  const showSwitch = state.on || (state.available && (support === 'ready' || support === 'blocked'));
  // On for the account, on another device: this one can join without the others being turned off.
  const canJoin = state.available && state.on && here === false && support === 'ready' && state.publicKey !== null;
  if (!showSwitch && !canInstall && !showSteps) return null;

  const flip = async (on: boolean): Promise<void> => {
    setBusy(true);
    if (on && state.publicKey) {
      const result = await turnOn(state.publicKey);
      if (result.ok) set(result.state, true);
      setNote(result.ok ? { tone: 'good', text: 'On. One a day at most.' } : result.message ? { tone: 'bad', text: result.message } : null);
    } else {
      const result = await turnOff();
      if (result.ok && result.state) set(result.state, false);
      setNote(result.ok ? { tone: 'good', text: 'Off on every device.' } : { tone: 'bad', text: result.message });
    }
    setBusy(false);
  };
  const add = async (): Promise<void> => {
    if (!install) return;
    await install.prompt();
    await install.userChoice.catch(() => undefined);
    setOffer(null);
  };
  // Turning it on needs a result first and a browser that allows it; turning it off needs nothing.
  const locked = !state.on && (!state.earned || support !== 'ready');
  const detail = state.on || !locked ? 'One notification a day at most. Off stops it on every device.' : support === 'blocked' ? BLOCKED_LINE : 'Finish a daily game first.';
  return (
    <Section title="App">
      <SurfaceView id="panel.app" />
      <div className="ac-card">
        {showSwitch ? (
          <label className="ac-check">
            <input type="checkbox" checked={state.on} disabled={busy || locked} onChange={(e) => void flip(e.target.checked)} />
            <span>
              Tell me when my daily score settles
              <small>{detail}</small>
            </span>
          </label>
        ) : null}
        {canJoin ? (
          <div className="ac-actions">
            <button type="button" className="ac-btn ac-btn--quiet" disabled={busy} onClick={() => void flip(true)}>
              Turn on for this device too
            </button>
          </div>
        ) : null}
        {showSteps ? <InstallSteps /> : null}
        {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
        {canInstall ? (
          <div className="ac-actions">
            <button type="button" className="ac-btn ac-btn--quiet" onClick={() => void add()}>
              Add to Home Screen
            </button>
          </div>
        ) : null}
      </div>
    </Section>
  );
}

/** What iOS allows on this phone and whether the reminder is on; null outside the iPhone app or before it has answered. */
function useRemind(): { allowed: Allowed | null; on: boolean; set: (allowed: Allowed | null, on: boolean) => void } {
  const [allowed, setAllowed] = useState<Allowed | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    void notifyState().then((state) => {
      if (!live) return;
      setAllowed(state);
      setOn(state === 'on' && remindOn());
    });
    return () => {
      live = false;
    };
  }, []);
  return {
    allowed,
    on,
    set: (next, isOn) => {
      setAllowed(next);
      setOn(isOn);
    },
  };
}

/**
 * The ask inside the iPhone app, on a finished daily game: one key, one line. Once on, each finished
 * game holds tomorrow's reminder on the phone, never before the next game opens (`opensAt`). Absent
 * outside the app.
 */
export function RemindAsk({ opensAt }: { readonly opensAt: string }): ReactElement | null {
  const { allowed, on, set } = useRemind();
  const [busy, setBusy] = useState(false);
  const [justOn, setJustOn] = useState(false);
  // Shown once the game is finished, so now is when they finished (a reminder already held is kept).
  useEffect(() => {
    if (on) void remindAfter(new Date(), new Date(opensAt));
  }, [on, opensAt]);
  if (allowed === null) return null;
  if (on) {
    return justOn ? (
      <p className="pw-ask pw-ask--on" role="status">
        <Bell on />
        <span>
          On. <small>{push.ASK_DETAIL} Off in Settings.</small>
        </span>
      </p>
    ) : null;
  }
  if (allowed === 'off') return <p className="pw-ask pw-ask--quiet">{REMIND_BLOCKED}</p>;
  const tap = async (): Promise<void> => {
    setBusy(true);
    const next = await turnRemindOn({ at: new Date(), nextOpens: new Date(opensAt) });
    setBusy(false);
    if (next === 'on') {
      feel('win');
      setJustOn(true);
    }
    set(next, next === 'on');
  };
  return (
    <button type="button" className="pw-ask pw-ask--key" disabled={busy} onClick={() => void tap()}>
      <Bell on={false} />
      <span>
        {REMIND_LINE} <small>{push.ASK_DETAIL}</small>
      </span>
    </button>
  );
}

/** Settings inside the iPhone app: the reminder's switch, for this phone. Absent outside the app. */
export function RemindSetting(): ReactElement | null {
  const { allowed, on, set } = useRemind();
  const [busy, setBusy] = useState(false);
  if (allowed === null) return null;
  const flip = async (want: boolean): Promise<void> => {
    setBusy(true);
    if (want) {
      const next = await turnRemindOn(null);
      set(next, next === 'on');
    } else {
      await turnRemindOff();
      set(allowed, false);
    }
    setBusy(false);
  };
  return (
    <Section title="This phone">
      <div className="ac-card">
        <label className="ac-check">
          <input type="checkbox" checked={on} disabled={busy || allowed === 'off'} onChange={(e) => void flip(e.target.checked)} />
          <span>
            Remind me when the daily game opens
            <small>{allowed === 'off' ? REMIND_BLOCKED : 'One a day at most, after a day you played.'}</small>
          </span>
        </label>
      </div>
    </Section>
  );
}
