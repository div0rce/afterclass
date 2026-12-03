// apps/web — read-only content fetchers (profiles). DC2 reads:
// no email is ever requested or shown. Same tenant-host constraint as the canvas (relative URLs
// preserve the browser's tenant Host; a cross-origin NEXT_PUBLIC_API_BASE must forward it).
import type { dto } from '@quad/core';
import { isProfileResponse } from '@/lib/api-response';
import { apiPath } from '@/lib/api-base';

export async function fetchProfile(handle: string): Promise<dto.ProfileResponse | null> {
  try {
    const res = await fetch(apiPath(`/api/v1/profiles/${encodeURIComponent(handle)}`), { credentials: 'include' });
    if (!res.ok) return null;
    const body = (await res.json()) as unknown;
    return isProfileResponse(body) ? body : null;
  } catch {
    return null;
  }
}

/** Heat bucket (0–4) for a day's count relative to the busiest day, for the contribution heatmap. */
export function heatLevel(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  if (count === 1 || max <= 1) return 1;
  if (count <= 3) return 2;
  if (count <= 7) return 3;
  const ratio = count / max;
  if (ratio <= 0.33) return 2;
  if (ratio <= 0.66) return 3;
  return 4;
}
