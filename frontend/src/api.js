// Thin wrapper around the REST API. All paths are relative, so the same code
// works with the Vite dev proxy and behind nginx in the container.

async function request(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
  return data;
}

export const api = {
  info: () => request('GET', '/info'),
  list: () => request('GET', '/tasks'),
  create: (title) => request('POST', '/tasks', { title }),
  setDone: (id, done) => request('PATCH', `/tasks/${id}`, { done }),
  remove: (id) => request('DELETE', `/tasks/${id}`),
};