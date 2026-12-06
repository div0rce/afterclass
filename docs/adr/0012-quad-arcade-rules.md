# ADR-0012: Quad Arcade Rules (battery, power-ups, events, Rally)

- **Status:** **Accepted** · **Date:** 2026-12 · **Deciders:** Product owner · **Linked docs:** `docs/GAMEPLAY.md`, `docs/COOLDOWN.md`, `docs/PRODUCT.md`, `docs/PRINCIPLES.md`, `docs/NON_GOALS.md`, `docs/INVITES.md`, ADR-0008, ADR-0011

## 1. Context

Quad launched with one rule for placing: place one pixel, wait the global cooldown, repeat. That rule is fair and easy to explain, and on an established canvas it is also static. Territory settles, the same few minutes repeat, and nothing gives a campus a reason to show up at the same moment.

The product owner decided to add an arcade layer on top of the cooldown: banked charges, power-ups earned by playing, timed events for everyone, an automatic director that starts events when the canvas needs one, and a small referral reward that touches the cooldown. Several of these match rules written for the first version (`P-COOL-1`, `P-COOL-6`, `P-CANVAS-3`, `PRIN-EQUAL-POWER`, `NG-UNEQUAL-POWER`, ADR-0011 §2 items 5 and 6). `NON_GOALS.md` requires a product-owner decision recorded as an ADR before such a change. This is that record.

## 2. Decision

**Quad's placement rule becomes the arcade rules of `docs/GAMEPLAY.md`. The plain cooldown remains as the fallback when they are switched off.**

1. **The battery.** A player banks up to a bounded number of placements (default 3, never more than 5). Each spent charge gets its own return time, fixed when it is spent from the cooldown in force at that moment. Charges return independently and side by side. A later change in the cooldown never moves a return time already set and never creates or removes a charge.
2. **The load-based cooldown stays on.** It is the price of a charge spent now, no longer a wait between any two placements. Every accepted placement still counts as activity.
3. **Power-ups are earned by placing**, at random, by the server: Second Wind (one charge back), Burst (a 3x3 block for one charge), Shield (a block closed to everyone for a bounded time). They cannot be bought, traded or granted for money.
4. **Events are for everyone at once** and are always announced on the game screen: Power Hour, Finale, Frenzy, Supply Drop, Land Rush. Nobody can start one for themselves. An admin can start, schedule and cancel them, and each of those is audited.
5. **Land Rush is unrestricted within its window.** While it runs, every placement inside its zone is free: no charge, no cooldown, no quota, on a canvas of any occupancy, over any existing art. Batteries are left exactly as they were. Only the event's own clock and the API's request limits bound it.
6. **The director starts events on its own**, from published conditions (activity against the hour's average, quiet hours, a minimum gap, a daily maximum). Its conditions are data an admin can change within bounds, and every decision is stored.
7. **Rally is the one earned change to the cooldown.** A player whose invited friends play gets one more charge and a slightly faster return (default 10%, never more than 25%) for that canvas. This reverses ADR-0011 §2 item 6, which had rejected a cooldown reduction as a referral reward.
8. **Nothing bought changes game power.** Tickets, items, achievements, guilds and event prizes still do nothing to charges, power-ups, events or the cooldown. ADR-0011 §2 item 5 stands for everything except Rally.
9. **Every rule is server-authoritative.** Charges, return times, power-ups, shields, events and the director are decided and stored by the server under the canvas lock. The client displays them.
10. **There are two off switches.** An admin's emergency switch and a deployment setting both reduce Quad to the plain cooldown. If the stored rules cannot be read, the server runs the plain cooldown rather than the defaults.

### What is intended, and what is a defect

The arcade layer exists to disturb a settled canvas: to start fights over territory, to reward coordinated attack and defense, and to stop play from going stale. Painting over existing art is the game, on an empty canvas and on a full one.

A finding about these rules is sorted into one of four kinds before anything is changed:

| Kind | Example | What happens |
| --- | --- | --- |
| Security defect | An unauthorized placement, a forged event, a reward paid twice | Fixed |
| Fairness defect | One player gets an event benefit others cannot, an overdrawn battery | Fixed, in the accounting |
| Balance decision | How long an event runs, how strong a modifier is | The owner's call; tuned through the rule bounds |
| Intended mechanic | Art destroyed in a Land Rush, a zone on a full canvas | Kept |

A correctness defect is fixed where it lives. It is never fixed by removing or narrowing the mechanic, and a balance preference is never treated as a defect. Limits that protect the service (request limits, atomic writes, tenant isolation, authoritative clocks) are infrastructure, not gameplay, and are kept apart from the rules.

## 3. Consequences

+ A canvas has moments: scheduled ones a campus can plan for and unscheduled ones that reward being there.
+ One typed rules object holds every number, with hard bounds. Tuning does not need a release.
+ The battery's accounting is simple to reason about: a list of return times that only ever grows by spending and shrinks by time or a Second Wind.
− "Identical power at all times" is now "identical rules, equal access". Two players can hold different charges and power-ups because they played differently. The principles and non-goals are amended to say this.
− Unlimited Land Rush placements make the per-account request limit and the canvas lock the real ceiling during an event. Throughput is measured, and the limit is documented as infrastructure.
− More moving parts on the placement path. The plain cooldown stays as a tested fallback.

## 4. Amended by this decision

`P-COOL-1`, `P-COOL-6`, `P-COOL-7`, `P-CANVAS-3` (`PRODUCT.md`); `PRIN-FAIRNESS`, `PRIN-EQUAL-POWER` (`PRINCIPLES.md`); `NG-UNEQUAL-POWER` (`NON_GOALS.md`); `COOL-DP-1`…`COOL-DP-3` (`COOLDOWN.md`); ADR-0011 §2 items 5 and 6.

## 5. Alternatives considered

- **A fixed cooldown while the arcade rules are on.** Rejected by the owner: the load-based cooldown is part of the game. The defect it was meant to cure (return times shifting when load changed) was in the battery's accounting and is fixed there.
- **No Land Rush on a nearly full canvas, or a cap on its free placements.** Rejected by the owner: both protect existing art, which the event exists to contest.
- **Buying charges or power-ups with tickets.** Rejected: pay-to-win, even with a soft currency.
- **Per-player events.** Rejected: an event is a shared moment; a private one is a personal advantage.
