# Afterclass: Content Policy

> **This document is the content policy for Afterclass and every game it hosts**: what is allowed in
> anything players make or write, what is prohibited, and how moderators respond proportionately and
> accountably. Players agree to it through the Terms (`TERMS.md` §4). It is the human-facing policy
> behind the technical model in `MODERATION.md`. It is the **content-policy artifact** for launch gate
> **`LG-2`** ("content policy approved and available to moderators") and is **available in-app** to
> everyone at `/policy`; a tenant's formal *approval* of this baseline is its own organizational
> sign-off (tracked in `LAUNCH_PLAN.md`).
>
> **Tenant-neutral.** This is the platform baseline. A tenant (e.g. Rutgers Quad = tenant #1) may add
> stricter rules via its own community standards; a tenant may never *weaken* the prohibitions below.

## 1. Scope

This policy governs two things, across Afterclass and every game it hosts:

- **Content players make or write**: pixels placed on a Quad canvas, individually and in aggregate
  (text, imagery, and patterns formed by many placements); handles, display names and bios; guild names,
  tags and descriptions; Workshop drawings, names and descriptions; and report notes.
- **Member conduct**: how members behave toward one another and toward the platform, including its
  games and its ticket economy.

It applies to every member of a tenant. Viewing is public; **making anything requires an eligible,
authenticated account** (no anonymous writes), so everything is attributable for accountability.

## 2. Prohibited content

The following are prohibited anywhere on Afterclass. Moderators remove or revert such content and may
act on the responsible member:

- **Hate & harassment**: content attacking or demeaning people based on a protected characteristic
  (race, ethnicity, national origin, religion, disability, sex, gender identity, sexual orientation, age),
  or targeted harassment, bullying, or incitement against an individual or group.
- **Sexual & explicit content**: pornographic or sexually explicit imagery; any sexualization of minors
  is reported to authorities and results in a permanent ban.
- **Violence & threats**: threats of violence, incitement, or glorification of violence or terrorism.
- **Illegal content**: content that is unlawful, or that facilitates illegal activity.
- **Private information (doxxing)**: personal/identifying information about anyone without consent
  (addresses, phone numbers, government IDs, etc.).
- **Impersonation & deception**: impersonating a person, institution, or official body; coordinated
  deception.
- **Work you don't have the right to use**: copying someone else's art or other protected work, for
  example into a Workshop submission.
- **Spam & abuse of the system**: bots, scripts or extra accounts to get around any game's limits (like
  Quad's placement cooldown), rate-limit abuse, attempts to deface the canvas at scale, and farming
  tickets, invites, power-ups or Workshop sales (for example inviting yourself or buying your own items
  with extra accounts).

When a placement is ambiguous in isolation but forms prohibited content **in aggregate** (e.g. a slur
spelled across many cells), the aggregate governs.

## 3. How moderators respond: the action ladder

Responses are **proportionate** to the severity and intent, and **every action is recorded** in the
append-only audit log (`MODERATION.md` §10) with the actor, action, target, reason, and time. No action
is taken silently.

**On content:**

- **Revert a placement** (`pixel_rollback`), roll a single cell back to its prior state.
- **Revert a region** (`region_rollback`), roll back every placement in a rectangle (for coordinated
  defacement). Reverted content is removed from public history so it is not re-exposed.
- **Elsewhere on Afterclass**, staff can also take down or hide Workshop items and refund buyers,
  suspend, restore or disband guilds, remove a player from scoreboards, and grant or remove tickets
  (`TERMS.md` §9).

**On member conduct (escalating):**

1. **Resolve / dismiss a report** (`resolve_report` / `dismiss_report`), triage the report queue;
   dismissal is for reports that do not violate this policy.
2. **Suspend** (`suspend_member`), a removal of all access for repeated or serious violations: the
   member's sessions are revoked immediately and they cannot sign in. It has no set end; it lasts until a
   moderator reinstates them.
3. **Ban** (`ban_member`), a **permanent** removal for egregious violations (e.g. sexual content
   involving minors, credible threats) or persistent abuse after suspension.
4. **Reinstate** (`reinstate_member`), restore a suspended/banned member (e.g. on a successful appeal, or
   when a suspension has served its purpose).

**Emergency:** an administrator may **freeze** the active canvas during an incident (placement stops,
viewing continues) as the primary safety lever (`LAUNCH_PLAN.md` emergency controls).

Choose the **least severe** action that addresses the violation. Reserve bans for the most serious cases.

## 4. Due process, reversal & appeals

- **Attribution, not surveillance.** Actions are based on the content and conduct, using only the public
  identity (handle/display name). A member's email and other private data (DC3) are never exposed to
  moderators or in any audit record.
- **Reversibility.** Content actions are reversible by design (rollbacks are themselves audited
  compensating events). Member actions can be undone with `reinstate_member`.
- **Appeals.** A suspended or banned member may appeal by emailing the operator at
  hello@afterclass.lol (`TERMS.md` §9). If the appeal succeeds, a moderator reinstates them, and the
  reinstatement is recorded in the audit log.
- **Consistency.** Apply this policy evenly. Do not act on content you merely dislike, only on content
  that violates the prohibitions above.

## 5. Principles

- **Proportionality**: the response fits the violation.
- **Accountability**: every action is audited; nothing is silent or anonymous.
- **Privacy**: moderation never exposes private data (DC3); identity is public-handle only.
- **Tenant isolation**: a moderator acts only within their own tenant; actions never cross tenants.
- **Permanence with remedy**: the canvas is an append-only record, and moderation corrects it through
  audited, reversible compensating actions rather than silent deletion.

## 6. Availability

This policy is available to everyone in-app at **`/policy`**, beside the Terms on Afterclass's own address
(linked from the Terms and the moderator console; a game's address sends `/policy` there), and in the
repository at `docs/CONTENT_POLICY.md`. The page says the same things in a player's words: every
prohibition in §2 is on it under the same name (`legal.test.ts`). Material changes are versioned with the codebase and
communicated to tenant moderation teams before they take effect.

---

**Related:** `MODERATION.md` (technical model, action catalog, audit), `LAUNCH_PLAN.md` (`LG-2`, `LG-3`),
`SECURITY.md` & `AUTHENTICATION.md` (eligibility, no anonymous writes), `ARCHIVES.md` (permanence/replay).
