// apps/web — Afterclass's own accounts, and the footer that carries them. Instagram and TikTok
// only (docs/FRONTEND.md). Plain links: no embed, no pixel, nothing loads from either network.
import type { ReactElement } from 'react';
import Link from 'next/link';

export const SOCIALS = [
  { name: 'Instagram', href: 'https://www.instagram.com/afterclass.lol' },
  { name: 'TikTok', href: 'https://www.tiktok.com/@afterclass.lol' },
] as const;

export function Socials({ label = 'Follow @afterclass.lol' }: { readonly label?: string }): ReactElement {
  return (
    <p className="ac-socials">
      <span>{label}</span>
      {SOCIALS.map((s) => (
        <a key={s.name} className="ac-social" href={s.href} target="_blank" rel="noopener">
          {s.name}
        </a>
      ))}
    </p>
  );
}

export function SiteFoot(): ReactElement {
  return (
    <footer className="ac-foot">
      <Socials />
      <p>
        Afterclass is a student project. It is not affiliated with Rutgers University. <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link> · <Link href="/partners">Sponsor us</Link>
      </p>
    </footer>
  );
}
