import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureServerError } from './sentry.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('Sentry error reporting', () => {
  it('sends route metadata without forwarding exception text or personal data', async () => {
    vi.stubEnv('SENTRY_DSN', 'https://public-key@sentry.example/123');
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    await captureServerError(new Error('student@example.test Bearer sensitive-token'));

    const envelope = String(fetchMock.mock.calls[0][1]?.body).split('\n');
    const event = JSON.parse(envelope[2]) as {
      exception: { values: Array<{ type: string; value: string }> };
    };
    expect(event.exception.values).toEqual([{
      type: 'ServerError',
      value: 'A server operation failed.',
    }]);
    expect(envelope[2]).not.toContain('student@example.test');
    expect(envelope[2]).not.toContain('sensitive-token');
  });
});
