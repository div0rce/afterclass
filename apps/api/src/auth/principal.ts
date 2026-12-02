// apps/api — resolve who is making a request from its session. Fail-closed at every step: no
// session id, an unknown/expired session, or no ACTIVE membership all yield null. The session proves
// identity; the active Membership proves current authorization (a ban or suspension drops the
// membership, so a still-valid session stops resolving — defense alongside session revocation).
//
// Two views of the same person (ADR-0011):
//   Account   — the Afterclass account, resolved on ANY trusted host. `tenantId` is their home
//               university. Platform features (profile, tickets, friends, guilds) use this.
//   Principal — the account acting inside a game on its own university's host. Game writes use this,
//               so a session can never act on another university's board.
import type { domain } from '@quad/core';
import type { SessionStore } from './session-store.js';

export interface ActiveMembership {
  readonly role: domain.Role;
}

export interface MembershipLookup {
  /** The user's ACTIVE membership in the tenant, or null (suspended/banned/none). */
  findActiveMembership(tenantId: string, userId: string): Promise<ActiveMembership | null>;
}

export async function resolveAccount(
  store: SessionStore,
  memberships: MembershipLookup,
  sessionId: string | undefined,
): Promise<domain.Account | null> {
  if (sessionId === undefined || sessionId === '') return null;
  const session = await store.get(sessionId);
  if (!session) return null;
  const membership = await memberships.findActiveMembership(session.tenantId, session.userId);
  if (!membership) return null; // no current authorization
  return {
    userId: session.userId as domain.UserId,
    tenantId: session.tenantId as domain.TenantId,
    role: membership.role,
  };
}

export async function resolvePrincipal(
  store: SessionStore,
  memberships: MembershipLookup,
  sessionId: string | undefined,
  tenantId: string,
): Promise<domain.Principal | null> {
  const account = await resolveAccount(store, memberships, sessionId);
  // A session is bound to one university: on another university's host it grants nothing.
  return account && account.tenantId === tenantId ? account : null;
}
