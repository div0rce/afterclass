// The art every email carries inside it. These fail when a picture would arrive broken.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ART_IDS, renderEmail } from './email-layout.js';
import { MAIL_ART } from './mail-art.js';
import { inlineArt } from './mail.js';

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'web', 'public', 'mail');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const html = renderEmail({ siteUrl: 'https://afterclass.example', subject: 's', preheader: 'p', heading: 'h', lead: ['l'], reason: 'r' }).html;

describe('the art inside every email', () => {
  it('is the baked PNGs, byte for byte (run node scripts/mail-art-module.mjs after changing them)', () => {
    for (const art of MAIL_ART) {
      const bytes = Buffer.from(art.base64, 'base64');
      expect(bytes.subarray(0, 8).equals(PNG), art.filename).toBe(true);
      expect(bytes.equals(readFileSync(path.join(PUBLIC, art.filename))), art.filename).toBe(true);
    }
  });

  it('every picture in the layout is carried by the email, and none is fetched from anywhere', () => {
    const sources = [...html.matchAll(/<img[^>]*\ssrc="([^"]*)"/g)].map((m) => m[1]);
    expect(sources.sort()).toEqual(Object.values(ART_IDS).map((id) => `cid:${id}`).sort());
    // Nothing in the email loads from the network: no picture, stylesheet or font a wall could block.
    expect(html).not.toMatch(/(?:src|background)="https?:/);
    expect(html).not.toMatch(/url\(|@import|<link/);
    const carried = inlineArt(html);
    expect(carried.map((a) => `cid:${a.contentId}`).sort()).toEqual(sources.sort());
    for (const a of carried) {
      expect(a.contentType).toBe('image/png');
      expect(a.content.subarray(0, 8).equals(PNG)).toBe(true);
    }
  });

  it('an email with no pictures carries none', () => {
    expect(inlineArt('<p>plain</p>')).toEqual([]);
  });

  it("headings are set in the device's own face, never a condensed one", () => {
    const stack = /<h1[^>]*font-family:([^;]*);/.exec(html)?.[1] ?? '';
    expect(stack.split(',').slice(0, 4)).toEqual(['-apple-system', 'BlinkMacSystemFont', "'Segoe UI'", 'Roboto']);
    expect(html).not.toMatch(/Impact/);
  });
});
