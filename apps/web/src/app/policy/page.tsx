// apps/web — content policy for players and moderators (LG-2). Mirrors docs/CONTENT_POLICY.md;
// the repository doc is authoritative. Static page (no data), linked from the Terms and the moderator console.
import { SessionBadge } from '@/auth/session-badge';
import { AppBar } from '@/components/ui/app-bar';
import { mainNav } from '@/components/main-nav';
import { resolveCurrentTenant } from '@/lib/tenant';

export const metadata = { title: 'Content policy' };

export default async function PolicyPage(): Promise<React.ReactElement> {
  const tenant = await resolveCurrentTenant();

  return (
    <main className="quad-page">
      <p className="quad-board-label">Content policy</p>
      <div className="quad-panel">
        <AppBar
          tenantLabel={tenant?.title ?? null}
          nav={mainNav()}
          right={<SessionBadge />}
        />
        <div style={{ padding: 'clamp(20px, 4vw, 32px)', maxWidth: 720, lineHeight: 1.5 }}>
      <h1>Afterclass content policy</h1>
      <p>
        What is allowed in anything you make or write on Afterclass and its games, what is prohibited, and how
        moderators respond — proportionately and accountably. It covers pixels on Quad&apos;s canvas; handles,
        display names and bios; guild names, tags and descriptions; Workshop drawings, names and descriptions;
        and report notes. This is the platform baseline; a school may add stricter rules but never weaken these
        prohibitions. Viewing is public; making anything requires an eligible, signed-in account, so everything
        is attributable.
      </p>

      <h2>Prohibited content</h2>
      <ul>
        <li><strong>Hate &amp; harassment</strong> — attacks based on a protected characteristic; targeted harassment or incitement.</li>
        <li><strong>Sexual &amp; explicit content</strong> — pornographic imagery; any sexualization of minors is reported and permanently banned.</li>
        <li><strong>Violence &amp; threats</strong> — threats, incitement, or glorification of violence or terrorism.</li>
        <li><strong>Illegal content</strong> — unlawful content or content facilitating illegal activity.</li>
        <li><strong>Private information</strong> — personal/identifying information about anyone without consent (doxxing).</li>
        <li><strong>Impersonation &amp; deception</strong> — impersonating a person or institution; coordinated deception.</li>
        <li><strong>Work you don&apos;t have the right to use</strong> — copying someone else&apos;s art or other protected work, for example into a Workshop submission.</li>
        <li><strong>Spam &amp; system abuse</strong> — bots, scripts or extra accounts to get around any game&apos;s limits (like Quad&apos;s cooldown), rate-limit abuse, mass defacement, or farming tickets, invites, power-ups or Workshop sales (for example inviting yourself or buying your own items with extra accounts).</li>
      </ul>
      <p>Content that is prohibited only <em>in aggregate</em> (e.g. a slur spelled across many cells) is governed by the aggregate.</p>

      <h2>How moderators respond</h2>
      <p>Choose the least severe action that addresses the violation. Every action is recorded in the audit log (actor, action, target, reason, time) — nothing is silent.</p>
      <p><strong>On content:</strong> revert a placement (pixel rollback) or a region (region rollback). Reverted content is removed from public history.</p>
      <p><strong>Elsewhere on Afterclass:</strong> staff can also take down or hide Workshop items and refund buyers, suspend, restore or disband guilds, remove a player from scoreboards, and grant or remove tickets.</p>
      <p><strong>On member conduct (escalating):</strong></p>
      <ol>
        <li>Resolve or dismiss a report (triage; dismiss non-violations).</li>
        <li>Suspend — removal of all access: sessions end at once and the member can&apos;t sign in, until a moderator reinstates them.</li>
        <li>Ban — permanent removal for egregious violations or persistent abuse.</li>
        <li>Reinstate — restore a suspended/banned member (e.g. on a successful appeal).</li>
      </ol>
      <p><strong>Emergency:</strong> an administrator may freeze the active canvas during an incident (placement stops, viewing continues).</p>

      <h2>Due process, reversal &amp; appeals</h2>
      <ul>
        <li><strong>Attribution, not surveillance</strong> — act on content and conduct using only the public handle; private data (email) is never exposed.</li>
        <li><strong>Reversibility</strong> — content rollbacks are audited compensating actions; member actions can be undone by reinstating.</li>
        <li><strong>Appeals</strong> — a suspended/banned member may appeal by emailing <a href="mailto:hello@afterclass.lol">hello@afterclass.lol</a>; a successful appeal leads to reinstatement.</li>
        <li><strong>Consistency</strong> — apply the policy evenly; act on violations, not on content you merely dislike.</li>
      </ul>

      <p style={{ color: '#666' }}>The repository document <code>docs/CONTENT_POLICY.md</code> is authoritative.</p>
        </div>
      </div>
    </main>
  );
}
