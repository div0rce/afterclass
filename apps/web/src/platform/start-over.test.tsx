// Start over (docs/FRONTEND.md §9b): drawn only where the server allows it, and leaves nothing behind.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Player } from './player';
import { StartOver, startOver } from './start-over';

const card = { handle: 'juice' } as Player['card'];

/** A browser with something kept in both stores, and a server that answers `status`. */
function browser(status: number, body: unknown = null) {
  const store = () => ({ clear: vi.fn() });
  const window = { localStorage: store(), sessionStorage: store(), location: { replace: vi.fn() } };
  const fetch = vi.fn(() => Promise.resolve(new Response(body === null ? null : JSON.stringify(body), { status })));
  vi.stubGlobal('window', window);
  vi.stubGlobal('fetch', fetch);
  return { window, fetch };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Start over', () => {
  it('draws nothing unless the server says this is a test site', () => {
    expect(renderToStaticMarkup(<StartOver player={{ card }} />)).toBe('');
    expect(renderToStaticMarkup(<StartOver player={{ card, canStartOver: true }} />)).toContain('>Start over</button>');
  });

  it("deletes the player's own account, clears the browser's notes and opens first run", async () => {
    const { window, fetch } = browser(204);
    expect(await startOver('juice')).toBeNull();
    expect(fetch).toHaveBeenCalledWith('/api/v1/account', expect.objectContaining({ method: 'DELETE', body: '{"confirm":"juice"}' }));
    expect(window.localStorage.clear).toHaveBeenCalledOnce();
    expect(window.sessionStorage.clear).toHaveBeenCalledOnce();
    expect(window.location.replace).toHaveBeenCalledWith('/start');
  });

  it('keeps everything and says why when the account was not deleted', async () => {
    const { window } = browser(503, { error: { message: 'Try again in a minute.' } });
    expect(await startOver('juice')).toBe('Try again in a minute.');
    expect(window.localStorage.clear).not.toHaveBeenCalled();
    expect(window.location.replace).not.toHaveBeenCalled();
  });
});
