// apps/api — reading a campus's published bus feed (docs/BUSES.md §2): the schedule is a zip of text files, the live
// side is one small binary message. Both are asked for by the server alone, at the two addresses an operator set.
import { inflateRawSync } from 'node:zlib';
import type { transit } from '@quad/core';

const TIMEOUT_MS = 8000;
const LIVE_MAX = 4 * 1024 * 1024;
const ZIP_MAX = 40 * 1024 * 1024;
/** What one file may unpack to, so a small zip can't fill the machine. */
const FILE_MAX = 200 * 1024 * 1024;
const WANTED = new Set(['stops.txt', 'stop_times.txt', 'shapes.txt', 'frequencies.txt', 'trips.txt', 'routes.txt', 'calendar.txt', 'calendar_dates.txt']);

/** The schedule's files, out of its zip. Throws on one that is cut short or packed in a way nobody uses. */
export function unzip(buf: Buffer): transit.GtfsFiles {
  // The list of files is at the end, after a marker that is found by looking back for it.
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip file');
  const out: Record<string, string> = {};
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new Error('a zip file with a broken list');
    const [method, packed, full] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt32LE(at + 24)];
    const [nameLen, extra, comment, local] = [buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen).split('/').pop()!;
    at += 46 + nameLen + extra + comment;
    if (!WANTED.has(name)) continue;
    if (full > FILE_MAX) throw new Error(`${name} is too big`);
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const body = buf.subarray(from, from + packed);
    if (body.length !== packed || (method !== 0 && method !== 8)) throw new Error(`${name} can't be unpacked`);
    out[name] = (method === 0 ? body : inflateRawSync(body, { maxOutputLength: FILE_MAX })).toString('utf8');
  }
  return out;
}

export type Fetch = (url: string, max: number, headers: Readonly<Record<string, string>>) => Promise<Buffer>;

/** Ask one address. Bounded in time and size, and never followed somewhere else. */
export const ask: Fetch = async (url, max, headers) => {
  const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok || !res.body) throw new Error(`the feed answered ${res.status}`);
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
    size += part.length;
    if (size > max) throw new Error('the feed sent too much');
    parts.push(part);
  }
  return Buffer.concat(parts);
};

const headersOf = (key: string | undefined): Record<string, string> => (key ? { authorization: `Bearer ${key}` } : {});

export const askSchedule = async (get: Fetch, url: string, key?: string): Promise<transit.GtfsFiles> => unzip(await get(url, ZIP_MAX, headersOf(key)));
export const askLive = async (get: Fetch, url: string, key?: string): Promise<Uint8Array> => get(url, LIVE_MAX, headersOf(key));
