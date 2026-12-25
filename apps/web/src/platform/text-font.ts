// apps/web — the Afterclass text face. Its own file so the root layout can give it to every screen, a
// game on its own host included, without loading the display faces a game never sets a word in.
import { Figtree } from 'next/font/google';

export const textFont = Figtree({ subsets: ['latin'], variable: '--font-text', display: 'swap' });
