import { expect, it } from 'vitest';
import { waitWords } from './prehandler.js';

it('says how long to wait, and never less than it is', () => {
  const said = [0, 1, 42, 59, 60, 61, 2520, 3540, 3541, 3600, 3601, 86_400].map(waitWords);
  expect(said).toEqual(['a second', 'a second', '42 seconds', '59 seconds', 'a minute', '2 minutes', '42 minutes', '59 minutes', 'an hour', 'an hour', '2 hours', '24 hours']);
});
