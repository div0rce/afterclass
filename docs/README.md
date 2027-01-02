# Afterclass docs

Every doc in `docs/`, by area. `node scripts/check-docs-index.mjs` (run in CI) fails if a doc is missing from this list or a link here points nowhere. Screenshots that back PRs live in `evidence/`.

## Product

What Afterclass is, what it will not do, and the plan.

- [PRODUCT.md](PRODUCT.md): Product Specification
- [PRINCIPLES.md](PRINCIPLES.md): Product Principles
- [NON_GOALS.md](NON_GOALS.md): Non-Goals
- [HOOKS.md](HOOKS.md): Hooks: What Afterclass Uses, and What It Never Will
- [ROADMAP.md](ROADMAP.md): Product Roadmap
- [MILESTONES.md](MILESTONES.md): Milestones (Implementation Plan)
- [LAUNCH_PLAN.md](LAUNCH_PLAN.md): Launch Plan
- [CHECKPOINTS.md](CHECKPOINTS.md): Checkpoints
- [ACCEPTANCE_TRACEABILITY.md](ACCEPTANCE_TRACEABILITY.md): MVP Acceptance Traceability (`LG-1`)
- [PLATFORM_MANIFEST.md](PLATFORM_MANIFEST.md): Afterclass Platform: Task Manifest
- [EXPERIMENTS.md](EXPERIMENTS.md): Experiments
- [FIRST.md](FIRST.md): FIRST in shadow: offline detection of canvas developments
- [META.md](META.md): Cherry Meta: coverage, leakage and opportunity registers, and the Cherry Null review
- [PAYMENTS.md](PAYMENTS.md): Payments: Afterclass+
- [SPONSORS.md](SPONSORS.md): Sponsor and House Slots
- [AMBASSADORS.md](AMBASSADORS.md): Campus ambassadors

## Gameplay

The games and the player-facing systems around them.

- [GAMEPLAY.md](GAMEPLAY.md): Arcade Rules
- [COOLDOWN.md](COOLDOWN.md): Dynamic Global Cooldown
- [ARCHIVES.md](ARCHIVES.md): Archives
- [REPLAY.md](REPLAY.md): Replay
- [HEATMAPS.md](HEATMAPS.md): Heatmaps
- [LEADERBOARDS.md](LEADERBOARDS.md): Scoreboards
- [ACHIEVEMENTS.md](ACHIEVEMENTS.md): Achievements
- [RETENTION.md](RETENTION.md): Streaks, Freezes, Dailies and the Comeback Bonus
- [ECONOMY.md](ECONOMY.md): The Ticket Economy
- [EVENTS.md](EVENTS.md): Events
- [RPS.md](RPS.md): RPS (brackets, spectating, free predictions)
- [DROPS.md](DROPS.md): Drops (a code on a sticker, a signed NFC tap or a rotating code; one claim per account, a dated item; seasons, the rare colour and The Hunt)
- [WRAPPED.md](WRAPPED.md): Semester Wrapped (a term as cards: one number, one picture, each its own share image)
- [FEED.md](FEED.md): Feed (what the campus did since you last looked)
- [MOMENTS.md](MOMENTS.md): Playable Moments (what a finished game leaves for the next player: the contract every game shares, the hook, who is shown what)
- [CHARACTER.md](CHARACTER.md): Characters (the person every player styles: the picks, the art, the maker, the icons put away)
- [ROOM.md](ROOM.md): Room (the dorm room a player furnishes, visits, stamps and the loan for more room)
- [HOUSEHOLD.md](HOUSEHOLD.md): Household (roommates who said yes: one chore list, one shopping list, who paid what, and a room they share)
- [BRACKET.md](BRACKET.md): The Campus Bracket (a field voted down to one, a round a campus day)
- [BLACKOUT.md](BLACKOUT.md): Blackout (launch week's event: dark halls, lit by whoever shows up that day)
- [VALENTINE.md](VALENTINE.md): Valentine (fourteen days of small games before February 14, one of them a date on the campus bus, then one match; the pairing engine, what a match sees, and when it is deleted)
- [DAILY.md](DAILY.md): The Daily Game (five prompts, rarity scoring, settled at midnight)
- [DUELS.md](DUELS.md): Head-to-Head Games (matching, ratings, the computer, the live match)
- [SQUIRRELS.md](SQUIRRELS.md): Squirrels (guard your fries, send squirrels: the first head-to-head game)
- [RUNS.md](RUNS.md): Solo Runs (the seed, the log, the server's own replay, boards)
- [SANDWICH.md](SANDWICH.md): Fat Sandwich (stack higher than the cook in 45 seconds: a solo game with real weight and a monthly ladder)
- [EYES_DOWN.md](EYES_DOWN.md): Eyes Down (cheat three exams without getting caught: a solo game scored as a GPA)
- [LAST_BUS.md](LAST_BUS.md): Last Bus (shove through the crowd before the doors shut: the first solo game)
- [PARTY.md](PARTY.md): Party Rooms (several phones join one room by its code)
- [KITCHEN.md](KITCHEN.md): Order Up (the first party room game: one kitchen, every phone a station)
- [PASSBACK.md](PASSBACK.md): Pass It Back (the exam the room cheats on together, with secret roles)
- [SPACEBUS.md](SPACEBUS.md): Space Bus (one sky, and every phone is a window on it)
- [READ_THE_ROOM.md](READ_THE_ROOM.md): Read the Room (put yourself on a line, everyone guesses where)
- [DUE.md](DUE.md): Due at 11:59 (a group project, and every piece is on somebody else's phone)
- [SNITCH.md](SNITCH.md): Snitch (secret missions that run under the whole night)
- [FIRE_ALARM.md](FIRE_ALARM.md): Fire Alarm (do its job, then throw it at somebody)
- [ON_TRIAL.md](ON_TRIAL.md): On Trial (a stupid charge, two lawyers and a jury)
- [WRONG_STOP.md](WRONG_STOP.md): Wrong Stop (one bus, and every phone is one job on it)
- [NOISE_COMPLAINT.md](NOISE_COMPLAINT.md): Noise Complaint (everybody has the beat but one)
- [GROUND.md](GROUND.md): Common Ground (two strangers, one camp: promise first, find out after)
- [HOUSE.md](HOUSE.md): Not on the List (talk your way into the party: five spots, three ways, a house that guesses)
- [CLUBS.md](CLUBS.md): Clubs, What's On, the Hall Race and Top Played (crews staff checked, their events, and a campus's own arcade)
- [DEADLINE.md](DEADLINE.md): Drunk Deadline (two arms, one head, one assignment: a solo game for players who are 18 or over)
- [DESIGN.md](DESIGN.md): Design Rules (every Afterclass page)
- [LIVEOPS.md](LIVEOPS.md): the LiveOps calendar
- [WORKSHOP.md](WORKSHOP.md): Workshop
- [PASSING.md](PASSING.md): Passing: two players near each other get one pass a day (beacon codes, who may pass whom, when a pass is shown, what is stored)
- [PAIRING.md](PAIRING.md): Pairing: guild recruiting and the duo queue
- [PROFILES.md](PROFILES.md): Profiles
- [INVITES.md](INVITES.md): Invites
- [NOTIFICATIONS.md](NOTIFICATIONS.md): Text Messages

## Platform

Architecture, contracts and engineering process.

- [ARCHITECTURE.md](ARCHITECTURE.md): System Architecture (Umbrella)
- [SYSTEM_CONTEXT.md](SYSTEM_CONTEXT.md): System Context (C4 Level 1)
- [PLATFORM.md](PLATFORM.md): the platform interface for games
- [BACKEND.md](BACKEND.md): Backend Architecture (`apps/api`)
- [FRONTEND.md](FRONTEND.md): Frontend Architecture (`apps/web`)
- [WAYS_IN.md](WAYS_IN.md): how a player gets to every page, in how many presses, and where the back key leads (written from `scripts/ways-in.mjs`)
- [IOS.md](IOS.md): The iPhone app (`apps/ios`)
- [API.md](API.md): REST API Contract
- [WEBSOCKETS.md](WEBSOCKETS.md): WebSocket Protocol & Realtime Contract
- [DATABASE.md](DATABASE.md): Database & Persistence Architecture
- [EVENT_SOURCING.md](EVENT_SOURCING.md): Event Sourcing Semantics
- [RENDERING.md](RENDERING.md): Canvas Rendering Engine (`@quad/render`)
- [MULTI_TENANCY.md](MULTI_TENANCY.md): Multi-Tenancy: Model, Routing & Isolation
- [AUTHENTICATION.md](AUTHENTICATION.md): Authentication, Membership, Sessions & Roles
- [ANALYTICS.md](ANALYTICS.md): Analytics
- [HIT_BAR.md](HIT_BAR.md): The Hit Bar
- [UCOMPUTE.md](UCOMPUTE.md): UCompute sidecar
- [SENTINEL.md](SENTINEL.md): Sentinel: staff triage on versioned policies
- [TECH_BASELINE.md](TECH_BASELINE.md): Technology Baseline
- [PERFORMANCE.md](PERFORMANCE.md): Performance Budgets & Scalability
- [CODE_QUALITY.md](CODE_QUALITY.md): Code Quality & Architecture Fitness
- [TESTING.md](TESTING.md): Testing Strategy
- [ENGINEERING_WORKFLOW.md](ENGINEERING_WORKFLOW.md): engineering Development Workflow
- [REVIEW_PROCESS.md](REVIEW_PROCESS.md): PR Review Process
- [CONSISTENCY_AUDIT.md](CONSISTENCY_AUDIT.md): Corpus Consistency Audit

## Operations

Running production.

- [OPERATIONS.md](OPERATIONS.md): Operations & Runbooks
- [DEPLOYMENT.md](DEPLOYMENT.md): Deployment & Infrastructure
- [OBSERVABILITY.md](OBSERVABILITY.md): Observability
- [DISASTER_RECOVERY.md](DISASTER_RECOVERY.md): Disaster Recovery

## Security and privacy

Threats, player data, and the rules players agree to.

- [SECURITY.md](SECURITY.md): Security, Threat Model & Mitigations
- [PRIVACY.md](PRIVACY.md): Privacy Policy
- [TERMS.md](TERMS.md): Terms of Service
- [CONTENT_POLICY.md](CONTENT_POLICY.md): Content Policy
- [MODERATION.md](MODERATION.md): Moderation, Audit & Safety
- [legal/README.md](legal/README.md): The cash prize legal gate

## ADRs

Architecture decision records, in order. ADR-0001 explains the format.

- [0001-record-architecture-decisions.md](adr/0001-record-architecture-decisions.md): ADR-0001: Record Architecture Decisions
- [0002-repository-strategy.md](adr/0002-repository-strategy.md): ADR-0002: Repository Strategy
- [0003-event-sourcing.md](adr/0003-event-sourcing.md): ADR-0003: Event Sourcing
- [0004-websocket-strategy.md](adr/0004-websocket-strategy.md): ADR-0004: WebSocket Strategy
- [0005-rendering-strategy.md](adr/0005-rendering-strategy.md): ADR-0005: Rendering Strategy
- [0006-authentication-strategy.md](adr/0006-authentication-strategy.md): ADR-0006: Authentication Strategy
- [0007-multi-tenancy.md](adr/0007-multi-tenancy.md): ADR-0007: Multi-Tenancy
- [0008-dynamic-cooldown.md](adr/0008-dynamic-cooldown.md): ADR-0008: Dynamic Cooldown
- [0009-moderation-and-auditability.md](adr/0009-moderation-and-auditability.md): ADR-0009: Moderation & Auditability
- [0010-deployment-target.md](adr/0010-deployment-target.md): ADR-0010: Deployment Target
- [0011-afterclass-platform-layer.md](adr/0011-afterclass-platform-layer.md): ADR-0011: Afterclass Platform Layer (accounts, social, cosmetic economy)
- [0012-quad-arcade-rules.md](adr/0012-quad-arcade-rules.md): ADR-0012: Quad Arcade Rules (battery, power-ups, events, Rally)
- [0013-paid-features-and-labelled-ads.md](adr/0013-paid-features-and-labelled-ads.md): ADR-0013: Paid Features, Sponsorship and Labelled Ads
- [0014-creator-marketplace.md](adr/0014-creator-marketplace.md): ADR-0014: Creator Marketplace for Workshop Cosmetics
- [0015-engagement-and-monetization-standard.md](adr/0015-engagement-and-monetization-standard.md): ADR-0015: The Engagement and Monetization Standard
- [0016-course-guilds.md](adr/0016-course-guilds.md): ADR-0016: Opt-in Course Guilds
- [0017-repository-structure.md](adr/0017-repository-structure.md): ADR-0017: Repository Structure (public platform, private ops)
- [0018-break-aware-release-schedule.md](adr/0018-break-aware-release-schedule.md): ADR-0018: A Break-Aware Release Schedule, and One Alert per Release
- [0019-placement-group-commit.md](adr/0019-placement-group-commit.md): ADR-0019: Group Commit for Placements by Application Micro-Batching
- [0020-money-gates.md](adr/0020-money-gates.md): ADR-0020: Money Gates (monetization stage gates as code)
- [0021-decision-contract.md](adr/0021-decision-contract.md): ADR-0021: The Decision Contract (one loop: observe, decide, present, attribute)
- [0022-quad-pulse.md](adr/0022-quad-pulse.md): ADR-0022: Quad Pulse (what changed on your territory, where, and why), on Postgres
- [0023-offers-bandit-vs-rotation.md](adr/0023-offers-bandit-vs-rotation.md): ADR-0023: Offers on the What-Next Card, Bandit against Fixed Rotation
- [0024-cherry-meta-v0.md](adr/0024-cherry-meta-v0.md): ADR-0024: Cherry Meta v0, Coverage, Leakage and Opportunity Registers
- [0025-cherry-null-review.md](adr/0025-cherry-null-review.md): ADR-0025: Cherry Null, a Recurring Review that Removes or Justifies Every Live Feature
- [0026-first-shadow.md](adr/0026-first-shadow.md): ADR-0026: FIRST in Shadow on Quad Activity, Offline, with No Sidecar Link Yet
- [0027-rps-prediction-points.md](adr/0027-rps-prediction-points.md): ADR-0027: RPS Prediction Points Have No Value
- [0028-where-the-ranking-runs.md](adr/0028-where-the-ranking-runs.md): ADR-0028: Where the Ranking Runs: in the API Process, not the UCompute Sidecar or a Batch Job
- [0029-the-daily-game.md](adr/0029-the-daily-game.md): ADR-0029: The Daily Game Counts as One Play, Keeps Its Own Scores, and Lets Guests Try It
- [0030-the-public-feed.md](adr/0030-the-public-feed.md): ADR-0030: The Campus Feed Is Public, and `NG-SOCIAL-GRAPH` Is Removed
- [0031-the-weekly-schedule.md](adr/0031-the-weekly-schedule.md): ADR-0031: A Weekly Runs Monday to Friday, and a Game Can Come Back
- [0032-sittings.md](adr/0032-sittings.md): ADR-0032: Sittings: What a Signed-in Visit Reached, Did and Ended On
- [0033-the-money-ledger.md](adr/0033-the-money-ledger.md): ADR-0033: The Money Ledger: One Event per Payment, Tied to the Offer It Followed
- [0034-sentinel-staff-triage.md](adr/0034-sentinel-staff-triage.md): ADR-0034: Sentinel, Staff Triage on Versioned Policies, Measured against Staff Alone
- [0035-playable-moments.md](adr/0035-playable-moments.md): ADR-0035: Playable Moments: What a Finished Game Leaves for the Next Player
- [0036-valentine-opt-in-and-deleted.md](adr/0036-valentine-opt-in-and-deleted.md): ADR-0036: Valentine Matches Only Those Who Join, Shows a Match What They Chose, and Is Deleted
- [0037-the-hall-a-player-lives-in.md](adr/0037-the-hall-a-player-lives-in.md): ADR-0037: The Hall a Player Lives In
- [0038-the-leak-finder.md](adr/0038-the-leak-finder.md): ADR-0038: The Leak Finder: Money That Nearly Came In, Ranked in Cents
- [0039-save-and-win-back.md](adr/0039-save-and-win-back.md): ADR-0039: Save and Win Back: One Message, Half Held, Read in Cents
- [0040-the-money-board.md](adr/0040-the-money-board.md): ADR-0040: The Money Board: Facts With Their Kind, and Answers That Cite Them
- [0041-the-shops-month.md](adr/0041-the-shops-month.md): ADR-0041: The Shop's Month: Counted, Cleaned, Written Once
- [0042-the-shop-price-floor.md](adr/0042-the-shop-price-floor.md): ADR-0042: The Shop Price Floor: Real Bills, Nothing Assumed
- [0043-the-slot-book.md](adr/0043-the-slot-book.md): ADR-0043: The Slot Book: Extra Feed Shares to the Best Bids
- [0044-the-list-of-hooks.md](adr/0044-the-list-of-hooks.md): ADR-0044: The List of Hooks, and the Check Behind It
- [0045-the-brain.md](adr/0045-the-brain.md): ADR-0045: The Brain: Every Homepage Move Scored in Cents over Thirty Days
- [0047-head-to-head-games.md](adr/0047-head-to-head-games.md): ADR-0047: Head-to-Head Games: a Computer That Matches You and Says So, and No Fixed Results
- [0048-solo-runs.md](adr/0048-solo-runs.md): ADR-0048: Solo Runs: the Server Plays the Run Again
- [0051-party-rooms.md](adr/0051-party-rooms.md): ADR-0051: Party Rooms: Several Phones Join One Room by Its Code
- [0052-passback-and-space-bus.md](adr/0052-passback-and-space-bus.md): ADR-0052: Pass It Back and Space Bus: Secrets on Phones in the Open, and One Sky over Many
- [0055-the-household.md](adr/0055-the-household.md): ADR-0055: The Household: Roommates Who Said Yes, No Blame, No Money Moved
- [0056-houses-clubs-and-the-hall-race.md](adr/0056-houses-clubs-and-the-hall-race.md): ADR-0056: Houses, Clubs and the Hall Race: Nobody Listed, and a House That Never Sees Your Pick
- [0057-seven-pregame-games.md](adr/0057-seven-pregame-games.md): ADR-0057: Seven Pregame Games: Secrets Stay on the Phone They Belong To, and a Game That Lasts All Night
- [0058-the-dorm-is-the-way-in.md](adr/0058-the-dorm-is-the-way-in.md): ADR-0058: The Dorm Is the Way In: Things in the Room Open the Rest, and a Block Stands Round the Hall
- [0059-eighteen-and-over.md](adr/0059-eighteen-and-over.md): ADR-0059: Afterclass Is for People 18 or Older: One Line, Not a Question
- [0060-upgrades-earned-by-playing.md](adr/0060-upgrades-earned-by-playing.md): ADR-0060: Upgrades Are Earned by Playing, and Ranked Runs Bring None
- [0061-a-real-war-on-quads-stage.md](adr/0061-a-real-war-on-quads-stage.md): ADR-0061: A Real War on Quad's Stage: Painters Who Wait Their Turn, or the Campus's Own Placements
- [0062-deadline-in-the-iphone-app.md](adr/0062-deadline-in-the-iphone-app.md): ADR-0062: Drunk Deadline Is "Deadline" in the iPhone App, Behind a Switch of Its Own, and Has a New Trouble Each Night
- [0063-a-ladder-of-cooks.md](adr/0063-a-ladder-of-cooks.md): ADR-0063: A Ladder of Cooks: What Fat Sandwich Keeps From One Run to the Next
- [0064-a-round-in-play.md](adr/0064-a-round-in-play.md): ADR-0064: A Round in Play: Never Left by Accident, Always Left on Purpose
- [0065-every-game-in-the-algorithm.md](adr/0065-every-game-in-the-algorithm.md): ADR-0065: Every Game in the Algorithm
- [0066-somebody-on-the-arcades-stage.md](adr/0066-somebody-on-the-arcades-stage.md): ADR-0066: Somebody Is Always on the Arcade's Stage: the Player's Own Character, Whatever Is Said
- [0050-games-for-adults.md](adr/0050-games-for-adults.md): ADR-0050: Games for Adults: Shown to Nobody Who Hasn't Said 18 or Over
- [0046-the-judge.md](adr/0046-the-judge.md): ADR-0046: The Judge: Experiments That Start, Read and Settle Themselves
- [0054-the-date-on-the-bus.md](adr/0054-the-date-on-the-bus.md): ADR-0054: The Date on the Bus: One Story, Two Seats, and Only the First Ride Counts
- [0053-common-ground.md](adr/0053-common-ground.md): ADR-0053: Common Ground: the Promise Comes before the Options, and a Day Is a Turn
