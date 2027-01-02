import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { rounds } from '@quad/core';
import { RoundAlone } from '@/platform/round-alone';

export const metadata: Metadata = { title: 'Round', robots: { index: false } };

/** One round and nothing round it. The iPhone app's feed holds this page in its card. */
export default async function RoundPage({ params, searchParams }: { readonly params: Promise<{ game: string }>; readonly searchParams: Promise<{ moment?: string | string[] }> }) {
  const { game } = await params;
  const { moment } = await searchParams;
  if (!rounds.isRoundGame(game)) notFound();
  return <RoundAlone first={{ game, moment: typeof moment === 'string' ? moment : null }} />;
}
