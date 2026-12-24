// apps/api — the one look every Afterclass email has: the wordmark and the game shelf on night navy,
// then a card with the message and one button. Email clients ignore most CSS, so this is tables and
// inline styles; the art is two PNGs (scripts/build-mail-art.mjs) that travel inside the email itself
// (`cid:` images, attached by the transport from mail-art.ts), so they show wherever the site is: a
// mail app cannot fetch a picture from a site behind a sign-in wall, a local one, or one that is down.
// Every word a reader needs is live text, so the email still works with images blocked.

export function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** A line of text, or a link set on its own line. */
export type EmailPart = string | { readonly label: string; readonly href: string };

export interface EmailContent {
  /** The site the wordmark and the footer link point at (`https://afterclass.lol`). */
  readonly siteUrl: string;
  readonly subject: string;
  /** The line inbox lists show after the subject. */
  readonly preheader: string;
  readonly heading: string;
  /** Before the code and the button. */
  readonly lead: readonly EmailPart[];
  /** Absent: the email has nothing to press (a sign-in code for the app, which a link would leave). */
  readonly button?: { readonly label: string; readonly href: string };
  /** A code to type: the digits, large and spaced, before the button. Its line, if any, goes above. */
  readonly code?: { readonly label?: string; readonly value: string };
  /** After the button, quieter. */
  readonly after?: readonly EmailPart[];
  /** Print the button's address under it, for clients that will not open the button. */
  readonly fallback?: boolean;
  /** Why this address got this email. */
  readonly reason: string;
  /** Small links at the very end (an unsubscribe). */
  readonly footerLinks?: readonly { readonly label: string; readonly href: string }[];
}

const NIGHT = '#0b0e24';
const DECK = '#141838';
const LINE = '#2a3070';
const PAPER = '#f7f4ea';
const DIM = '#a3a8c8';
const TICKET = '#ffd635';
const INK = '#0b0d1c';
// Mail apps do not load the site's typefaces (Gmail loads none at all), so each stack names the
// closest face a phone or a computer already has: wide and heavy for Dela Gothic One (Arial Black on
// a computer, Avenir Next Heavy on an iPhone, Roboto Black on Android), never a condensed one.
const DISPLAY = "'Dela Gothic One','Arial Black','Avenir Next','Helvetica Neue',Roboto,Helvetica,Arial,sans-serif";
const TEXT = "Figtree,'Avenir Next','Helvetica Neue',Roboto,Helvetica,Arial,sans-serif";
const MONO = "Menlo,Consolas,'Courier New',monospace";
/** The canvas strip across the top: table cells, so it shows with images off too. */
const STRIP = ['#2743ff', '#ff4d8f', '#a8ff24', '#0fa697', '#ffcc00', '#ffd635', '#3ddc84', '#51e9f4', '#ff4500', '#f7f4ea', '#2743ff', '#ff4d8f', '#a8ff24', '#0fa697', '#ffcc00', '#ff4500', '#51e9f4', '#f7f4ea', '#ffd635', '#3ddc84'];

const AFFILIATION = 'Afterclass is a student project. It is not affiliated with Rutgers University.';

/** The content ids of the art, as `mail-art.ts` attaches it. */
export const ART_IDS = { wordmark: 'afterclass-wordmark', shelf: 'afterclass-shelf' } as const;

function part(p: EmailPart, color: string, size: number): string {
  const style = `margin:0 0 14px 0;font-family:${TEXT};font-size:${size}px;line-height:${Math.round(size * 1.5)}px;color:${color};`;
  if (typeof p === 'string') return `<p style="${style}">${escapeHtml(p)}</p>`;
  return `<p style="${style}"><a href="${escapeHtml(p.href)}" style="color:${PAPER};text-decoration:underline;">${escapeHtml(p.label)}</a></p>`;
}

const plain = (p: EmailPart): string => (typeof p === 'string' ? p : `${p.label}: ${p.href}`);

/** The HTML and the plain-text alternative of one email. */
export function renderEmail(email: EmailContent): { readonly html: string; readonly text: string } {
  const site = new URL(email.siteUrl);
  const home = escapeHtml(site.origin);
  const href = email.button ? escapeHtml(email.button.href) : '';
  const after = email.after ?? [];
  const links = email.footerLinks ?? [];

  const html = `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="dark">
<meta name="supported-color-schemes" content="dark">
<title>${escapeHtml(email.subject)}</title>
<style>
  :root { color-scheme: dark; supported-color-schemes: dark; }
  @media (max-width: 480px) {
    .ac-side { padding-left: 24px !important; padding-right: 24px !important; }
    .ac-gut { padding-left: 12px !important; padding-right: 12px !important; }
    .ac-pad { padding: 28px 22px 24px 22px !important; }
    .ac-h1 { font-size: 23px !important; line-height: 29px !important; }
    .ac-btn { width: 100% !important; }
    .ac-btn a { display: block !important; text-align: center !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background-color:${NIGHT};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${NIGHT};opacity:0;">${escapeHtml(email.preheader)}${'&#8199;&#847;'.repeat(40)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${NIGHT}" style="background-color:${NIGHT};">
<tr><td align="center" bgcolor="${NIGHT}" style="padding:0;background-color:${NIGHT};">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${NIGHT}" style="width:100%;max-width:600px;background-color:${NIGHT};">
  <tr><td style="padding:0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${STRIP.map((c) => `<td bgcolor="${c}" height="12" style="height:12px;background-color:${c};font-size:0;line-height:0;">&nbsp;</td>`).join('')}</tr></table>
  </td></tr>
  <tr><td class="ac-side" bgcolor="${NIGHT}" style="padding:36px 32px 0 56px;background-color:${NIGHT};">
    <a href="${home}" style="text-decoration:none;"><img src="cid:${ART_IDS.wordmark}" width="400" height="53" alt="AFTERCLASS" style="display:block;width:100%;max-width:400px;height:auto;border:0;background-color:${NIGHT};color:${PAPER};font-family:${DISPLAY};font-size:40px;line-height:54px;font-weight:900;"></a>
  </td></tr>
  <tr><td class="ac-side" bgcolor="${NIGHT}" style="padding:10px 32px 0 56px;background-color:${NIGHT};font-family:${TEXT};font-size:17px;line-height:24px;font-weight:700;color:${PAPER};">New game every week.</td></tr>
  <tr><td bgcolor="${NIGHT}" style="padding:10px 0 0 0;background-color:${NIGHT};font-size:0;line-height:0;">
    <img src="cid:${ART_IDS.shelf}" width="600" height="230" alt="Afterclass games: RPS, The Bracket and The Hunt" style="display:block;width:100%;max-width:600px;height:auto;border:0;background-color:${NIGHT};color:${DIM};font-family:${TEXT};font-size:14px;line-height:20px;">
  </td></tr>
  <tr><td class="ac-gut" bgcolor="${NIGHT}" style="padding:8px 20px 0 20px;background-color:${NIGHT};">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${DECK}" style="background-color:${DECK};border:2px solid ${LINE};border-radius:18px;">
      <tr><td class="ac-pad" bgcolor="${DECK}" style="padding:34px 34px 30px 34px;background-color:${DECK};border-radius:18px;">
        <h1 class="ac-h1" style="margin:0 0 14px 0;font-family:${DISPLAY};font-size:26px;line-height:32px;font-weight:900;color:${PAPER};">${escapeHtml(email.heading)}</h1>
        ${email.lead.map((p) => part(p, PAPER, 17)).join('\n        ')}
        ${email.code ? `${email.code.label ? `<p style="margin:12px 0 0 0;font-family:${TEXT};font-size:15px;line-height:22px;color:${DIM};">${escapeHtml(email.code.label)}</p>` : ''}
        <p style="margin:10px 0 ${email.button ? 18 : 0}px 0;font-family:${DISPLAY};font-size:34px;line-height:40px;font-weight:900;letter-spacing:6px;color:${TICKET};">${escapeHtml(email.code.value)}</p>` : ''}
        ${email.button ? `<table role="presentation" class="ac-btn" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0 0;">
          <tr><td bgcolor="${TICKET}" style="mso-padding-alt:15px 30px;background-color:${TICKET};border:2px solid ${INK};border-radius:999px;box-shadow:4px 5px 0 #04050f;">
            <a href="${href}" style="display:inline-block;padding:15px 30px;font-family:${TEXT};font-size:17px;line-height:20px;font-weight:800;color:${INK};text-decoration:none;border-radius:999px;">${escapeHtml(email.button.label)}</a>
          </td></tr>
        </table>` : ''}
        ${after.length ? `<div style="height:26px;line-height:26px;font-size:0;">&nbsp;</div>\n        ${after.map((p) => part(p, DIM, 15)).join('\n        ')}` : ''}
        ${email.fallback && email.button ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:${after.length ? 10 : 26}px;">
          <tr><td style="border-top:1px solid ${LINE};padding-top:18px;font-family:${TEXT};font-size:13px;line-height:20px;">
            <p style="margin:0 0 6px 0;color:${DIM};">Button not working? Paste this into your browser:</p>
            <p style="margin:0;font-family:${MONO};font-size:12px;line-height:18px;color:${TICKET};word-break:break-all;">${href}</p>
          </td></tr>
        </table>` : ''}
      </td></tr>
    </table>
  </td></tr>
  <tr><td class="ac-side" bgcolor="${NIGHT}" style="padding:30px 20px 44px 56px;background-color:${NIGHT};font-family:${TEXT};font-size:13px;line-height:20px;color:${DIM};">
    <p style="margin:0 0 10px 0;font-weight:700;color:${PAPER};">Afterclass &middot; <a href="${home}" style="color:${PAPER};text-decoration:none;">${escapeHtml(site.host)}</a></p>
    <p style="margin:0 0 10px 0;color:${DIM};">${escapeHtml(email.reason)}</p>
    <p style="margin:0;color:${DIM};">${escapeHtml(AFFILIATION)}</p>
    ${links.map((l) => `<p style="margin:10px 0 0 0;"><a href="${escapeHtml(l.href)}" style="color:${DIM};text-decoration:underline;">${escapeHtml(l.label)}</a></p>`).join('')}
  </td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const text = [
    email.heading,
    ...email.lead.map(plain),
    ...(email.code ? [email.code.label ? `${email.code.label}: ${email.code.value}` : email.code.value] : []),
    ...(email.button ? [`${email.button.label}: ${email.button.href}`] : []),
    ...after.map(plain),
    '--',
    `Afterclass · ${site.host}`,
    email.reason,
    AFFILIATION,
    ...links.map(plain),
  ].join('\n\n');

  return { html, text };
}
