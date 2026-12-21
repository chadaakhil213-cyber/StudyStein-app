let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

let refreshPromise: Promise<boolean> | null = null;

// The server persists the session in an httpOnly cookie. When an access token
// expires mid-session, refresh once via the cookie and retry the request once.
function tryRefreshSession(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', { method: 'POST' })
      .then(async response => {
        if (!response.ok) return false;
        const data = await response.json().catch(() => null) as { accessToken?: string } | null;
        if (data?.accessToken) setAuthToken(data.accessToken);
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

function buildHeaders(init?: RequestInit): Headers {
  const headers = new Headers(init?.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  return headers;
}

async function request(url: string, init?: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, headers: buildHeaders(init) });
  if (response.status === 401 && !url.startsWith('/api/auth/')) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return fetch(url, { ...init, headers: buildHeaders(init) });
    }
    setAuthToken(null);
  }
  return response;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await request(url, init);
  const data = await response.json().catch(() => ({ error: 'The server returned an unreadable response.' }));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return data as T;
}

export async function apiBlob(url: string, init?: RequestInit): Promise<Blob> {
  const response = await request(url, init);
  if (!response.ok) {
    const data = await response.json().catch(() => ({ error: `Request failed (${response.status})` }));
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return response.blob();
}
