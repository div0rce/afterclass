// Afterclass — make the key pair push is signed with (docs/NOTIFICATIONS.md §14). Run it once per
// environment and put the two lines in that environment's settings file. The private key is a
// secret: it never goes in the repository, a log or a chat. Making a new pair later turns push off
// on every phone until its player turns it on again, so keep the pair with the other secrets.
import { createECDH } from 'node:crypto';

const pair = createECDH('prime256v1');
pair.generateKeys();
process.stdout.write(`PUSH_VAPID_PUBLIC_KEY=${pair.getPublicKey().toString('base64url')}\nPUSH_VAPID_PRIVATE_KEY=${Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32).toString('base64url')}\n`);
