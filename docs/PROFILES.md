# Quad: Profiles

> **Superseded in part by the Afterclass platform (ADR-0011).** A player now has one profile on the Afterclass account, shown at `/u/<username>` on the platform host and served by `GET /api/v1/players/{username}` (`API.md` §12a). It carries the cosmetics, university, guild, friends count, achievements (count, points and the newest six) and per-game stats the owner's privacy settings allow. The Quad-only pages and endpoints named below (`/profiles/me`, `/profiles/{handle}`) no longer exist; the privacy and identity rules in this document still bind what a profile may show, and Quad's numbers appear as that profile's Quad section.

> **Derived-feature doc.** Profile stats are **derived projections**; identity policy here defers mechanics to `AUTHENTICATION.md`. Conforms to [`AUTHENTICATION.md`](AUTHENTICATION.md), [`ANALYTICS.md`](ANALYTICS.md), [`HEATMAPS.md`](HEATMAPS.md), [`LEADERBOARDS.md`](LEADERBOARDS.md), [`MODERATION.md`](MODERATION.md), [`MULTI_TENANCY.md`](MULTI_TENANCY.md), [`DATABASE.md`](DATABASE.md), [`API.md`](API.md), [`FRONTEND.md`](FRONTEND.md), [`PRODUCT.md`](PRODUCT.md), [`PRINCIPLES.md`](PRINCIPLES.md). Contradictions flagged in §10.
>
> No app code/schemas/versions. Tenant-neutral (Rutgers Quad = tenant #1).

## 1. Purpose & Scope
Each student has a per-tenant profile showing their contribution and impact (`P-FEAT-5`, `P-PROF-1…5`). **In scope:** public vs private/self data, handle policy, stats, heatmap link, privacy settings, moderation-state display, tenant scoping, API/frontend relationship. **Out of scope:** auth/session mechanics (`AUTHENTICATION.md`), stat derivation (`ANALYTICS.md`), heatmap derivation (`HEATMAPS.md`), ranking (`LEADERBOARDS.md`).

## 2. Responsibilities vs. Non-Responsibilities
| Profiles own | Don't own |
| --- | --- |
| Public/private profile composition + privacy settings | Identity/session mechanics (`AUTHENTICATION.md`) |
| Handle-display policy surface (`DC2` only public) | Stat/heatmap derivation (`ANALYTICS`/`HEATMAPS`) |
| Moderation-state display policy | Ranking math (`LEADERBOARDS.md`) |

## 3. Dependency References
`AUTHENTICATION.md` (§5 identity, §14 handle policy), `ANALYTICS.md` (stats), `HEATMAPS.md` (contribution heatmap), `LEADERBOARDS.md`, `MODERATION.md` (suspended/banned), `MULTI_TENANCY.md` (tenant scope), `DATABASE.md` (§7 `user_stats`), `API.md` (`/profiles/me`,`/profiles/{handle}`), `FRONTEND.md`.

## 4. Public Profile Data
Public handle/display identity (**`DC2`**); contribution stats (placements, retained pixels, streaks, per-term + lifetime); optional **contribution heatmap** (`HEATMAPS.md`); **badges** *(future, recognition-only, never placement power, `P-POST-3`, `NG-UNEQUAL-POWER`)*. **Never** the email or internal ids (`PROFILE-INV-2`).

## 5. Private / Self Profile Data
The owner sees: own settings/preferences, own membership/verification status, own report/moderation-status views (as appropriate). **Own email is visible to self only, never public** (`DC3`). No password (none exists).

## 5a. Details: class year, 18 and over, Instagram

Three things a player says about themselves. Rules in `packages/core/src/platform/details.ts`; stored on `User` (`graduationYear`, `ageLineAt`, `adultAttestedAt` / `minorSaidAt`, `instagramHandle`).

- **Graduation year.** Asked at first run ("Pick your class") and changeable in Settings. One of eight years, from this year's class (next year's from July). Shown on the first-run card as "Class of YYYY". It is what Semester Wrapped and class-year cuts read.
- **18 and over (ADR-0059).** Afterclass is for people 18 or older. Nobody is asked: the line is under the email in first run, next to the Terms, and going on is recorded with the class year (`ageLineAt`). It is a statement, not a check: no birthday is asked or stored. First run cannot end without the year and the line (`409 {reason: "details_required"}`; an app from before the line still sends its answer, which does too). An account from before is taken to the line once, the next time it opens Afterclass.
- **"Under 18", said before the line.** It stands until the player changes it in Settings, where the question is shown to nobody else. Passing the line does not undo it. It means: no feed card names you (`FEED.md` §4), no Instagram handle (below), no game for adults, no Afterclass+ and nothing else to buy.
- **What counts as 18 or older** is `ageOf` (`packages/db/src/platform/accounts.ts`): past the line or said so, and never said "under 18". Money is stricter: a checkout asks for its own box every time, and offers tests and the brain take only what a player said themselves, never the line (ADR-0023, ADR-0045).
- **Instagram handle.** Optional and off by default: there is nothing until the player types one in Settings. Only a player who counts as 18 or older can set one (`403 {reason: "adult_required"}`); every account is a verified student already. Changing the answer to "Under 18" deletes it. It is cleaned to Instagram's own shape (letters, digits, dots, underscores, 30 at most; a leading `@` is dropped) and anything else is `422`. It is shown as a link on the player's profile and on their room door, to whoever may see the full profile (§4), and is never sent for a player who does not count as 18 or older. Nothing is posted to or read from Instagram.

## 5b. The page, and its look

The page is one card, and it is the same card whoever looks (`profile-card.tsx`, prefix `pc-`; `/you` and `/u/<username>` both draw it through `profile-page.tsx`).

- **On top, their room,** as it stands, for whoever may come in (`GET /api/v1/rooms/<name>/picture`, which counts no visit). Where the door is shut to the reader, the hall it is in if they may know it, and otherwise their banner or their face as a poster in their color.
- **Then the player:** face, badges, name, username with their title and crew, then two keys. On somebody else's page those are the friend key (Challenge, once you are friends) and Room, with the rest behind three dots. On your own, Edit profile and Room, with Settings, the staff desk and Sign out behind a gear.
- **Then what they say about themselves,** figures, and a row for each game with its one number. A game opens to the rest of its numbers, with yours beside theirs.
- The figures only the owner is sent (prestige, RPS calls) each carry a lock.

Under the card on `/you`: the streak, the deals you hold, and two plain links. On your own page the face is a key to the character maker ([CHARACTER.md](CHARACTER.md) §4).

**Editing** happens on the card. Edit profile opens a tray under it with the name, a line about yourself and the look; the card shows each change as it is made, Save keeps it and Cancel puts it back.

**The look** is what an Afterclass+ subscriber picks for the page, in the same tray: a color (eleven, by name) and a cut for the card (ticket stub, photo corners, marquee). Rules in `packages/core/src/platform/profile-look.ts`; stored on `User` as two names (`profileColor`, `profileCard`).

- **Anyone can try one.** The tray paints the owner's own page as they pick, and nothing is stored until they save. Someone without Afterclass+ is led to its page to keep a look; their name and their line are saved either way.
- **The server decides.** `PATCH /api/v1/account` refuses a name that is not on the list (`422`) and a look from an account without Afterclass+ (`403 {reason: "plus_required"}`). Taking a look off is open to everyone.
- **It is shown only while the subscription is paid up.** `PlayerProfile.look` is left out otherwise. The choice is kept, so the page looks the same again if they come back.
- It is paint and nothing else: no rule of play, score, reward or place in a list reads it.

## 6. Public Handle Policy
**`DC2` public, `DC3` never public** (`P-ATTR-4`, `AUTHENTICATION.md` §14). **Decided (`P-Q-1`):** the public handle is **user-chosen** (3–24 letters, numbers, `_` or `-`; a random `user_<hex>` placeholder until the member changes it in settings), never the NetID or email; **every member appears on public leaderboards, with no opt-out**. This doc enforces the `DC2`/`DC3` boundary.

## 7. Profile Stats
Placements · currently-retained pixels · longest-surviving pixel · current streak · favorite color · per-term contribution · lifetime participation · archive history (which terms the user took part in). All **derived** from analytics/projections (`PROFILE-INV-1`).

## 8. Heatmap & Privacy Settings
- **Contribution heatmap** is a per-user view derived by `HEATMAPS.md`, shown per profile privacy.
- **Privacy settings** (`P-PROF-4`): the user controls what is publicly visible (e.g., show stats/heatmap; leaderboard placement is **not** optional, per `P-Q-1`) within tenant policy; defaults favor minimal exposure.

## 9. Moderation Relationship · Tenant Isolation · API/Frontend
- **Moderation display:** suspended/banned state is shown per policy (e.g., a neutral "account restricted" rather than punitive shaming); identity moderation (handle abuse) handled via `MODERATION.md`. No public shame surface.
- **Tenant isolation:** a profile is **scoped to its tenant** (`TENANT-INV-5`); the same person may hold memberships across tenants in the future, but each profile is independent (no cross-tenant identity join exposed). 
- **API/Frontend:** `/profiles/me` + `/profiles/{handle}` (`API.md`); profile pages owned by `FRONTEND.md` (server-rendered shell + client widgets), `DC2`-only rendering (`FE-INV-5`).

## 10. Decisions Deferred
| Decision | Owner |
| --- | --- |
| Handle form + changeability + default visibility | `AUTHENTICATION.md`/product (`P-Q-1`) |
| Badge taxonomy (recognition-only) | post-MVP (`P-POST-3`) |
| Suspended/banned display wording | `MODERATION.md`/product |
| Cross-tenant identity linkage (future) | `MULTI_TENANCY.md`/`AUTHENTICATION.md` (`P-Q-7`) |

## 11. Privacy/Security · Failure Modes · Testing
- **Privacy/Security:** `DC2`-only public; `DC3` self-only; privacy settings honored; tenant-scoped.
- **Failure modes:** stat projection lag (show last good + freshness note), missing heatmap (degrade), privacy-setting race (default to less exposure).
- **Testing:** public shows `DC2` only / never `DC3`; privacy settings enforced; stats match projections; tenant isolation; moderation-state display policy.

## 12. Profile Invariants (`PROFILE-INV-*`)
- **`PROFILE-INV-1`** Profile stats are derived projections, never authoritative.
- **`PROFILE-INV-2`** Public profiles expose `DC2` only; `DC3` (email/ids) is never public (self-only).
- **`PROFILE-INV-3`** Privacy settings are honored; defaults favor minimal exposure.
- **`PROFILE-INV-4`** Profiles are tenant-scoped; no cross-tenant identity is exposed.
- **`PROFILE-INV-5`** Any future badges are recognition-only and never affect placement power.

## 13. Diagrams
### 13.1 Profile data flow
```mermaid
flowchart LR
  LOG[("event log")] --> AN["analytics/projections (user_stats)"]
  AN --> PROF["profile composition (DC2 + stats + heatmap)"]
  PROF --> PUB["public profile (DC2 only)"]
  PROF --> SELF["self profile (+ own private fields)"]
```
### 13.2 Public/private identity split
```mermaid
flowchart TB
  ID["account identity"] --> D2["DC2 handle/display → public"]
  ID --> D3["DC3 email/ids → self-only, never public"]
```

## 14. Document Control
- **Path:** `docs/PROFILES.md` · **Purpose:** public/private profile architecture.
- **Dependencies:** `AUTHENTICATION`, `ANALYTICS`, `HEATMAPS`, `LEADERBOARDS`, `MODERATION`, `MULTI_TENANCY`, `DATABASE`, `API`, `FRONTEND`. **Consumed by:** `LEADERBOARDS`, `HEATMAPS`, `FRONTEND`, `specs/*`.
- **Acceptance:** ☑ public/private split ☑ handle policy (`DC2`/`DC3`) ☑ stats derived ☑ heatmap link ☑ privacy settings ☑ moderation display ☑ tenant-scoped ☑ `PROFILE-INV-*` ☑ no `DC3` public / no code / no versions ☑ tenant-neutral.
- **Open questions:** §10. **Next:** `docs/HEATMAPS.md`.
