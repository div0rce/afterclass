// apps/web — Content policy, for players and moderators (LG-2). Mirrors docs/CONTENT_POLICY.md; the
// repository doc is authoritative. Static page (no data), linked from the Terms and the moderator
// console. An Afterclass room like the Terms: one policy for every game, so a game host sends /policy here.
import { Room } from '@/platform/ui';

const CONTACT = 'hello@afterclass.lol';

export default function PolicyPage(): React.ReactElement {
  return (
    <Room room="policy" lede="What you can make and write here">
      <article className="ac-card ac-legal">
        <p>
          This covers everything you make or write on Afterclass and its games: pixels on Quad&apos;s canvas;
          handles, display names and bios; crew names, tags and descriptions; Workshop drawings, names and
          descriptions; and report notes. A school can add stricter rules, but it can never weaken these.
        </p>
        <p>Anyone can watch. Making anything takes a signed-in, eligible account, so everything traces back to one.</p>

        <h2>What&apos;s not allowed</h2>
        <ul>
          <li>
            <strong>Hate and harassment</strong>: attacks on people for their race, ethnicity, national origin,
            religion, disability, sex, gender identity, sexual orientation or age; bullying or targeted harassment;
            or getting others to do it.
          </li>
          <li>
            <strong>Sexual and explicit content</strong>: pornographic or sexually explicit images. Anything that
            sexualizes minors is reported to the authorities and means a permanent ban.
          </li>
          <li>
            <strong>Violence and threats</strong>: threatening violence, encouraging it, or glorifying violence or
            terrorism.
          </li>
          <li>
            <strong>Illegal content</strong>: anything unlawful, or that helps someone break the law.
          </li>
          <li>
            <strong>Private information (doxxing)</strong>: details that identify someone, like an address, a phone
            number or a government ID, without their consent.
          </li>
          <li>
            <strong>Impersonation and deception</strong>: posing as a person, an institution or an official body, or
            deceiving people together.
          </li>
          <li>
            <strong>Work you don&apos;t have the right to use</strong>: copying someone else&apos;s art or other
            protected work, for example into a Workshop submission.
          </li>
          <li>
            <strong>Spam and abuse of the system</strong>: bots, scripts or extra accounts to get around any
            game&apos;s limits (like Quad&apos;s cooldown); flooding us with requests; defacing the canvas at scale;
            or farming tickets, invites, power-ups or Workshop sales, for example by inviting yourself or buying your
            own items with extra accounts.
          </li>
        </ul>
        <p>What many pixels add up to counts too. A slur spelled across the canvas is still a slur.</p>

        <h2>What moderators do</h2>
        <p>
          Moderators choose the least severe action that deals with the problem. Every action is recorded: who took
          it, what it was, what it was about, why and when. Nothing is silent.
        </p>
        <p>
          <strong>On the canvas</strong>, they can put back one pixel or a whole area. What they take down also leaves
          the public history.
        </p>
        <p>
          <strong>Elsewhere on Afterclass</strong>, staff can take down or hide Workshop items and refund buyers;
          suspend, restore or disband crews; remove a player from scoreboards; and grant or remove tickets.
        </p>
        <p>
          <strong>On accounts</strong>, from the lightest step to the heaviest:
        </p>
        <ol>
          <li>
            <strong>A report is closed</strong>, either resolved or dismissed because nothing broke this policy.
          </li>
          <li>
            <strong>Suspended</strong>, for serious or repeated violations. You&apos;re signed out at once and
            can&apos;t sign in until a moderator reinstates you. There is no set end.
          </li>
          <li>
            <strong>Banned</strong>, for good. This is for the worst violations, like sexual content involving minors
            or credible threats, and for abuse that goes on after a suspension.
          </li>
        </ol>
        <p>
          A suspended or banned account can be <strong>reinstated</strong>, for example after a successful appeal.
        </p>
        <p>
          <strong>In an emergency</strong>, an administrator can freeze the canvas. Nobody can place pixels, and
          everyone can still watch.
        </p>

        <h2>Fair treatment and appeals</h2>
        <ul>
          <li>
            <strong>Appeals</strong>: if you&apos;re suspended or banned, email{' '}
            <a href={`mailto:${CONTACT}`}>{CONTACT}</a>. If your appeal succeeds, your account is reinstated.
          </li>
          <li>
            <strong>Privacy</strong>: moderators go by what was posted and done, under your public name. They never see
            your email or other private data.
          </li>
          <li>
            <strong>Reversible</strong>: what a moderator takes down can be put back, and an account can be reinstated.
            Both are recorded too.
          </li>
          <li>
            <strong>The same for everyone</strong>: moderators act on violations, not on things they just don&apos;t
            like.
          </li>
        </ul>
      </article>
    </Room>
  );
}
