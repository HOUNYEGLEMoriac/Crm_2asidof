// Appels réservés à l'administration + petits utilitaires d'affichage.
async function call(method, path, body) {
  const token = localStorage.getItem('crm_token');
  const res = await fetch('/api' + path, {
    method,
    headers: Object.assign(
      { Authorization: 'Bearer ' + token },
      body !== undefined ? { 'Content-Type': 'application/json' } : {}
    ),
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.status === 401) window.dispatchEvent(new CustomEvent('auth:expired'));
  if (!res.ok) throw new Error((data && data.error) || 'Erreur ' + res.status);
  return data;
}

const qs = (o) => {
  const p = new URLSearchParams();
  Object.keys(o || {}).forEach((k) => { if (o[k] !== '' && o[k] != null) p.set(k, o[k]); });
  const s = p.toString();
  return s ? '?' + s : '';
};

export const adminApi = {
  users: () => call('GET', '/admin/users'),
  createUser: (b) => call('POST', '/auth/users', b),
  updateUser: (id, b) => call('PUT', '/admin/users/' + id, b),
  setActive: (id, active) => call('POST', '/admin/users/' + id + '/active', { active }),
  resetPassword: (id, password) => call('POST', '/admin/users/' + id + '/reset-password', password ? { password } : {}),
  activity: (params) => call('GET', '/admin/activity' + qs(params)),
  clearActivity: () => call('DELETE', '/admin/activity'),
  pending: () => call('GET', '/admin/pending'),
  overview: (range) => call('GET', '/admin/overview' + qs({ range })),
  deleteUser: (id) => call('DELETE', '/admin/users/' + id),
};

export const adminTools = {
  listProspects: (params) => call('GET', '/prospects' + qs(params)),
  bulk: (b) => call('POST', '/admin/bulk', b),
  duplicates: () => call('GET', '/admin/duplicates'),
  merge: (keep, remove) => call('POST', '/admin/merge', { keep, remove }),
  deleteRequests: () => call('GET', '/admin/delete-requests'),
  dismissRequest: (id) => call('POST', '/admin/delete-requests/' + id + '/dismiss', {}),
  settings: () => call('GET', '/admin/settings'),
  saveSettings: (b) => call('PUT', '/admin/settings', b),
  lists: () => call('GET', '/lists'),
  async exportCsv(params) {
    const res = await fetch('/api/admin/export' + qs(Object.assign({}, params, { format: 'csv' })), {
      headers: { Authorization: 'Bearer ' + localStorage.getItem('crm_token') },
    });
    if (!res.ok) throw new Error('Export impossible (erreur ' + res.status + ')');
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'prospects-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};
export function initials(name) {
  return String(name || '?').trim().split(' ').filter(Boolean).slice(0, 2)
    .map((w) => w[0].toUpperCase()).join('') || '?';
}

// SQLite renvoie « 2026-12-10 15:33:57 » en UTC : on convertit en heure locale.
export function toDate(s) {
  if (!s) return null;
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? null : d;
}
export function fmtDateTime(s) {
  const d = toDate(s);
  if (!d) return '';
  return d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
export function fmtDay(s) {
  const d = toDate(s);
  return d ? d.toLocaleDateString('fr-FR') : '';
}

export function genPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  let s = '';
  bytes.forEach((b) => { s += alphabet[b % alphabet.length]; });
  return s;
}
