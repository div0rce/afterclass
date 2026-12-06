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
    expect(html).toContain('Quad rules');
    expect(html).not.toContain('Not built yet');
  });

  it('keeps the game controls from a moderator, whom the API refuses them, and still opens guilds', () => {
    role = 'moderator';
    const html = renderToStaticMarkup(<Desk />);
    expect(hrefs(html)).not.toContain('/moderation/quad');
    expect(hrefs(html)).toContain('/admin/guilds');
  });

  it('has a room to look up any guild by its address', () => {
    role = 'moderator';
    const html = renderToStaticMarkup(<DeskSection />);
    expect(html).toContain('Guild address');
    expect(html).toContain('Suspended guilds show here too');
  });
});
