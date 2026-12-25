// Afterclass — a page as a message app reads it (docs/FRONTEND.md §4b). Messages, Discord and the rest
// fetch a pasted link with no sign-in and no JavaScript and build the bubble from the head alone. This
// asks for a page the way Messages does and says what would keep its bubble from being a rich one:
// no picture, a picture too small to be shown large, no icon, a title that says the site twice, or a
// page too heavy to be read. Apple's rules for it are in technote TN3156.

/** The user agent Messages sends when it builds a link's preview. */
export const MESSAGES = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0';

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The head's tags: `meta('og:title')` and `link('apple-touch-icon')`, undefined when absent. */
function head(html) {
  const tags = [...html.matchAll(/<(meta|link)\b[^>]*>/g)].map((m) => Object.fromEntries([...m[0].matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, k, v]) => [k, decode(v)])));
  return {
    meta: (name) => tags.find((t) => t.property === name || t.name === name)?.content,
    link: (rel) => tags.find((t) => t.rel === rel)?.href,
  };
}

async function get(url) {
  const res = await fetch(url, { headers: { 'user-agent': MESSAGES }, redirect: 'follow' });
  return { res, bytes: Buffer.from(await res.arrayBuffer()) };
}

/** A PNG's width and height, or null for anything else. */
function pngSize(bytes) {
  return bytes.subarray(1, 4).toString('ascii') === 'PNG' ? { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) } : null;
}

/**
 * Everything wrong with `url` as a link in a chat, as sentences; an empty list is a rich bubble.
 * `seen` remembers pictures already fetched, so a walk of every page fetches each card once.
 */
export async function auditUnfurl(url, seen = new Map()) {
  const problems = [];
  const { res, bytes } = await get(url);
  if (res.status !== 200 && res.status !== 404) return [`answers ${res.status} to a reader with no sign-in`];
  // Messages reads at most 1 MB of the page and 10 MB of everything it names.
  if (bytes.length > 1_000_000) problems.push(`the page is ${bytes.length} bytes; Messages reads 1 MB`);
  const { meta, link } = head(bytes.toString('utf8'));
  const title = meta('og:title');
  if (!title) problems.push('no og:title');
  else if (/\s·\s/.test(title)) problems.push(`og:title "${title}" carries the site's name; that goes in og:site_name`);
  if (meta('og:site_name') !== 'Afterclass') problems.push('og:site_name is not Afterclass');
  if (meta('twitter:card') !== 'summary_large_image') problems.push('twitter:card is not summary_large_image');

  const fetched = async (address) => {
    if (!seen.has(address)) seen.set(address, await get(address).then(({ res: r, bytes: b }) => ({ status: r.status, type: r.headers.get('content-type'), bytes: b })));
    return seen.get(address);
  };
  for (const [tag, floor] of [['og:image', 900], ['twitter:image', 900]]) {
    const address = meta(tag);
    if (!address) { problems.push(`no ${tag}: the bubble is a gray box`); continue; }
    if (!/^https?:\/\//.test(address)) { problems.push(`${tag} is not an absolute address: ${address}`); continue; }
    const image = await fetched(address);
    const size = pngSize(image.bytes);
    if (image.status !== 200 || image.type !== 'image/png' || !size) problems.push(`${tag} ${address} answers ${image.status} ${image.type}`);
    else if (size.width < floor) problems.push(`${tag} is ${size.width}px wide; Messages shows a picture large from ${floor}px`);
  }
  const icon = link('apple-touch-icon');
  if (!icon) problems.push('no apple-touch-icon');
  else {
    const image = await fetched(new URL(icon, res.url).href);
    const size = pngSize(image.bytes);
    if (image.status !== 200 || !size || size.width !== size.height || size.width < 108) problems.push(`the icon ${icon} answers ${image.status}${size ? ` at ${size.width}x${size.height}` : ''}; Messages wants a square of 108px or more`);
  }
  const clip = meta('og:video');
  if (clip) {
    if (!/^https?:\/\//.test(clip)) problems.push(`og:video is not an absolute address: ${clip}`);
    else {
      const video = await fetched(clip);
      const isMp4 = video.bytes.subarray(4, 8).toString('latin1') === 'ftyp';
      if (video.status !== 200 || video.type !== 'video/mp4' || !isMp4) problems.push(`og:video ${clip} answers ${video.status} ${video.type}`);
      else if (video.bytes.length > 5_000_000) problems.push(`og:video is ${video.bytes.length} bytes; Messages loads 10 MB for the whole bubble`);
    }
  }
  return problems;
}

/** The addresses a phone asks for without being told: each must be an image, never a page or a redirect home. */
export async function auditIcons(origin) {
  const problems = [];
  for (const [path, type] of [['/apple-touch-icon.png', 'image/png'], ['/apple-touch-icon-precomposed.png', 'image/png'], ['/favicon.ico', 'image/x-icon']]) {
    const res = await fetch(`${origin}${path}`, { headers: { 'user-agent': MESSAGES }, redirect: 'manual' });
    if (res.status !== 200 || res.headers.get('content-type') !== type) problems.push(`${path} answers ${res.status} ${res.headers.get('content-type')}`);
  }
  return problems;
}
