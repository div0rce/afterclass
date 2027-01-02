// apps/web — Terms of Service. Mirrors docs/TERMS.md; the repository doc is authoritative.
// Static page (no data), linked from sign-in and from You. An Afterclass room: one set of rules for
// the platform and every game, so a game host sends /terms here.
import { Room } from '@/platform/ui';

const CONTACT = 'hello@afterclass.lol';

export default function TermsPage(): React.ReactElement {
  const mail = <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

  return (
    <Room room="terms" lede="Terms of Service">
      <article className="ac-card ac-legal">
        <p>Effective date: [EFFECTIVE DATE]</p>

        <h2>1. Who we are</h2>
        <p>
          Afterclass (&quot;we&quot;, &quot;us&quot;) is an independent, student-run project. You can reach us
          at {mail}. Afterclass is the platform at afterclass.lol and
          every game it hosts. Quad, the shared canvas, is one of those games. These Terms cover all of them.
        </p>
        <p>
          <strong>
            Afterclass is not affiliated with, endorsed by, or sponsored by Rutgers, The State University of New
            Jersey, or any other university.
          </strong>{' '}
          School names and marks belong to their schools. We use them only to say who each community is for.
        </p>
        <p>
          By signing in or using Afterclass, you agree to these Terms and to the <a href="/privacy">Privacy Policy</a>.
          If you don&apos;t agree, don&apos;t use Afterclass.
        </p>

        <h2>2. Who can use Afterclass</h2>
        <ul>
          <li>
            <strong>Anyone can view</strong> Quad&apos;s live canvas and past canvases, Quad&apos;s public scoreboards,
            the shop&apos;s catalog and the game lineup.
          </li>
          <li>
            <strong>Playing and joining in</strong> (profiles, friends, crews, events, invites, the shop, the
            Workshop and reports) requires signing in with a university email address you control, at a school on
            our list. Today that is Rutgers only: <code>@rutgers.edu</code> or <code>@scarletmail.rutgers.edu</code>,
            exactly (not other subdomains). Asking for your school (&quot;Add your school&quot;) doesn&apos;t let you
            sign in; a school is added by us.
          </li>
          <li>Profiles, friends, crews and events are seen only by signed-in players at your own school.</li>
          <li>
            <strong>You must be 18 or older.</strong> By using Afterclass, you confirm that you are. We don&apos;t ask
            for your birthday or check your age. Afterclass+, the paid subscription, and the store ask you to confirm it
            again at checkout (<a href="#plus">§6a</a>, <a href="#store">§6b</a>). An account that told us it was
            under 18 before this rule keeps the account it has, with the limits in the Privacy Policy
            (<a href="/privacy#age">§8</a>).
          </li>
          <li>
            One person, one account. Two addresses for the same mailbox are still one person. Where we offer texts,
            finishing account setup needs a verified mobile number, to keep to one account per player. Don&apos;t
            share your sign-in link or let someone else use your account.
          </li>
        </ul>

        <h2>3. Your account and handle</h2>
        <p>
          You get a random placeholder handle when you first sign in. You choose your own during account setup or
          later in settings: 3 to 24 letters, numbers, underscores or hyphens. Handles are unique across all of
          Afterclass, ignoring capitals. Some names are reserved (like admin, afterclass, staff, official, quad or
          rutgers) and some words are blocked. You can also set a display name (up to 40 characters) and a
          bio (up to 160). Your email address is never shown publicly.
        </p>
        <p>
          Don&apos;t pick a handle, display name or bio that impersonates someone, is offensive, or reveals private
          information. Staff may suspend or ban an account that uses one.
        </p>

        <h2>4. Rules</h2>
        <p>
          These rules apply to everything you make or write on Afterclass: pixels, handles, display names, bios,
          crew names, tags and descriptions, Workshop drawings, names and descriptions, and report notes. Follow
          the <a href="/policy">content policy</a>. In short, don&apos;t post or build:
        </p>
        <ul>
          <li>hate, harassment, or attacks on people for who they are;</li>
          <li>sexual or explicit content;</li>
          <li>threats or glorification of violence;</li>
          <li>illegal content;</li>
          <li>anyone&apos;s private information;</li>
          <li>impersonation of a person or an organization;</li>
          <li>work you don&apos;t have the right to use, or spam.</li>
        </ul>
        <p>And don&apos;t abuse the system:</p>
        <ul>
          <li>no bots, scripts or extra accounts to get around any game&apos;s limits (like Quad&apos;s cooldown);</li>
          <li>
            no farming tickets, invites, power-ups or Workshop sales, for example by inviting yourself or buying your
            own items with extra accounts;
          </li>
          <li>no attacks on, overloading of, or scraping of the service beyond normal use;</li>
          <li>no attempts to access other people&apos;s accounts or data.</li>
        </ul>
        <p>
          Content counts as a whole: a slur spelled across many pixels by many people breaks the rules even if no
          single pixel does.
        </p>

        <h2>5. Quad, the shared canvas</h2>
        <ul>
          <li>
            Each Quad canvas runs for a season. When it ends, the canvas is frozen for good and kept permanently as an
            archive you can replay.
          </li>
          <li>
            The base cooldown between placements is the same for everyone on a canvas, and it rises when the canvas
            is busy. Quad&apos;s arcade rules change how fast you can place: charges that refill over time, power-ups
            earned by placing, events with faster refills or free placements, and Rally, earned when friends you
            invited play (an admin can also grant it), which brings charges back sooner. Nothing that changes how you play can be bought,
            with tickets or anything else.
          </li>
          <li>
            <strong>Every pixel you place is public and attributed to your handle.</strong> The live canvas, each
            pixel&apos;s history and the recent feed show who placed it. Archive images and replays show only colours;
            archive stats name the top placers.
          </li>
          <li>
            <strong>What you give us:</strong> the pixels you place become part of a shared, collective artwork. You
            give us a worldwide, royalty-free, permanent licence to display, store, archive, replay and share your
            placements as part of Quad&apos;s canvases, archives, replays and images of finished canvases, including in
            materials that describe Afterclass or Quad. You confirm you have the right to place what you place.
          </li>
        </ul>

        <h2>6. Tickets, the shop and your locker</h2>
        <ul>
          <li>
            <strong>Tickets</strong> are points you earn, for example by playing, setting up your account, finishing
            a game&apos;s tutorial, inviting friends or being invited, unlocking achievements, winning events and
            selling Workshop items, and on the season&apos;s free track (<a href="#store">§6b</a>). You spend them in the
            shop, on the market (<a href="#market">§7a</a>) and to found a crew.
          </li>
          <li>
            <strong>Tickets have no cash value.</strong> You can&apos;t buy them on their own, sell them, give them to
            another player or cash them out. They pass between players only as the price of a market sale
            (<a href="#market">§7a</a>). Afterclass sells Afterclass+ (<a href="#plus">§6a</a>) and the store&apos;s
            starter pack, season pass and limited drops (<a href="#store">§6b</a>); some of those include tickets. Events
            are free and have no cash prizes.
          </li>
          <li>
            Tickets buy cosmetics only (frames, banners, titles, collectibles, emblems and game skins). They
            never buy an advantage in a game.
          </li>
          <li>We set every price and every reward, and we may change them at any time.</li>
          <li>
            <strong>Items are tied to your account.</strong> They can&apos;t be traded or resold, except Workshop items
            on the market (<a href="#market">§7a</a>). Some are limited in
            number or time. An item we retire from the shop stays yours. An item removed by moderation disappears from
            your locker and your card.
          </li>
          <li>
            Staff may grant or remove tickets, or refund a purchase (which takes the item back), with a reason you can
            see in your ticket history. A balance never goes below zero.
          </li>
          <li>
            <strong>Prestige.</strong> Spending tickets in Afterclass (net of refunds) earns a prestige rank shown on
            your profile. It is a name only: it changes nothing in any game, and no rank is sold. Tickets that came
            with a purchase count once you spend them, like any others. Other players see the rank; only you see how
            many tickets you spent.
          </li>
        </ul>

        <h2 id="plus">6a. Afterclass+, the paid subscription</h2>
        <ul>
          <li>
            <strong>What it is.</strong> Afterclass+ is an optional monthly subscription. Each month you pay for brings
            the tickets shown on the <a href="/plus">Afterclass+ page</a> (500 today), added on the day the payment goes
            through; the Plus frame with your first paid month, yours to keep; a Plus badge, and colors and card styles for your profile, while you
            subscribe; and no ads, once Afterclass shows any. It never buys an advantage in a game: no cooldown, charge,
            power-up, placement, event benefit or ranking changes. Tickets that come with it are recorded as bought,
            and can never open a random reward.
          </li>
          <li>
            <strong>18 or older.</strong> You must be 18 or older to subscribe. Checkout asks you to confirm it every
            time and records when you did. Everything free on Afterclass stays free at any age.
          </li>
          <li>
            <strong>Price and renewal.</strong> The price is shown on the Afterclass+ page and again at checkout before
            you pay: $4.99 a month today, in US dollars, plus any sales tax shown at checkout.{' '}
            <strong>It renews automatically</strong> every month, on the day of the month you subscribed, at the same
            price and on the same payment method, until you cancel. A new price applies only to new subscriptions,
            unless we email you at least 30 days before it applies to yours; you can cancel before then.
          </li>
          <li>
            <strong>Who sells it.</strong> Payment is taken by Stripe, shown at checkout and on receipts as Link, which
            is the merchant of record (the reseller) for the sale: it charges you, collects any sales tax and sends your
            receipts. Its terms for buyers also apply. Afterclass never sees your card.
          </li>
          <li>
            <strong>Cancelling.</strong> Cancel any time from the Afterclass+ page: <strong>Manage subscription</strong>{' '}
            opens Stripe&apos;s page, where cancelling takes two clicks. No email, call or chat is needed. Cancelling
            stops the next renewal; you keep Afterclass+ until the end of the month you paid for, and you keep the frame
            and every ticket you received. You can also manage it from your Stripe receipt or at link.com.
          </li>
          <li>
            <strong>Refunds.</strong> A month that has started isn&apos;t refunded when you cancel; you keep it to the
            end. If you were charged by mistake (twice, after cancelling, or for a month Afterclass+ didn&apos;t work),
            email {mail} within 30 days and we refund it through Stripe. Nothing here limits refund rights the law gives
            you.
          </li>
          <li>
            <strong>Failed payments.</strong> If a renewal payment fails, Stripe tries again over the following days and
            we email you so you can update your card. You keep Afterclass+ for 7 days while it retries. After that
            Afterclass+ is paused until a payment goes through, and ends if none does. Nothing extra is charged for a
            retry.
          </li>
          <li>
            <strong>If it ends on our side.</strong> If we stop offering Afterclass+, or close Afterclass, we cancel every
            subscription so nothing renews and refund the unused part of the current month. If we ban your account for
            breaking these Terms, we cancel your subscription so nothing renews; the current month isn&apos;t refunded.
          </li>
        </ul>

        <h2 id="store">6b. The store: starter pack, season pass and limited drops</h2>
        <ul>
          <li>
            <strong>What is sold.</strong> On the <a href="/store">store page</a>, for one payment each, with nothing
            that renews:
            <ul>
              <li>
                <strong>The starter pack</strong>: the tickets and the cosmetic the store page lists (500 tickets and the
                Open Late frame today). The page shows what that cosmetic costs in the ticket shop, so you can compare.
                One per account, ever; it isn&apos;t offered if you already own its cosmetic.
              </li>
              <li>
                <strong>A season pass</strong>: the second (pass) track of one season, whose tiers unlock with the same
                season points as the free track. Points are what our games count for you between the season&apos;s start
                and end dates (on Quad, one per pixel placed). Tiers you reached before buying count. One per season,
                sold only while the season runs. You claim each reached tier on the store page, until one week after the
                season ends.
              </li>
              <li>
                <strong>Limited drops</strong>: cosmetics made in a fixed number. The number left on the page is the real
                count; a unit someone is paying for is held for up to 31 minutes and comes back if they don&apos;t pay.
                Sold out means sold out. One of each per account.
              </li>
            </ul>
          </li>
          <li>
            <strong>Nothing random, nothing that plays.</strong> Every reward is listed before you pay. Nothing in the
            store changes how a game plays (no cooldown, charge, power-up, placement, event benefit or ranking). Tickets
            that come with a purchase or the pass track are recorded as bought, and can never open a random reward.
          </li>
          <li>
            <strong>The free track</strong> of each season is open to every player, free, and needs no purchase.
          </li>
          <li>
            <strong>18 or older.</strong> You must be 18 or older to buy. Checkout asks you to confirm it every time and
            records when you did.
          </li>
          <li>
            <strong>Price.</strong> Each price is shown on the store page and again at checkout before you pay, in US
            dollars, plus any sales tax shown at checkout. Stripe, shown as Link, is the merchant of record as in{' '}
            <a href="#plus">§6a</a>.
          </li>
          <li>
            <strong>Refunds.</strong> You can&apos;t return a purchase once its contents are in your account, except as
            the law gives you that right. If you were charged by mistake, or something you paid for didn&apos;t arrive,
            email {mail} within 30 days and we refund it through Stripe.
          </li>
          <li>
            <strong>What a refund or a chargeback takes back.</strong> If a store payment is refunded in full, or
            disputed with your bank, we take back what it gave: its cosmetics leave your locker, a drop goes back on
            sale, and its tickets (including tickets claimed on a pass track) leave your balance, as far as your balance
            allows. A balance never goes below zero; tickets you already spent stay spent, and what they bought stays
            yours. A refunded or disputed pass claims nothing more, and a refunded starter pack can&apos;t be bought
            again. A partial refund takes nothing back.
          </li>
          <li>
            <strong>If it ends on our side.</strong> If we stop a season early or close Afterclass, we refund passes for
            that season through Stripe.
          </li>
        </ul>

        <h2>7. The Workshop</h2>
        <ul>
          <li>
            You can submit a pixel drawing to sell as a cosmetic in your school&apos;s shop. Staff review every
            submission by hand. They may approve it, or reject it with a note.
          </li>
          <li><strong>Only submit art you made yourself or have the right to use.</strong> You confirm this when you submit.</li>
          <li>
            You keep whatever rights you have in your art. You give us a worldwide, royalty-free, permanent licence to
            store, display, review and sell it for tickets in the shop, to copy it into the lockers of players who buy
            it, and to keep showing it there and on their player cards.
          </li>
          <li>A submission can&apos;t be edited or withdrawn once sent. You can have up to 3 waiting for review.</li>
          <li>
            Approved items show your handle in the shop. For each sale you earn a share of the price in tickets (70%
            today), never money.
          </li>
          <li>
            Staff may take an item down at any time. Buyers keep it unless staff also hide it everywhere or refund the
            buyers. Taking an item down or refunding its buyers doesn&apos;t take back what you earned; staff can still
            remove tickets earned by breaking the rules (see §6).
          </li>
          <li>Any signed-in player can report a shop item, for example for copying someone else&apos;s work.</li>
        </ul>

        <h2 id="market">7a. The market</h2>
        <ul>
          <li>
            You can list a Workshop item you own, made at your school, for a fixed price in tickets, and buy other
            players&apos; listings. Nothing on the market is ever priced in or paid out as money. First-party shop
            items, prizes and rewards can&apos;t be listed.
          </li>
          <li>
            <strong>The house fee.</strong> Each sale pays the seller the price minus a house fee, shown on the listing
            before you list (10% today, rounded up to a whole ticket). The fee is fixed when you list. The buyer pays the
            listed price and nothing more. The fee is removed from circulation; nobody receives it.
          </li>
          <li>
            <strong>Escrow.</strong> While an item is listed you can&apos;t wear it or list it twice. You can take a
            listing down any time before it sells, and the item is yours to wear again. A sale moves the buyer&apos;s
            tickets, the fee and the item in one step, so it either happens completely or not at all. Sales are final.
          </li>
          <li>
            <strong>Limits.</strong> Prices are from 10 to 5,000 tickets. Each account may start up to 10 listings and
            make up to 20 buys a day (UTC). An account can trade 7 days after it is created. We may change these numbers.
          </li>
          <li>
            <strong>No self-trades or linked trades.</strong> You can&apos;t buy your own listing. Accounts that look
            like the same person (two addresses of one student) or that invited one another in the last 30 days
            can&apos;t trade with each other. Moving tickets between your own accounts or to a friend through the market
            is farming (§4).
          </li>
          <li>Your username is shown on your listings to players at your school. A buyer&apos;s username isn&apos;t shown to the seller.</li>
          <li>
            Staff may hold (freeze) a listing while they look at it, release it, or take it down. A held listing
            can&apos;t be bought or withdrawn. If an item is hidden by moderation its listings end and each seller keeps
            their copy. When staff take an item down and refund its buyers, that refunds shop purchases only: a copy
            bought on the market isn&apos;t refunded automatically. Staff may reverse or adjust tickets from a sale that
            broke these Terms.
          </li>
          <li>The original creator earns nothing from a resale today.</li>
        </ul>

        <h2>8. Friends, crews, events, invites and scoreboards</h2>
        <ul>
          <li>
            <strong>Friends and blocks:</strong> up to 500 friends and 50 friend requests waiting at once. Blocking a
            player ends any friendship, request or crew invite between you and hides each of you from the other.
          </li>
          <li>
            <strong>Crews:</strong> you can be in one crew at your school, shared across games. Founding one costs
            tickets. Owners and officers manage members. Staff may suspend, restore or disband a crew.
          </li>
          <li>
            <strong>Events:</strong> staff run them, free to enter. Staff report bracket results and may record a
            forfeit or disqualify an entry. Prizes are tickets or items, never money. A crew&apos;s roster for an
            event is fixed when registration closes.
          </li>
          <li>
            <strong>Invites:</strong> your invite link credits you when a friend you invite plays. Each account has at
            most one inviter, ever. You can&apos;t invite yourself, and invites are limited per day. Rewards may be
            voided if you aren&apos;t in good standing.
          </li>
          <li id="ambassadors">
            <strong>Campus ambassadors:</strong> you can apply to be a campus ambassador for a term; staff at your
            school approve or decline. Ambassadors are players, not employees, contractors or agents of Afterclass:
            there is no pay in money, no hours and nothing you have to do. You earn tickets and a cosmetic when
            someone who signed up through your invite link plays, up to a limit per term. Share your link in your
            own words; don&apos;t spam, don&apos;t pay or pressure anyone to sign up, and don&apos;t promise anything
            Afterclass doesn&apos;t offer. Staff may end an ambassadorship that breaks these rules; tickets already
            earned stay yours. A certificate is issued after a term with at least one sign-up who played, and states
            only the real numbers.
          </li>
          <li>
            <strong>Scoreboards:</strong> every game ranks its players. Quad&apos;s pixels-placed and still-standing
            boards are public; other boards are seen by signed-in players at your school. There is no opt-out from
            rankings, even with a private profile. Staff may remove a player from a board, with a reason.
          </li>
          <li>
            <strong>Sponsored lines:</strong> the weekly game card and some event pages show one line labelled
            &quot;Sponsored&quot; (&quot;Presented by …&quot;) while a sponsor has paid for it, or otherwise one labelled
            &quot;From Afterclass&quot;. A sponsor gets no data about you, and a sponsorship changes nothing in any game,
            event, prize or ranking. We never accept alcohol, gambling, crypto or paid loot box sponsors. A
            sponsor&apos;s site is theirs, not ours: its own terms apply there. A line may carry a sponsor&apos;s offer: you
            can take it and use it as often as it says, while it lasts. Activating it counts as a use, whether or not
            you buy. The sponsor, not Afterclass, gives what
            the offer says.
          </li>
        </ul>

        <h2 id="rides">8a. Ride share</h2>
        <ul>
          <li>
            <strong>We arrange a meetup, not a ride.</strong> Ride share helps students at one school find each other and go somewhere together. Afterclass is not a ride company. We don&apos;t drive, employ or pay anyone who does, sell rides or take money for one. An Uber is between you and Uber, under Uber&apos;s terms.
          </li>
          <li>
            <strong>Who can use it.</strong> You must be 18 or older and have a verified phone number.
          </li>
          <li>
            <strong>If a student is driving.</strong> They are another student, not a professional driver. We don&apos;t check anyone&apos;s license, driving record, car or insurance. Their insurance may not cover you if you are hurt. Whether to get in is your choice, and you can leave a ride at any time before it goes.
          </li>
          <li>
            <strong>If you drive.</strong> You confirm that you have a valid license, that your car is registered and insured, that your insurer allows sharing gas with riders you meet in an app, and that you were going there anyway. You may take no more than the gas share the app shows. Driving for a profit isn&apos;t allowed.
          </li>
          <li>
            <strong>Everyone.</strong> Be there, be sober if you drive, and don&apos;t use ride share to sell anything or to meet someone who doesn&apos;t want to meet you. Report anyone who makes you feel unsafe. In danger, call 911 first.
          </li>
          <li>
            <strong>Keeping it safe.</strong> We may take a player out of rides while we look at a report, after missed rides, or if we think someone is at risk.
          </li>
        </ul>

        <h2>9. Moderation</h2>
        <p>
          Moderators and admins at your school, and the operator, enforce these Terms and the content policy. Actions
          they can take:
        </p>
        <ul>
          <li>revert pixels or regions on Quad;</li>
          <li>resolve, dismiss or reopen reports;</li>
          <li>suspend or ban accounts at a school. A suspension lasts until staff lift it, and it signs you out everywhere;</li>
          <li>remove a player from scoreboards;</li>
          <li>approve, reject, take down or hide Workshop items, and refund buyers;</li>
          <li>hold, release or take down market listings;</li>
          <li>grant or remove tickets;</li>
          <li>suspend, restore or disband crews, and forfeit or disqualify event entries;</li>
          <li>turn off Quad&apos;s arcade rules, or freeze a canvas in an emergency. A frozen canvas can&apos;t be reopened.</li>
        </ul>
        <p>
          Every moderation and staff action is recorded in an internal audit log. If your account is suspended or
          banned, you can appeal by emailing {mail}.
        </p>

        <h2>10. Text messages</h2>
        <p>
          Texts are optional and never needed to play. Where we offer texts, finishing account setup needs a verified
          US mobile number (see §2). Verifying a number only proves it is yours; it does not sign you up for anything.
          We text you only the kinds of message you switch on in settings (game reminders, major events, friend and
          guild invitations, and weekly release announcements, which are promotional), and you can switch each one
          off on its own at any time. Texts go out during the day, and each carries a link of ours that records when
          it is opened. Message frequency varies. Message and data rates may apply. Reply <strong>STOP</strong> to
          any text to end all of them, or <strong>HELP</strong> for help. We never ask for, or text, anyone
          else&apos;s number on your behalf.
        </p>

        <h2>11. Ending your use</h2>
        <p>
          You can stop using Afterclass at any time and ask us to delete your account (see the{' '}
          <a href="/privacy">Privacy Policy</a>). We may suspend or end access for anyone who breaks these Terms.
          Pixels already placed stay part of the canvas and its archive, and Workshop items you sold stay with their
          buyers. After deletion they are no longer linked to your handle. Deleting an account with Afterclass+ cancels
          the subscription first, so nothing renews.
        </p>

        <h2>12. No warranty</h2>
        <p>
          Afterclass is a best-effort student project, free to play, provided <strong>&quot;as is&quot;</strong>. We don&apos;t
          promise it will always be available, error-free, or that canvases, tickets, items or other data will never
          be lost, though we take backups and try hard. Games may open, end or change.
        </p>

        <h2>13. Limitation of liability</h2>
        <p>
          To the fullest extent the law allows, the operator is not liable for any indirect, incidental, or
          consequential damages arising from your use of Afterclass. The operator&apos;s total liability for any claim
          is limited to what you paid for Afterclass+ in the 12 months before it ($0 if you never subscribed). Tickets and items have no monetary value, so losing them
          (through moderation, a mistake, a rollback or the service ending) is not compensated. Some places don&apos;t
          allow these limits, so they may not apply to you.
        </p>

        <h2>14. Changes</h2>
        <p>
          We may update these Terms. We&apos;ll post the new version here with a new effective date, and for
          significant changes we may show a notice in the app or email you. Continuing to use Afterclass after a change means
          you accept it.
        </p>

        <h2>15. Governing law</h2>
        <p>These Terms are governed by the laws of the State of New Jersey, USA.</p>

        <h2>16. Contact</h2>
        <p>Questions, appeals, or reports that can&apos;t go through the app: {mail}.</p>
      </article>
    </Room>
  );
}
