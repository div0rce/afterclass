'use client';

// A player's profile: who they are in every game (platform/profile-page.tsx).
import type { ReactElement } from 'react';
import { useParams } from 'next/navigation';
import { ProfilePage } from '@/platform/profile-page';

export default function Page(): ReactElement {
  const params = useParams<{ handle: string }>();
  const handle = (params.handle ?? '').replace(/^(@|%40)/i, '').toLowerCase();
  // Keyed, so a half-typed edit never follows a player to somebody else's page.
  return <ProfilePage key={handle} handle={handle} />;
}
