// The FIRST shadow's one link into Afterclass code: @quad/core, the pure package (no I/O, no database,
// no API). The director it replays is the real `gameplay.directorDecision`. Needs @quad/core built:
//   pnpm turbo run build --filter=@quad/core
export const { gameplay } = await import(new URL('../../packages/core/dist/index.js', import.meta.url).href);
