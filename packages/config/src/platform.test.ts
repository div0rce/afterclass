import { describe, expect, it } from 'vitest';
import { isPlatformHost, isTrustedHost, platformRootFor, safeReturnUrl, sessionCookieDomain } from './platform.js';
import { isValidHandle, rejectName } from './names.js';
import { resolveTenantByEmailDomain } from './tenants.js';

const env = { AFTERCLASS_PLATFORM_HOST: 'afterclass.lol', QUAD_TENANT_HOSTS: 'rutgers=quad.afterclass.lol' };

describe('platform hosts', () => {
  it('recognises the platform root and nothing that merely looks like it', () => {
    expect(isPlatformHost('afterclass.lol', env)).toBe(true);
    expect(isPlatformHost('AFTERCLASS.LOL:443', env)).toBe(true);
    expect(isPlatformHost('afterclass.localhost', env)).toBe(true);
    expect(isPlatformHost('quad.afterclass.lol', env)).toBe(false);
    expect(isPlatformHost('afterclass.lol.evil.example', env)).toBe(false);
    expect(isPlatformHost('', env)).toBe(false);
  });

  it('trusts the root, registered game subdomains and tenant hosts only', () => {
    for (const host of ['afterclass.lol', 'quad.afterclass.lol', 'rps.afterclass.lol', 'quad.afterclass.localhost', 'rutgers.localhost']) {
      expect(isTrustedHost(host, env), host).toBe(true);
    }
    for (const host of ['evil.afterclass.lol', 'afterclass.lol.evil.example', 'evilafterclass.lol', 'example.com', '']) {
      expect(isTrustedHost(host, env), host).toBe(false);
    }
  });

  it('scopes the session cookie to the platform root, or to the host alone outside it', () => {
    expect(sessionCookieDomain('afterclass.lol', env)).toBe('afterclass.lol');
    expect(sessionCookieDomain('quad.afterclass.lol:443', env)).toBe('afterclass.lol');
    expect(sessionCookieDomain('quad.afterclass.localhost:3000', env)).toBe('afterclass.localhost');
    expect(sessionCookieDomain('rutgers.localhost', env)).toBeUndefined();
    expect(sessionCookieDomain('notafterclass.lol', env)).toBeUndefined();
    expect(platformRootFor('a.b.afterclass.lol', env)).toBe('afterclass.lol');
  });
});

describe('safeReturnUrl', () => {
  it('accepts same-site paths and absolute URLs on trusted hosts', () => {
    expect(safeReturnUrl('/shop?tab=new', env)).toBe('/shop?tab=new');
    expect(safeReturnUrl('https://quad.afterclass.lol/canvas', env)).toBe('https://quad.afterclass.lol/canvas');
    expect(safeReturnUrl('http://quad.afterclass.localhost:8088/canvas', env)).toBe('http://quad.afterclass.localhost:8088/canvas');
  });

  it('rejects every open-redirect shape', () => {
    for (const bad of [
      'https://evil.example/',
      'https://afterclass.lol.evil.example/',
      'https://evil.afterclass.lol/',
      '//evil.example',
      '/\\evil.example',
      'https://afterclass.lol@evil.example/',
      'https://user:pass@afterclass.lol/',
      'http://afterclass.lol/', // plain http off localhost
      'javascript:alert(1)',
      'data:text/html,x',
      ' ',
      '/ok\nSet-Cookie: x',
      `https://afterclass.lol/${'a'.repeat(3000)}`,
    ]) {
      expect(safeReturnUrl(bad, env), bad).toBeNull();
    }
    expect(safeReturnUrl(undefined, env)).toBeNull();
  });
});

describe('names', () => {
  it('accepts ordinary usernames and rejects reserved or abusive ones', () => {
    expect(isValidHandle('scarlet_knight-7')).toBe(true);
    expect(isValidHandle('ab')).toBe(false);
    expect(isValidHandle('has space')).toBe(false);
    expect(isValidHandle('Admin')).toBe(false);
    expect(rejectName('After Class')).toBe('reserved');
    expect(rejectName('xX_n1gg_Xx')).toBe('blocked');
    expect(rejectName('Night Owls')).toBeNull();
  });
});

describe('resolveTenantByEmailDomain', () => {
  it('admits only addresses on a university allow-list', () => {
    expect(resolveTenantByEmailDomain('me@scarletmail.rutgers.edu')?.slug).toBe('rutgers');
    expect(resolveTenantByEmailDomain('ME@RUTGERS.EDU')?.slug).toBe('rutgers');
    expect(resolveTenantByEmailDomain('me@gmail.com')).toBeUndefined();
    expect(resolveTenantByEmailDomain('me@evil.rutgers.edu.example')).toBeUndefined();
    expect(resolveTenantByEmailDomain('not-an-email')).toBeUndefined();
  });
});
