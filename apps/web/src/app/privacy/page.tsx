// apps/web — Privacy Policy. Mirrors docs/PRIVACY.md; the repository doc is authoritative.
// Static page (no data), linked from sign-in.
import { SessionBadge } from '@/auth/session-badge';
import { AppBar } from '@/components/ui/app-bar';
import { mainNav } from '@/components/main-nav';
import { resolveCurrentTenant } from '@/lib/tenant';

export const metadata = { title: 'Privacy Policy' };

const CONTACT = 'moustafa.nasr@rutgers.edu';

const DATA: ReadonlyArray<readonly [string, string, string]> = [
  ['Your Rutgers email address', "To check you're a Rutgers student and to send sign-in links", 'Only you and the operator. Never shown publicly.'],
  ['Your mobile number, only if you add one', 'To text you the things you switch on in Settings. Adding a number switches nothing on', 'Only you (its last four digits) and the operator. Never shown publicly.'],
  ['Your text choices: each switch you turn on or off and when; for a switch turned on, the wording you agreed to and the IP address the request came from', 'A record of what you asked for', 'Only you (the switches) and the operator'],
  ['Texts we send you: the words, whether it arrived, whether its link was opened, and whether you played in the day after', 'Delivery, limits on how often we text, and checking whether texts are worth sending', 'Only the operator. Reported as counts'],
  ['Handle and display name (you choose them)', 'Your public identity on Quad', 'Everyone'],
  ['Your pixel placements (position, colour, time)', 'The canvas itself', 'Everyone. Attributed to your handle, including the permanent archive and replay'],
  ['Stats derived from placements (counts, heatmap, leaderboard rank)', 'Profiles and leaderboards', 'Everyone'],
  ['Your active guild (name and your contribution to it)', 'Shown on your profile', 'Everyone'],
  ['Friends and other guild details (friend list, guild pages and membership lists)', 'Social features', 'Signed-in members'],
  ['Reports you file and moderation actions about your account', 'Keeping the canvas safe', 'You (your own reports) and moderators'],
  ['A session cookie', 'Keeping you signed in', 'Only your browser and our server'],
  ['Your IP address, briefly, held in memory or cache', 'Rate limiting and abuse prevention', 'Not stored in logs. Held only for the rate-limit window'],
  ['A keyed hash of your university email, if you ask for Afterclass at your school ("Add your school")', 'So one address counts once. The hash cannot be turned back into the address', 'Nobody. Only the number of confirmed students per school is public'],
  ['Your university email itself, only if you tick "Email me when Afterclass opens" on that request', 'To send that one email', 'Only the operator. Never shown publicly, and not shown to staff'],
];

export default async function PrivacyPage(): Promise<React.ReactElement> {
  const tenant = await resolveCurrentTenant();
  const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

  return (
    <main className="quad-page">
      <p className="quad-board-label">Privacy</p>
      <div className="quad-panel">
        <AppBar tenantLabel={tenant?.title ?? null} nav={mainNav()} right={<SessionBadge />} />
        <div style={{ padding: 'clamp(20px, 4vw, 32px)', maxWidth: 720, lineHeight: 1.5 }}>
          <h1>Privacy Policy</h1>
          <p>Effective date: [EFFECTIVE DATE]</p>
          <p>
            Rutgers Quad is an independent student project operated by <strong>Moustafa Nasr</strong> (contact: {mail}).
            It is <strong>not affiliated with Rutgers University</strong>. We are not the university, and we have no
            access to your education records.
          </p>

          <h2>1. What we collect</h2>
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr><th>Data</th><th>Why</th><th>Who can see it</th></tr>
              </thead>
              <tbody>
                {DATA.map(([data, why, who]) => (
                  <tr key={data}><td>{data}</td><td>{why}</td><td>{who}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            We <strong>don&apos;t</strong> collect passwords (sign-in is by emailed link), we don&apos;t use advertising
            or tracking cookies, and we don&apos;t run third-party analytics. The link in a text is our own: it
            records that it was opened and sets no cookie.
          </p>
          <p>
            Our server logs record each request&apos;s method, route pattern, status, timing and community. They
            don&apos;t record your email, IP address, cookies, or what you typed.
          </p>

          <h2>2. How we use it</h2>
          <p>Only to run Quad:</p>
          <ul>
            <li>signing you in;</li>
            <li>texting you what you switched on, if you added a mobile number;</li>
            <li>showing the canvas and your public profile;</li>
            <li>computing stats and leaderboards;</li>
            <li>enforcing the cooldown and rate limits;</li>
            <li>moderating content;</li>
            <li>keeping the service secure and working.</li>
          </ul>
          <p>
            <strong>
              We don&apos;t sell your data, share it with advertisers, or use it for anything unrelated to Quad.
            </strong>
          </p>

          <h2>3. Who else handles it</h2>
          <ul>
            <li><strong>Email delivery:</strong> <a href="https://resend.com">Resend</a> sends your sign-in links, and the confirmation and opening emails for a school request, so it processes your email address.</li>
            <li><strong>Text messages:</strong> <a href="https://telnyx.com">Telnyx</a> delivers our texts, so it processes your mobile number and the words of each text. Only if you add a number.</li>
            <li><strong>Hosting:</strong> the service and its database run on [HOSTING PROVIDER] servers in the United States.</li>
          </ul>
          <p>
            These providers process data only to provide their service to us. We may disclose data if the law requires
            it, or to protect people&apos;s safety.
          </p>

          <h2>4. Cookies</h2>
          <p>
            One essential cookie keeps you signed in. It is HTTP-only and expires after 12 hours, or when you sign out.
            There are no other cookies.
          </p>

          <h2>5. How long we keep it</h2>
          <ul>
            <li><strong>Your account (email, handle, display name):</strong> until you ask us to delete it.</li>
            <li><strong>Your mobile number:</strong> until you remove it in Settings or ask us to delete your account.</li>
            <li><strong>The words of texts we sent you:</strong> 90 days. We never store a verification code itself, and it stops working after 10 minutes.</li>
            <li><strong>Your text choices (the consent record):</strong> kept, so we can show what you agreed to and when.</li>
            <li><strong>A number that replied STOP:</strong> kept on a stop list until that phone texts START, so the stop is honored even if the number is removed from the account.</li>
            <li><strong>Pixel placements and the canvas archive:</strong> permanently. The archive is the record of the semester&apos;s artwork.</li>
            <li><strong>Moderation audit log:</strong> kept permanently, so moderation stays accountable.</li>
            <li><strong>Sign-in links:</strong> single-use, and they expire after 15 minutes. <strong>Sessions:</strong> 12 hours.</li>
            <li><strong>Rate-limit counters:</strong> only for their short window.</li>
            <li>
              <strong>School requests:</strong> asking for a school needs no account. We email a link to the address you
              give to confirm it is yours, and keep a keyed hash of the address so it counts once. We keep the address
              itself only if you ticked the box for the opening email, and delete it when that email is sent, when you
              unsubscribe (every such email has the link), or, if you never confirm, once the 24-hour link has expired (at the next request anyone makes; it is never used meanwhile). The hash stays so the
              count stays true; email us to have it removed.
            </li>
            <li><strong>Backups:</strong> we keep rolling backups for disaster recovery. Deleted data disappears from them as old backups age out.</li>
          </ul>

          <h2>6. Your choices and rights</h2>
          <ul>
            <li>
              <strong>See and change your info:</strong> your profile and settings show your handle and display name,
              and you can change them there.
            </li>
            <li>
              <strong>Texts:</strong> every kind is off unless you turn it on in Settings, one kind at a time.
              Verifying a number does not sign you up for anything. Turn any kind off there, remove your number, or
              reply STOP to any text to stop them all.
            </li>
            <li>
              <strong>Delete your account:</strong> email {mail} from your Rutgers address. We will:
              <ul>
                <li>delete your email address, mobile number and sign-in data;</li>
                <li>remove you from friends and guilds;</li>
                <li>replace your handle on past pixels, leaderboards and archives with an anonymous label.</li>
              </ul>
              The pixels themselves stay on the canvas and in its archive, because they&apos;re part of a shared artwork
              other people built on.
            </li>
            <li><strong>Questions or a copy of your data:</strong> email {mail}.</li>
          </ul>

          <h2>7. Security</h2>
          <ul>
            <li>Sign-in uses single-use, expiring links.</li>
            <li>Sessions are kept server-side.</li>
            <li>Your email never leaves the private parts of the system.</li>
            <li>All traffic is encrypted (HTTPS).</li>
            <li>Access to the database and logs is limited to the operator.</li>
          </ul>
          <p>No system is perfect. If a breach affects your data, we&apos;ll tell you.</p>

          <h2>8. Children</h2>
          <p>
            Quad is for Rutgers students. We don&apos;t knowingly collect data from children under 13. If you believe we
            have, contact us and we&apos;ll delete it.
          </p>

          <h2>9. Changes</h2>
          <p>We&apos;ll post updates here with a new effective date, and show an in-app notice for significant changes.</p>

          <h2>10. Contact</h2>
          <p><strong>Moustafa Nasr</strong>, {mail}.</p>
        </div>
      </div>
    </main>
  );
}
