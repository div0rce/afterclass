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
  it('carries its own pictures: each one is attached, is the PNG in apps/web/public/mail, and has the shape the mail says', async () => {
    const mails = await emailCatalogue(SITE);
    expect(mails.length).toBeGreaterThan(0);
    for (const mail of mails) {
      const found = pictures(mail.html);
      expect(found.length, `${mail.name} has its art`).toBeGreaterThan(0);
      for (const img of found) {
        // A web address would have to be fetched, and a mail app is turned away by a sign-in wall in front of the site.
        const id = /^cid:([a-z0-9-]+)$/.exec(img['src'] ?? '')?.[1];
        expect(id, `${mail.name}: ${img['src']} travels in the mail`).toBeTruthy();
        const attached = mail.attachments?.find((a) => a.contentId === id);
        expect(attached, `${mail.name}: ${id} is attached`).toBeTruthy();
        const bytes = Buffer.from(attached?.content ?? '', 'base64');
        expect(bytes.subarray(0, 8).toString('hex'), `${id} is a PNG`).toBe('89504e470d0a1a0a');
        const file = path.join(PUBLIC, 'mail', `${(id ?? '').replace(/^afterclass-/, '')}.png`);
        expect(existsSync(file), `${mail.name}: ${file} is not in apps/web/public/mail`).toBe(true);
        expect(bytes.equals(readFileSync(file)), `${id} is the art as drawn: run node scripts/mail-art-module.mjs`).toBe(true);
        // The size in the file against the size the mail gives it: a mismatch is a squashed picture.
        const real = bytes.readUInt32BE(16) / bytes.readUInt32BE(20);
        const said = Number(img['width']) / Number(img['height']);
        expect(Math.abs(real - said) / real, `${mail.name}: ${id} is ${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}, the mail says ${img['width']}x${img['height']}`).toBeLessThan(0.02);
        expect(img['alt'], `${mail.name}: ${id} says what it is with pictures off`).toBeTruthy();
      }
      expect(mail.attachments?.length, `${mail.name}: nothing attached that no picture shows`).toBe(new Set(found.map((img) => img['src'])).size);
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
