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
  it('sets the message in the Afterclass frame, art served by the site', () => {
    const { html } = renderEmail(email);
    expect(html).toContain('src="https://afterclass.example/mail/wordmark.png"');
    expect(html).toContain('src="https://afterclass.example/mail/shelf.png"');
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
});
