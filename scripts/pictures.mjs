/* global Image */
// Afterclass — whether the pictures a page asks for arrive (docs/TESTING.md §5.2 and §5.3). The layout suite and
// the look check both ask, so what counts as a missing picture is written once.

/**
 * Every picture a page asks for arrives as a picture. Watches the page's image requests (an `<img>`, an
 * SVG `<image>`, a CSS background) and answers the ones that failed since it was last asked: a 404, or a
 * redirect that ends on a page of words, leaves a hole where the art was and nothing else notices.
 */
export function pictures(page) {
  let broken = [];
  let arrived = [];
  page.on('response', (res) => {
    if (res.request().resourceType() !== 'image') return;
    const status = res.status();
    if (status >= 300 && status < 400) return; // followed; where it ends is judged
    const type = res.headers()['content-type'] ?? '';
    if (status >= 400 || !type.startsWith('image/')) broken.push(`${new URL(res.url()).pathname} answered ${status} ${type || 'with no type'}`);
    else arrived.push(res.url());
  });
  page.on('requestfailed', (req) => {
    const why = req.failure()?.errorText ?? '';
    if (req.resourceType() === 'image' && !why.includes('ERR_ABORTED')) broken.push(`${new URL(req.url()).pathname} failed: ${why}`);
  });
  return async () => {
    // A file that arrived as a picture and cannot be drawn (a corrupt PNG, an SVG that does not parse):
    // each one is decoded again in the page, so an SVG <image> and a CSS background are judged like an <img>.
    // Only on a page of the picture's own host: a page may draw its own pictures and no one else's
    // (img-src 'self'), and the back key that ends a page's turn can land on the other host.
    const here = new URL(page.url()).origin;
    const urls = [...new Set(arrived)].filter((src) => here === 'null' || new URL(src).origin === here); // 'null': a mail, written into an empty page
    const undrawn = await page.evaluate(
      (list) =>
        Promise.all(
          list.map((src) => {
            const img = new Image();
            img.src = src;
            return img.decode().then(
              () => (img.naturalWidth > 0 || src.split('?')[0].endsWith('.svg') ? null : `${new URL(src).pathname} could not be drawn`),
              () => `${new URL(src).pathname} could not be drawn`,
            );
          }),
        ).then((found) => found.filter(Boolean)),
      urls,
    );
    const all = [...new Set([...broken, ...undrawn])];
    broken = [];
    arrived = [];
    return all;
  };
}
