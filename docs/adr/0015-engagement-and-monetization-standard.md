# ADR-0015: The Engagement and Monetization Standard

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/REVIEW_PROCESS.md`, `docs/NOTIFICATIONS.md`, `docs/NON_GOALS.md`, `docs/PRINCIPLES.md`, ADR-0013, ADR-0014

## 1. Context

ADR-0013 and ADR-0014 open paid features, ads and a marketplace. Growth and retention work (streaks, rival pushes, drops, offers) will follow. These tools range from honest to deceptive, and the difference is usually a detail: whether a count is real, whether cancelling is as easy as subscribing, whether an ad is labelled. The product owner set the line on 2026-12-06: aggressive but defensible. This ADR writes it down so every PR can be reviewed against it.

## 2. Decision

**Every engagement and monetization feature is built to this line. A PR that crosses it is rejected (`REVIEW_PROCESS.md` §4, §6).**

### The line we build to

Aggressive but defensible. Every number on screen comes from real data and has a test behind it.

**In:**
- Urgency and scarcity, with true counts and deadlines.
- Auto-renew on by default, with cancel as easy as subscribe and one truthful loss screen.
- Streaks, plus freezes you can earn or buy.
- Expiring dailies, rival pushes and comeback bonuses.
- Real social proof.
- Strikethrough only against a real prior price; decoy tiers are fine.
- Heavy email and in-app messaging, with a working unsubscribe. SMS strictly opt-in.
- Random rewards paid for with earned tickets only.
- Frequent ads, always labelled. Subscribers get no ads.

**Out:**
- fake counts or scarcity
- hidden charges
- obstructed cancellation
- disguised ads
- paid loot boxes
- real-money wagering
- anything crypto

### Rules every PR is checked against

1. **Real data, tested.** Every count, deadline, stock level, price, "players now", "N left", discount and social-proof line shown to a player is read from stored data at the time it is shown, never seeded, padded, rounded up or estimated. Each one has a test that changes the data and sees the display change.
2. **Prices are true.** A strikethrough price is a price the item really sold at before. The total, renewal price and renewal date are shown before the buyer pays. No charge appears that the buyer was not shown.
3. **Cancel is as easy as subscribe.** Cancelling takes no more steps than subscribing, from the same place, with no call, chat or email required. It shows at most one loss screen, which states only true facts about what the player keeps and loses, and then cancels.
4. **Unsubscribe always works.** Every marketing email has a one-click unsubscribe that takes effect without signing in. In-app messaging can be turned off in settings. Transactional mail (receipts, sign-in codes) is the only exception.
5. **SMS is opt-in only.** No marketing text is sent without a recorded opt-in (`NOTIFICATIONS.md`); STOP always works.
6. **Ads are labelled.** Every ad and sponsored placement says so where it appears. Subscribers see no ads.
7. **No money for chance.** Random rewards open only with earned tickets (ADR-0013 §2 item 8).
8. **Streak freezes do not touch game power.** A freeze protects a streak count. Buying one changes no cooldown, charge or placement (`NG-PURCHASE-POWER`).

## 3. Consequences

+ Reviewers have one written standard; "is this too far?" has a checkable answer.
+ The tests behind displayed numbers also catch ordinary bugs.
− Every surface that shows a number needs a test, which slows feature work slightly. That cost is intended.

## 4. Alternatives Considered

- **No written standard; judge case by case.** Rejected: the line moves under deadline pressure.
- **A conservative line (no urgency, no auto-renew default, light messaging).** Rejected by the owner.

## 5. Affected Docs / Contracts

`REVIEW_PROCESS.md` (§4 checklist, §6 rejection reasons), `ROADMAP.md`. Feature PRs that touch `NOTIFICATIONS.md`, `TERMS.md` or `PRIVACY.md` follow these rules; this ADR does not change those documents.

## 6. Migration / Rollout Notes

Applies to new work from acceptance. Existing surfaces that show a number without a test are brought in line when next touched.

## 7. Follow-Up Actions

Phase 3 (measurement) gives each lever a baseline; a lever that harms retention or trust is rolled back.

## Document Control
- **Path:** `docs/adr/0015-engagement-and-monetization-standard.md` · **Acceptance:** ☑ owner decision recorded ☑ In and Out lists ☑ real data and tests required ☑ cancellation, unsubscribe and SMS rules ☑ referenced by `REVIEW_PROCESS.md`.
