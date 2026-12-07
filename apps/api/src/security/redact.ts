// apps/api — what the API's logger may never write (docs/SECURITY.md §"Logs"). Ported from the
// owner's continuitykit (`lib/security/redaction.ts`) and widened to personal data.
//
// Every argument of every log call goes through `scrub` before pino sees it (a `logMethod` hook):
// values under a sensitive key are replaced whatever they hold, and every string anywhere (the
// message, nested values, an error's message and stack) has emails, phone numbers, bearer and
// long tokens, cookies, `token=`/`code=` parameters and invite or access codes replaced.
// The request serializer writes the method and the route template only, never the URL or headers.
import type { FastifyServerOptions } from 'fastify';

export const REDACTED = '[REDACTED]';

/** Keys whose value is dropped whatever it is. */
const SENSITIVE_KEY =
  /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|password|passcode|secret|token|e?mail|email_?address|phone|phone_?e164|e164|to|from|ref|ac_ref|code|session(_?id)?)$|(token|secret|password|api_?key|cookie|email|phone|invite_?code|referral_?code|access_?code|verification_?code)$/i;

const STRING_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  // Cookies and authorization headers that ended up in a message.
  [/\b(cookie|set-cookie|authorization)\s*[:=]\s*[^\r\n]+/gi, `$1: ${REDACTED}`],
  [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]+/g, `$1 ${REDACTED}`],
  // A URL's query string, whole: Fastify's own "Route GET:/x?email=... not found" line carries the raw URL.
  [/(\/[^\s?"'<>]*)\?[^\s"'<>]+/g, `$1?${REDACTED}`],
  // key=value in a form body or prose.
  [/\b([A-Za-z_]*(token|secret|password|code|key|session|ref))=[^&\s"',;]+/gi, `$1=${REDACTED}`],
  // An email address, also URL-encoded (%40) in a path.
  [/[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/gi, REDACTED],
  // E.164, then North American numbers written the usual ways (3-3-4, so dates like 2026-12-06 are left).
  [/\+\d{8,15}\b/g, REDACTED],
  [/(?<!\d)\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g, REDACTED],
  // Invite links (/r/CODE) and event access codes (ABCD-EFGH-JKLM).
  [/\/r\/[0-9A-Za-z]{4,16}/g, `/r/${REDACTED}`],
  [/\b[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}\b/g, REDACTED],
  // JWTs, then any long unbroken token-looking run (session ids, API keys, hashes).
  [/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, REDACTED],
  [/(?<![A-Za-z0-9_/-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])/g, REDACTED],
];

export function scrubString(input: string): string {
  let out = input;
  for (const [pattern, replacement] of STRING_RULES) out = out.replace(pattern, replacement);
  return out;
}

const MAX_DEPTH = 8;

/** A copy of `value` safe to log. */
export function scrub(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown {
  if (typeof value === 'string') return scrubString(value);
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return '[Circular]';
  if (depth >= MAX_DEPTH) return '[Object]';
  seen.add(value);
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1, seen));
  if (value instanceof Error) {
    const { message, stack, ...rest } = value as Error & Record<string, unknown>;
    const out: Record<string, unknown> = { message: scrubString(message), ...(stack ? { stack: scrubString(stack) } : {}) };
    for (const [k, v] of Object.entries(rest)) out[k] = SENSITIVE_KEY.test(k) && k !== 'code' ? REDACTED : scrub(v, depth + 1, seen);
    if (value.cause !== undefined) out['cause'] = scrub(value.cause, depth + 1, seen);
    // Same prototype, own scrubbed fields: pino's error serializer still names its type.
    return Object.setPrototypeOf(out, Object.getPrototypeOf(value) as object) as unknown;
  }
  // A date is not personal and is worth keeping readable.
  if (value instanceof Date) return value;
  // Class instances other than plain data (a request, a socket) are not walked: name them only.
  const proto = Object.getPrototypeOf(value) as object | null;
  if (proto !== Object.prototype && proto !== null) return `[${(value as object).constructor?.name ?? 'Object'}]`;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    // Fastify logs `{ req, res, err }` on a server error: the serializers below write those safely.
    out[k] = SENSITIVE_KEY.test(k) ? REDACTED : depth === 0 && (k === 'req' || k === 'res') ? v : scrub(v, depth + 1, seen);
  }
  return out;
}

type LoggerOptions = Exclude<FastifyServerOptions['logger'], boolean | undefined>;

/** The API's logger options: every call scrubbed, requests logged as method and route only. */
export function redactingLogger(extra: Record<string, unknown> = {}): LoggerOptions {
  return {
    ...extra,
    hooks: {
      logMethod(args: unknown[], method: (...a: unknown[]) => void) {
        method.apply(this, args.map((a) => scrub(a)));
      },
    },
    serializers: {
      req: (req: { method?: string; routeOptions?: { url?: string }; id?: string }) => ({ method: req.method, route: req.routeOptions?.url ?? '(unmatched)', id: req.id }),
      res: (res: { statusCode?: number }) => ({ statusCode: res.statusCode }),
    },
  } as LoggerOptions;
}
