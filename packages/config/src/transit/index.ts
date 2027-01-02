// @quad/config — each campus's buses, and where they are read from (docs/BUSES.md §2 and §10). Server only.
import type { transit } from '@quad/core';
import { isProductionHost, platformHosts } from '../platform.js';
import { RUTGERS } from './rutgers.js';

const NETWORKS: Readonly<Record<string, transit.Network>> = { ten_rutgers: RUTGERS };

/** A campus's own drawing of its network, which stands in until a published schedule replaces it. */
export const networkOf = (tenantId: string): transit.Network | undefined => NETWORKS[tenantId];

/**
 * Where a campus's buses come from, `CAMPUS_BUSES`:
 *   empty or off          there is no Rides tab
 *   rehearsal             made-up buses on the real routes, and every screen says so; refused on the real site
 *   riders                no feed: how often each line runs, and riders who share
 *   feed                  the published feed at CAMPUS_BUSES_GTFS (the schedule) and CAMPUS_BUSES_LIVE (the live side)
 * `feed` with an address missing or not https is `riders`: a typo never turns into a guess.
 */
export type BusSource = { readonly kind: 'rehearsal' | 'riders' } | { readonly kind: 'feed'; readonly schedule: string; readonly live: readonly string[]; readonly key?: string };

export function busSource(tenantId: string, env: Record<string, string | undefined> = process.env): BusSource | null {
  if (!networkOf(tenantId)) return null;
  const mode = env['CAMPUS_BUSES']?.trim().toLowerCase();
  if (mode === 'rehearsal') return platformHosts(env).some(isProductionHost) ? null : { kind: 'rehearsal' };
  if (mode !== 'riders' && mode !== 'feed') return null;
  const https = (raw: string | undefined): string[] => (raw ?? '').split(',').map((u) => u.trim()).filter((u) => /^https:\/\/\S+$/.test(u));
  const [schedule] = https(env['CAMPUS_BUSES_GTFS']);
  const live = https(env['CAMPUS_BUSES_LIVE']);
  if (mode === 'riders' || !schedule || live.length === 0) return { kind: 'riders' };
  const key = env['CAMPUS_BUSES_KEY']?.trim();
  return { kind: 'feed', schedule, live, ...(key ? { key } : {}) };
}
