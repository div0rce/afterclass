-- Avalanche and its Daily Chain were removed by the owner, who confirmed on 2026-12-06 that the chain
-- attempts are deleted with this release. Nothing in the app reads this table any more. Tickets,
-- plays, streak days and achievements earned through Avalanche live in other tables and are kept.
DROP TABLE IF EXISTS "avalanche_chains";
