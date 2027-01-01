// apps/web — what a crawler is told about the host it asked: which pages are public (the sitemap),
// which are a player's own or the staff's (robots.txt) and a plain-text summary (llms.txt). A host we do
// not serve gets nothing to index and no address of ours.
import { isTrustedHost, resolveTenantByHost } from '@quad/config';
import { schemeFor } from '@/platform/routes';

/** Pages anyone can read signed out, by kind of host. Kept short on purpose: only pages worth finding. */
const PUBLIC = {
  platform: ['/', '/schools', '/partners', '/partners/deal', '/partners/media-kit', '/terms', '/privacy', '/policy'],
  game: ['/canvas', '/archives'],
} as const;

/**
 * A player's own rooms, sign-in and staff pages: nothing a search result should point at. A game host
 * can serve the account pages too (a school on its own domain keeps them on that host), so it closes
 * the same list plus its own.
 */
const ACCOUNT = ['/api/', '/admin', '/settings', '/notifications', '/you', '/start', '/signin', '/locker', '/character', '/friends', '/invite', '/unsubscribe', '/schools/confirm', '/schools/unsubscribe', '/d/', '/wrapped', '/passing', '/home'] as const;
const PRIVATE = { platform: ACCOUNT, game: [...ACCOUNT, '/moderation'] } as const;

export type Site = { readonly kind: 'platform' | 'game'; readonly origin: string; readonly open: readonly string[]; readonly closed: readonly string[] };

/** The site this Host header names, or null when it is not a host we serve (or not a bare host at all). */
export function siteFor(host: string, forwardedProto: string | null): Site | null {
  if (!isTrustedHost(host)) return null;
  let origin: string;
  try {
    const url = new URL(`${schemeFor(host, forwardedProto)}://${host}`);
    if (url.host !== host.toLowerCase()) return null;
    origin = url.origin;
  } catch {
    return null;
  }
  const kind = resolveTenantByHost(host) ? 'game' : 'platform';
  return { kind, origin, open: PUBLIC[kind], closed: PRIVATE[kind] };
}

/** llms.txt: what this site is, in plain text, with the same public pages the sitemap lists. */
export function llmsText(site: Site): string {
  const about =
    site.kind === 'game'
      ? ['# Quad', '', '> Quad is a shared pixel canvas for one campus: every student places pixels on the same board. It is the first game on Afterclass.']
      : ['# Afterclass', '', '> Afterclass is a campus arcade for college students: a new game every week and one account for all of them. Players sign in with a university email.'];
  const names: Record<string, string> = {
    '/': 'Games',
    '/schools': 'Add your school',
    '/partners': 'Sponsor a game',
    '/partners/deal': 'Shop deal calculator',
    '/partners/media-kit': 'Media kit',
    '/terms': 'Terms',
    '/privacy': 'Privacy',
    '/policy': 'Content policy',
    '/canvas': 'The live canvas',
    '/archives': 'Past canvases',
  };
  return [...about, '', '## Pages', '', ...site.open.map((path) => `- [${names[path] ?? path}](${site.origin}${path})`), ''].join('\n');
}
