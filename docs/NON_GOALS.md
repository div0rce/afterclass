# Quad: Non-Goals

> **These are the things Quad deliberately will not be.** A non-goal is a *product guarantee*, not a backlog item we haven't gotten to. Each entry says what is excluded, **why**, and the **anti-backdoor rules** that prevent the excluded feature from sneaking back in under a softer name.
>
> Non-goals are enforced by [`PRINCIPLES.md`](PRINCIPLES.md) and summarized at `P-NONGOAL-*` in [`PRODUCT.md`](PRODUCT.md). If a proposed feature matches a non-goal, or is a renamed version of one, it is rejected by default.
>
> **Naming:** Quad = platform; Rutgers Quad = tenant #1. Each non-goal has a stable ID (`NG-*`).

---

## How to read the anti-backdoor rules

Excluded features rarely return by their banned name. They return as "just a small thing" with a friendlier label. The **anti-backdoor rules** list the disguises each non-goal tends to wear. **If a feature matches a disguise, it is the banned thing.** The test is *function*, not *name*: does it create the excluded capability or effect? If yes, it's out.

---

## Communication & Social Non-Goals

### `NG-CHAT`: No chat
**Excluded:** real-time or threaded chat of any kind, channels, rooms.
**Why:** Quad's "conversation" is the canvas itself; chat invites harassment, heavy moderation burden, and off-mission scope. The product is expression through pixels, not messaging.
**Anti-backdoor:** no "canvas chat," "live room," "team coordination channel," "color-group chat," "ephemeral messages," or comment-like reply threads attached to anything.

### `NG-DM`: No direct messages
**Excluded:** private user-to-user messaging.
**Why:** DMs are a harassment and safety liability with no contribution to the collaborative-art mission, and they pull the product toward being a social network.
**Anti-backdoor:** no "say thanks," "nudge a user," "private notes to another user," or contact mechanisms surfaced from profiles/pixels.

### `NG-COMMENTS`: No comments
**Excluded:** comment threads on pixels, regions, profiles, archives, or replays.
**Why:** Comments recreate chat's moderation/harassment problems and clutter the artifact.
**Anti-backdoor:** no "reactions with text," "pixel captions by others," "annotations," or "discussion" surfaces. (Read-only attribution/history is **not** a comment, see scope note below.)

### `NG-SOCIAL-GRAPH`: No following, feeds or audiences
**Excluded:** follow/followers, subscriptions to users, activity feeds, and anything that gives one player an audience.
**Why:** One-way following shifts focus from the game to interpersonal status and creates new harassment vectors.
**Allowed since the Afterclass platform (ADR-0011):** a mutual **friends list** and **guilds** on the Afterclass account, shared by every game. Both sides agree to a friendship; either can end it or block the other; nobody is "online now"; a friend sees the game you last played, by day, only if you chose to share it. A guild is a roster, an emblem and a score, with no chat (`NG-CHAT` still holds).
**Amended by ADR-0016:** opt-in **course guilds**, created from the university's course catalogue. A player joins one only by choosing it and can leave at any time; membership is never inferred from contacts, location, email or enrollment records. A course guild is a guild like any other: no chat, no feed, no suggestions.
**Anti-backdoor:** no "follow this artist," "favorite a user," "notify me when X places," no feed of what friends did, and no friend suggestions built from contact lists or location. (Leaderboards rank *activity*, not relationships, and are fine.)

---

## Economic Non-Goals

### `NG-MARKETPLACE`: No marketplace
**Excluded:** buying/selling/trading pixels, regions, colors, names, or any in-product asset.
**Why:** Markets convert equal influence into purchased influence, a direct assault on `PRIN-FAIRNESS`.
**Amended by ADR-0014:** a **creator marketplace** where players list and buy **Workshop cosmetics** for **tickets**, settled in escrow through the ledger. Tickets move between players only as that settlement. Self-trade and alt-account defenses are required before it opens. No money prices and no cash payouts (those wait for their own ADR). First-party items, prizes and everything on a game board stay untradable.
**Anti-backdoor:** no "claim/own a region," "reserve coordinates," "auction a spot," or trading of any in-canvas entity; no gifting, tipping or direct ticket transfer outside marketplace escrow; no money-priced listing.

### `NG-PURCHASE-POWER`: No purchasing pixels or placement advantage
**Excluded:** paying to place more, faster, sooner, or with priority.
**Why:** This is pay-to-win, forbidden by `PRIN-NO-PAY-TO-WIN`.
**Anti-backdoor:** no "extra pixels," "skip/shorten the cooldown," "priority placement," "supporter pixels," "boosts," "power-ups," "energy refills," or "founder perks" that touch placement; no subscriber perk, starter pack, pass, streak freeze or ad view that touches placement.
**Unchanged by ADR-0013:** paid features are cosmetic, tickets and ad removal only; nothing bought changes game power.

### `NG-PAYMENTS`: No payments / monetary features
**Excluded:** in-product payments, tips, subscriptions, or stores in MVP and as a fairness-affecting mechanism ever.
**Why:** Keeps the product clean of monetization pressure that erodes fairness; donations/sponsorship, if ever explored, must be strictly non-influencing and out of current scope.
**Amended by ADR-0013:** money may be taken for things that change no rule of play: the **Afterclass+** subscription (no ads, cosmetic perks, monthly tickets), **cosmetic purchases**, **streak freezes**, a **starter pack** and a **season pass**, **labelled sponsorship**, and **labelled ads** (rewarded ads that pay tickets, and labelled interstitials between rounds; none for subscribers). Paid features are 18+ by attestation at checkout. Random rewards open only with earned tickets, never with money or bought tickets. Every paid surface follows ADR-0015. Terms and Privacy change in the PR that ships each feature; until then none is live.
**Anti-backdoor:** no "tip the artist," spend that changes canvas power, paid random reward ("crate," "spin," "mystery box" for money), paid event entry, cash prize or wager, standalone ticket pack, unlabelled or disguised ad, or ad inside a round.

### `NG-CRYPTO`: No cryptocurrency
**Excluded:** tokens, coins, wallets, on-chain anything.
**Why:** Off-mission, adds speculation/scam surface, and re-introduces purchased influence and complexity for no student benefit.
**Anti-backdoor:** no "canvas token," "points redeemable for value," "wallet connect," or blockchain-backed ownership/provenance.
**Unchanged by ADR-0013 and ADR-0014:** money and the marketplace do not make tickets redeemable for value; no ticket is ever cashed out.

### `NG-NFT`: No NFTs
**Excluded:** minting, owning, or selling pixels/regions/artwork as NFTs.
**Why:** Converts the shared, equal, communal artwork into private speculative property, antithetical to fairness and permanence-as-shared-record.
**Anti-backdoor:** no "mint your pixel," "own a piece of the canvas," "collectible drops," or tradable provenance certificates.
**Unchanged by ADR-0013 and ADR-0014:** limited cosmetic drops and marketplace items are account records in Afterclass's own database, never tokens, never minted, with no on-chain provenance.

---

## Content & Identity Non-Goals

### `NG-MACHINE-ART`: No machine-generated artwork features
**Excluded:** generating, auto-filling, or stamping artwork via automated generation; importing machine-generated images onto the canvas as a feature.
**Why:** The point is *human* collective effort, one pixel at a time. Machine-generated art bypasses the labor and equality that make the result meaningful.
**Anti-backdoor:** no "auto-fill," "generate a template and auto-place," "image-to-pixels importer," "bot-assisted drawing," or scripted mass placement dressed as a tool. (This reinforces the anti-bot stance in `P-ABUSE-3`.)

### `NG-ANON`: No anonymous participation
**Excluded:** placing pixels without verified, identified tenant membership.
**Why:** Anonymity removes accountability and is incompatible with `PRIN-IDENTITY`/`PRIN-NO-ANON`.
**Anti-backdoor:** no "guest mode that can place," "try it before verifying (with writes)," "temporary anonymous handle that places," or shared/role accounts used to place. (Non-member *read-only* viewing, if adopted per `P-Q-2`, grants **no** placement power and is not a backdoor.)

### `NG-UNEQUAL-POWER`: No mechanism that makes one student stronger than another
**Excluded:** any path, paid, granted, or algorithmic, that gives an account more canvas influence than the rules give every player. The earned mechanics of the arcade rules (banked charges, power-ups from placing, Rally from invited friends who play) are the bounded exceptions decided in ADR-0012 and specified in `GAMEPLAY.md`; nothing may be added to them without the same process.
**Why:** The umbrella guarantee behind `PRIN-FAIRNESS`/`PRIN-EQUAL-POWER`; listed explicitly because new "engagement" ideas often smuggle this in.
**Anti-backdoor:** no "streak grants a shorter cooldown," "top engineers place faster," "verified-longer users get perks," "regional ownership," "level-ups that affect placement," "tickets buy a charge or a power-up," "an event for one player," or moderator/admin placement privileges beyond normal rules. (Moderation powers are separate from *placement* power and are not an exception, see `P-COOL-6`.)
**Unchanged by ADR-0013, ADR-0014 and ADR-0016:** subscriptions, purchases, ads, sponsorship, marketplace trades and course guilds add no exception.

---

## Scope notes (what is NOT a non-goal)

To prevent over-correction, these are explicitly **allowed** and must not be mistaken for banned features:

- **Attribution, hover, and full pixel history** (`P-ATTR-*`), read-only provenance, not comments/chat.
- **Profiles, leaderboards, heatmaps, analytics, archives, replay** (`P-FEAT-5`…`P-FEAT-9`), built on real activity; no social graph or payments involved.
- **Reporting + moderation** (`P-MOD-*`), safety tooling, not social messaging.
- **Future badges/achievements** (`P-POST-3`), permitted **only** if purely recognitional and **never** affecting placement power (else they hit `NG-UNEQUAL-POWER`).
- **Non-member read-only viewing**: only if it grants no write/placement ability (`P-Q-2`).
- **Paid cosmetics, Afterclass+, labelled sponsorship and labelled ads** (ADR-0013), **the creator marketplace** (ADR-0014) and **course guilds** (ADR-0016), within the amendments above and the standard in ADR-0015.

---

## Governance: challenging a non-goal

Non-goals are durable, not eternal, but they do not bend casually.

1. A change to any non-goal requires an explicit **product-owner decision** recorded as an **ADR**, with `PRINCIPLES.md`, `PRODUCT.md`, and this file updated in the same change.
2. The burden of proof is on the proposer to show the change does **not** violate a higher principle (especially `PRIN-FAIRNESS`).
3. Until that happens, any feature matching a non-goal or its anti-backdoor disguises is **rejected by default**, this is a hard **stop condition** for engineers and engineering roles (see `ENGINEERING_WORKFLOW.md`).

---

## Document control

- **Path:** `docs/NON_GOALS.md`
- **Purpose:** The authoritative list of what Quad refuses to be, with rationale and anti-backdoor rules so excluded features cannot return under softer names.
- **Dependencies:** `docs/PRINCIPLES.md` (laws that justify each exclusion), `docs/PRODUCT.md` (`P-NONGOAL-*`, scope IDs).
- **Acceptance checklist:** ☑ all `P-NONGOAL-*` covered (chat, DMs, comments, social graph, marketplace, purchasing, payments, crypto, NFTs, machine-generated art, anonymity, unequal power) ☑ rationale per item ☑ anti-backdoor rules per item ☑ scope notes (allowed look-alikes) ☑ governance/challenge process ☑ product-level only ☑ tenant-neutral.
- **Open questions:** non-member read-only viewing (`P-Q-2`). (Non-influencing sponsorship: decided in ADR-0013.)
- **Next recommended:** `docs/ROADMAP.md` (this batch).
