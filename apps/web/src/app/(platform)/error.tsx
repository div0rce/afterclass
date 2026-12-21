'use client';

// A room that threw while drawing. It stays inside the Afterclass shell (this file sits under the
// platform layout), shows the machine instead of a blank page, and offers one way on: draw it again.
import '@/lost/lost.css';
import { useEffect } from 'react';
import { BrokeRoom } from '@/lost/lost';

export default function PlatformError({ error, reset }: { readonly error: Error & { digest?: string }; readonly reset: () => void }) {
  useEffect(() => {
    // The digest is the server's own id for this error; the message never reaches the page.
    console.error('room failed to draw', error.digest ?? error.name);
  }, [error]);
  return <BrokeRoom again={reset} />;
}
