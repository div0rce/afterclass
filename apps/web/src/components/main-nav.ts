// apps/web — Quad's one primary nav, identical on every Quad screen: Canvas · Archive, then the two
// ways out to Afterclass — the scoreboards and the arcade itself. Friends, guilds, the shop and the
// player's profile are Afterclass's, reached from the account menu. Home is not a nav item; the brand
// mark is the way home.
import type { NavItem } from '@/components/ui/app-bar';

export type MainNavKey = 'canvas' | 'archive';

export function mainNav(active?: MainNavKey): NavItem[] {
  return [
    { label: 'Canvas', href: '/canvas', active: active === 'canvas' },
    { label: 'Archive', href: '/archives', active: active === 'archive' },
    { label: 'Scores', href: '/scores', away: true },
    { label: 'All games', href: '/afterclass', away: true },
  ];
}
