// Appels vers /api/clients (même logique que calendar-api.js).
import { session, ApiError } from './api.js';
async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = 'Bearer ' + session.token;
  let res;
  try {
    res = await fetch('/api/clients' + path, {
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
export const clientsApi = {
  list: (status, q) => call('?status=' + encodeURIComponent(status || 'actif') + '&q=' + encodeURIComponent(q || '')),
  get: (id) => call('/' + id),
  create: (b) => call('', { method: 'POST', body: b }),
  update: (id, b) => call('/' + id, { method: 'PUT', body: b }),
  setStatus: (id, status) => call('/' + id + '/status', { method: 'POST', body: { status } }),
  duplicates: (d, exclude) => call('/duplicates?' + new URLSearchParams({
    name: d.name || '', email: d.email || '', phone: d.phone || '', whatsapp: d.whatsapp || '', exclude: exclude || '',
  }).toString()),
  byProspect: (pid) => call('/by-prospect/' + pid),
  fromProspect: (pid) => call('/from-prospect/' + pid, { method: 'POST', body: {} }),
};
