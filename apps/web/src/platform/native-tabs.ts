// apps/web — inside the iPhone app the tab bar is the app's own (docs/IOS.md §1a). The site's bar is put
// away by `data-shell` on the document (rooms.css); this tells the app when no bar belongs: on a page
// without one, and while anything stands open over the page.
import { useEffect } from 'react';
import { inShell, tabs } from './native';

/** What covers a page: an open dialog, the browser's own or one drawn by hand. */
export const OVER = 'dialog[open], [aria-modal="true"]';

/** `here` is whether this page has a tab bar at all. */
export function useShellTabs(here: boolean): void {
  useEffect(() => {
    if (!inShell()) return undefined;
    let said: boolean | null = null;
    let frame = 0;
    const say = (): void => {
      frame = 0;
      const on = here && document.querySelector(OVER) === null;
      if (on === said) return;
      said = on;
      tabs(on);
    };
    // Many changes land at once; the bar needs one answer a frame.
    const soon = (): void => {
      if (frame === 0) frame = requestAnimationFrame(say);
    };
    say();
    const watch = new MutationObserver(soon);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open', 'aria-modal'] });
    // A page brought back from the browser's memory meets a shell that has started over.
    const back = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      said = null;
      say();
    };
    window.addEventListener('pageshow', back);
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      window.removeEventListener('pageshow', back);
    };
  }, [here]);
}
