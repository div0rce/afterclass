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
  const { app, cleanups: appCleanups, dispatchTexts } = await createRuntimeApp({ logger: true });

  // The text dispatcher and the timed event steps: every 30 seconds each, one pass at a time. They
  // run here and not in the serverless export, which has no process to keep a timer in.
  const cleanups = [...appCleanups];
  const every30s = (work: () => Promise<void>, failed: string): void => {
    let pass: Promise<void> | null = null;
    const timer = setInterval(() => {
      pass ??= work()
        .catch((err: unknown) => app.log.warn({ err }, failed))
        .finally(() => {
          pass = null;
        });
    }, 30_000);
    // Stop the timer and let a pass that is under way finish before the database closes.
    cleanups.unshift(async () => {
      clearInterval(timer);
      await pass;
    });
  };
  if (dispatchTexts) every30s(dispatchTexts, 'texts: a dispatcher pass failed');
  const runEvents = app.runEvents;
  if (runEvents) every30s(runEvents, 'events: a timed pass failed');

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
