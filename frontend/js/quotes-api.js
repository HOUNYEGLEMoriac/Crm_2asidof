// Appels vers /api/quotes (même logique que clients-api.js).
import { session, ApiError } from './api.js';
async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = 'Bearer ' + session.token;
  let res;
  try {
    res = await fetch('/api/quotes' + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Serveur injoignable. Vérifiez votre connexion.', 0);
  }
  if (res.status === 401) {
    session.clear();
    window.dispatchEvent(new Event('auth:expired'));
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || 'Erreur inattendue', res.status);
  return data;
}
export const quotesApi = {
  list: (status, q) => call('?status=' + encodeURIComponent(status || '') + '&q=' + encodeURIComponent(q || '')),
  get: (id) => call('/' + id),
  create: (b) => call('', { method: 'POST', body: b }),
  update: (id, b) => call('/' + id, { method: 'PUT', body: b }),
  setStatus: (id, status, reason) => call('/' + id + '/status', { method: 'POST', body: { status, reason } }),
  remove: (id) => call('/' + id, { method: 'DELETE' }),
  bulkDelete: (ids) => call('/bulk', { method: 'POST', body: { ids } }),
};
