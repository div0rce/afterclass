// One Semester Wrapped card as a PNG: the picture the page shows and the file the Share key hands
// over (docs/WRAPPED.md). It is the player's own: the API is asked with their session and answers with
// numbers it counted, so nothing in the address can change what the card says. Never cached by anyone
// else; the player's browser may keep it, because the numbers of an open Wrapped do not move.
import { wrapped } from '@quad/core';
import { fonts } from '@/og/cards';
import { STORY, wrappedStory } from '@/og/wrapped';
import { getJsonAs } from '@/lib/server-api';
import { ImageResponse } from 'next/og';

const none = (): Response => new Response('No card here.', { status: 404, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const kind = (await params).kind;
  const cookie = request.headers.get('cookie') ?? '';
  const host = request.headers.get('host') ?? '';
  if (!wrapped.isCardKind(kind) || !cookie) return none();
  const mine = (await getJsonAs(host, '/api/v1/wrapped', 3000, cookie)) as wrapped.WrappedResponse | null;
  const card = mine?.state === 'open' ? mine.cards.find((c) => c.kind === kind) : undefined;
  if (!mine?.term || !card) return none();
  return new ImageResponse(wrappedStory({ card, term: mine.term.title, campus: mine.campus }), {
    ...STORY,
    fonts: await fonts(),
    headers: {
      'Cache-Control': 'private, no-store',
      'Content-Disposition': `inline; filename="${wrapped.fileName(mine.term.code, kind)}"`,
    },
  });
}
