import { cookies, headers } from 'next/headers';
import { dailyGameEnabled } from '@/platform/games';
import { isPlatformHost, SESSION_COOKIE } from '@/platform/host';
import { returnTo } from '@/platform/return-to';
import { Start } from '@/platform/start';

export const dynamic = 'force-dynamic';

/** Signing in is a step of first run (docs/FRONTEND.md §9b): the same screens as /start, opened on the email. */
export default async function SignInPage({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Start
      door
      next={await returnTo(searchParams)}
      // The platform takes every school, so its hint names none; a campus host shows its own address format.
      placeholder={isPlatformHost((await headers()).get('host')) ? 'you@school.edu' : 'netid@scarletmail.rutgers.edu'}
      known={(await cookies()).has(SESSION_COOKIE)}
      daily={dailyGameEnabled('daily')}
    />
  );
}
