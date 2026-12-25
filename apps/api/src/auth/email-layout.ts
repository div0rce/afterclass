// apps/api — the one look every Afterclass email has: the wordmark and the game shelf on night navy,
// then a card with the message and one button. Email clients ignore most CSS, so this is tables and
// inline styles; the art is two PNGs (scripts/build-mail-art.mjs) that travel inside the email itself
// (`cid:` images, attached by the transport from mail-art.ts), so they show wherever the site is: a
// mail app cannot fetch a picture from a site behind a sign-in wall, a local one, or one that is down.
// Every word a reader needs is live text, so the email still works with images blocked.
//
// Gmail on an iPhone in dark mode turns every color over, so a dark email comes out white with dark
// text. It leaves background pictures alone and keeps <style>, so for Gmail only (`u + .body`: it puts
// a <u> before the body) the dark surfaces are also painted as a gradient, and the words sit in two
// blended boxes (`keep`) that turn their color back; the button's dark label has a pair of its own. Both live in <style>, so where Gmail strips it
// neither applies and the email is turned over as a whole, still readable.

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
const DIM = '#b9bedb';
const TICKET = '#ffd635';
const INK = '#0b0d1c';
// Mail apps do not load the site's typefaces, so no email asks for them: these are the faces each
// phone and computer already has (San Francisco, Roboto, Segoe UI), so what is drawn here is what
// arrives. The brand's own lettering is in the wordmark picture.
const TEXT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Helvetica,Arial,sans-serif";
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

/** Words on a dark surface, in the two boxes that keep their color in Gmail's dark mode (top of this file). */
const keep = (inner: string): string => `<div class="ac-keep"><div class="ac-turn">${inner}</div></div>`;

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
  u + .body .ac-night { background-image: linear-gradient(${NIGHT}, ${NIGHT}) !important; }
  u + .body .ac-deck { background-image: linear-gradient(${DECK}, ${DECK}) !important; }
  u + .body .ac-keep { background: #000000; mix-blend-mode: screen; }
  u + .body .ac-turn { background: #000000; mix-blend-mode: difference; }
  u + .body .ac-key { background-image: linear-gradient(${TICKET}, ${TICKET}) !important; }
  u + .body .ac-ink { background: #ffffff; mix-blend-mode: multiply; border-radius: 999px; }
  u + .body .ac-ink .ac-turn { border-radius: 999px; }
  u + .body .ac-ink a { color: #ffffff !important; }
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
<body class="body ac-night" style="margin:0;padding:0;background-color:${NIGHT};-webkit-text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${NIGHT};opacity:0;">${escapeHtml(email.preheader)}${'&#8199;&#847;'.repeat(40)}</div>
<table class="ac-night" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${NIGHT}" style="background-color:${NIGHT};">
<tr><td class="ac-night" align="center" bgcolor="${NIGHT}" style="padding:0;background-color:${NIGHT};">
<!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table class="ac-night" role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="${NIGHT}" style="width:100%;max-width:600px;background-color:${NIGHT};">
  <tr><td style="padding:0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${STRIP.map((c) => `<td bgcolor="${c}" height="12" style="height:12px;background-color:${c};font-size:0;line-height:0;">&nbsp;</td>`).join('')}</tr></table>
  </td></tr>
  <tr><td class="ac-night ac-side" bgcolor="${NIGHT}" style="padding:36px 32px 0 56px;background-color:${NIGHT};">
    <a href="${home}" style="text-decoration:none;"><img src="cid:${ART_IDS.wordmark}" width="400" height="53" alt="AFTERCLASS" style="display:block;width:100%;max-width:400px;height:auto;border:0;color:${PAPER};font-family:${TEXT};font-size:40px;line-height:54px;font-weight:900;"></a>
  </td></tr>
  <tr><td class="ac-night ac-side" bgcolor="${NIGHT}" style="padding:10px 32px 0 56px;background-color:${NIGHT};font-family:${TEXT};font-size:17px;line-height:24px;font-weight:700;color:${PAPER};">${keep('New game every week.')}</td></tr>
  <tr><td class="ac-night" bgcolor="${NIGHT}" style="padding:10px 0 0 0;background-color:${NIGHT};font-size:0;line-height:0;">
    <img src="cid:${ART_IDS.shelf}" width="600" height="230" alt="Afterclass games: RPS, The Bracket and The Hunt" style="display:block;width:100%;max-width:600px;height:auto;border:0;color:${DIM};font-family:${TEXT};font-size:14px;line-height:20px;">
  </td></tr>
  <tr><td class="ac-night ac-gut" bgcolor="${NIGHT}" style="padding:8px 20px 0 20px;background-color:${NIGHT};">
    <table class="ac-deck" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${DECK}" style="background-color:${DECK};border:2px solid ${LINE};border-radius:18px;">
      <tr><td class="ac-deck ac-pad" bgcolor="${DECK}" style="padding:34px 34px 30px 34px;background-color:${DECK};border-radius:18px;">
        <div class="ac-keep"><div class="ac-turn">
        <h1 class="ac-h1" style="margin:0 0 14px 0;font-family:${TEXT};font-size:26px;line-height:32px;font-weight:900;color:${PAPER};">${escapeHtml(email.heading)}</h1>
        ${email.lead.map((p) => part(p, PAPER, 17)).join('\n        ')}
        ${email.code ? `${email.code.label ? `<p style="margin:12px 0 0 0;font-family:${TEXT};font-size:15px;line-height:22px;color:${DIM};">${escapeHtml(email.code.label)}</p>` : ''}
        <p style="margin:10px 0 ${email.button ? 18 : 0}px 0;font-family:${TEXT};font-size:42px;line-height:50px;font-weight:900;letter-spacing:8px;color:${PAPER};">${escapeHtml(email.code.value)}</p>` : ''}
        </div></div>
        ${email.button ? `<table role="presentation" class="ac-btn" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0 0;">
          <tr><td class="ac-key" bgcolor="${TICKET}" style="mso-padding-alt:15px 30px;background-color:${TICKET};border:2px solid ${INK};border-radius:999px;box-shadow:4px 5px 0 #04050f;">
            <div class="ac-ink"><div class="ac-turn"><a href="${href}" style="display:inline-block;padding:15px 30px;font-family:${TEXT};font-size:17px;line-height:20px;font-weight:800;color:${INK};text-decoration:none;border-radius:999px;">${escapeHtml(email.button.label)}</a></div></div>
          </td></tr>
        </table>` : ''}
        ${after.length ? `<div style="height:26px;line-height:26px;font-size:0;">&nbsp;</div>\n        ${keep(after.map((p) => part(p, DIM, 15)).join('\n        '))}` : ''}
        ${email.fallback && email.button ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:${after.length ? 10 : 26}px;">
          <tr><td style="border-top:1px solid ${LINE};padding-top:18px;font-family:${TEXT};font-size:13px;line-height:20px;">
            <div class="ac-keep"><div class="ac-turn"><p style="margin:0 0 6px 0;color:${DIM};">Button not working? Paste this into your browser:</p>
            <p style="margin:0;font-family:${MONO};font-size:12px;line-height:18px;color:${PAPER};word-break:break-all;">${href}</p></div></div>
          </td></tr>
        </table>` : ''}
      </td></tr>
    </table>
  </td></tr>
  <tr><td class="ac-night ac-side" bgcolor="${NIGHT}" style="padding:30px 20px 44px 56px;background-color:${NIGHT};font-family:${TEXT};font-size:13px;line-height:20px;color:${DIM};">
    <div class="ac-keep"><div class="ac-turn">
    <p style="margin:0 0 10px 0;font-weight:700;color:${PAPER};">Afterclass &middot; <a href="${home}" style="color:${PAPER};text-decoration:none;">${escapeHtml(site.host)}</a></p>
    <p style="margin:0 0 10px 0;color:${DIM};">${escapeHtml(email.reason)}</p>
    <p style="margin:0;color:${DIM};">${escapeHtml(AFFILIATION)}</p>
    ${links.map((l) => `<p style="margin:10px 0 0 0;"><a href="${escapeHtml(l.href)}" style="color:${DIM};text-decoration:underline;">${escapeHtml(l.label)}</a></p>`).join('')}
    </div></div>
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
