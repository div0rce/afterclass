// apps/web — Quad's one primary nav, identical on every Quad screen: Canvas · Archive, then the
// scoreboards, which are Afterclass's. The way out to the arcade is not a nav item: it is the round back
// key at the head of the bar (canvas/game-bar.tsx). Friends, crews, the shop and the player's own page
// are Afterclass's too, reached from the tickets and the avatar beside it.
import type { NavItem } from '@/components/ui/app-bar';

export type MainNavKey = 'canvas' | 'archive';

export function mainNav(active?: MainNavKey): NavItem[] {
  return [
    { label: 'Canvas', href: '/canvas', active: active === 'canvas' },
    { label: 'Archive', href: '/archives', active: active === 'archive' },
    { label: 'Scores', href: '/scores', away: true },
  ];
}
