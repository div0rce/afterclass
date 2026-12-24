import { describe, it, expect } from 'vitest';
import { InMemorySessionStore } from './session-store.js';
import { InMemoryVerificationStore } from './verification-store.js';
import { AuthService, type AuthRepository, type AuthTenant } from './auth-service.js';

class CaptureMail {
  readonly sent: Array<{ email: string; token: string; code?: string }> = [];
  sendVerificationLink(email: string, token: string, code?: string): Promise<void> {
    this.sent.push({ email, token, ...(code ? { code } : {}) });
    return Promise.resolve();
  }
}

class FakeRepo implements AuthRepository {
  readonly users = new Map<string, string>();
  readonly memberships: Array<{ tenantId: string; userId: string; role: string }> = [];
  #seq = 0;
  findOrCreateUserByEmail(email: string): Promise<{ id: string }> {
    let id = this.users.get(email);
    if (id === undefined) {
      this.#seq += 1;
      id = `u${this.#seq}`;
      this.users.set(email, id);
    }
    return Promise.resolve({ id });
  }
  ensureActiveMembership(tenantId: string, userId: string, role: string): Promise<void> {
    if (!this.memberships.some((m) => m.tenantId === tenantId && m.userId === userId)) {
      this.memberships.push({ tenantId, userId, role });
    }
    return Promise.resolve();
  }
  findActiveMembership(tenantId: string, userId: string): Promise<{ role: string } | null> {
    const m = this.memberships.find((x) => x.tenantId === tenantId && x.userId === userId);
    return Promise.resolve(m ? { role: m.role } : null);
  }
}

const tenant: AuthTenant = { id: 'ten_rutgers', domains: ['rutgers.edu', 'scarletmail.rutgers.edu'] };

function makeService(): { service: AuthService; mail: CaptureMail; repo: FakeRepo; sessions: InMemorySessionStore } {
  const sessions = new InMemorySessionStore();
  const mail = new CaptureMail();
  const repo = new FakeRepo();
  const service = new AuthService({
    verifications: new InMemoryVerificationStore(),
    mail,
    repo,
    sessions,
    verificationTtlSeconds: 900,
    sessionTtlSeconds: 3600,
  });
  return { service, mail, repo, sessions };
}

describe('AuthService', () => {
  it('issues a token for an allowlisted email domain', async () => {
    const { service, mail } = makeService();
    const result = await service.requestVerification('me@scarletmail.rutgers.edu', tenant);
    expect(result.ok).toBe(true);
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]?.email).toBe('me@scarletmail.rutgers.edu');
  });

  it('rejects an email whose domain is not allowlisted', async () => {
    const { service, mail } = makeService();
    const result = await service.requestVerification('me@gmail.com', tenant);
    expect(result.ok === false && result.reason).toBe('DOMAIN_NOT_ALLOWED');
    expect(mail.sent).toHaveLength(0);
  });

  it('rejects a malformed email', async () => {
    const { service } = makeService();
    const result = await service.requestVerification('not-an-email', tenant);
    expect(result.ok === false && result.reason).toBe('INVALID_EMAIL');
  });

  it('confirms a token: creates user + participant membership + session', async () => {
    const { service, mail, repo, sessions } = makeService();
    await service.requestVerification('me@rutgers.edu', tenant);
    const token = mail.sent[0]?.token ?? '';
    const sessionId = await service.confirm(token, 'ten_rutgers');
    expect(sessionId).not.toBeNull();
    expect(await sessions.get(sessionId ?? '')).toMatchObject({ tenantId: 'ten_rutgers' });
    expect(repo.memberships).toEqual([{ tenantId: 'ten_rutgers', userId: 'u1', role: 'participant' }]);
  });

  it('rejects an invalid or reused token (single-use)', async () => {
    const { service, mail } = makeService();
    await service.requestVerification('me@rutgers.edu', tenant);
    const token = mail.sent[0]?.token ?? '';
    expect(await service.confirm(token, 'ten_rutgers')).not.toBeNull();
    expect(await service.confirm(token, 'ten_rutgers')).toBeNull();
    expect(await service.confirm('garbage', 'ten_rutgers')).toBeNull();
  });

  describe('the mailed code', () => {
    async function asked(): Promise<{ service: AuthService; handle: string; code: string; token: string; sessions: InMemorySessionStore }> {
      const { service, mail, sessions } = makeService();
      const result = await service.requestVerification('me@scarletmail.rutgers.edu', tenant);
      if (!result.ok) throw new Error('request refused');
      const sent = mail.sent[0]!;
      return { service, handle: result.handle, code: sent.code!, token: sent.token, sessions };
    }
    const wrong = (code: string): string => (code === '000000' ? '000001' : '000000');

    it('is six digits and signs in the browser that holds the handle', async () => {
      const { service, handle, code } = await asked();
      expect(code).toMatch(/^\d{6}$/);
      expect(handle).toMatch(/^[0-9a-f]{32}$/);
      const signedIn = await service.confirmSignInByCode(handle, code);
      expect(signedIn?.tenantId).toBe('ten_rutgers');
    });

    it('is no use without the handle, or with the handle of another request', async () => {
      const a = await asked();
      expect(await a.service.confirmSignInByCode('', a.code)).toBeNull();
      expect(await a.service.confirmSignInByCode('f'.repeat(32), a.code)).toBeNull();
      // The right handle still works after those: a stranger's guesses spend nothing of it.
      expect(await a.service.confirmSignInByCode(a.handle, a.code)).not.toBeNull();
    });

    it('works once, and spends the link with it', async () => {
      const { service, handle, code, token } = await asked();
      expect(await service.confirmSignInByCode(handle, code)).not.toBeNull();
      expect(await service.confirmSignInByCode(handle, code)).toBeNull();
      expect(await service.confirmSignIn(token)).toBeNull();
    });

    it('is gone after five wrong tries, even for the right code', async () => {
      const { service, handle, code } = await asked();
      for (let i = 0; i < 5; i++) expect(await service.confirmSignInByCode(handle, wrong(code))).toBeNull();
      expect(await service.confirmSignInByCode(handle, code)).toBeNull();
    });

    it('still works on the fifth try', async () => {
      const { service, handle, code } = await asked();
      for (let i = 0; i < 4; i++) expect(await service.confirmSignInByCode(handle, wrong(code))).toBeNull();
      expect(await service.confirmSignInByCode(handle, code)).not.toBeNull();
    });

    it('does not spend a try on something that is not six digits', async () => {
      const { service, handle, code } = await asked();
      for (const junk of ['', '12345', '1234567', 'abcdef', '12 345']) expect(await service.confirmSignInByCode(handle, junk)).toBeNull();
      expect(await service.confirmSignInByCode(handle, code)).not.toBeNull();
    });

    it('stays bound to the university it was asked for', async () => {
      const { service, handle, code } = await asked();
      expect(await service.confirmSignInByCode(handle, code, 'ten_other')).toBeNull();
    });

    it('a used link leaves the code dead', async () => {
      const { service, handle, code, token } = await asked();
      expect(await service.confirmSignIn(token)).not.toBeNull();
      expect(await service.confirmSignInByCode(handle, code)).toBeNull();
    });
  });
});
