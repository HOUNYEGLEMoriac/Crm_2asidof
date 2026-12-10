import { api } from '../api.js';
import { esc, toast } from '../utils.js';
import { adminApi, initials, fmtDay } from '../admin-api.js';
import { rejectDialog } from './validation.js';

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const monthLabel = (m) => MONTHS[Number(String(m).slice(5, 7)) - 1] || m;
const RANGES = [['7', '7 jours'], ['30', '30 jours'], ['12m', '12 mois']];
const QUAL = [['VALIDE', 'Validés', '#24C402'], ['A_VERIFIER', 'À vérifier', '#F5A524'], ['REJETE', 'Rejetés', '#E5484D']];
const WEB = [
  ['FONCTIONNEL', 'Site actif', '#24C402'],
  ['OBSOLETE', 'Site obsolète', '#F5A524'],
  ['INEXISTANT', 'Aucun site', '#E5484D'],
  ['EN_CONSTRUCTION', 'En construction', '#3B82F6'],
  ['INCONNU', 'Inconnu', '#8A9885'],
];
const WEB_LABEL = Object.fromEntries(WEB.map((w) => [w[0], w[1]]));
const WEB_CLASS = { INEXISTANT: 'vq-s-bad', OBSOLETE: 'vq-s-warn', FONCTIONNEL: 'vq-s-ok', EN_CONSTRUCTION: 'vq-s-info', INCONNU: 'vq-s-neutral' };

function donut(q) {
  const total = q.VALIDE + q.REJETE + q.A_VERIFIER;
  let offset = 25;
  const segs = total
    ? QUAL.map((x) => {
        const v = (q[x[0]] / total) * 100;
        const s = '<circle cx="21" cy="21" r="15.9155" fill="none" stroke="' + x[2] + '" stroke-width="6" stroke-dasharray="' + v + ' ' + (100 - v) + '" stroke-dashoffset="' + offset + '"/>';
        offset -= v;
        return s;
      }).join('')
    : '';
  return '<svg class="gd-donut" viewBox="0 0 42 42" role="img" aria-label="Répartition par statut">' +
    '<circle cx="21" cy="21" r="15.9155" fill="none" stroke="#E9EEE6" stroke-width="6"/>' + segs +
    '<text x="21" y="22.5" text-anchor="middle" font-size="7" font-weight="700" fill="#0A1008" font-family="Sora, Inter, sans-serif">' + total + '</text>' +
    '<text x="21" y="28" text-anchor="middle" font-size="2.8" fill="#56664F" font-family="Inter, sans-serif">prospects</text></svg>';
}

function lineChart(pm) {
  const W = 600, H = 200, P = 16;
  const max = Math.max(1, ...pm.map((x) => x.n));
  const pts = pm.map((x, i) => [(i + 0.5) * (W / pm.length), H - P - (x.n / max) * (H - 2 * P)]);
  const line = pts.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
  const area = pts[0][0].toFixed(1) + ',' + H + ' ' + line + ' ' + pts[pts.length - 1][0].toFixed(1) + ',' + H;
  const grid = [0, 0.5, 1].map((t) => '<line x1="0" x2="' + W + '" y1="' + (H - P - t * (H - 2 * P)) + '" y2="' + (H - P - t * (H - 2 * P)) + '" stroke="#E3EADF" stroke-width="1"/>').join('');
  const dots = pts.map((p, i) => '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4.5" fill="#fff" stroke="#157A00" stroke-width="2.5"><title>' + monthLabel(pm[i].m) + ' : ' + pm[i].n + '</title></circle>').join('');
  return '<svg class="gd-line" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Évolution sur 12 mois">' + grid +
    '<polygon points="' + area + '" fill="rgba(36,196,2,.14)"/>' +
    '<polyline points="' + line + '" fill="none" stroke="#24C402" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>' + dots + '</svg>' +
    '<div class="gd-months">' + pm.map((x) => '<span>' + esc(monthLabel(x.m)) + '</span>').join('') + '</div>';
}

const kpi = (cls, label, value, sub) =>
  '<div class="gd-kpi ' + cls + '"><span class="gd-kpi-l">' + esc(label) + '</span><strong>' + esc(String(value)) + '</strong><small>' + esc(sub) + '</small></div>';

export async function renderDashboardAdmin(root) {
  let range = '30';
  let busy = false;

  async function draw() {
    const [o, pend] = await Promise.all([
      adminApi.overview(range),
      api.prospects.list({ status: 'A_VERIFIER', sort: 'created_at', order: 'asc', limit: 5 }).catch(() => null),
    ]);
    const rows = pend ? (Array.isArray(pend) ? pend : pend.data || []) : [];
    const maxS = Math.max(1, ...o.perBm.map((u) => u.saisis));
    const bar = (n, cls) => '<div class="gd-track"><span class="gd-fill ' + cls + '" style="width:' + (n ? Math.max(2, (n / maxS) * 100) : 0) + '%"></span><em>' + n + '</em></div>';
    const wTotal = Math.max(1, Object.values(o.website).reduce((a, b) => a + b, 0));
    const pills = (list) => list.length
      ? list.map((s) => '<li><span>' + esc(s.name) + '</span><b>' + s.pct + ' %</b></li>').join('')
      : '<li class="muted">Aucune donnée sur la période.</li>';

    root.innerHTML = `
      <div class="gd">
        <div class="gd-bar">
          <div class="gd-seg" role="group" aria-label="Période">
            ${RANGES.map((r) => '<button type="button" data-range="' + r[0] + '" class="' + (r[0] === range ? 'active' : '') + '">' + r[1] + '</button>').join('')}
          </div>
          <span class="gd-note">Les cinq indicateurs, statuts, sites, performances et classements portent sur les fiches créées pendant la période.</span>
        </div>

        ${o.pending ? `<div class="gd-banner"><span><b>${o.pending}</b> prospect${o.pending > 1 ? 's' : ''} en attente de validation</span><a class="btn btn-primary" href="#/validation">Traiter</a></div>` : ''}

        <div class="gd-kpis">
          ${kpi('gd-kpi-dark', 'Total prospects', o.rangeTotal, 'Créés sur la période')}
          ${kpi('', 'Taux de validation', o.validationRate + ' %', 'Sur la période')}
          ${kpi('', 'À vérifier', o.rangePending, 'Sur la période')}
          ${kpi('', 'Business Managers actifs', o.rangeActiveBms, 'Ont saisi sur la période')}
          ${kpi('', 'Validés', o.rangeValides, 'Sur la période')}
        </div>

        <div class="gd-grid">
          <section class="gd-card gd-span2"><h2>Performance par Business Manager</h2>
            <div class="gd-legend"><span><i style="background:#0A1008"></i>Saisis</span><span><i style="background:#24C402"></i>Validés</span></div>
            ${o.perBm.length ? o.perBm.map((u) => `
              <div class="gd-perf"><span class="gd-perf-n">${esc(u.name)}${u.active ? '' : ' <small>(désactivé)</small>'}</span>
                <div>${bar(u.saisis, 'gd-dark')}${bar(u.valides, 'gd-green')}</div></div>`).join('') : '<p class="muted">Aucune donnée sur la période.</p>'}
          </section>

          <section class="gd-card"><h2>Répartition par statut</h2>
            <div class="gd-donut-wrap">${donut(o.qualification)}
              <ul class="gd-keys">${QUAL.map((x) => '<li><i style="background:' + x[2] + '"></i>' + x[1] + '<b>' + o.qualification[x[0]] + '</b></li>').join('')}</ul></div>
          </section>

          <section class="gd-card gd-span2"><h2>Évolution des prospects <small>12 derniers mois</small></h2>
            ${lineChart(o.perMonth)}
          </section>

          <section class="gd-card"><h2>Situation des sites web</h2>
            ${WEB.map((w) => '<div class="gd-site"><span>' + w[1] + '</span><div class="gd-track"><span class="gd-fill" style="width:' + (o.website[w[0]] ? Math.max(2, (o.website[w[0]] / wTotal) * 100) : 0) + '%;background:' + w[2] + '"></span><em>' + o.website[w[0]] + '</em></div></div>').join('')}
            ${o.noSite ? '<a class="gd-opp" href="#/prospects?website=INEXISTANT">' + o.noSite + ' entreprise' + (o.noSite > 1 ? 's' : '') + ' sans site web : voir les opportunités →</a>' : ''}
          </section>

          <section class="gd-card gd-span2 gd-pending-card"><h2>Prospects en attente de validation
              <a class="gd-all" href="#/validation">Tout voir</a></h2>
            ${rows.length ? `<div class="gd-scroll"><table class="gd-table"><thead><tr><th>Entreprise</th><th>Responsable</th><th>Date</th><th>Site</th><th class="gd-r">Actions</th></tr></thead><tbody>
              ${rows.map((p) => `<tr><td><a href="#/prospects/${p.id}"><strong>${esc(p.company_name)}</strong></a></td><td>${esc(p.owner_name || '—')}</td><td>${esc(fmtDay(p.created_at))}</td>
                <td><span class="vq-site ${WEB_CLASS[p.website_status] || 'vq-s-neutral'}">${esc(WEB_LABEL[p.website_status] || '')}</span></td>
                <td class="gd-r gd-act"><button type="button" class="gd-ok" data-act="validate" data-id="${p.id}">Valider</button><button type="button" class="gd-ko" data-act="reject" data-id="${p.id}" data-name="${esc(p.company_name)}">Rejeter</button></td></tr>`).join('')}
            </tbody></table></div>` : '<p class="muted">Aucune fiche en attente : tout est traité.</p>'}
          </section>

          <section class="gd-card"><h2>Classement des Business Managers</h2>
            <ol class="gd-rank">${o.perBm.length ? o.perBm.slice(0, 5).map((u, i) => `
              <li><span class="gd-pos">${i + 1}</span><span class="gd-av">${esc(initials(u.name))}</span>
                <span class="gd-rank-n"><strong>${esc(u.name)}</strong><small>${u.valides} validé${u.valides > 1 ? 's' : ''} sur ${u.saisis}</small></span>
                <b>${u.taux} %</b></li>`).join('') : '<li class="muted">Aucune donnée.</li>'}</ol>
          </section>

          <section class="gd-card"><h2>Top secteurs</h2><ul class="gd-top">${pills(o.topSectors)}</ul></section>
          <section class="gd-card"><h2>Top villes</h2><ul class="gd-top">${pills(o.topCities)}</ul></section>
        </div>
      </div>`;
  }

  async function safeDraw() {
    try { await draw(); } catch (err) { toast(err.message, 'error'); }
  }

  root.addEventListener('click', async (e) => {
    const r = e.target.closest('[data-range]');
    if (r) {
      if (r.dataset.range === range) return;
      range = r.dataset.range;
      await safeDraw();
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b || busy) return;
    const id = Number(b.dataset.id);
    busy = true;
    try {
      if (b.dataset.act === 'validate') {
        await api.prospects.update(id, { qualification_status: 'VALIDE' });
        toast('Fiche validée');
      } else {
        const reason = await rejectDialog(b.dataset.name || 'cette fiche');
        if (!reason) { busy = false; return; }
        await api.prospects.update(id, { qualification_status: 'REJETE' });
        try { await api.prospects.addComment(id, 'Motif de rejet : ' + reason); toast('Fiche rejetée'); }
        catch (e2) { toast('Fiche rejetée, mais le motif n’a pas pu être enregistré', 'error'); }
      }
      window.dispatchEvent(new Event('pending:refresh'));
      await safeDraw();
    } catch (err) {
      toast(err.message, 'error');
    }
    busy = false;
  });

  await draw();
}
