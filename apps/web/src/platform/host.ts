// apps/web — which host is the Afterclass platform root (the landing page) rather than a game/tenant.
// Fail-closed: only the configured AFTERCLASS_PLATFORM_HOST (plus the local-dev alias) qualifies, and a
// host that resolves to a university tenant is never treated as the platform.
import { resolveTenantByHost } from '@quad/config';

const DEV_PLATFORM_HOST = 'afterclass.localhost';

export function platformHosts(env: Record<string, string | undefined> = process.env): readonly string[] {
  const configured = (env['AFTERCLASS_PLATFORM_HOST'] ?? '').trim().toLowerCase();
  return configured ? [configured, DEV_PLATFORM_HOST] : [DEV_PLATFORM_HOST];
}

export function isPlatformHost(rawHost: string | null | undefined, env: Record<string, string | undefined> = process.env): boolean {
  const host = (rawHost ?? '').split(':')[0]?.trim().toLowerCase().replace(/\.$/, '') ?? '';
  if (!host || resolveTenantByHost(host)) return false;
  return platformHosts(env).includes(host);
}
