# ADR-0039: Save and Win Back: One Message, Half Held, Read in Cents

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner (the commercial intelligence build, 2026-12-24) · **Linked docs:** ADR-0015, ADR-0033, ADR-0046, ADR-0038, `NOTIFICATIONS.md` §15, `PAYMENTS.md` §16, `EXPERIMENTS.md` W-01

## 1. Context

The leak finder (ADR-0038) counts members about to stop, members who stopped and checkouts left open. Nobody told those players anything. A failing card already has its emails (`PAYMENTS.md` §6a).

Win-back mail is where most companies turn to pressure: a price that is only for you, a clock, a cancel page that argues. ADR-0015 rules those out. It is also where most companies credit the mail for people who would have come back anyway.

## 2. Decision

1. **Four moments, one message each:** a membership within three days of ending; an Afterclass+ checkout that closed unpaid; a store checkout that closed unpaid, while the thing is still on sale; a membership that ended two weeks ago. One inbox line and one email, together.
2. **Facts only.** The true date, what the player keeps, that nothing was charged, Stripe's own price, that it renews and that one button cancels it. No discount, no countdown, no stock count, no price that differs between players.
3. **At most one in 30 days**, of any kind, to players known to be 18 or older (`ageOf`), between 11 AM and 8 PM on the campus clock, never on a break, never within a week of paying for anything, and only while the money gate is open and Stripe has a price.
4. **Cancelling is untouched.** Nothing is added to the cancel path. The message comes after, once.
5. **One switch** turns off the line and the email together, in Settings and by the one-click link in every email.
6. **Half get nothing.** A fixed draw per player holds half of those due one, writes that down, and sends them nothing. W-01 compares what each half paid, net, in the 14 days after. The judge reads it: the message goes to everyone if it earned more and drove nobody away, and to nobody if not.
7. **Quiet members are not messaged.** The leak finder counts them; a message that sold them on staying without saying they are being charged would not be honest, and none is sent.

## 3. Consequences

+ What the messages bring in is a measured number, and they switch themselves off if it is nothing.
+ `plus_leaving` and `plus_unpaid` get a measured share that comes back in the leak finder, from both halves.
− Half of the players due one are not asked, until W-01 is read.
− Few players will be due one at first; W-01 needs 100 a half, so it may end short, which counts as not met.
− An Afterclass+ checkout opened before `plusCheckoutAt` was kept is not seen.

## 4. Alternatives considered

- **Send to everyone and compare with before.** Rejected: more players and a new term look like a win.
- **A discount to stay.** Rejected: it teaches members to cancel for a lower price, and per-person prices wait on an attorney.
- **An offer on the cancel page.** Rejected: ADR-0015 keeps cancelling to one button.

## 5. Affected docs and contracts

Table `winbacks`; `User.offersOffAt` and `User.plusCheckoutAt`; the `offers` mail switch; the `offer` unsubscribe kind; inbox type `offer.back`; reward switch `winback.on`. `NOTIFICATIONS.md` §15, `PAYMENTS.md` §16, `DATABASE.md`, `API.md`, `EXPERIMENTS.md`, `PRIVACY.md`.

## 6. When to revisit

- W-01 is read.
- Buy keys in the iPhone app: the inbox line names no price today, so it can stay as it is.
