import { describe, expect, it } from 'vitest';
import { renderEmail } from './email-layout.js';

const email = {
  siteUrl: 'https://afterclass.example',
  subject: 'Sign in to Afterclass',
  preheader: 'Your sign-in link.',
  heading: 'Sign in to Afterclass',
  lead: ['Use this <link>.'],
  button: { label: 'Sign in', href: 'https://afterclass.example/signin/confirm?token=a&b="c"' },
  after: ['It works once.', { label: 'Stop it', href: 'https://afterclass.example/stop' }],
  fallback: true,
  reason: 'Someone asked.',
  footerLinks: [{ label: 'Unsubscribe', href: 'https://afterclass.example/u' }],
};

describe('renderEmail', () => {
  it('sets the message in the Afterclass frame, art carried inside the email', () => {
    const { html } = renderEmail(email);
    expect(html).toContain('src="cid:afterclass-wordmark"');
    expect(html).toContain('src="cid:afterclass-shelf"');
    expect(html).toContain('<title>Sign in to Afterclass</title>');
    expect(html).toContain('Your sign-in link.');
    expect(html).toContain('Use this &lt;link&gt;.');
    // The button and the fallback carry the same escaped address.
    expect(html.match(/https:\/\/afterclass\.example\/signin\/confirm\?token=a&amp;b=&quot;c&quot;/g)).toHaveLength(2);
    expect(html).toContain('href="https://afterclass.example/stop"');
    expect(html).toContain('href="https://afterclass.example/u"');
  });

  it('never names anything but Afterclass', () => {
    const { html, text } = renderEmail(email);
    expect(`${html}\n${text}`).not.toMatch(/quad/i);
  });

  it('gives clients without HTML every line and every link', () => {
    const { text } = renderEmail(email);
    for (const line of ['Sign in to Afterclass', 'Use this <link>.', 'It works once.', 'Someone asked.']) expect(text).toContain(line);
    expect(text).toContain('Sign in: https://afterclass.example/signin/confirm?token=a&b="c"');
    expect(text).toContain('Stop it: https://afterclass.example/stop');
    expect(text).toContain('Unsubscribe: https://afterclass.example/u');
  });

  it('leaves out the fallback address when asked to', () => {
    const { html } = renderEmail({ ...email, fallback: false });
    expect(html).not.toContain('Button not working?');
  });

  it('shows a code to type, in the HTML and the plain text, only when one is given', () => {
    const withCode = renderEmail({ ...email, code: { label: 'Or type this code', value: '048213' } });
    expect(withCode.html).toContain('048213');
    expect(withCode.html).toContain('Or type this code');
    expect(withCode.text).toContain('Or type this code: 048213');
    expect(renderEmail(email).html).not.toContain('Or type this code');
    // The code comes before the button, and an email can have no button at all.
    expect(withCode.html.indexOf('048213')).toBeLessThan(withCode.html.indexOf('class="ac-btn"'));
    const { button: _button, ...rest } = email;
    void _button;
    const codeOnly = renderEmail({ ...rest, code: { value: '048213' } });
    expect(codeOnly.html).toContain('048213');
    expect(codeOnly.html).not.toContain('<table role="presentation" class="ac-btn"');
    expect(codeOnly.html).not.toContain('Button not working');
    expect(codeOnly.text).toContain('048213');
  });

  it('asks for no typeface a mail app would have to load', () => {
    const { html } = renderEmail({ ...email, code: { value: '048213' } });
    const faces = [...html.matchAll(/font-family:([^;]+);/g)].map((m) => m[1] ?? '');
    expect(faces.length).toBeGreaterThan(5);
    for (const face of faces) expect(face).not.toMatch(/Dela|Figtree|Press Start|League/);
    expect(new Set(faces).size, 'one face for words, one for a pasted address').toBe(2);
  });

  describe("in Gmail's dark mode on an iPhone, which turns every color over", () => {
    const { html } = renderEmail({ ...email, code: { value: '048213' } });
    const body = html.slice(html.indexOf('<body'));

    it('every dark surface is also painted as a picture, which Gmail leaves alone', () => {
      const surfaces = [...body.matchAll(/<[a-z]+\b[^>]*background-color:(#0b0e24|#141838)[^>]*>/g)];
      expect(surfaces.length).toBeGreaterThan(5);
      for (const [tag, color] of surfaces) expect(tag, tag).toMatch(color === '#0b0e24' ? /class="[^"]*\bac-night\b/ : /class="[^"]*\bac-deck\b/);
      expect(html).toContain('u + .body .ac-night { background-image: linear-gradient(#0b0e24, #0b0e24)');
      expect(html).toContain('u + .body .ac-deck { background-image: linear-gradient(#141838, #141838)');
      expect(body).toMatch(/^<body class="body /);
    });

    it('every word sits in the boxes that turn its color back', () => {
      // Walk the tags: the first line of the body is the hidden preview line, which nobody reads there.
      const open: string[] = [];
      const loose: string[] = [];
      for (const [, close, tag, attrs = '', words = ''] of body.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([a-z0-9]+)\b([^>]*)>([^<]*)/g)) {
        if (close) open.pop();
        else if (tag !== 'img') open.push(/class="([^"]*)"/.exec(attrs)?.[1] ?? (attrs.includes('display:none') ? 'hidden' : ''));
        const text = words.replace(/&nbsp;|\s/g, '');
        const inside = open.join(' ');
        if (text && !/hidden/.test(inside) && !/\bac-(keep|ink)\b.*\bac-turn\b/.test(inside)) loose.push(text);
      }
      expect(loose).toEqual([]);
    });
  });
});
