import type express from 'express';

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
}

export const SESSION_COOKIE_NAME = 'studystein_session';
const THIRTY_DAYS_SEC = 30 * 24 * 60 * 60;
const MAX_COOKIE_BYTES = 3800;

export function encodeSession(session: StoredSession): string {
  return Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
}

export function decodeSession(value: string | undefined | null): StoredSession | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as Partial<StoredSession>;
    if (
      typeof parsed.accessToken === 'string' && parsed.accessToken.length > 0 &&
      typeof parsed.refreshToken === 'string' && parsed.refreshToken.length > 0
    ) {
      return { accessToken: parsed.accessToken, refreshToken: parsed.refreshToken };
    }
    return null;
  } catch {
    return null;
  }
}

export function readSessionCookie(req: express.Request): StoredSession | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (name === SESSION_COOKIE_NAME) {
      return decodeSession(part.slice(separator + 1).trim());
    }
  }
  return null;
}

function cookieBase(): string {
  return `Path=/; HttpOnly; SameSite=Lax`;
}

export function sessionCookieHeader(req: express.Request, session: StoredSession): string | null {
  const encoded = encodeSession(session);
  if (encoded.length > MAX_COOKIE_BYTES) return null;
  const secure = req.secure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE_NAME}=${encoded}; ${cookieBase()}; Max-Age=${THIRTY_DAYS_SEC}${secure}`;
}

export function setSessionCookie(req: express.Request, res: express.Response, session: StoredSession): boolean {
  const header = sessionCookieHeader(req, session);
  if (!header) return false;
  res.setHeader('Set-Cookie', header);
  return true;
}

export function clearSessionCookie(res: express.Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=; ${cookieBase()}; Max-Age=0`);
}
