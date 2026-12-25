// An email as Gmail draws it on an iPhone in dark mode: every color is turned over (dark becomes light
// and light becomes dark, the hue kept), background pictures are left alone, and the body becomes a box
// after a <u>. Gmail publishes no copy of this, so it is a stand-in written from how others describe it
// (docs/TESTING.md §5.3); a real phone has the last word.

/** One color turned over: the same hue and strength, light for dark. */
export function turned(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const shift = 255 - Math.max(r, g, b) - Math.min(r, g, b);
  return `#${[r, g, b].map((v) => (v + shift).toString(16).padStart(2, '0')).join('')}`;
}

/** The mail's HTML as that Gmail has it. */
export function gmailDark(html) {
  const gradients = [];
  return html
    .replace(/linear-gradient\([^)]*\)/g, (g) => `GRADIENT${gradients.push(g) - 1};`)
    .replace(/#[0-9a-f]{6}\b/gi, turned)
    .replace(/GRADIENT(\d+);/g, (whole, i) => gradients[Number(i)])
    .replace(/<body\b/, '<body style="margin:0"><u></u><div')
    .replace(/<\/body>/, '</div></body>');
}
