# ADR-0030: The Campus Feed Is Public, and `NG-SOCIAL-GRAPH` Is Removed

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `FEED.md`, `NON_GOALS.md`, `PRIVACY.md`, ADR-0011, ADR-0015, ADR-0016

## 1. Context

The spring plan makes a feed one of the product's three surfaces: what happened on campus while you were gone (who got knocked out, who found a drop, who finished the day), then things to play. `NON_GOALS.md` forbade it. `NG-SOCIAL-GRAPH` excluded "activity feeds" and "a feed of what friends did", and the account default shared a player's activity with nobody.

The product owner decided on 2026-12-20 that the rule goes: the feed is one public, campus-wide feed that names players by handle.

## 2. Decision

1. **`NG-SOCIAL-GRAPH` is removed from `NON_GOALS.md`.** Nothing replaces it in the list. The earlier amendments to it (friends and guilds in ADR-0011, course guilds in ADR-0016) stand as features on their own.
2. **Game events are public to a player's campus, by handle.** A finished daily game, a bracket knockout and a claimed drop are read by every player of that campus and by a visitor who names it. They are not limited to friends and do not wait for an opt-in.
3. **Four protections ship with it**, as defaults the owner can change:
   1. A **hide-me switch**: on, no card on anyone's feed names the player. They are still counted and ranked.
   2. A **block hides each from the other** in the feed, in both directions.
   3. A **claimed drop is shown an hour later**, by the drop's name and never its place, so a card never says where a person is now.
   4. A card holds **handles, names of things and numbers only**. There is no free text to moderate.
4. **Every card is built from stored events** (ADR-0015, rule 1). Nothing is invented to fill a quiet day.
5. **`activityVisibility` is unchanged and narrower than it sounds.** It still governs what a friend sees on a profile ("last played"). It does not hide a player from the feed; the hide-me switch does.

## 3. Consequences

+ The feed has something to show on day two at pilot size, because it does not depend on a player having friends.
+ One rule to explain: the feed is public on your campus, and one switch takes you out of it.
− A player's handle appears next to what they did without their having asked for it. The handle is one they chose, never their email or real name; the privacy page says so in plain words, and the switch is on the page where it happens.
− Following, audiences and friend suggestions are no longer forbidden by a non-goal. None is built or planned here; each would need its own decision record.
− Some players are 17. The feed shows no age and nothing a player wrote, and it shares nothing with anyone outside the campus's verified students except the public cards themselves. The open attorney questions in the ledger (M24) cover whether minors need a different default.

## 4. Alternatives Considered

- **Names only between friends who both opt in.** Proposed in the plan and rejected by the owner: it leaves the feed empty for most players and is not the product.
- **Counts only ("14 people found the drop").** Rejected for the same reason: the point is who.
- **Keep the non-goal and carve out an exception.** Rejected: the owner asked for the rule to be removed, not amended.
