// apps/api — every email Afterclass sends, built by the code that sends it, for the look check
// (docs/TESTING.md §5.3): each is drawn as a mail app draws it, with the pictures it carries (one with a
// web address is fetched by a stranger with no cookie). Nothing here is an example written for the
// check: each entry calls the function that writes the real mail, so a word changed there changes here.
//
// A new kind of email gets an entry here in the pull request that adds it.
import { reminderEmail } from '../platform/plus.js';
import { releaseEmail } from '../platform/releases.js';
import { rivalEmail, weeklyEmail } from '../platform/rivals.js';
import { schoolConfirmEmail, schoolOpenEmail } from '../platform/schools.js';
import { winbackEmail, type WinbackFacts } from '../platform/winback.js';
import { ResendMailTransport, inlineArt, type MailMessage } from './mail.js';

export interface CatalogueEmail {
  readonly name: string;
  readonly subject: string;
  readonly html: string;
  /** Pictures that travel inside the mail: a picture whose address is `cid:<contentId>` draws one. `content` is base64. */
  readonly attachments?: readonly { readonly contentId: string; readonly content: string }[];
}

/** What the transport attaches to a mail with this HTML. */
const carried = (html: string): NonNullable<CatalogueEmail['attachments']> => inlineArt(html).map((a) => ({ contentId: a.contentId, content: a.content.toString('base64') }));

/** The sign-in mail as the real transport writes it, with a client that keeps the mail and sends nothing. */
async function signIn(siteUrl: string, code?: string, codeOnly?: boolean): Promise<Omit<CatalogueEmail, 'name'>> {
  let kept: Omit<CatalogueEmail, 'name'> | undefined;
  const transport = new ResendMailTransport({
    baseUrl: siteUrl,
    from: 'hello@afterclass.lol',
    client: {
      emails: {
        send: (payload) => {
          kept = {
            subject: String(payload.subject),
            html: String(payload.html),
            attachments: (payload.attachments ?? []).map((a) => ({ contentId: String(a.contentId), content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : '' })),
          };
          return Promise.resolve({ data: { id: 'catalogue' }, error: null, headers: null });
        },
      },
    },
  });
  await transport.sendVerificationLink('player@example.edu', 'catalogue-token', code, codeOnly);
  if (!kept) throw new Error('the sign-in mail was not written');
  return kept;
}

const campuses = [
  { slug: 'example', name: 'Example University', rank: 1, points: 48210, players: 312 },
  { slug: 'somewhere', name: 'University of Somewhere', rank: 2, points: 39775, players: 288 },
  { slug: 'elsewhere', name: 'Elsewhere College', rank: 3, points: 910, players: 1 },
] as const;

export async function emailCatalogue(siteUrl: string): Promise<readonly CatalogueEmail[]> {
  const site = { siteUrl };
  const to = { userId: 'catalogue', email: 'player@example.edu' };
  // Signs the unsubscribe links of mails that go nowhere; it opens nothing.
  const signer = 'catalogue';
  const link = (where: string): string => new URL(where, siteUrl).toString();
  const as = (name: string, mail: MailMessage): CatalogueEmail => ({ name, subject: mail.subject, html: mail.html, attachments: carried(mail.html) });
  const failedAt = new Date('2027-01-10T12:00:00Z');
  const reminder = (name: string, step: number, daysLater: number): CatalogueEmail => {
    const mail = reminderEmail(siteUrl, { email: 'player@example.edu', failedAt, step }, new Date(failedAt.getTime() + daysLater * 24 * 3600_000));
    return { name, subject: mail.subject, html: mail.html, attachments: carried(mail.html) };
  };
  const back = (name: string, over: Partial<WinbackFacts>): CatalogueEmail =>
    as(name, winbackEmail(site, signer, to, { kind: 'leaving', price: '$4.99', day: 'Wednesday, March 3', name: null, tickets: 500, item: 'Plus', ...over }));
  return [
    { name: 'sign-in, code and link', ...(await signIn(siteUrl, '482913')) },
    { name: 'sign-in, code only (the iPhone app)', ...(await signIn(siteUrl, '482913', true)) },
    { name: 'sign-in, link only', ...(await signIn(siteUrl)) },
    reminder('payment failed, first notice', 0, 0),
    reminder('payment failed, last notice', 2, 6),
    as('rival, passed on the board', rivalEmail(site, signer, to, { passed: 3, was: 4, rank: 7 }, '7 PM EST')),
    as('rival, passed and painted over', rivalEmail(site, signer, to, { passed: 1, was: 12, rank: 13, painted: 48, painters: 5 }, '7 PM EST')),
    as('rival, painted over', rivalEmail(site, signer, to, { painted: 1204, painters: 1 }, '7 PM EST')),
    as('weekly campus standing', weeklyEmail(site, signer, to, campuses, campuses[1], 1840)),
    as('a new game is out', releaseEmail(site, signer, to, { name: 'Example Game', tagline: 'One line that says what the game is.' })),
    as('school request, confirm', schoolConfirmEmail(siteUrl, to.email, 'Example University', { confirm: link('/schools/confirm?token=catalogue') })),
    // The longest a mail gets: a long school name in every line, two links and a pasted address.
    as('school request, confirm with a launch notice', schoolConfirmEmail(siteUrl, to.email, 'the University of Somewhere Quite Far Away', { confirm: link(`/schools/confirm?token=${'catalogue-'.repeat(6)}`), stop: link('/schools/unsubscribe?token=catalogue') })),
    as('school is open', schoolOpenEmail(siteUrl, to.email, 'Example University', link('/schools/unsubscribe?token=catalogue'))),
    back('membership ending', {}),
    back('membership ended', { kind: 'ended' }),
    back('membership left at checkout', { kind: 'unpaid' }),
    back('store item left at checkout', { kind: 'store_unpaid', name: 'the starter pack', price: '$2.99' }),
  ];
}
