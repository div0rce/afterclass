import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gmailDark, turned } from './gmail-dark.mjs';

test('a color is turned over: light for dark, the hue kept, and twice is where it started', () => {
  assert.equal(turned('#000000'), '#ffffff');
  assert.equal(turned('#0b0e24'), '#dbdef4');
  assert.equal(turned(turned('#ffd635')), '#ffd635');
});

test('colors turn over, a gradient does not, and the body becomes a box after a <u>', () => {
  const out = gmailDark('<style>.a { color: #ffffff; background-image: linear-gradient(#0b0e24, #0b0e24); }</style><body class="body">x</body>');
  assert.match(out, /color: #000000/);
  assert.match(out, /linear-gradient\(#0b0e24, #0b0e24\)/);
  assert.match(out, /<u><\/u><div class="body">x<\/div><\/body>/);
});
