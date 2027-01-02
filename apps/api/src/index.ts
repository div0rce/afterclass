// apps/api — listener root. Runtime dependency assembly lives in runtime.ts so the same app can be
// exported to Vercel as a server without calling listen().
import { createGracefulShutdown } from './shutdown.js';
import { createRuntimeApp } from './runtime.js';

// `??` only falls back on null/undefined, so a blank env var (e.g. `HOST=` in an env file) would slip
// through: HOST="" binds ALL interfaces and PORT="" → Number("")===0 binds a random port. Treat blank
// as unset, and fall back on a non-numeric/out-of-range port.
const HOST = process.env['HOST']?.trim() || '127.0.0.1';
const rawPort = process.env['PORT']?.trim();
const parsedPort = rawPort ? Number(rawPort) : 3000;
const PORT = Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535 ? parsedPort : 3000;

async function main(): Promise<void> {
  const { app, cleanups: appCleanups, dispatchTexts, tickGame } = await createRuntimeApp({ logger: true });

  // Background passes, one of each at a time. They run here and not in the serverless export, which
  // has no process to keep a timer in.
  const cleanups = [...appCleanups];
  const every = (ms: number, what: string, run: () => Promise<void>): void => {
    let pass: Promise<void> | null = null;
    const timer = setInterval(() => {
      pass ??= run()
        .catch((err: unknown) => app.log.warn({ err }, `${what}: a pass failed`))
        .finally(() => {
          pass = null;
        });
    }, ms);
    // Stop the timer and let a pass that is under way finish before the database closes.
    cleanups.unshift(async () => {
      clearInterval(timer);
      await pass;
    });
  };
  // The text dispatcher.
  if (dispatchTexts) every(30_000, 'texts', dispatchTexts);
  // Quad's game tick: three times a minute, so every node gets a turn in each half of the minute
  // (the director decides once a minute; see services/gameplay.ts for who gets to).
  if (tickGame) every(20_000, 'quad', tickGame);
  // The timed steps (event reminders, registration close, starts; closing ended guild weeks).
  const runEvents = app.runEvents;
  if (runEvents) every(30_000, 'events', runEvents);
  // Rival pushes after each UTC day closes, the campus email after each week (docs/NOTIFICATIONS.md §12).
  const runRivals = app.runRivals;
  if (runRivals) every(60_000, 'rivals', runRivals);
  const runPlusSweep = app.runPlusSweep;
  if (runPlusSweep) every(60_000, 'plus-bans', runPlusSweep);
  // Shops' registers: its own timer, so a register that is slow to answer holds up nothing else.
  const runRegisters = app.runRegisters;
  if (runRegisters) every(60_000, 'registers', runRegisters);
  const runPairingSweep = app.runPairingSweep;
  if (runPairingSweep) every(60_000, 'duo-queue', runPairingSweep);
  // Release alerts when a game in the weekly lineup comes out (docs/NOTIFICATIONS.md §13).
  const runReleaseAlerts = app.runReleaseAlerts;
  if (runReleaseAlerts) every(60_000, 'releases', runReleaseAlerts);
  // Save and win back (docs/NOTIFICATIONS.md §15).
  const runWinback = app.runWinback;
  if (runWinback) every(60_000, 'winback', runWinback);
  // RPS deadlines (docs/RPS.md §3): a missed commit or reveal counts at its deadline whenever this runs;
  // the pass only makes sure a stalled match moves on without waiting for the next move. Nothing to do
  // (one early return, no query) while RPS is not released.
  const runRps = app.runRps;
  if (runRps) every(1_000, 'rps', runRps);
  // The daily game settles a campus day once it has ended (docs/DAILY.md §4). Late is harmless: a day
  // settles from its stored plays whenever this runs. One early return while the game is not enabled.
  const runDaily = app.runDaily;
  if (runDaily) every(60_000, 'daily', runDaily);
  // The campus bracket closes a round once its campus day has ended (docs/BRACKET.md §4). Late is
  // harmless: a round closes from its stored votes whenever this runs. One early return while it is off.
  const runBracket = app.runBracket;
  if (runBracket) every(60_000, 'bracket', runBracket);
  // Valentine pairs a campus once, when its matches are due, and deletes a season's answers the day
  // after it ends (docs/VALENTINE.md §5). Late is harmless: both read stored rows whenever this runs.
  const runValentine = app.runValentine;
  if (runValentine) every(60_000, 'valentine', runValentine);
  // Head-to-head games keep a finished match for a month (docs/DUELS.md §7).
  // It runs while they are off too: what was played before is still held to that month.
  const runDuels = app.runDuels;
  if (runDuels) every(3_600_000, 'duels', runDuels);
  // Party rooms (docs/PARTY.md): a game's deadline counts whenever this runs; idle rooms close each
  // minute. One early return each while rooms are not enabled.
  const runParty = app.runParty;
  if (runParty) every(1_000, 'party', runParty);
  const runBuses = app.runBuses;
  if (runBuses) every(10_000, 'buses', runBuses);
  const runPartyTidy = app.runPartyTidy;
  if (runPartyTidy) every(60_000, 'party-tidy', runPartyTidy);
  // Common Ground keeps a finished run for a month (docs/GROUND.md §7), on or off.
  const runGround = app.runGround;
  if (runGround) every(3_600_000, 'ground', runGround);

  // Drain in-flight requests (app.close) before closing the DB/Redis/bus; a watchdog forces exit if
  // anything hangs. Idempotent across repeated signals.
  const shutdown = createGracefulShutdown({
    close: () => app.close(),
    cleanups,
    log: { info: (obj, msg) => app.log.info(obj, msg), error: (obj, msg) => app.log.error(obj, msg) },
    exit: (code) => process.exit(code),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
  });
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  try {
    await app.listen({ port: PORT, host: HOST });
  } catch (err) {
    app.log.error({ err }, 'failed to start server');
    process.exit(1);
  }
}

void main();
