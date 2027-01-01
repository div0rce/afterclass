// @quad/config — tenant registry (T5 skeleton). The ONLY place tenant data lives.
// Platform code stays tenant-neutral; Rutgers appears here as tenant #1 CONFIG DATA only.
// resolveTenantByHost returns undefined for unknown hosts — there is NO default tenant.
import type { domain, tenant } from '@quad/core';

type EnvShape = Record<string, string | undefined>;

const TENANT_HOSTS_ENV_KEY = 'QUAD_TENANT_HOSTS';

/**
 * Registry of configured tenants. Values below are LOCAL-DEV-SAFE placeholders/examples
 * (hosts use `*.localhost`; production hosts/providers are configured per deployment — see
 * docs/MULTI_TENANCY.md, ADR-0007). Adding a tenant is config + data, never platform code.
 */
export const TENANTS: readonly tenant.TenantConfig[] = [
  // --- Tenant #1: Rutgers Quad (example/config data only) ---
  {
    id: 'ten_rutgers' as domain.TenantId,
    slug: 'rutgers',
    publicTitle: 'Rutgers Quad',
    hosts: ['rutgers.localhost'], // local-dev-safe; real host(s) set per deployment
    domains: ['rutgers.edu', 'scarletmail.rutgers.edu'],
    authProvider: { type: 'email-verification' },
    theme: { primary: '#CC0033', logo: 'rutgers' },
    palette: 'default',
    featureFlags: { readOnlyViewing: true, archiveVisibility: 'public' },
    termCadence: 'semester',
    status: 'active',
    timeZone: 'America/New_York',
    place: { lat: 40.5, lon: -74.45, station: 'KSMQ' },
    // The spring 2027 launch (docs/LAUNCH_PLAN.md): classes start Jan 19 and spring recess starts
    // Mar 13 on the university's academic calendar. The bar is read four weeks in.
    launch: {
      day: '2027-01-19',
      readDay: '2027-02-15',
      players: [
        { by: '2027-01-31', hit: 150, worry: 75 },
        { by: '2027-03-13', hit: 500 },
      ],
      chalk: [
        { path: 'busch', name: 'Busch' },
        { path: 'livi', name: 'Livingston' },
        { path: 'cac', name: 'College Ave' },
        { path: 'cook', name: 'Cook/Douglass' },
      ],
      // `windows` is how many the hall's drawing has (apps/web/src/platform/blackout-halls.json; a test holds them equal).
      // One hall a zone to start with: 150 players over every hall on campus would leave each one dark.
      blackout: [
        { zone: 'busch', art: 'busch', windows: 105 },
        { zone: 'livi', art: 'livi', windows: 37 },
        { zone: 'cac', art: 'cac', windows: 68 },
        { zone: 'cook', art: 'cook', windows: 72 },
      ],
    },
    // The university's fall 2026 routes: LX is College Ave and Livingston, H is College Ave and
    // Busch, EE is College Ave and Cook/Douglass. On a weekend two loops run instead: Weekend 1
    // reaches Busch and Livingston first, Weekend 2 reaches Cook/Douglass first.
    transit: {
      weekday: 'LX',
      weekend: 'WKND 1',
      homes: [
        { zone: 'College Ave', weekday: 'LX', weekend: 'WKND 1' },
        { zone: 'Livingston', weekday: 'LX', weekend: 'WKND 1' },
        { zone: 'Busch', weekday: 'H', weekend: 'WKND 1' },
        { zone: 'Cook/Douglass', weekday: 'EE', weekend: 'WKND 2' },
      ],
    },
    // Read 2027-01-01 from food.rutgers.edu/places-eat and the transportation office's bus pages.
    words: {
      buses: ['A', 'B', 'C', 'EE', 'F', 'H', 'LX', 'REXB', 'REXL'],
      diningHalls: ['Busch Dining Hall', 'Livingston Dining Commons', 'Neilson Dining Hall', 'The Atrium'],
      lastBus: 'Knight Mover',
      wrongStop: 'RU Screw',
    },
  },
];

/** A chalk address is one lowercase word, so it is easy to write big and to type. */
const CHALK_PATH = /^[a-z][a-z0-9]{1,15}$/;

/**
 * The campus and zone a chalk address belongs to: `/busch` on the platform host. Null for any other
 * path. An address is one word at the root, with or without a trailing slash, matched exactly: no
 * campus is a default, and a path a page already uses can never be a chalk address
 * (`tenants.test.ts` holds both).
 */
export function chalkZone(pathname: string): { readonly tenant: tenant.TenantConfig; readonly zone: tenant.ChalkZone } | null {
  const word = /^\/([a-z0-9]+)\/?$/.exec(pathname)?.[1];
  if (!word || !CHALK_PATH.test(word)) return null;
  for (const t of configuredTenants()) {
    if (t.status !== 'active') continue;
    const zone = t.launch?.chalk.find((z) => z.path === word);
    if (zone) return { tenant: t, zone };
  }
  return null;
}

function processEnv(): EnvShape {
  return (globalThis as { process?: { env?: EnvShape } }).process?.env ?? {};
}

export function normalizeHost(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  const withoutProtocol = value.includes('://') ? value.split('://', 2)[1] : value;
  const withoutPath = withoutProtocol?.split('/', 1)[0] ?? '';
  const withoutTrailingDot = withoutPath.endsWith('.') ? withoutPath.slice(0, -1) : withoutPath;
  const host = withoutTrailingDot.split(':')[0]?.toLowerCase() ?? '';
  return host.length > 0 ? host : null;
}

function uniqueHosts(hosts: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const host of hosts) {
    const normalized = normalizeHost(host);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    out.push(normalized);
  }
  return out;
}

/**
 * Parse deployment host aliases from `slug=host[,host];slug2=host` entries.
 * Invalid entries are ignored fail-closed: they do not resolve a tenant.
 */
export function parseTenantHostAliases(raw: string | undefined): ReadonlyMap<string, readonly string[]> {
  const aliases = new Map<string, readonly string[]>();
  if (!raw) return aliases;
  for (const entry of raw.split(';')) {
    const [slugPart, hostsPart, ...extra] = entry.split('=');
    const slug = slugPart?.trim().toLowerCase();
    if (!slug || !hostsPart || extra.length > 0) continue;
    const hosts = uniqueHosts(hostsPart.split(','));
    if (hosts.length > 0) aliases.set(slug, hosts);
  }
  return aliases;
}

function configuredTenants(env: EnvShape = processEnv()): readonly tenant.TenantConfig[] {
  const aliases = parseTenantHostAliases(env[TENANT_HOSTS_ENV_KEY]);
  if (aliases.size === 0) return TENANTS;
  return TENANTS.map((t) => {
    const extraHosts = aliases.get(t.slug.toLowerCase());
    if (!extraHosts) return t;
    return { ...t, hosts: uniqueHosts([...t.hosts, ...extraHosts]) };
  });
}

/** All configured tenants. */
export function listTenants(): readonly tenant.TenantConfig[] {
  return configuredTenants();
}

/** Look up a tenant by its stable id; `undefined` if not found. */
export function getTenantById(id: domain.TenantId): tenant.TenantConfig | undefined {
  return configuredTenants().find((t) => t.id === id);
}

/**
 * The university an email address belongs to, by its domain; `undefined` if no tenant lists it.
 * This is how the platform host (which has no university of its own) admits a player: the address
 * itself must be on a university's allow-list. There is no default tenant here either.
 */
export function resolveTenantByEmailDomain(email: string): tenant.TenantConfig | undefined {
  const domain = email.trim().toLowerCase().split('@')[1];
  if (!domain) return undefined;
  return configuredTenants().find((t) => t.status === 'active' && t.domains.some((d) => d.toLowerCase() === domain));
}

/** Look up a tenant by slug; `undefined` if not found. */
export function getTenantBySlug(slug: string): tenant.TenantConfig | undefined {
  return configuredTenants().find((t) => t.slug === slug);
}

/**
 * Resolve the active tenant from the request host.
 * Returns `undefined` for unknown hosts — NO default-tenant fallback (TENANT-INV-1):
 * an unknown host must never silently resolve to Rutgers (or any tenant).
 */
export function resolveTenantByHost(host: string): tenant.TenantConfig | undefined {
  // Host names are case-insensitive (RFC 4343): a mixed-case `Host` header must still resolve. Lowercase
  // both sides so a valid host is never missed; an unknown host still returns undefined (no default).
  const h = normalizeHost(host);
  if (!h) return undefined;
  return configuredTenants().find((t) => t.hosts.some((x) => normalizeHost(x) === h));
}
