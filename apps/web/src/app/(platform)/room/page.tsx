import type { Metadata } from 'next';
import { RoomPage } from '@/platform/room';

// A room belongs to an account: there is nothing here for a search engine to read.
export const metadata: Metadata = { title: 'Room', robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { readonly searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const want = (await searchParams)['try'];
  return <RoomPage {...(typeof want === 'string' ? { want } : {})} />;
}
