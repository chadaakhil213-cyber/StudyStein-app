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

function scrubMessage(text: string): string {
  return text
    .replace(/(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{20,}|gsk_[0-9A-Za-z_-]{20,}|hf_[0-9A-Za-z_-]{20,}|nvapi-[0-9A-Za-z_-]{20,}|re_[0-9A-Za-z_-]{20,}|sb_secret_[0-9A-Za-z_-]+|eyJ[0-9A-Za-z_.-]{20,})/g, '[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, '$1[REDACTED]')
    .replace(/([?&](?:key|api_key|token|access_token)=)[^&\s]+/gi, '$1[REDACTED]')
    .slice(0, 1000);
}

export function sentryConfigured(): boolean {
  return Boolean(parseDsn(process.env.SENTRY_DSN));
}

export async function captureServerError(error: unknown, context?: { route?: string; provider?: string }): Promise<void> {
  const parsed = parseDsn(process.env.SENTRY_DSN);
  if (!parsed) return;
  const err = error instanceof Error ? error : new Error(String(error));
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
        type: err.name || 'Error',
        value: scrubMessage(err.message),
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
