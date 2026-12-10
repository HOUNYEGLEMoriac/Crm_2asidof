import { api } from '../api.js';
import { renderDashboardBM } from './dashboard-bm.js';
import { renderDashboardAdmin } from './dashboard-admin.js';

function storedUser() {
  try { return JSON.parse(localStorage.getItem('crm_user')) || {}; } catch { return {}; }
}

// Aiguillage selon le rôle : admin -> vue d'ensemble, sinon -> vue personnelle
export async function renderDashboard(root) {
  let me = storedUser();
  if (!me.id || !me.role) {
    const r = await api.me();
    me = r.user || r;
  }
  if (me.role === 'admin') return renderDashboardAdmin(root, me);
  return renderDashboardBM(root, me);
}
