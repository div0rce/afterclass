import { cookies } from 'next/headers';
import { safeReturnUrl } from '@quad/config';
import { dailyGameEnabled } from '@/platform/games';
import { SESSION_COOKIE } from '@/platform/host';
import { Start } from '@/platform/start';

export const dynamic = 'force-dynamic';

export default async function StartPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams)['next'];
  // Checked here and again by the API. With nothing usable, the API picks where first run ends.
  return <Start next={safeReturnUrl(typeof raw === 'string' ? raw : null)} known={(await cookies()).has(SESSION_COOKIE)} daily={dailyGameEnabled('daily')} />;
}
