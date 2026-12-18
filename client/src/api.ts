let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const response = await fetch(url, { ...init, headers });
  const data = await response.json().catch(() => ({ error: 'The server returned an unreadable response.' }));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return data as T;
}

export async function apiBlob(url: string, init?: RequestInit): Promise<Blob> {
  const headers = new Headers(init?.headers || {});
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  const response = await fetch(url, { ...init, headers });
  if (!response.ok) {
    const data = await response.json().catch(() => ({ error: `Request failed (${response.status})` }));
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  return response.blob();
}
