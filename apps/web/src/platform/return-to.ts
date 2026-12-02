// apps/web — where a page may send the player next. Server-only: it reads the host and the server
// environment, and it is the one place a `?next=` value is checked before any page uses it.
import { headers } from 'next/headers';
import { isPlatformHost, safeReturnUrl } from '@quad/config';

type Search = Promise<Record<string, string | string[] | undefined>>;

/** The validated `?next=` destination, or this host's front page. Never an unchecked URL. */
export async function returnTo(searchParams: Search): Promise<string> {
  const raw = (await searchParams)['next'];
  const fallback = isPlatformHost((await headers()).get('host')) ? '/' : '/canvas';
  return safeReturnUrl(typeof raw === 'string' ? raw : null) ?? fallback;
}
