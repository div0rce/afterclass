// apps/api — cross-site request forgery defense for every state-changing request.
//
// The session cookie is SameSite=Lax, so browsers already withhold it from cross-site POSTs. This
// plugin does not rely on that alone:
//   1. A request the browser itself labels `Sec-Fetch-Site: cross-site` is refused.
//   2. A request with an `Origin` must come from a host the platform serves (the platform root, a
//      registered game subdomain, or a university host). Anything else, including `Origin: null`, is
//      refused.
//   3. A body must be JSON. HTML forms cannot send JSON without a CORS preflight, which only trusted
//      origins pass.
// Requests with no Origin and no Sec-Fetch-Site are not from a browser page (curl, server to server,
// tests); they carry no ambient cookie of a victim, so there is nothing to forge.
import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import type { dto } from '@quad/core';
import { isTrustedHost } from '@quad/config';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function originAllowed(origin: string | undefined, fetchSite: string | undefined): boolean {
  if (fetchSite === 'cross-site') return false;
  if (origin === undefined) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'https:' || url.protocol === 'http:') && isTrustedHost(url.hostname);
  } catch {
    return false; // "null" and anything unparseable
  }
}

const csrfPlugin: FastifyPluginAsync = async (app) => {
  app.addHook('onRequest', async (request, reply) => {
    if (SAFE_METHODS.has(request.method)) return;
    // The one-click unsubscribe (RFC 8058) is posted by mail apps as a form, with no origin. It needs
    // no cookie and does one thing, turn an email off for the player its signed token names, so a
    // forged request can do nothing a link in the email could not.
    if (request.method === 'POST' && request.url.split('?')[0] === '/api/v1/email/unsubscribe') return;
    const header = (name: string): string | undefined => {
      const value = request.headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    const refuse = (status: number, code: dto.ErrorCode, message: string) => {
      const body: dto.ErrorResponse = { error: { code, message, requestId: request.id } };
      return reply.status(status).send(body);
    };
    if (!originAllowed(header('origin'), header('sec-fetch-site'))) {
      return refuse(403, 'FORBIDDEN', 'Cross-site request refused.');
    }
    const contentType = header('content-type');
    if (contentType !== undefined && !contentType.toLowerCase().startsWith('application/json')) {
      return refuse(415, 'VALIDATION_ERROR', 'Request body must be JSON.');
    }
  });
};

export default fp(csrfPlugin, { name: 'csrf' });
