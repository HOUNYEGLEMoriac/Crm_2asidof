import { api } from '../api.js';
import { drawDashboard } from './dashboard-core.js';

// Tableau de bord du Business Manager : uniquement ses propres prospects
export async function renderDashboardBM(root, me) {
  const [stats, listRes] = await Promise.all([
    api.stats(me.id),
    api.prospects
      .list({ status: 'A_VERIFIER', owner: me.id, sort: 'created_at', order: 'asc', limit: 5 })
      .catch(() => null),
  ]);
  drawDashboard(root, {
    stats,
    listRes,
    totalLabel: 'Mes prospects',
    showOwner: false,
    allLink: `#/prospects?status=A_VERIFIER&owner=${me.id}`,
  });
}
