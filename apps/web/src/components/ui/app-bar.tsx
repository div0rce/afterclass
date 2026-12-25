import type { ReactNode } from 'react';
import Link from 'next/link';
import { GameBack } from '@/components/game-bar';
import { PixelLogo } from './pixel-logo';

export interface NavItem {
  readonly label: string;
  readonly href: string;
  readonly active?: boolean;
  /** Leaves this game for Afterclass (another host): a plain link, never a client-side route. */
  readonly away?: boolean;
}

/**
 * The bar along the top of every Quad screen, laid out like the Afterclass bar (docs/DESIGN.md §7):
 * the way back to the arcade, Quad's plate, its pages, and a free right slot (your tickets and you,
 * a status pill, a staff link). On a phone the pages take a row of their own under the keys.
 */
export function AppBar({
  tenantLabel,
  nav,
  right,
}: {
  readonly tenantLabel?: string | null;
  readonly nav?: readonly NavItem[];
  readonly right?: ReactNode;
}): React.ReactElement {
  const schoolLabel = tenantLabel?.replace(/\s+Quad$/i, '');

  return (
    <header className="quad-appbar">
      <div className="quad-appbar__left">
        <GameBack />
        <Link href="/" className="quad-plate" aria-label="Quad, home">
          <span className="quad-plate__name">
            <PixelLogo size={6} />
            <span className="quad-wordmark">Quad</span>
          </span>
        </Link>
        {schoolLabel ? (
          <span className="quad-appbar__tenant" title={tenantLabel ?? undefined}>
            {schoolLabel}
          </span>
        ) : null}
      </div>
      {nav && nav.length > 0 ? (
        <nav className="quad-nav" aria-label="Quad">
          {nav.map((item) =>
            item.away ? (
              <a key={item.href} href={item.href} className="quad-navlink">
                {item.label}
              </a>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? 'page' : undefined}
                className={item.active ? 'quad-navlink quad-navlink--active' : 'quad-navlink'}
              >
                {item.label}
              </Link>
            ),
          )}
        </nav>
      ) : null}
      {right ? <div className="quad-appbar__right">{right}</div> : null}
    </header>
  );
}
