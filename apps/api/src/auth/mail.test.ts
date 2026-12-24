import { describe, expect, it } from 'vitest';
import type { CreateEmailOptions, CreateEmailResponse } from 'resend';
import { afterclassSender, LogMailTransport, MailUnavailableError, NullMailTransport, OnlyToMailTransport, onlyToSetting, parseOnlyTo, ResendMailTransport, type MailMessage, type MailTransport } from './mail.js';

class FakeResendClient {
  readonly sent: CreateEmailOptions[] = [];
  response: CreateEmailResponse = { data: { id: 'email_123' }, error: null, headers: null };

  readonly emails = {
    send: (payload: CreateEmailOptions): Promise<CreateEmailResponse> => {
      this.sent.push(payload);
      return Promise.resolve(this.response);
    },
  };
}

describe('mail transports', () => {
  it('sends verification links through Resend using the configured web base URL', async () => {
    const client = new FakeResendClient();
    const logs: string[] = [];
    const mail = new ResendMailTransport({
      client,
      baseUrl: 'https://quad-canvas-web-test.vercel.app/',
      from: 'Rutgers Quad <auth@example.edu>',
      log: (m) => logs.push(m),
    });

    await mail.sendVerificationLink('student@scarletmail.rutgers.edu', 'tok en/?');

    expect(client.sent).toHaveLength(1);
    const payload = client.sent[0];
    expect(payload).toMatchObject({
      from: 'Afterclass <auth@example.edu>',
      to: 'student@scarletmail.rutgers.edu',
      subject: 'Sign in to Afterclass',
    });
    expect(payload?.text).toContain('https://quad-canvas-web-test.vercel.app/signin/confirm?token=tok+en%2F%3F');
    expect(payload?.html).toContain('href="https://quad-canvas-web-test.vercel.app/signin/confirm?token=tok+en%2F%3F"');
    expect(logs).toEqual(['verification email submitted for *@scarletmail.rutgers.edu (resend id email_123)']);
    // Both pictures ride inside the email, named as the HTML names them.
    const attached = (payload as { attachments?: Array<{ contentId: string; filename: string }> }).attachments ?? [];
    expect(attached.map((a) => a.contentId).sort()).toEqual(['afterclass-shelf', 'afterclass-wordmark']);
    for (const a of attached) expect(payload?.html).toContain(`src="cid:${a.contentId}"`);
  });

  it('leads with the code, and keeps the link below it, for a sign-in asked from a browser', async () => {
    const client = new FakeResendClient();
    const mail = new ResendMailTransport({ client, baseUrl: 'https://afterclass.example', from: 'auth@example.edu' });
    await mail.sendVerificationLink('student@scarletmail.rutgers.edu', 'tok', '048213');
    const payload = client.sent[0];
    expect(payload?.subject).toBe('Sign in to Afterclass');
    const html = payload?.html ?? '';
    expect(html.indexOf('048213')).toBeGreaterThan(-1);
    expect(html.indexOf('048213')).toBeLessThan(html.indexOf('Or sign in with this link'));
    expect(payload?.text).toContain('https://afterclass.example/signin/confirm?token=tok');
  });

  it('sends the code alone, with no link anywhere, for a sign-in asked from the iPhone app', async () => {
    const client = new FakeResendClient();
    const mail = new ResendMailTransport({ client, baseUrl: 'https://afterclass.example', from: 'auth@example.edu' });
    await mail.sendVerificationLink('student@scarletmail.rutgers.edu', 'tok', '048213', true);
    const payload = client.sent[0];
    expect(payload?.subject).toBe('048213 is your Afterclass code');
    expect(payload?.html).toContain('048213');
    expect(payload?.text).toContain('048213');
    for (const body of [payload?.html ?? '', payload?.text ?? '']) {
      expect(body).not.toContain('signin/confirm');
      expect(body).not.toContain('tok');
      expect(body).not.toContain('this link');
    }
    // Without a code there is nothing to type, so the link stays whatever was asked.
    await mail.sendVerificationLink('student@scarletmail.rutgers.edu', 'tok2', undefined, true);
    expect(client.sent[1]?.text).toContain('signin/confirm?token=tok2');
  });

  it('always sends as Afterclass, whatever name the configured sender carries', () => {
    expect(afterclassSender('Rutgers Quad <signin@afterclass.lol>')).toBe('Afterclass <signin@afterclass.lol>');
    expect(afterclassSender('"Quad" <a@b.c>')).toBe('Afterclass <a@b.c>');
    expect(afterclassSender(' signin@afterclass.lol ')).toBe('Afterclass <signin@afterclass.lol>');
  });

  it('propagates Resend send failures without logging the token', async () => {
    const client = new FakeResendClient();
    client.response = {
      data: null,
      error: { name: 'validation_error', message: 'invalid from address', statusCode: 422 },
      headers: null,
    };
    const logs: string[] = [];
    const mail = new ResendMailTransport({
      client,
      baseUrl: 'https://quad-canvas-web-test.vercel.app',
      from: 'Rutgers Quad <auth@example.edu>',
      log: (m) => logs.push(m),
    });

    await expect(mail.sendVerificationLink('student@rutgers.edu', 'secret-token')).rejects.toThrow(
      'Resend verification email failed: invalid from address',
    );
    expect(logs.join('\n')).not.toContain('secret-token');
  });

  it('only the explicit dev logger emits the verification token', async () => {
    const logMessages: string[] = [];
    await new LogMailTransport((m) => logMessages.push(m)).sendVerificationLink('student@rutgers.edu', 'token-123');
    await expect(new NullMailTransport((m) => logMessages.push(m)).sendVerificationLink('student@rutgers.edu', 'token-456')).rejects.toBeInstanceOf(
      MailUnavailableError,
    );

    expect(logMessages[0]).toContain('token-123');
    expect(logMessages[1]).not.toContain('token-456');
  });

  it('delivers any other message as written, and never logs who it went to', async () => {
    const client = new FakeResendClient();
    const logs: string[] = [];
    const message = { to: 'student@example.edu', subject: 'Confirm your request', text: 'Open https://afterclass.example/x', html: '<p>Open</p>' };
    await new ResendMailTransport({ client, baseUrl: 'https://afterclass.example', from: 'Afterclass <mail@example.edu>', log: (m) => logs.push(m) }).send(message);
    await new LogMailTransport((m) => logs.push(m)).send(message);
    await new NullMailTransport((m) => logs.push(m)).send(message);

    expect(client.sent).toEqual([{ from: 'Afterclass <mail@example.edu>', ...message }]);
    expect(logs).toHaveLength(3);
    expect(logs.join('\n')).not.toContain('student@example.edu');
    // Only the dev transport prints the body: that is how a developer follows the link locally.
    expect(logs.map((l) => l.includes('https://afterclass.example/x'))).toEqual([false, true, false]);

    client.response = { data: null, error: { name: 'validation_error', message: 'invalid from address', statusCode: 422 }, headers: null };
    await expect(new ResendMailTransport({ client, baseUrl: 'https://afterclass.example', from: 'x' }).send(message)).rejects.toThrow('Resend email failed: invalid from address');
  });
});

describe('a site that writes to named addresses only', () => {
  class Recorder implements MailTransport {
    readonly links: string[] = [];
    readonly mails: MailMessage[] = [];
    sendVerificationLink(email: string): Promise<void> {
      this.links.push(email);
      return Promise.resolve();
    }
    send(message: MailMessage): Promise<void> {
      this.mails.push(message);
      return Promise.resolve();
    }
  }
  const letter = (to: string): MailMessage => ({ to, subject: 'Hello', text: 't', html: '<p>t</p>' });

  it('reads the setting as a list, ignoring case, spaces and anything that is not an address', () => {
    expect([...parseOnlyTo(' Owner@Example.edu , second@example.edu,,nonsense ')]).toEqual(['owner@example.edu', 'second@example.edu']);
    expect(parseOnlyTo(undefined).size).toBe(0);
    expect(parseOnlyTo('').size).toBe(0);
  });

  it('limits nothing when the setting is unset or blank, and closes mail when it names nobody', async () => {
    expect(onlyToSetting(undefined)).toBeNull();
    expect(onlyToSetting('  ')).toBeNull();
    const none = onlyToSetting('owner.example.edu');
    expect(none?.size).toBe(0);
    const inner = new Recorder();
    const mail = new OnlyToMailTransport(inner, none ?? new Set());
    await expect(mail.sendVerificationLink('owner@example.edu', 'tok')).rejects.toBeInstanceOf(MailUnavailableError);
    await mail.send(letter('owner@example.edu'));
    expect(inner.links).toEqual([]);
    expect(inner.mails).toEqual([]);
  });

  it('delivers to a named address, whatever its case', async () => {
    const inner = new Recorder();
    const mail = new OnlyToMailTransport(inner, parseOnlyTo('owner@example.edu'));
    await mail.sendVerificationLink('Owner@example.edu', 'tok');
    await mail.send(letter('owner@example.edu'));
    expect(inner.links).toEqual(['Owner@example.edu']);
    expect(inner.mails).toHaveLength(1);
  });

  it('sends nobody else a sign-in link, and says so the way a missing provider does', async () => {
    const inner = new Recorder();
    const logs: string[] = [];
    const mail = new OnlyToMailTransport(inner, parseOnlyTo('owner@example.edu'), (m) => logs.push(m));
    await expect(mail.sendVerificationLink('student@example.edu', 'secret-token')).rejects.toBeInstanceOf(MailUnavailableError);
    expect(inner.links).toEqual([]);
    expect(logs.join('\n')).not.toContain('secret-token');
    expect(logs.join('\n')).not.toContain('student@');
  });

  it('drops any other mail for anyone else without reaching the provider', async () => {
    const inner = new Recorder();
    const logs: string[] = [];
    const mail = new OnlyToMailTransport(inner, parseOnlyTo('owner@example.edu'), (m) => logs.push(m));
    await mail.send(letter('student@example.edu'));
    expect(inner.mails).toEqual([]);
    expect(logs).toEqual(['email "Hello" for *@example.edu not sent: this site only writes to the addresses in AFTERCLASS_MAIL_ONLY_TO']);
  });
});
