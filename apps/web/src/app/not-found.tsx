// An address nothing lives at. The host decides the look: the arcade on Afterclass, a board on a game
// host. The response is a real 404 either way (Next sets it), so a crawler never files this page.
import '@/platform/platform.css';
import '@/platform/rooms.css';
import '@/lost/lost.css';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { resolveTenantByHost } from '@quad/config';
import { LostCell, LostRoom } from '@/lost/lost';
import { platformFonts } from '@/platform/fonts';
import { Shell } from '@/platform/shell';

export const metadata: Metadata = { title: 'Not here', robots: { index: false } };

export default async function NotFound() {
  const host = (await headers()).get('host') ?? '';
  if (resolveTenantByHost(host)) return <LostCell />;
  return (
    <Shell fonts={platformFonts}>
      <LostRoom />
    </Shell>
  );
}
