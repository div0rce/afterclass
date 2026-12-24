import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, newNonce } from './csp';

const directive = (policy: string, name: string): string => policy.split('; ').find((part) => part.startsWith(`${name} `)) ?? '';

describe('the page Content-Security-Policy', () => {
  it('runs only scripts carrying this response\'s nonce', () => {
    const policy = contentSecurityPolicy({ nonce: 'abc' });
    expect(directive(policy, 'script-src')).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(policy).not.toContain('unsafe-eval');
    expect(directive(policy, 'script-src')).not.toContain('unsafe-inline');
  });

  it('refuses frames, plugins, a rebased page and a form posted elsewhere', () => {
    const policy = contentSecurityPolicy({ nonce: 'abc' });
    for (const part of ["worker-src 'self'", "frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "default-src 'self'"]) expect(policy).toContain(part);
  });

  it('lets the page open a socket to its own host and the configured API, and nowhere else', () => {
    expect(directive(contentSecurityPolicy({ nonce: 'n', origin: 'https://quad.afterclass.lol' }), 'connect-src')).toBe("connect-src 'self' wss://quad.afterclass.lol");
    expect(directive(contentSecurityPolicy({ nonce: 'n', origin: 'http://rutgers.localhost:8088', apiBase: 'http://127.0.0.1:3001' }), 'connect-src')).toBe(
      "connect-src 'self' ws://rutgers.localhost:8088 http://127.0.0.1:3001 ws://127.0.0.1:3001",
    );
    expect(directive(contentSecurityPolicy({ nonce: 'n' }), 'connect-src')).toBe("connect-src 'self'");
  });

  it('allows evaluating strings only in development', () => {
    expect(directive(contentSecurityPolicy({ nonce: 'n', dev: true }), 'script-src')).toContain("'unsafe-eval'");
  });

  it('makes a different nonce every time', () => {
    const seen = new Set(Array.from({ length: 50 }, newNonce));
    expect(seen.size).toBe(50);
    for (const nonce of seen) expect(nonce).toMatch(/^[A-Za-z0-9+/=]{20,}$/);
  });
});
