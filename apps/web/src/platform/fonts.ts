// apps/web — the Afterclass typefaces, loaded once and shared by the homepage and every platform page.
import { Dela_Gothic_One, League_Gothic } from 'next/font/google';
import { textFont } from './text-font';

const display = Dela_Gothic_One({ subsets: ['latin'], weight: '400', variable: '--font-display', display: 'swap' });
const poster = League_Gothic({ subsets: ['latin'], variable: '--font-poster', display: 'swap' });

/** Class names that expose the three faces as CSS variables. */
export const platformFonts = `${display.variable} ${textFont.variable} ${poster.variable}`;
