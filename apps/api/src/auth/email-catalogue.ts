// apps/api — every email Afterclass sends, built by the code that sends it, for the look check
// (docs/TESTING.md §5.3): each is drawn as a mail app draws it and every picture in it is fetched the
// way a mail app fetches it, by a stranger with no cookie. All mail goes through `renderEmail`
// (email-layout.test.ts holds that), so the pictures are the layout's; this list is the layout in
// every shape it takes, with the sign-in mails and the billing notice word for word.
//
// A new kind of email gets an entry here in the pull request that adds it.
import { reminderEmail } from '../platform/plus.js';
import { renderEmail, type EmailContent } from './email-layout.js';
import { ResendMailTransport } from './mail.js';

export interface CatalogueEmail {
  readonly name: string;
  readonly subject: string;
  readonly html: string;
  /** Pictures that travel inside the mail: a picture whose address is `cid:<contentId>` draws one. `content` is base64. */
  readonly attachments?: readonly { readonly contentId: string; readonly content: string }[];
}

/** The sign-in mail as the real transport writes it, with a client that keeps the mail and sends nothing. */
async function signIn(siteUrl: string, code?: string, codeOnly?: boolean): Promise<{ subject: string; html: string }> {
  let kept: { subject: string; html: string } | undefined;
  const transport = new ResendMailTransport({
    baseUrl: siteUrl,
    from: 'hello@afterclass.lol',
    client: {
      emails: {
        send: (payload) => {
          kept = { subject: String(payload.subject), html: String(payload.html) };
          return Promise.resolve({ data: { id: 'catalogue' }, error: null, headers: null });
        },
      },
    },
  });
  await transport.sendVerificationLink('player@example.edu', 'catalogue-token', code, codeOnly);
  if (!kept) throw new Error('the sign-in mail was not written');
  return kept;
}

export async function emailCatalogue(siteUrl: string): Promise<readonly CatalogueEmail[]> {
  const layout = (name: string, content: Omit<EmailContent, 'siteUrl'>): CatalogueEmail => ({ name, subject: content.subject, html: renderEmail({ siteUrl, ...content }).html });
  const failedAt = new Date('2027-01-10T12:00:00Z');
  const reminder = (name: string, step: number, daysLater: number): CatalogueEmail => {
    const mail = reminderEmail(siteUrl, { email: 'player@example.edu', failedAt, step }, new Date(failedAt.getTime() + daysLater * 24 * 3600_000));
    return { name, subject: mail.subject, html: mail.html };
  };
  return [
    { name: 'sign-in, code and link', ...(await signIn(siteUrl, '482913')) },
    { name: 'sign-in, code only (the iPhone app)', ...(await signIn(siteUrl, '482913', true)) },
    { name: 'sign-in, link only', ...(await signIn(siteUrl)) },
    reminder('payment failed, first notice', 0, 0),
    reminder('payment failed, last notice', 2, 6),
    // A notice with a button and an unsubscribe: a rival passed you, the week's summary, a new game, a school opening.
    layout('notice with unsubscribe', {
      subject: 'Afterclass is open at Example University',
      preheader: 'Sign in with your Example University email to play.',
      heading: 'Afterclass is open at Example University',
      lead: ['You asked to be told when Afterclass opened at Example University. It has.'],
      button: { label: 'Play with your Example University email', href: siteUrl },
      after: ['This is the only email about it.'],
      reason: 'You got this because you asked for one email when Afterclass opened at Example University.',
      footerLinks: [{ label: 'Unsubscribe', href: new URL('/unsubscribe?token=catalogue', siteUrl).toString() }, { label: 'All email settings', href: new URL('/settings', siteUrl).toString() }],
    }),
    // The longest words the layout has to hold: a long heading, a link in the body, a fallback address.
    layout('longest of everything', {
      subject: 'Confirm your request to bring Afterclass to the University of Somewhere Quite Far Away',
      preheader: 'One tap confirms it.',
      heading: 'Confirm your request to bring Afterclass to the University of Somewhere Quite Far Away',
      lead: ['Someone asked for Afterclass at the University of Somewhere Quite Far Away with this address. Confirm it and you count as one more student who wants it.', { label: 'See how many have asked', href: new URL('/schools/university-of-somewhere-quite-far-away', siteUrl).toString() }],
      button: { label: 'Confirm my request for the University of Somewhere', href: new URL('/schools/confirm?token=catalogue-token-catalogue-token-catalogue-token-catalogue-token', siteUrl).toString() },
      after: ['If this was not you, do nothing and the address is forgotten.'],
      fallback: true,
      reason: 'You got this because someone typed this address on the Add your school page.',
    }),
  ];
}
