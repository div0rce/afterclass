import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from './app-shell';
import { TenantProvider } from './tenant-provider';

// Marks every Next link, so the test can tell a prefetching in-app link from a plain one.
vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a data-next-link="" href={href} {...rest}>{children}</a>
  ),
}));

describe('AppShell', () => {
  it('links a configured tenant landing page to the implemented product surfaces', () => {
    const html = renderToStaticMarkup(
      <TenantProvider tenant={{ slug: 'example', title: 'Example Quad', themePrimary: '#123456', palette: 'default' }}>
        <AppShell />
      </TenantProvider>,
    );

    expect(html).toContain('Example Quad');
    expect(html).toContain('href="/canvas"');
    expect(html).toContain('href="/scores"');
    expect(html).toContain('href="/archives"');
    // Scores and All games live on Afterclass: plain links, never a prefetching Next link from the game host.
    expect(html).toMatch(/<a href="\/scores"/);
    expect(html).toMatch(/<a href="\/afterclass"/);
    expect(html).toContain('<a data-next-link="" href="/canvas"');
    expect(html).toContain('href="/signin"');
    expect(html).not.toContain('not wired up yet');
  });

  it('keeps an unknown host tenant-neutral', () => {
    const html = renderToStaticMarkup(
      <TenantProvider tenant={null}>
        <AppShell />
      </TenantProvider>,
    );

    expect(html).toContain('Unknown tenant');
    expect(html).toContain('There is no default tenant');
    expect(html).not.toContain('href="/canvas"');
  });
});
