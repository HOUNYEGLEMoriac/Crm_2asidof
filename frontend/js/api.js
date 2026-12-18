// Seul fichier qui communique avec le backend.
const TOKEN_KEY = 'crm_token';
const USER_KEY = 'crm_user';

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

export const session = {
  get token() { return localStorage.getItem(TOKEN_KEY); },
  get user() {
    try { return JSON.parse(localStorage.getItem(USER_KEY)); } catch { return null; }
  },
  save(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
};

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (session.token) headers.Authorization = `Bearer ${session.token}`;

  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Serveur injoignable. Vérifiez votre connexion.', 0);
  }

  if (res.status === 401 && path !== '/auth/login') {
    session.clear();
    window.dispatchEvent(new Event('auth:expired'));
  }
  if (res.status === 204) return null;

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error || 'Erreur inattendue', res.status);
  return data;
}

export async function downloadCsv(path) {
  const headers = {};
  if (session.token) headers.Authorization = `Bearer ${session.token}`;
  let res;
  try {
    res = await fetch(`/api${path}`, { headers });
  } catch {
    throw new ApiError('Serveur injoignable.', 0);
  }
  if (res.status === 401) {
    session.clear();
    window.dispatchEvent(new Event('auth:expired'));
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(data.error || 'Erreur de téléchargement', res.status);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const disp = res.headers.get('Content-Disposition') || '';
  const m = /filename="([^"]+)"/.exec(disp);
  a.download = m ? m[1] : 'export.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const query = (params = {}) => {
  const qs = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
  ).toString();
  return qs ? `?${qs}` : '';
};

export const api = {
  login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
  me: () => request('/auth/me'),
  users: () => request('/auth/users'),
  createUser: (body) => request('/auth/users', { method: 'POST', body }),
  stats: (owner) => request(owner ? '/stats?owner=' + encodeURIComponent(owner) : '/stats'),
  account: {
    get: () => request('/account'),
    update: (body) => request('/account', { method: 'PUT', body }),
    password: (current, next) => request('/account/password', { method: 'PUT', body: { current, next } }),
  },
  notifications: {
    list: () => request('/notifications'),
    read: (id) => request('/notifications/' + id + '/read', { method: 'POST' }),
    readAll: () => request('/notifications/read-all', { method: 'POST' }),
  },
  prospects: {
    list: (params) => request(`/prospects${query(params)}`),
    facets: () => request('/prospects/facets'),
    duplicates: (phone, exclude, name, city) => request(`/prospects/duplicates${query({ phone, exclude, name, city })}`),
    get: (id) => request(`/prospects/${id}`),
    create: (body) => request('/prospects', { method: 'POST', body }),
    update: (id, body) => request(`/prospects/${id}`, { method: 'PUT', body }),
    remove: (id) => request(`/prospects/${id}`, { method: 'DELETE' }),
    addComment: (id, content) => request(`/prospects/${id}/comments`, { method: 'POST', body: { content } }),
    removeComment: (id, cid) => request(`/prospects/${id}/comments/${cid}`, { method: 'DELETE' }),
  },
};
