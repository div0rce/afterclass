import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { emailCatalogue } from './email-catalogue.js';

const SITE = 'https://afterclass.lol';
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(SRC, '..', '..', 'web', 'public');

/** Every <img> of an email: its attributes, as written. */
function pictures(html: string): Record<string, string>[] {
  return [...html.matchAll(/<img\b([^>]*)>/g)].map(([, attrs = '']) => Object.fromEntries([...attrs.matchAll(/([a-z-]+)="([^"]*)"/g)].map(([, k = '', v = '']) => [k, v])));
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === 'generated' || name === '__tests__' ? [] : sources(file);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [file] : [];
  });
}

describe('every email', () => {
  it('has pictures a mail app can fetch: a full https address on the site, a PNG the web app really serves, at the shape the mail says', async () => {
    const mails = await emailCatalogue(SITE);
    expect(mails.length).toBeGreaterThan(0);
    for (const mail of mails) {
      const found = pictures(mail.html);
      expect(found.length, `${mail.name} has its art`).toBeGreaterThan(0);
      for (const img of found) {
        const url = new URL(img['src'] ?? '');
        expect(url.origin, `${mail.name}: ${img['src']}`).toBe(SITE);
        expect(url.pathname, `${mail.name}: mail art lives under /mail/, which the middleware leaves alone`).toMatch(/^\/mail\/[a-z0-9-]+\.png$/);
        expect(url.search, `${mail.name}: no query, some mail proxies drop it`).toBe('');
        const file = path.join(PUBLIC, url.pathname);
        expect(existsSync(file), `${mail.name}: ${url.pathname} is not in apps/web/public`).toBe(true);
        const bytes = readFileSync(file);
        expect(bytes.subarray(0, 8).toString('hex'), `${url.pathname} is a PNG`).toBe('89504e470d0a1a0a');
        // The size in the file against the size the mail gives it: a mismatch is a squashed picture.
        const real = bytes.readUInt32BE(16) / bytes.readUInt32BE(20);
        const said = Number(img['width']) / Number(img['height']);
        expect(Math.abs(real - said) / real, `${mail.name}: ${url.pathname} is ${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}, the mail says ${img['width']}x${img['height']}`).toBeLessThan(0.02);
        expect(img['alt'], `${mail.name}: ${url.pathname} says what it is with pictures off`).toBeTruthy();
      }
    }
  });

  it('the middleware does not stand between a mail app and the art', () => {
    const proxy = readFileSync(path.join(SRC, '..', '..', 'web', 'src', 'proxy.ts'), 'utf8');
    expect(proxy).toMatch(/matcher:.*\|mail\/\|/);
  });

  it('is written by the one layout, so no email can carry a picture this list does not check', () => {
    const own = sources(SRC).filter((file) => /<img\b|<html\b|<table\b/.test(readFileSync(file, 'utf8')));
    expect(own.map((file) => path.relative(SRC, file))).toEqual(['auth/email-layout.ts']);
  });

  it('names each email once and never names Quad', async () => {
    const mails = await emailCatalogue(SITE);
    expect(new Set(mails.map((m) => m.name)).size).toBe(mails.length);
    for (const mail of mails) expect(`${mail.subject} ${mail.html}`, mail.name).not.toMatch(/\bQuad\b/);
  });
});
