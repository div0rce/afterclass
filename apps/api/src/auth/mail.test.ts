import { describe, expect, it } from 'vitest';
import type { CreateEmailOptions, CreateEmailResponse } from 'resend';
import { afterclassSender, LogMailTransport, MailUnavailableError, NullMailTransport, ResendMailTransport } from './mail.js';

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
