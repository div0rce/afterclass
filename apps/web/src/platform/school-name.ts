// apps/web — a school's name for its page and its link preview. The server only ever needs the name,
// so a shared link unfurls with it; the count is loaded in the browser and never written into a preview.
import { cache } from 'react';
import { SCHOOLS } from '@quad/config';
import type { platform } from '@quad/core';
import { serverApiOrigin } from '@/lib/server-api';

export const schoolName = cache(async (slug: string): Promise<string | null> => {
  const listed = SCHOOLS.find((s) => s.slug === slug);
  if (listed) return listed.name;
  // A school a student typed in exists only in the database, so ask the API.
  const origin = serverApiOrigin();
  if (!origin || !/^[a-z0-9-]{1,80}$/.test(slug)) return null;
  try {
    // ponytail: every preview shares this server's rate-limit budget at the API; a miss just means a plain title.
    const res = await fetch(`${origin}/api/v1/schools/${slug}`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
    return res.ok ? ((await res.json()) as platform.SchoolResponse).school.name : null;
  } catch {
    return null;
  }
});
