// apps/web — countdown math shared by the server render and the ticking client (no node imports).
/** Remaining time split for a countdown display; zeros once the target has passed. */
export function countdownParts(targetIso: string, now: number) {
  const ms = Math.max(0, Date.parse(targetIso) - now);
  const s = Math.floor(ms / 1000);
  return { done: ms === 0, days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60 };
}
