'use client';

// apps/web — staff set how each shop is drawn (docs/SPONSORS.md §15): what its keeper holds up, its
// color and its logo, and how often one student may use its deal (§9.1), which its owner decides.
// The drawing here is the one the shop's feed card and plan page use.
import './desk-shop-look.css';
import { useState, type ReactElement } from 'react';
import { platform } from '@quad/core';
import { api } from './api';
import { ShopScene } from './shop-art';
import { Notice } from './ui';

/** The drawing as the fields stand now: a logo shows only once its path is one the server would keep. */
export function previewLook(look: platform.ShopLook, logo: string): platform.ShopLook {
  const path = logo.trim();
  return { ...look, logo: platform.isCreativePath(path) ? path : null };
}

/** The owner's answer to "how often?", for everyone and for Afterclass+ members, kept the moment it is picked. */
function Every({ sponsor }: { readonly sponsor: platform.StaffSponsor }): ReactElement {
  const [rule, setRule] = useState({ every: sponsor.every, everyPlus: sponsor.everyPlus });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = (next: typeof rule): void => {
    const had = rule;
    setRule(next);
    setBusy(true);
    setError('');
    void api('POST', `/api/v1/staff/sponsors/${encodeURIComponent(sponsor.id)}/deal`, next).then((res) => {
      setBusy(false);
      if (res.ok) return;
      setRule(had);
      setError(res.message);
    });
  };
  return (
    <>
      <label className="ac-field">
        <span>Each student can use its deal</span>
        <select className="ac-input" value={rule.every} disabled={busy} onChange={(e) => save({ ...rule, every: e.target.value as platform.DealEvery })}>
          {platform.DEAL_EVERY.map((e) => (
            <option key={e} value={e}>
              {platform.DEAL_EVERY_LABEL[e]}
            </option>
          ))}
        </select>
      </label>
      <label className="ac-field">
        <span>An Afterclass+ member can use it</span>
        <select className="ac-input" value={rule.everyPlus} disabled={busy} onChange={(e) => save({ ...rule, everyPlus: e.target.value as platform.MemberDealEvery })}>
          {platform.MEMBER_DEAL_EVERY.map((e) => (
            <option key={e} value={e}>
              {e === 'any' ? 'No limit, one at a time' : platform.DEAL_EVERY_LABEL[e]}
            </option>
          ))}
        </select>
      </label>
      {error ? <Notice tone="bad">{error}</Notice> : null}
    </>
  );
}

function Look({ sponsor, onSaved }: { readonly sponsor: platform.StaffSponsor; readonly onSaved: () => void }): ReactElement {
  const [look, setLook] = useState<platform.ShopLook>(sponsor.look);
  const [logo, setLogo] = useState(sponsor.look.logo ?? '');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const save = (): void => {
    setBusy(true);
    setNote('');
    setError('');
    void api<{ look: platform.ShopLook }>('POST', `/api/v1/staff/sponsors/${encodeURIComponent(sponsor.id)}/look`, { kind: look.kind, color: look.color, ...(logo.trim() ? { logo: logo.trim() } : {}) }).then((res) => {
      setBusy(false);
      if (!res.ok) return setError(res.message);
      // What was stored is what is drawn from here on, the logo included. The fields are shut while this runs, so nothing typed since is lost.
      if (res.data) {
        setLook(res.data.look);
        setLogo(res.data.look.logo ?? '');
      }
      setNote('Saved.');
      onSaved();
    });
  };
  return (
    <li className="ac-card dsl-row">
      <div className="dsl-art">
        <ShopScene className="dsl-scene" look={previewLook(look, logo)} name={sponsor.name} sign fit="xMidYMid meet" height={376} />
      </div>
      <form
        className="ac-form dsl-form"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <p>
          <strong>{sponsor.name}</strong>
          {sponsor.lookSet ? null : <span className="ac-dim ac-small"> · not set yet</span>}
        </p>
        <Every sponsor={sponsor} />
        <label className="ac-field">
          <span>Sells</span>
          <select className="ac-input" value={look.kind} disabled={busy} onChange={(e) => setLook({ ...look, kind: e.target.value as platform.ShopArtKind })}>
            {platform.SHOP_ART_KINDS.map((k) => (
              <option key={k} value={k}>
                {platform.SHOP_ART_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="ac-field">
          <span>Its color</span>
          <input className="dsl-color" type="color" value={look.color} disabled={busy} onChange={(e) => setLook({ ...look, color: e.target.value })} />
        </label>
        <label className="ac-field">
          <span>Logo, once the shop has agreed: a file of ours, like /sponsors/name.png</span>
          <input className="ac-input" value={logo} placeholder="/sponsors/name.png" autoComplete="off" disabled={busy} onChange={(e) => setLogo(e.target.value)} />
        </label>
        {error ? <Notice tone="bad">{error}</Notice> : null}
        <button type="submit" className="ac-btn ac-btn--small" disabled={busy}>
          Save
        </button>
        {note ? (
          <span className="ac-small" role="status">
            {note}
          </span>
        ) : null}
      </form>
    </li>
  );
}

export function ShopLooks({ sponsors, onSaved }: { readonly sponsors: readonly platform.StaffSponsor[]; readonly onSaved: () => void }): ReactElement {
  if (sponsors.length === 0) return <p className="ac-hint">Add a sponsor first.</p>;
  return (
    <ul className="ad-stack">
      {sponsors.map((s) => (
        <Look key={s.id} sponsor={s} onSaved={onSaved} />
      ))}
    </ul>
  );
}
