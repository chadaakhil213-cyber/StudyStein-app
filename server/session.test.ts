import { describe, expect, it } from 'vitest';
import type express from 'express';
import {
  SESSION_COOKIE_NAME,
  decodeSession,
  encodeSession,
  readSessionCookie,
  sessionCookieHeader,
} from './session.js';

const session = { accessToken: 'access-abc', refreshToken: 'refresh-xyz' };

describe('session cookie helpers', () => {
  it('round-trips a session through encode/decode', () => {
    expect(decodeSession(encodeSession(session))).toEqual(session);
  });

  it('rejects malformed or incomplete cookie values', () => {
    expect(decodeSession(undefined)).toBeNull();
    expect(decodeSession('not-base64!!')).toBeNull();
    expect(decodeSession(Buffer.from('{"accessToken":"only"}').toString('base64url'))).toBeNull();
    expect(decodeSession(Buffer.from('{}').toString('base64url'))).toBeNull();
  });

  it('reads the session cookie from a request cookie header', () => {
    const req = {
      headers: { cookie: `other=1; ${SESSION_COOKIE_NAME}=${encodeSession(session)}; theme=dark` },
    } as express.Request;
    expect(readSessionCookie(req)).toEqual(session);
  });

  it('returns null when the cookie is absent or invalid', () => {
    expect(readSessionCookie({ headers: {} } as express.Request)).toBeNull();
    expect(readSessionCookie({ headers: { cookie: `${SESSION_COOKIE_NAME}=garbage` } } as express.Request)).toBeNull();
  });

  it('builds an httpOnly SameSite=Lax cookie with a max age', () => {
    const req = { secure: false, headers: {} } as express.Request;
    const header = sessionCookieHeader(req, session);
    expect(header).toBeTruthy();
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Max-Age=');
    expect(header).not.toContain('Secure');
  });

  it('marks the cookie Secure for secure requests', () => {
    const req = { secure: true, headers: {} } as express.Request;
    expect(sessionCookieHeader(req, session)).toContain('Secure');
  });
});
