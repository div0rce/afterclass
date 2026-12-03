// apps/web — Terms of Service. Mirrors docs/TERMS.md; the repository doc is authoritative.
// Static page (no data), linked from sign-in.
import { SessionBadge } from '@/auth/session-badge';
import { AppBar } from '@/components/ui/app-bar';
import { mainNav } from '@/components/main-nav';
import { resolveCurrentTenant } from '@/lib/tenant';

export const metadata = { title: 'Terms of Service' };

const CONTACT = 'moustafa.nasr@rutgers.edu';

export default async function TermsPage(): Promise<React.ReactElement> {
  const tenant = await resolveCurrentTenant();

  return (
    <main className="quad-page">
      <p className="quad-board-label">Terms</p>
      <div className="quad-panel">
        <AppBar tenantLabel={tenant?.title ?? null} nav={mainNav()} right={<SessionBadge />} />
        <div style={{ padding: 'clamp(20px, 4vw, 32px)', maxWidth: 720, lineHeight: 1.5 }}>
          <h1>Terms of Service</h1>
          <p>Effective date: [EFFECTIVE DATE]</p>

          <h2>1. Who we are</h2>
          <p>
            Rutgers Quad (&quot;Quad&quot;, &quot;we&quot;, &quot;us&quot;) is an independent, student-run project
            operated by <strong>Moustafa Nasr</strong>. You can reach us at{' '}
            <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
          <p>
            <strong>
              Quad is not affiliated with, endorsed by, or sponsored by Rutgers, The State University of New Jersey.
            </strong>{' '}
            &quot;Rutgers&quot; and related names and marks belong to the university. We use them only to say who the
            community is for.
          </p>
          <p>
            By signing in or placing a pixel, you agree to these Terms and to the <a href="/privacy">Privacy Policy</a>.
            If you don&apos;t agree, don&apos;t use Quad.
          </p>

          <h2>2. Who can use Quad</h2>
          <ul>
            <li><strong>Anyone can view</strong> the live canvas, past canvases, replays, profiles and leaderboards.</li>
            <li>
              <strong>Placing pixels and joining in</strong> (profiles, friends, guilds and reports) requires signing in
              with a Rutgers email address (<code>@rutgers.edu</code> or <code>@scarletmail.rutgers.edu</code>) that you
              control.
            </li>
            <li>You must be at least 13 years old. If you&apos;re under 18, you need a parent&apos;s or guardian&apos;s permission.</li>
            <li>One person, one account. Don&apos;t share your sign-in link or let someone else use your account.</li>
          </ul>

          <h2>3. How the canvas works</h2>
          <ul>
            <li>
              Each canvas runs for one semester. When the term ends, the canvas is frozen and kept permanently as an
              archive, with its full replay.
            </li>
            <li>Everyone waits the same cooldown between placements. There is no way to buy, earn or trade extra placements.</li>
            <li>
              <strong>Every pixel you place is public and attributed to your handle</strong>, including in the permanent
              archive and replay. Your rank on the leaderboards is public too. There is no opt-out from rankings.
            </li>
          </ul>

          <h2>4. Your handle</h2>
          <p>
            You get a random placeholder handle when you first sign in, and you can change it in settings to one you
            choose (3 to 24 letters, numbers, underscores or hyphens). Your email address is never shown publicly. Don&apos;t pick a handle that impersonates someone, is
            offensive, or reveals private information. We may change or remove a handle that breaks these Terms.
          </p>

          <h2>5. Rules</h2>
          <p>Follow the <a href="/policy">content policy</a>. In short, don&apos;t post or build:</p>
          <ul>
            <li>hate, harassment, or attacks on people for who they are;</li>
            <li>sexual or explicit content;</li>
            <li>threats or glorification of violence;</li>
            <li>illegal content;</li>
            <li>anyone&apos;s private information;</li>
            <li>impersonation of a person or an organization.</li>
          </ul>
          <p>And don&apos;t abuse the system:</p>
          <ul>
            <li>no bots, scripts or extra accounts to get around the cooldown;</li>
            <li>no attacks on, overloading of, or scraping of the service beyond normal use;</li>
            <li>no attempts to access other people&apos;s accounts or data.</li>
          </ul>
          <p>
            Content counts as a whole: a slur spelled across many pixels by many people breaks the rules even if no
            single pixel does.
          </p>

          <h2>6. Moderation</h2>
          <p>Moderators enforce these Terms and the content policy. Actions they can take:</p>
          <ul>
            <li>revert pixels or regions;</li>
            <li>dismiss reports;</li>
            <li>suspend or ban accounts;</li>
            <li>freeze the canvas in an emergency.</li>
          </ul>
          <p>
            Every moderation action is recorded in an internal audit log. If your account is suspended or banned, you
            can appeal by emailing <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>

          <h2>7. What you give us</h2>
          <p>
            The pixels you place become part of a shared, collective artwork. You give us a worldwide, royalty-free,
            permanent licence to display, store, archive, replay and share your placements as part of Quad&apos;s
            canvases, archives, replays and images of finished canvases, including in materials that describe Quad. You
            confirm you have the right to place what you place.
          </p>

          <h2>7a. Text messages</h2>
          <p>
            Texts are optional and never needed to play. Adding a phone number only proves the number is yours; it does
            not sign you up for anything. We text you only the kinds of message you switch on in settings (game
            reminders, major events, friend and guild invitations, weekly release announcements), and you can switch
            each one off on its own at any time. Message frequency varies. Message and data rates may apply. Reply{' '}
            <strong>STOP</strong> to any text to end all of them, or <strong>HELP</strong> for help. We never ask for,
            or text, anyone else&apos;s number on your behalf.
          </p>

          <h2>8. Ending your use</h2>
          <p>
            You can stop using Quad at any time and ask us to delete your account (see the{' '}
            <a href="/privacy">Privacy Policy</a>). We may suspend or end access for anyone who breaks these Terms. Pixels
            already placed stay part of the canvas and its archive. After deletion they are no longer linked to your
            handle.
          </p>

          <h2>9. No warranty</h2>
          <p>
            Quad is a free, best-effort student project provided <strong>&quot;as is&quot;</strong>. We don&apos;t
            promise it will always be available, error-free, or that canvases or data will never be lost, though we take
            backups and try hard.
          </p>

          <h2>10. Limitation of liability</h2>
          <p>
            To the fullest extent the law allows, the operator is not liable for any indirect, incidental, or
            consequential damages arising from your use of Quad. The operator&apos;s total liability for any claim is
            limited to $0, since the service is free. Some places don&apos;t allow these limits, so they may not apply to
            you.
          </p>

          <h2>11. Changes</h2>
          <p>
            We may update these Terms. We&apos;ll post the new version here with a new effective date, and for
            significant changes we&apos;ll show a notice in the app. Continuing to use Quad after a change means you
            accept it.
          </p>

          <h2>12. Governing law</h2>
          <p>These Terms are governed by the laws of the State of New Jersey, USA.</p>

          <h2>13. Contact</h2>
          <p>
            Questions, appeals, or reports that can&apos;t go through the app:{' '}
            <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        </div>
      </div>
    </main>
  );
}
