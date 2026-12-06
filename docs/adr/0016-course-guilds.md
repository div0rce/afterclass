# ADR-0016: Opt-in Course Guilds

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/NON_GOALS.md`, `docs/PLATFORM.md`, `docs/PRIVACY.md`, ADR-0011

## 1. Context

ADR-0011 allowed a mutual friends list and guilds under `NG-SOCIAL-GRAPH`. Guilds today are founded and named by players. Students already share a natural group: the courses they take. The product owner decided on 2026-12-06 to add course guilds, built from a campus course catalogue, so classmates can play for their course. Grouping people by course is close to "friend suggestions built from … location" and to feeds, which `NG-SOCIAL-GRAPH` forbids, so the change is recorded here.

## 2. Decision

**A player may join guilds for the courses they choose, from the university's published course catalogue.**

1. **From the catalogue.** Course guilds are created from a campus course catalogue (for Rutgers, the schedule of classes), one per course per term. Players do not name or found them.
2. **Opt-in only.** A player joins a course guild by choosing it. Membership is never inferred: not from contacts, location, email, invite chains, other players' choices or any enrollment record. Nobody is added by someone else.
3. **Leave anytime.** A member can leave in one step, and can hide their course guilds from their profile.
4. **Still no audience.** A course guild is a roster, an emblem and a score, like any guild: no chat (`NG-CHAT`), no feed, no following, no "classmates you may know" suggestions. `NG-SOCIAL-GRAPH`'s anti-backdoor rules hold.
5. **University-scoped.** A course guild belongs to one university; rankings stay per university (ADR-0011 §2 item 8).
6. **No game power.** Membership changes no rule of play (`NG-UNEQUAL-POWER`).
7. **Policies change with the feature.** `docs/PRIVACY.md` and the `/privacy` page change in the same PR that ships course guilds, so the policy describes the course data actually stored.

## 3. Consequences

+ A ready-made reason for classmates to play together, without a contact graph.
− Course membership is personal data; it is shown only as the member chooses and is covered by the privacy change in the feature PR.
− The catalogue import is a dependency with its own terms of use and failure handling.

## 4. Alternatives Considered

- **Infer courses from enrollment or email.** Rejected: membership must be a choice.
- **Player-founded course guilds.** Rejected: duplicate and misleading names, and a moderation load the catalogue avoids.

## 5. Affected Docs / Contracts

`NON_GOALS.md` (`NG-SOCIAL-GRAPH`), `PRODUCT.md` (`P-NONGOAL-2`), `ROADMAP.md`. `PLATFORM.md`, `API.md`, `DATABASE.md` and `PRIVACY.md` change in the feature PR.

## 6. Migration / Rollout Notes

No code changes. Whether a course guild counts against the one-guild limit is decided in the feature PR.

## 7. Follow-Up Actions

Check the catalogue source's terms of use and rate limits before the import is built. Other universities' catalogues are off until configured per tenant.

## Document Control
- **Path:** `docs/adr/0016-course-guilds.md` · **Acceptance:** ☑ owner decision recorded ☑ opt-in, never inferred ☑ leave anytime ☑ no chat or feed ☑ policies deferred to the feature PR.
