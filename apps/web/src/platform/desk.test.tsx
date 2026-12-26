import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let role = 'admin';
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => '/admin', useParams: () => ({ section: 'guilds' }) }));
vi.mock('./player', () => ({ usePlayer: () => ({ player: { role, card: { handle: 'ada' } }, refresh: () => Promise.resolve() }) }));
const { Desk, DeskSection } = await import('./desk');

const hrefs = (html: string): string[] => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1] ?? '');

describe('the staff desk', () => {
  it("opens Quad's game controls for an admin, as a full page load to the game's own page", () => {
    role = 'admin';
    const html = renderToStaticMarkup(<Desk />);
    expect(hrefs(html)).toContain('/moderation/quad');
    expect(hrefs(html)).toContain('/admin/growth');
    expect(hrefs(html)).toContain('/admin/visits');
    expect(hrefs(html)).toContain('/admin/board');
    expect(html).toContain('Quad rules');
    expect(html).not.toContain('Not built yet');
  });

  it('keeps the game controls from a moderator, whom the API refuses them, and still opens guilds', () => {
    role = 'moderator';
    const html = renderToStaticMarkup(<Desk />);
    expect(hrefs(html)).not.toContain('/moderation/quad');
    expect(hrefs(html)).not.toContain('/admin/growth');
    expect(hrefs(html)).not.toContain('/admin/visits');
    expect(hrefs(html)).not.toContain('/admin/board');
    expect(hrefs(html)).toContain('/admin/guilds');
  });

  it('has a room to look up any guild by its address', () => {
    role = 'moderator';
    const html = renderToStaticMarkup(<DeskSection />);
    expect(html).toContain('Crew address');
    expect(html).toContain('Suspended crews show here too');
  });
});

describe('a share on the Growth page', () => {
  it('shows the share, its 95% range and n, and flags a group under 30', async () => {
    const { Share } = await import('./desk-growth');
    const html = renderToStaticMarkup(<Share rate={{ k: 2, n: 3, rate: 2 / 3, low: 0.2077, high: 0.9385, small: true }} />);
    expect(html).toContain('<b>67%</b>');
    expect(html).toContain('21%–94%, n=3');
    expect(html).toContain('under 30');
    expect(renderToStaticMarkup(<Share rate={{ k: 15, n: 30, rate: 0.5, low: 0.33, high: 0.67, small: false }} />)).not.toContain('under 30');
    // Nobody due yet is a dash, never a zero.
    expect(renderToStaticMarkup(<Share rate={{ k: 0, n: 0, rate: null, low: null, high: null, small: true }} />)).toContain('none due yet');
  });
});
