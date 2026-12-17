// Appels vers /api/calendar (même logique que api.js).
import { session, ApiError } from './api.js';

async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = 'Bearer ' + session.token;
  let res;
  try {
    res = await fetch('/api/calendar' + path, {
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

const qs = (params) => {
  const s = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  ).toString();
  return s ? '?' + s : '';
};

export const calendarApi = {
  list: (from, to, owner) => call(qs({ from, to, owner })),
  people: () => call('/people'),
  prospects: (owner) => call('/prospects' + qs({ owner })),
  create: (body) => call('', { method: 'POST', body }),
  update: (id, body) => call('/' + id, { method: 'PUT', body }),
  remove: (id) => call('/' + id, { method: 'DELETE' }),
};
