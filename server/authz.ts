import { createHash, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { resolveAuthContext, supabaseStatus, type AuthContext } from './supabase.js';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function teacherCodeMatches(supplied?: string | null, expected?: string | null): boolean {
  if (!supplied || !expected) return false;
  const suppliedHash = createHash('sha256').update(supplied).digest();
  const expectedHash = createHash('sha256').update(expected).digest();
  return timingSafeEqual(suppliedHash, expectedHash);
}

export function requireRole(...roles: AuthContext['role'][]): RequestHandler {
  return (req, res, next) => {
    if (!supabaseStatus().authEnabled) {
      if (process.env.VERCEL || process.env.NODE_ENV === 'production') {
        return res.status(503).json({ error: 'Supabase Auth is required to access this feature in production.', code: 'AUTH_NOT_CONFIGURED' });
      }
      return next();
    }

    void resolveAuthContext(req).then(auth => {
      if (!auth) return res.status(401).json({ error: 'Sign in to access this feature.', code: 'UNAUTHORIZED' });
      req.auth = auth;
      if (roles.length > 0 && !roles.includes(auth.role)) {
        return res.status(403).json({ error: 'Your account does not have permission to access this feature.', code: 'FORBIDDEN' });
      }
      return next();
    }).catch(next);
  };
}

export const requireAnyUser = requireRole();
export const requireTeacher = requireRole('teacher', 'admin');
