# ADR-0011: Afterclass Platform Layer (accounts, social, cosmetic economy)

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/PLATFORM.md`, `docs/PLATFORM_MANIFEST.md`, `docs/NON_GOALS.md`, `docs/PRINCIPLES.md`, `docs/PRODUCT.md`, `docs/AUTHENTICATION.md`

## 1. Context

Quad shipped as a single game with its own sign-in, friends and guilds. Afterclass is now the parent platform: a new campus game every week, each on its own subdomain, with Quad as the first. The product owner's platform brief (December 2026) asks for one account, one profile, one currency and one social layer across every game, plus a cosmetic shop, community-made cosmetics, referrals, achievements, leaderboards and free competitive events.

Several of those features match non-goals that were written for Quad alone (`NG-SOCIAL-GRAPH`, `NG-MARKETPLACE`, `NG-PAYMENTS`, the "points" and "collectible" anti-backdoor rules). `NON_GOALS.md` requires an explicit product-owner decision, recorded as an ADR, before any of them changes. This is that record.

## 2. Decision

**Add an Afterclass platform layer above the games. The fairness laws of each game are untouched.**

1. **Identity is platform-wide.** One Afterclass account signs a player into every game host. University membership stays the gate: an account belongs to exactly one university tenant, proven by a verified university email (`P-TENANT-2`).
2. **Friends and guilds are platform features**, scoped to a university, shared by every game. They stay a mutual, consent-based graph: no followers, no chat, no direct messages, no comments (`NG-CHAT`, `NG-DM`, `NG-COMMENTS` unchanged).
3. **Tickets are a soft currency with no cash value.** They are earned by playing and spent only on cosmetics. They cannot be bought, sold, transferred between players, or cashed out. Real-money payments remain excluded (`NG-PAYMENTS` unchanged for money). *(Amended by ADR-0013: money may buy subscriptions, cosmetics, streak freezes, a starter pack, a season pass, and tickets included in those; tickets may also buy streak freezes, which change no rule of play; no standalone ticket packs, and bought tickets never open a random reward. Amended by ADR-0014: tickets move between players only as creator-marketplace escrow settlement. Tickets are still never cashed out.)*
4. **The shop sells cosmetics only**: avatars, frames, banners, titles, collectibles, guild emblems and game skins. Community creators may submit cosmetics; every submission is reviewed before it is listed. Items are account-bound: no trading, no resale, no ownership claim over anything on a game board. *(Amended by ADR-0013: cosmetics may also be sold for money. Amended by ADR-0014: Workshop cosmetics may be resold for tickets on the creator marketplace; everything else stays account-bound.)*
5. **Nothing bought, earned, gifted or won changes game power.** *(Amended by ADR-0012: Quad's Rally, earned by inviting friends who play, adds one charge and a bounded faster return. Everything bought, gifted or won is unchanged.)* No item, ticket balance, achievement, guild, referral or event prize may alter Quad's cooldown, placement count, placement priority or any other game's rules of play (`PRIN-FAIRNESS`, `PRIN-EQUAL-POWER`, `NG-PURCHASE-POWER`, `NG-UNEQUAL-POWER` unchanged). Game code must not read inventory, balance or achievements when deciding an outcome.
6. **Referral rewards are tickets and cosmetics.** *(Amended by ADR-0012: the rejection of a cooldown reduction below is reversed for Quad's Rally.)* A game may also grant a temporary buff to a non-power mechanic. Quad's is a ticket-yield buff. A cooldown reduction was considered and rejected because `P-COOL-6` and `PRIN-FAIRNESS` forbid it by name; it would need its own ADR.
7. **Competitive events are free.** Paid entry, cash prizes and withdrawals stay disabled behind server-side flags, with no payment code path, until separately approved. *(Unchanged by ADR-0013.)*
8. **Rankings stay per university.** Platform leaderboards add cross-game and social scopes inside one university. There is still no cross-university board (`P-LEAD-2`, `P-TENANT-7` unchanged).

## 3. Consequences

+ One sign-in, one profile and one inventory across every game. Games integrate through a small documented interface (`docs/PLATFORM.md`) instead of rebuilding accounts and social features.
+ Quad's fairness guarantee is restated as a platform invariant and gets stronger enforcement: the placement path has no dependency on the economy.
− A social graph and an economy add moderation surface: blocking, reporting, review queues and audit trails are part of the first version, not a follow-up.
− Tickets must be earned at a rate that keeps cosmetics meaningful. Rates live in one configurable file.

## 4. Alternatives Considered

- **Keep per-game accounts and social features.** Rejected: every weekly game would rebuild sign-in, friends and guilds, and players would start from zero each week.
- **Referral reward that shortens Quad's cooldown.** Rejected: violates `P-COOL-6`, `PRIN-FAIRNESS` and the public Terms.
- **Real-money ticket packs or paid events.** Rejected for now: needs payment compliance and legal review. The brief keeps them disabled.
- **Player-to-player trading.** Rejected: recreates the marketplace problems `NG-MARKETPLACE` exists to prevent.

## 5. Affected Docs / Contracts

`NON_GOALS.md` (`NG-SOCIAL-GRAPH`, `NG-MARKETPLACE`, `NG-PAYMENTS`, `NG-CRYPTO`, `NG-NFT` scoped), `PRINCIPLES.md` (`PRIN-FAIRNESS` extended to the platform economy), `PRODUCT.md` (platform section, `P-POST-3`, `P-NONGOAL-2/3`), `AUTHENTICATION.md` (platform session), `MULTI_TENANCY.md` (game and university as independent dimensions), `DATABASE.md`, `API.md`, `FRONTEND.md`, `SECURITY.md`, `TESTING.md`.

## 6. Migration / Rollout Notes

Schema changes are additive. Existing Quad accounts become Afterclass accounts in place (same user row). Existing friendships carry over unchanged. Each member's active guild membership is copied into the single-guild model; the old membership table is kept as the historical record.

## 7. Follow-Up Actions

Payment compliance review before any real-money feature. An SMS provider before phone verification can be required in production. A decision on cross-university features if a second university joins.

## Document Control
- **Path:** `docs/adr/0011-afterclass-platform-layer.md` · **Acceptance:** ☑ owner decision recorded ☑ fairness invariant restated ☑ non-goals scoped, not removed ☑ alternatives listed ☑ real-money features excluded.
