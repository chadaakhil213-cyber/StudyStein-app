import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, setAuthRefresher, setAuthToken } from './api';

afterEach(() => {
  vi.restoreAllMocks();
  setAuthToken(null);
  setAuthRefresher(null);
});

describe('frontend api client response handling', () => {
  it('unwraps standardized success envelopes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, data: { title: 'Gravity' }, error: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const data = await api<{ title: string }>('/api/example');
    expect(data).toEqual({ title: 'Gravity' });
  });

  it('throws ApiError with message and code for standardized failure envelopes', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({
        success: false,
        data: null,
        error: { message: 'Provider timed out.', code: 'PROVIDER_TIMEOUT' },
      }), {
        status: 504,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect(api('/api/generate', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Provider timed out.',
      status: 504,
      code: 'PROVIDER_TIMEOUT',
    });
  });

  it('never returns an unreadable HTTP 200 HTML response as success data', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<!doctype html><html><body>SPA</body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );

    await expect(api('/api/wrong')).rejects.toBeInstanceOf(ApiError);
  });

  it('gives an actionable timeout error for Vercel HTML 504 responses and handles empty bodies', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('<html><title>504 GATEWAY_TIMEOUT</title></html>', { status: 504 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }));

    await expect(api('/api/generate')).rejects.toMatchObject({
      status: 504,
      code: 'TIMEOUT',
    });
    await expect(api('/api/empty')).rejects.toMatchObject({
      status: 200,
      code: 'EMPTY_RESPONSE',
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('automatically refreshes an expired access token once on 401 and retries the request', async () => {
    setAuthToken('expired-token');
    const refresher = vi.fn(async () => 'fresh-token');
    setAuthRefresher(refresher);

    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({
        success: false,
        data: null,
        error: { message: 'Token expired', code: 'UNAUTHORIZED' },
      }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        success: true,
        data: { projects: [{ id: 'p1' }] },
        error: null,
      }), { status: 200 }));

    const result = await api<{ projects: Array<{ id: string }> }>('/api/projects');
    expect(result.projects).toEqual([{ id: 'p1' }]);
    expect(refresher).toHaveBeenCalledTimes(1);
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Authorization')).toBe('Bearer expired-token');
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get('Authorization')).toBe('Bearer fresh-token');
  });
});
