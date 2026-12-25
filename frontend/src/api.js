const TOKEN_KEY = 'foodbridge_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (token) =>
  token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY);

export const IS_DEMO = import.meta.env.VITE_DEMO === 'true';

/** Send a request to the Express API, or, in the GitHub Pages demo, to the same routes running in the browser. */
async function send(path, method, body, token) {
  const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  // Written out in full (not IS_DEMO) so the normal build drops the demo code entirely.
  if (import.meta.env.VITE_DEMO === 'true') {
    const { handle } = await import('./demo/backend.js');
    // Round-trip through JSON so the demo behaves like a real network call.
    const { status, data } = await handle({ method, url: `/api${path}`, headers, body: body ? JSON.parse(JSON.stringify(body)) : undefined });
    return { ok: status < 400, status, data: JSON.parse(JSON.stringify(data ?? {})) };
  }
  const res = await fetch(`/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

/** Call the backend. Throws an Error carrying the server's message when the request fails. */
export async function api(path, { method = 'GET', body } = {}) {
  const res = await send(path, method, body, getToken());
  const data = res.data;
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
