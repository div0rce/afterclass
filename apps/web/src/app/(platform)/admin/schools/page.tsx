'use client';

// Staff: the schools students asked for. Counts only: no address is ever sent to this page.
// The API decides who may see or change any of it; this page just shows what it answers.
import { useState, type ReactElement } from 'react';
import type { platform } from '@quad/core';
import { api, useApi } from '@/platform/api';
import { usePlayer } from '@/platform/player';
import { Empty, Gate, Notice, Room } from '@/platform/ui';

type School = platform.StaffSchool;
type Said = { readonly tone: 'good' | 'bad'; readonly text: string } | null;

const same = (a: readonly string[], b: readonly string[]): boolean => [...a].sort().join() === [...b].sort().join();

function SchoolRow({
  school,
  others,
  games,
  defaultThreshold,
  onChange,
}: {
  readonly school: School;
  /** Open schools this one could be merged into. */
  readonly others: readonly School[];
  readonly games: platform.StaffSchoolsResponse['games'];
  readonly defaultThreshold: number;
  readonly onChange: () => void;
}): ReactElement {
  const [name, setName] = useState(school.name);
  const [slug, setSlug] = useState(school.slug);
  const [domains, setDomains] = useState(school.domains.join(', '));
  const [verified, setVerified] = useState(school.verified);
  const [threshold, setThreshold] = useState(school.thresholdOverride?.toString() ?? '');
  const [launchGames, setLaunchGames] = useState<readonly string[]>(school.launchGames);
  const [into, setInto] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(null);

  const at = `/api/v1/staff/schools/${encodeURIComponent(school.slug)}`;

  async function run(method: 'PATCH' | 'POST', path: string, body: unknown, done: (data: unknown) => string): Promise<void> {
    setBusy(true);
    const res = await api<unknown>(method, path, body);
    setBusy(false);
    setSaid(res.ok ? { tone: 'good', text: done(res.data) } : { tone: 'bad', text: res.message });
    if (res.ok) onChange();
  }

  function save(): void {
    const patch: { -readonly [K in keyof platform.UpdateSchoolCommand]: platform.UpdateSchoolCommand[K] } = {};
    const list = domains.split(/[\s,]+/).filter(Boolean);
    const mark = threshold.trim() === '' ? null : Number(threshold);
    if (name.trim() !== school.name) patch.name = name.trim();
    if (slug.trim() !== school.slug) patch.slug = slug.trim();
    if (!same(list, school.domains)) patch.domains = list;
    if (verified !== school.verified) patch.verified = verified;
    if (mark !== (school.thresholdOverride ?? null)) patch.threshold = mark;
    if (!same(launchGames, school.launchGames)) patch.launchGames = launchGames;
    if (Object.keys(patch).length === 0) setSaid({ tone: 'bad', text: 'Nothing changed.' });
    else void run('PATCH', at, patch, () => 'Saved.');
  }

  const setStatus = (status: platform.StaffSchoolStatus, done: string): void => void run('PATCH', at, { status }, () => done);
  const merged = school.mergedInto !== undefined;
  const sheet = school.launchSheet;

  return (
    <details className="ac-card ac-staff">
      <summary>
        <strong>{school.name}</strong>
        <span className="ac-staff-facts">
          <span>{merged ? `merged into ${school.mergedInto ?? ''}` : school.live ? 'live' : school.status}</span>
          <span>
            {school.count.toLocaleString('en-US')} of {school.threshold.toLocaleString('en-US')} confirmed
          </span>
          <span>{school.unconfirmed.toLocaleString('en-US')} unconfirmed</span>
          <span>{school.notify.toLocaleString('en-US')} want the notice</span>
          {school.listed ? <span>on the list</span> : null}
          {school.verified ? null : <span>not verified</span>}
          {school.duplicates.length ? <span>possible duplicate</span> : null}
        </span>
      </summary>

      {merged ? (
        <p className="ac-dim">Its requests were moved to {school.mergedInto}. Nothing more can be changed here.</p>
      ) : (
        <>
          {school.duplicates.length ? <p className="ac-hint">Same name or a shared email domain: {school.duplicates.join(', ')}.</p> : null}
          <form
            className="ac-form"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <label className="ac-field">
              <span>Name</span>
              <input className="ac-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
            </label>
            <label className="ac-field">
              <span>Slug</span>
              <input className="ac-input" value={slug} onChange={(e) => setSlug(e.target.value)} maxLength={60} autoCapitalize="none" spellCheck={false} disabled={school.listed} required />
              <span className="ac-hint">{school.listed ? 'A listed school keeps its slug.' : 'The old address keeps working after a change. A campus opens under this slug.'}</span>
            </label>
            <label className="ac-field">
              <span>Email domains</span>
              <input className="ac-input" value={domains} onChange={(e) => setDomains(e.target.value)} autoCapitalize="none" spellCheck={false} placeholder="example.edu, students.example.edu" />
              <span className="ac-hint">Separated by commas. Subdomains are included.</span>
            </label>
            <label className="ac-check">
              <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
              <span>
                Verified
                <small>The school is real and these domains are its own.</small>
              </span>
            </label>
            <label className="ac-field">
              <span>Review threshold</span>
              <input className="ac-input" type="number" inputMode="numeric" min={1} value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder={`${defaultThreshold} (default)`} />
              <span className="ac-hint">Leave empty to use the default. Reaching it starts nothing by itself.</span>
            </label>
            <fieldset className="ac-staff-games">
              <legend className="ac-legend">Games to open with</legend>
              {games.map((g) => (
                <label key={g.id} className="ac-check">
                  <input
                    type="checkbox"
                    checked={launchGames.includes(g.id)}
                    onChange={(e) => setLaunchGames(e.target.checked ? [...launchGames, g.id] : launchGames.filter((id) => id !== g.id))}
                  />
                  <span>{g.name}</span>
                </label>
              ))}
            </fieldset>
            <div className="ac-actions">
              <button type="submit" className="ac-btn ac-btn--small" disabled={busy}>
                Save
              </button>
            </div>
          </form>

          <div className="ac-actions">
            {school.status === 'requested' ? (
              <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy} onClick={() => setStatus('eligible', 'Marked eligible.')}>
                Mark eligible
              </button>
            ) : null}
            {school.status !== 'approved' ? (
              <button
                type="button"
                className="ac-btn ac-btn--small ac-btn--quiet"
                disabled={busy}
                onClick={() => setStatus('approved', 'Approved. Nothing is open yet: follow the launch sheet.')}
              >
                Approve
              </button>
            ) : null}
            {school.status !== 'requested' ? (
              <button type="button" className="ac-btn ac-btn--small ac-btn--quiet" disabled={busy} onClick={() => setStatus('requested', 'Reopened.')}>
                Reopen
              </button>
            ) : null}
            {school.status !== 'rejected' ? (
              <button
                type="button"
                className="ac-btn ac-btn--small ac-btn--bad"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Reject ${school.name}? It disappears from the public list and takes no more requests.`)) setStatus('rejected', 'Rejected.');
                }}
              >
                Reject
              </button>
            ) : null}
          </div>

          <div className="ac-actions">
            <label className="ac-sr" htmlFor={`merge-${school.slug}`}>
              Merge {school.name} into
            </label>
            <select id={`merge-${school.slug}`} className="ac-input ac-staff-select" value={into} onChange={(e) => setInto(e.target.value)}>
              <option value="">Merge into…</option>
              {others.map((o) => (
                <option key={o.slug} value={o.slug}>
                  {o.name} ({o.slug})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ac-btn ac-btn--small ac-btn--quiet"
              disabled={busy || !into}
              onClick={() => {
                if (window.confirm(`Move every request for ${school.name} to ${into}? This cannot be undone.`)) void run('POST', `${at}/merge`, { into }, () => `Merged into ${into}.`);
              }}
            >
              Merge
            </button>
          </div>

          {sheet ? (
            <div className="ac-stack">
              <h3>Launch sheet</h3>
              <p className="ac-hint">
                Approving opened nothing. Add this entry to TENANTS in packages/config/src/tenants.ts, append the host line to QUAD_TENANT_HOSTS, then follow
                docs/MULTI_TENANCY.md §14a.
              </p>
              <pre className="ac-staff-sheet">{`${JSON.stringify(sheet.tenant, null, 2)}\n\nQUAD_TENANT_HOSTS += ${sheet.tenantHosts}`}</pre>
            </div>
          ) : null}

          <div className="ac-actions">
            <button
              type="button"
              className="ac-btn ac-btn--small"
              disabled={busy || !school.live || school.notify === 0}
              onClick={() => {
                if (window.confirm(`Email the ${school.notify} students who asked to hear when ${school.name} opened? Each address is deleted as its mail is sent.`)) {
                  void run('POST', `${at}/notify-launch`, undefined, (data) => {
                    const r = data as { sent: number; failed: number };
                    return `${r.sent} sent, ${r.failed} failed.`;
                  });
                }
              }}
            >
              Send launch notice
            </button>
            <span className="ac-hint">
              {school.live ? (school.launchNotifiedAt ? `Last sent ${new Date(school.launchNotifiedAt).toLocaleDateString('en-US')}.` : 'This campus is live.') : 'Only once this campus is live.'}
            </span>
          </div>
        </>
      )}
      {said ? <Notice tone={said.tone}>{said.text}</Notice> : null}
    </details>
  );
}

export default function StaffSchoolsPage(): ReactElement {
  const { player } = usePlayer();
  const { data, error, reload } = useApi<platform.StaffSchoolsResponse>(player ? '/api/v1/staff/schools' : null);
  const open = data?.schools.filter((s) => !s.mergedInto && s.status !== 'rejected') ?? [];

  return (
    <Room room="admin" title="School requests" lede="Approving a school opens nothing. It records the decision and gives you the lines to add.">
      <Gate loading={player === undefined || (player !== null && data === undefined)} signedOut={player === null} error={error}>
        {data && data.schools.length === 0 ? (
          <Empty icon="flag" title="No requests yet">
            A school appears here when the first student asks for it.
          </Empty>
        ) : null}
        <p className="ac-dim">Review threshold: {data?.threshold.toLocaleString('en-US')} confirmed students, unless a school sets its own.</p>
        <div className="ac-stack">
          {data?.schools.map((s) => (
            <SchoolRow key={s.slug} school={s} others={open.filter((o) => o.slug !== s.slug)} games={data.games} defaultThreshold={data.threshold} onChange={reload} />
          ))}
        </div>
      </Gate>
    </Room>
  );
}
