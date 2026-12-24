// Appels vers /api/invoices (même logique que contracts-api.js).
import { session, ApiError } from './api.js';
async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = 'Bearer ' + session.token;
  let res;
  try {
    res = await fetch('/api/invoices' + path, {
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
const qs = (o) => Object.keys(o).map((k) => k + '=' + encodeURIComponent(o[k] || '')).join('&');
export const invoicesApi = {
  // renvoie { rows, totals }
  list: (status, q, client, quote) => call('?' + qs({ status, q }) + (client ? '&client=' + encodeURIComponent(client) : '') + (quote ? '&quote=' + encodeURIComponent(quote) : '')),
  // renvoie { rows, total }
  payments: (q, method, from, to) => call('/payments?' + qs({ q, method, from, to })),
  get: (id) => call('/' + id),
  create: (b) => call('', { method: 'POST', body: b }),
  fromQuote: (qid) => call('/from-quote/' + qid, { method: 'POST', body: {} }),
  update: (id, b) => call('/' + id, { method: 'PUT', body: b }),
  issue: (id) => call('/' + id + '/issue', { method: 'POST', body: {} }),
  cancel: (id, reason) => call('/' + id + '/cancel', { method: 'POST', body: { reason } }),
  addPayment: (id, b) => call('/' + id + '/payments', { method: 'POST', body: b }),
  deletePayment: (id, pid) => call('/' + id + '/payments/' + pid, { method: 'DELETE' }),
  remove: (id) => call('/' + id, { method: 'DELETE' }),
  bulkDelete: (ids) => call('/bulk', { method: 'POST', body: { ids } }),
};
