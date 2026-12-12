# The cash prize legal gate

Events are free and prizes are tickets and catalog items (`docs/EVENTS.md` §1, ADR-0011 §2.7). Cash prizes stay refused until the repository holds two documents, and both are named in [`manifest.json`](manifest.json):

1. **A dated attorney determination**, normally `docs/legal/attorney-determination.md`. It must sit under `docs/legal/` and open with this front matter:

   ```
   ---
   date: YYYY-MM-DD          # the date counsel signed it; must be a real calendar date
   attorney: Name, firm      # who made the determination
   determination: cash-prizes-permitted
   scope: what it covers     # e.g. free-entry skill contests for enrolled students in New Jersey
   ---
   ```

   Any other `determination` value (a "no", or a "yes, with conditions" that has not been written up as `cash-prizes-permitted` with its conditions in `scope`) keeps the gate shut.

2. **An ADR that amends ADR-0011 §2.7**, under `docs/adr/`, that cites the determination by its path (for example `` `docs/legal/attorney-determination.md` ``). It must mention both `ADR-0011` and `§2.7`.

Neither exists today, and `manifest.json` names neither. That is the point: the gate is shut.

## How it is checked

- `cashPrizeClearance(manifest, read)` in `packages/config/src/legal.ts` is a pure function. Given the manifest and a way to read repo files, it returns `{ cleared, missing }`. It is cleared only when both documents above are present, well formed and named in the manifest. One without the other is refused, and so is a path with `.` or `..` segments, so one file cannot stand in for both.
- `CASH_PRIZES_CLEARED` in the same file is a literal, `false`. The API reads it, never the docs. Nothing reads `docs/` at runtime.
- `packages/config/src/legal.test.ts` runs the function over the committed files and fails if `CASH_PRIZES_CLEARED` disagrees. So the literal cannot be flipped to `true` without the paperwork, and committing the paperwork forces a deliberate flip in the same PR. `packages/config/turbo.json` lists `docs/legal/**` and `docs/adr/**` as inputs of `@quad/config#test`, so a change to either reruns the test instead of replaying a cached pass.
- `apps/api/src/platform/events.test.ts` fails if `PAID_EVENTS_ENABLED` is true while `CASH_PRIZES_CLEARED` is false.

## What clearing does not do

Clearing the gate is necessary, not sufficient. With it cleared, cash prizes are still refused, because:

- `definition()` in `apps/api/src/platform/events.ts` refuses any `cashPrizeCents` other than 0;
- the database `CHECK events_no_money` holds `cash_prize_cents` at 0;
- there is no payout code path.

Turning cash prizes on needs a separate PR with that code, a migration and review (`docs/EVENTS.md` §1). Paid entry is not covered by this gate: ADR-0015 rules out real-money wagering, and entry fees stay refused.

## Steps once counsel answers

1. Commit the signed determination at `docs/legal/attorney-determination.md` with the front matter above.
2. Write the amending ADR with the next free number and cite the determination's path.
3. Set both paths in `manifest.json`.
4. Set `CASH_PRIZES_CLEARED = true` in `packages/config/src/legal.ts`.
5. Run `pnpm --filter @quad/config test`.

The inquiry letter, consult record and draft contest rules live in the private ops repository, not here.
