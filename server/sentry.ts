import { randomUUID } from 'node:crypto';

interface ParsedDsn {
  endpoint: string;
  key: string;
}

function parseDsn(dsn: string | undefined): ParsedDsn | null {
  if (!dsn) return null;
  try {
    const url = new URL(dsn.trim());
    const key = url.username;
    const projectId = url.pathname.replace(/^\/+/, '').split('/')[0];
    if (!key || !projectId) return null;
    return {
      endpoint: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
      key,
    };
  } catch {
    return null;
  }
}

export function sentryConfigured(): boolean {
  return Boolean(parseDsn(process.env.SENTRY_DSN));
}

export async function captureServerError(_error: unknown, context?: { route?: string; provider?: string }): Promise<void> {
  const parsed = parseDsn(process.env.SENTRY_DSN);
  if (!parsed) return;
  const eventId = randomUUID().replace(/-/g, '');
  const now = new Date().toISOString();
  const header = JSON.stringify({
    event_id: eventId,
    sent_at: now,
    dsn: process.env.SENTRY_DSN,
  });
  const itemHeader = JSON.stringify({ type: 'event' });
  const payload = JSON.stringify({
    event_id: eventId,
    timestamp: Math.floor(Date.now() / 1000),
    platform: 'node',
    level: 'error',
    environment: process.env.NODE_ENV || 'development',
    tags: {
      service: 'studystein-api',
      ...(context?.route ? { route: context.route } : {}),
      ...(context?.provider ? { provider: context.provider } : {}),
    },
    exception: {
      values: [{
        type: 'ServerError',
        value: 'A server operation failed.',
      }],
    },
  });

  try {
    await fetch(parsed.endpoint, {
      method: 'POST',
      signal: AbortSignal.timeout(3000),
      headers: {
        'content-type': 'application/x-sentry-envelope',
        'x-sentry-auth': `Sentry sentry_version=7, sentry_key=${parsed.key}, sentry_client=studystein/1.0`,
      },
      body: `${header}\n${itemHeader}\n${payload}\n`,
    });
  } catch {
    // Monitoring must never break application flow.
  }
}
