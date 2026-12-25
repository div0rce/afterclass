// apps/web — the Content-Security-Policy of every page (docs/SECURITY.md §15b). Scripts run only with
// this response's nonce, so markup that slips into a page cannot run script. Next reads the nonce from
// the request header and puts it on its own scripts.

/** A fresh nonce for one response. */
export function newNonce(): string {
  return btoa(crypto.randomUUID());
}

/** The origin as a WebSocket origin: `https://a.example` is `wss://a.example`. */
const socketOrigin = (origin: string): string => origin.replace(/^http/, 'ws');

export interface CspOptions {
  readonly nonce: string;
  /** This page's own origin, when the host is one we serve. Lets the canvas open its socket here. */
  readonly origin?: string;
  /** Another origin the browser calls the API on (NEXT_PUBLIC_API_BASE), when the API is not behind this host. */
  readonly apiBase?: string;
  /** React's development build evaluates strings to rebuild server stacks. Never in production. */
  readonly dev?: boolean;
}

export function contentSecurityPolicy({ nonce, origin, apiBase, dev = false }: CspOptions): string {
  const connect = ["'self'", ...(origin ? [socketOrigin(origin)] : []), ...(apiBase ? [apiBase, socketOrigin(apiBase)] : []), ...(dev ? ['ws:'] : [])];
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    // React writes style attributes (the campus color, a cover's color); a nonce cannot cover those.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${connect.join(' ')}`,
    // The service worker that shows a push (public/sw.js): this site's own file and nothing else.
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}
