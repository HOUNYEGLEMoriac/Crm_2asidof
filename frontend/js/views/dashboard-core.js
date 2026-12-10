import { esc, QUAL_LABELS, WEB_LABELS, formatDate } from '../utils.js';

const ICONS = {
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  check: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  x: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6M9 9l6 6"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  arrow: '<path d="M5 12h14M12 5l7 7-7 7"/>',
};
export const ico = (k) =>
  `<svg class="ap-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

const QUAL_TONE = { VALIDE: 'ok', A_VERIFIER: 'warn', REJETE: 'bad' };
const QUAL_ICON = { VALIDE: 'check', A_VERIFIER: 'clock', REJETE: 'x' };
const QUAL_COLOR = { VALIDE: '#24C402', A_VERIFIER: '#F5B301', REJETE: '#C62828' };
const WEB_TONE = { FONCTIONNEL: 'ok', EN_CONSTRUCTION: 'warn', OBSOLETE: 'warn', INEXISTANT: 'bad', INCONNU: 'mute' };

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dm = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
export const pct = (n, t) => (t ? (Math.round((n / t) * 1000) / 10).toFixed(1).replace('.', ',') : '0,0') + ' %';

function lastDays(n) {
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    out.push(d);
  }
  return out;
}

const qualPill = (v) =>
  `<span class="ap-pill ap-pill-${QUAL_TONE[v] || 'mute'}">${QUAL_ICON[v] ? ico(QUAL_ICON[v]) : ''}${esc(QUAL_LABELS[v] || v || '—')}</span>`;
const sitePill = (v) =>
  `<span class="ap-pill ap-pill-${WEB_TONE[v] || 'mute'}">${esc(WEB_LABELS[v] || v || '—')}</span>`;

function donut(q, total) {
  let acc = 0;
  const segs = total
    ? ['VALIDE', 'A_VERIFIER', 'REJETE'].map((k) => {
        const p = ((q[k] || 0) / total) * 100;
        const s = `<circle cx="70" cy="70" r="54" pathLength="100" fill="none" stroke="${QUAL_COLOR[k]}" stroke-width="16" stroke-dasharray="${p} ${100 - p}" stroke-dashoffset="${-acc}" transform="rotate(-90 70 70)"/>`;
        acc += p;
        return s;
      }).join('')
    : '';
  return `<svg viewBox="0 0 140 140" role="img" aria-label="Répartition par statut">
    <circle class="ap-ring" cx="70" cy="70" r="54" fill="none" stroke-width="16"/>${segs}</svg>`;
}

function chartSvg(series) {
  const W = 640, H = 260, L = 34, R = 14, T = 14, B = 30;
  const iw = W - L - R, ih = H - T - B;
  const peak = Math.max(0, ...series.map((s) => s.n));
  const top = peak <= 4 ? 4 : Math.ceil(peak / 4) * 4;
  const x = (i) => (L + (series.length > 1 ? (i * iw) / (series.length - 1) : iw / 2)).toFixed(1);
  const y = (v) => (T + ih - (v / top) * ih).toFixed(1);
  const grid = [0, 1, 2, 3, 4].map((k) => {
    const v = (top * k) / 4;
    return `<line class="ap-grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>
            <text class="ap-axis" x="${L - 8}" y="${Number(y(v)) + 4}" text-anchor="end">${v}</text>`;
  }).join('');
  const pts = series.map((s, i) => `${x(i)},${y(s.n)}`);
  const line = 'M' + pts.join(' L');
  const area = `${line} L${x(series.length - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const step = series.length <= 7 ? 1 : 5;
  const labels = series.map((s, i) =>
    (series.length - 1 - i) % step === 0
      ? `<text class="ap-axis" x="${x(i)}" y="${H - 8}" text-anchor="middle">${dm(s.d)}</text>` : ''
  ).join('');
  const dots = series.length <= 14
    ? series.map((s, i) => `<circle class="ap-pt" cx="${x(i)}" cy="${y(s.n)}" r="4.5"><title>${dm(s.d)} : ${s.n} prospect(s)</title></circle>`).join('')
    : '';
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Prospects ajoutés par jour">
    <defs><linearGradient id="apArea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#24C402" stop-opacity=".28"/><stop offset="1" stop-color="#24C402" stop-opacity="0"/>
    </linearGradient></defs>
    ${grid}<path d="${area}" fill="url(#apArea)"/><path class="ap-line" d="${line}"/>${dots}${labels}</svg>`;
}

const asRows = (r) => (Array.isArray(r) ? r : (r && (r.data || r.prospects || r.items || r.rows)) || []);
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
function monthlyHtml(list) {
  const map = {};
  (list || []).forEach((r) => { map[r.m] = r.n; });
  const now = new Date();
  now.setDate(1);
  now.setHours(12, 0, 0, 0);
  const items = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now);
    d.setMonth(now.getMonth() - i);
    const key = d.getFullYear() + '-' + pad(d.getMonth() + 1);
    items.push({ label: MONTHS[d.getMonth()], n: map[key] || 0, current: i === 0 });
  }
  const max = Math.max(1, ...items.map((x) => x.n));
  const total = items.reduce((a, b) => a + b.n, 0);
  const cols = items.map((x) =>
    '<div class="mo-col"><span class="mo-n">' + x.n + '</span>' +
    '<div class="mo-track"><div class="mo-bar' + (x.current ? ' is-now' : '') + '" style="height:' + Math.round((x.n / max) * 100) + '%"></div></div>' +
    '<span class="mo-l">' + x.label + '</span></div>'
  ).join('');
  return '<section class="ap-card ap-block"><div class="ap-card-head"><h2>Évolution mensuelle</h2>' +
    '<span class="ap-meta">' + total + ' prospect(s) sur 6 mois</span></div>' +
    '<div class="mo-chart" role="img" aria-label="Prospects ajoutés par mois">' + cols + '</div></section>';
}

/*
  Dessine le tableau de bord. Options :
  stats, listRes (null si échec), totalLabel, showOwner (colonne Responsable),
  allLink, extraHtml (bloc supplémentaire), subtitle
*/
export function drawDashboard(root, o) {
  const stats = o.stats || {};
  const total = stats.total || 0;
  const q = stats.qualification || {};
  const web = stats.website || {};
  const showOwner = Boolean(o.showOwner);

  const perDay = {};
  (stats.perDay || []).forEach((d) => { perDay[d.day] = d.n; });
  const seriesOf = (n) => lastDays(n).map((d) => ({ d, n: perDay[dayKey(d)] || 0 }));
  const sum = (s) => s.reduce((a, b) => a + b.n, 0);
  const week = sum(seriesOf(7));

  const kpi = (label, value, note, tone, ic) => `
    <div class="ap-card ap-kpi">
      <div class="ap-kpi-top"><span>${label}</span><span class="ap-ic ap-ic-${tone}">${ico(ic)}</span></div>
      <div class="ap-kpi-val"><strong>${value}</strong><small class="ap-note-${tone}">${note}</small></div>
    </div>`;

  const legend = ['VALIDE', 'A_VERIFIER', 'REJETE'].map((k) => `
    <li><span class="ap-dot" style="background:${QUAL_COLOR[k]}"></span>
      <span>${esc(QUAL_LABELS[k])} (${q[k] || 0})</span><b>${pct(q[k] || 0, total)}</b></li>`).join('');

  const listFailed = o.listRes === null;
  const rows = listFailed ? [] : asRows(o.listRes).slice(0, 5);

  const tableBody = rows.map((p) => `
    <tr>
      <td>${esc(p.company_name)}</td>
      <td class="ap-dim">${esc(p.sector || '—')}</td>
      <td>${esc(showOwner ? (p.owner_name || '—') : (p.contact_name || '—'))}</td>
      <td>${sitePill(p.website_status)}</td>
      <td>${qualPill(p.qualification_status)}</td>
      <td class="ap-dim">${esc(formatDate(p.created_at))}</td>
      <td class="ap-right"><a class="ap-open" href="#/prospects/${p.id}">Ouvrir</a></td>
    </tr>`).join('');

  const cards = rows.map((p) => `
    <a class="ap-pcard" href="#/prospects/${p.id}">
      <div>
        <strong>${esc(p.company_name)}</strong>
        <span class="ap-dim">${esc([p.sector, p.city, showOwner ? p.owner_name : ''].filter(Boolean).join(' · ') || '—')}</span>
        <div class="ap-pills">${qualPill(p.qualification_status)}${sitePill(p.website_status)}</div>
      </div>${ico('chevron')}
    </a>`).join('');

  const priority = listFailed
    ? '<p class="ap-dim">Impossible de charger cette liste pour le moment.</p>'
    : rows.length === 0
      ? '<p class="ap-dim">Aucun prospect à vérifier pour le moment.</p>'
      : `<div class="ap-d-only"><table class="ap-table">
           <thead><tr><th>Entreprise</th><th>Secteur</th><th>${showOwner ? 'Responsable' : 'Contact'}</th><th>Site web</th><th>Statut</th><th>Date</th><th class="ap-right">Action</th></tr></thead>
           <tbody>${tableBody}</tbody></table></div>
         <div class="ap-m-only ap-plist">${cards}</div>`;

  const siteBars = Object.keys(WEB_LABELS).map((k) => {
    const n = web[k] || 0;
    return `<div class="ap-bar-row"><span>${esc(WEB_LABELS[k])}</span>
      <div class="ap-bar-track"><div class="ap-bar-fill ap-fill-${WEB_TONE[k] || 'mute'}" style="width:${total ? (n / total) * 100 : 0}%"></div></div>
      <b>${n}</b></div>`;
  }).join('');

  const feed = (stats.recent || []).length
    ? `<ul class="ap-feed">${stats.recent.map((p) => `
        <li><span class="ap-ic ap-ic-${QUAL_TONE[p.qualification_status] || 'mute'}">${ico(QUAL_ICON[p.qualification_status] || 'clock')}</span>
          <div><a href="#/prospects/${p.id}">${esc(p.company_name)}</a>
          <small>${esc(formatDate(p.created_at))}${showOwner && p.owner_name ? ' · ' + esc(p.owner_name) : ''}</small></div></li>`).join('')}</ul>`
    : '<p class="ap-dim">Aucun prospect pour le moment.</p>';

  root.innerHTML = `
    <section class="ap-kpis">
      ${kpi(esc(o.totalLabel || 'Total prospects'), total, `+${week} sur 7 jours`, 'ok', 'users')}
      ${kpi('Validés', q.VALIDE || 0, pct(q.VALIDE || 0, total), 'ok', 'check')}
      ${kpi('Rejetés', q.REJETE || 0, pct(q.REJETE || 0, total), 'bad', 'x')}
      ${kpi('À vérifier', q.A_VERIFIER || 0, pct(q.A_VERIFIER || 0, total), 'warn', 'clock')}
    </section>
    <section class="ap-row2">
      <div class="ap-card">
        <div class="ap-card-head"><h2>Répartition par statut</h2><span class="ap-meta">${total} dossiers</span></div>
        <div class="ap-donut-wrap">
          <div class="ap-donut">${donut(q, total)}
            <div class="ap-donut-center"><strong>${total}</strong><small>Total</small></div></div>
          <ul class="ap-legend">${legend}</ul>
        </div>
      </div>
      <div class="ap-card">
        <div class="ap-card-head">
          <h2>Prospects ajoutés par jour</h2>
          <div class="ap-seg" role="group" aria-label="Période">
            <button type="button" data-range="7" aria-pressed="false">7 jours</button>
            <button type="button" data-range="30" aria-pressed="true">30 jours</button>
          </div>
        </div>
        <div class="ap-chart" id="apChart"></div>
        <p class="ap-meta" id="apChartMeta"></p>
      </div>
    </section>
    ${monthlyHtml(stats.perMonth)}
    <section class="ap-card ap-block">
      <div class="ap-card-head"><h2>Prospects à vérifier en priorité</h2>
        <a href="${esc(o.allLink || '#/prospects?status=A_VERIFIER')}">Voir tous les prospects ${ico('arrow')}</a></div>
      ${priority}
    </section>
    ${o.extraHtml || ''}
    <section class="ap-row3">
      <div class="ap-card"><div class="ap-card-head"><h2>Situation des sites Internet</h2></div>
        <div class="ap-bars">${siteBars}</div></div>
      <div class="ap-card"><div class="ap-card-head"><h2>Derniers prospects ajoutés</h2></div>${feed}</div>
    </section>`;

  const chartBox = root.querySelector('#apChart');
  const meta = root.querySelector('#apChartMeta');
  function drawChart(n) {
    const s = seriesOf(n);
    chartBox.innerHTML = chartSvg(s);
    meta.textContent = `${sum(s)} prospect(s) ajouté(s) sur les ${n} derniers jours`;
  }
  drawChart(30);
  // onclick (et non addEventListener) : un seul écouteur même après plusieurs affichages
  root.onclick = (e) => {
    const b = e.target.closest('[data-range]');
    if (!b) return;
    root.querySelectorAll('[data-range]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    drawChart(Number(b.dataset.range));
  };

  if (o.subtitle) {
    const s = document.querySelector('.ap-sub');
    if (s) s.textContent = o.subtitle;
  }
}
