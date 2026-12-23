// apps/api — what to write to a drop's NFC tag (docs/DROPS.md §8). Run on the server, by the operator:
//
//   AFTERCLASS_HASH_SECRET=... node dist/bin/drop-tag.js <site origin> <drop code>
//   AFTERCLASS_HASH_SECRET=... node dist/bin/drop-tag.js <site origin> <drop code> --tap <tag id, 14 hex> <counter>
//
// The first prints the link and the two keys for one tag. The keys are derived from the server's
// secret and the code, are never stored, and are printed only here: write them to the tag and close
// the terminal. The second prints a signed link as that tag would send it, to try a drop before its
// tag is written. Nothing is sent anywhere.
import { drops } from '@quad/core';
import { signTap, tagKeys } from '../platform/drop-tags.js';

const [origin, rawCode, flag, uid, counter] = process.argv.slice(2);
const secret = process.env['AFTERCLASS_HASH_SECRET']?.trim();
const code = rawCode ? drops.cleanCode(rawCode) : null;

function stop(message: string): never {
  console.error(message);
  process.exit(2);
}

if (!origin || !/^https?:\/\//.test(origin) || !code) stop('Usage: drop-tag <site origin, like https://afterclass.lol> <drop code> [--tap <tag id> <counter>]');
if (!secret || secret.length < 32) stop('AFTERCLASS_HASH_SECRET is not set (32 characters or more): the same value the API runs with.');

const keys = tagKeys(secret, code);
const link = drops.tagTemplate(origin, code);

// Where each placeholder starts. The 16 zeros of c= are looked for after `&c=`: the 32 zeros of e= hold 16 too.
const { e: eAt, c: cAt } = drops.tagHoles(link);
if (flag === '--tap') {
  if (!uid || !/^[0-9a-f]{14}$/i.test(uid) || !/^\d+$/.test(counter ?? '')) stop('--tap takes a tag id (14 hex characters) and a counter.');
  const tap = signTap(keys, { uid: uid.toLowerCase(), counter: Number(counter) });
  console.log(`${link.slice(0, eAt)}${tap.e}${link.slice(eAt + drops.TAG_E_HOLE.length, cAt)}${tap.c}${link.slice(cAt + drops.TAG_C_HOLE.length)}`);
} else {
  console.log(
    [
      `Link to write (one NDEF URL record):\n  ${link}`,
      '',
      'Secure Dynamic Messaging on the NDEF file (NTAG 424 DNA, NXP AN12196):',
      '  UID mirror and read counter: on, encrypted (PICC data)',
      `  PICC data goes where e= has its 32 zeros (character ${eAt} of the link)`,
      `  The MAC goes where c= has its 16 zeros (character ${cAt} of the link)`,
      '  MAC input starts at the MAC itself (nothing else is signed)',
      '  SDM meta read key: key 1. SDM file read key: key 2. Counter limit: off.',
      '',
      `Key 1 (meta): ${keys.meta.toString('hex')}`,
      `Key 2 (file): ${keys.file.toString('hex')}`,
      '',
      'Change key 0 (the master key) to a value of your own as well, and keep it off this machine.',
    ].join('\n'),
  );
}
