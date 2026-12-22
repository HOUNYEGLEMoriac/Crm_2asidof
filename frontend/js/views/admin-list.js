import { api, session } from '../api.js';
import { esc, toast, confirmDialog, debounce, QUAL_LABELS, WEB_LABELS } from '../utils.js';
import { adminApi, adminTools, fmtDay } from '../admin-api.js';
import { rejectDialog } from './validation.js';

const SORTS = [['created_at:desc', 'Plus récents'], ['created_at:asc', 'Plus anciens'], ['company_name:asc', 'Entreprise (A → Z)'], ['company_name:desc', 'Entreprise (Z → A)'], ['city:asc', 'Ville (A → Z)'], ['updated_at:desc', 'Dernière modification']];
const KEYS = ['q', 'status', 'website', 'owner', 'city', 'country', 'sector', 'from', 'to', 'archived'];
const asList = (r) => (Array.isArray(r) ? r : (r && (r.users || r.items || r.data)) || []);

function readState() {
  const h = location.hash;
  const i = h.indexOf('?');
  const p = new URLSearchParams(i === -1 ? '' : h.slice(i + 1));
  const s = {
    page: Math.max(1, parseInt(p.get('page')) || 1),
    sort: p.get('sort') || 'created_at',
    order: p.get('order') === 'asc' ? 'asc' : 'desc',
  };
  KEYS.forEach((k) => { s[k] = p.get(k) || ''; });
  return s;
}

const qBadge = (v) => `<span class="badge badge-q-${esc(v)}">${esc(QUAL_LABELS[v] || v)}</span>`;
const wBadge = (v) => `<span class="badge badge-w-${esc(v)}">${esc(WEB_LABELS[v] || v)}</span>`;
const options = (list, current, placeholder) => {
  const l = list.slice();
  if (current && !l.includes(current)) l.push(current);
  return `<option value="">${esc(placeholder)}</option>` + l.map((v) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${esc(v)}</option>`).join('');
};

export async function renderAdminList(root) {
  const state = readState();
  const sel = new Set();
  let rows = [];
  let total = 0;
  let pages = 1;
  let users = [];
  let facets = { sectors: [], cities: [] };
  try { users = asList(await adminApi.users()); } catch (e) { users = []; }
  try { facets = await api.prospects.facets(); } catch (e) { facets = { sectors: [], cities: [] }; }

  const filterParams = () => {
    const o = {};
    KEYS.forEach((k) => { if (state[k]) o[k] = state[k]; });
    return o;
  };
  const listParams = (page, limit) => Object.assign(filterParams(), { sort: state.sort, order: state.order, page, limit });

  root.innerHTML = `
    <section class="al-wrap">
      <div class="al-top">
        <div id="alBanner"></div>
        <div class="al-tools">
          <button type="button" class="btn btn-ghost" id="alCsv">Exporter CSV</button>
          <button type="button" class="btn btn-ghost" id="alPdf">Exporter PDF</button>
          ${(session.user || {}).role === 'assistante' ? '' : '<a class="btn btn-primary" href="#/prospects/new">Nouveau prospect</a>'}
        </div>
      </div>
      <div class="card al-filters">
        <div class="al-search">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input type="search" id="alQ" placeholder="Rechercher : entreprise, contact, téléphone, ville, secteur..." value="${esc(state.q)}">
        </div>
        <label class="al-f"><span>Statut</span>
          <select id="alStatus">
            <option value="">Tous les statuts</option>
            ${Object.keys(QUAL_LABELS).map((k) => `<option value="${k}" ${state.status === k ? 'selected' : ''}>${esc(QUAL_LABELS[k])}</option>`).join('')}
          </select></label>
        <label class="al-f"><span>Situation du site</span>
          <select id="alWebsite">
            <option value="">Toutes</option>
            ${Object.keys(WEB_LABELS).map((k) => `<option value="${k}" ${state.website === k ? 'selected' : ''}>${esc(WEB_LABELS[k])}</option>`).join('')}
          </select></label>
        <label class="al-f"><span>Secteur</span>
          <select id="alSector">${options(facets.sectors || [], state.sector, 'Tous les secteurs')}</select></label>
        <label class="al-f"><span>Pays</span>
          <select id="alCountry">${options(facets.countries || [], state.country, 'Tous les pays')}</select></label>
        <label class="al-f"><span>Ville</span>
          <select id="alCity">${options(facets.cities || [], state.city, 'Toutes les villes')}</select></label>
        <label class="al-f"><span>Responsable</span>
          <select id="alOwner">
            <option value="">Tous</option>
            ${users.map((u) => `<option value="${esc(u.id)}" ${String(u.id) === state.owner ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}
          </select></label>
        <label class="al-f"><span>Ajouté depuis le</span><input type="date" id="alFrom" value="${esc(state.from)}"></label>
        <label class="al-f"><span>Ajouté jusqu'au</span><input type="date" id="alTo" value="${esc(state.to)}"></label>
        <label class="al-f"><span>Affichage</span>
          <select id="alArch">
            <option value="">Prospects actifs</option>
            <option value="1" ${state.archived === '1' ? 'selected' : ''}>Prospects archivés</option>
          </select></label>
        <label class="al-f"><span>Trier par</span>
          <select id="alSort">
            <option value="" hidden>Tri par colonne</option>
            ${SORTS.map((x) => `<option value="${x[0]}">${esc(x[1])}</option>`).join('')}
          </select></label>
        <div class="al-f al-reset-cell"><button type="button" class="btn btn-ghost" id="alReset">Réinitialiser</button></div>
      </div>
      <div class="al-bulk" id="alBulk" hidden>
        <strong id="alCount"></strong>
        <button type="button" class="btn btn-ghost" data-bulk="VALIDE">Valider</button>
        <button type="button" class="btn btn-ghost" data-bulk="REJETE">Rejeter</button>
        <button type="button" class="btn btn-ghost" data-bulk="A_VERIFIER">À vérifier</button>
        <select id="alAssign">
          <option value="">Réassigner à…</option>
          ${users.filter((u) => u.active !== 0).map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}
        </select>
        <button type="button" class="btn btn-ghost" data-bulk="archive" id="alArchBtn">Archiver</button>
        <button type="button" class="btn btn-ghost" data-bulk="export">Exporter la sélection</button>
        <button type="button" class="btn btn-danger" data-bulk="delete">Supprimer</button>
        <button type="button" class="btn btn-ghost" data-bulk="clear">Désélectionner</button>
      </div>
      <div class="card al-card" id="alTable"></div>
    </section>`;

  const $ = (id) => root.querySelector('#' + id);
  const box = $('alTable');

  adminTools.deleteRequests().then((d) => {
    const n = ((d && d.items) || []).length;
    if (n) $('alBanner').innerHTML = `<a class="al-banner" href="#/deletions"><b>${n}</b> demande(s) de suppression en attente — Examiner</a>`;
  }).catch(() => {});

  function syncSortSelect() { const el = $('alSort'); if (el) el.value = state.sort + ':' + state.order; }
  function syncUrl() {
    const p = new URLSearchParams();
    KEYS.forEach((k) => { if (state[k]) p.set(k, state[k]); });
    if (state.page > 1) p.set('page', state.page);
    if (state.sort !== 'created_at' || state.order !== 'desc') { p.set('sort', state.sort); p.set('order', state.order); }
    const s = p.toString();
    history.replaceState(null, '', '#/prospects' + (s ? '?' + s : ''));
  }

  function updateBar() {
    $('alBulk').hidden = sel.size === 0;
    $('alCount').textContent = sel.size + ' sélectionnée(s)';
    $('alArchBtn').textContent = state.archived === '1' ? 'Restaurer' : 'Archiver';
    const all = box.querySelector('[data-all]');
    if (all) {
      all.checked = rows.length > 0 && rows.every((r) => sel.has(r.id));
    }
    box.querySelectorAll('tbody tr').forEach((tr) => {
      const c = tr.querySelector('[data-id]');
      tr.classList.toggle('is-sel', !!c && c.checked);
    });
  }

  function arrow(k) { return state.sort === k ? (state.order === 'asc' ? ' ▲' : ' ▼') : ''; }

  function draw() {
    if (!rows.length) {
      box.innerHTML = '<p class="muted al-empty">Aucune fiche pour ces critères.</p>';
      updateBar();
      return;
    }
    box.innerHTML = `
      <table class="al-table">
        <thead><tr>
          <th class="al-c"><input type="checkbox" data-all aria-label="Tout sélectionner"></th>
          <th data-sort="company_name">Entreprise${arrow('company_name')}</th>
          <th data-sort="city">Ville${arrow('city')}</th>
          <th data-sort="qualification_status">Qualification${arrow('qualification_status')}</th>
          <th data-sort="website_status">Site web${arrow('website_status')}</th>
          <th>Responsable</th>
          <th data-sort="created_at">Créée le${arrow('created_at')}</th>
          <th></th>
        </tr></thead>
        <tbody>
          ${rows.map((p) => `
            <tr>
              <td class="al-c"><input type="checkbox" data-id="${esc(p.id)}" ${sel.has(p.id) ? 'checked' : ''} aria-label="Sélectionner ${esc(p.company_name)}"></td>
              <td data-label="Entreprise"><a class="al-name" href="#/prospects/${esc(p.id)}">${esc(p.company_name)}</a><span class="al-sub">${esc(p.sector || '—')}</span></td>
              <td data-label="Ville">${esc(p.city || '—')}</td>
              <td data-label="Qualification">${qBadge(p.qualification_status)}</td>
              <td data-label="Site web">${wBadge(p.website_status)}</td>
              <td data-label="Responsable">${esc(p.owner_name || '—')}</td>
              <td data-label="Créée le">${esc(fmtDay(p.created_at))}</td>
              <td class="al-act"><a href="#/prospects/${esc(p.id)}/edit">Modifier</a></td>
            </tr>`).join('')}
        </tbody>
      </table>
      <div class="al-pager">
        <span class="muted">${esc(total)} fiche(s)</span>
        <span>
          <button type="button" class="btn btn-ghost" data-page="prev" ${state.page <= 1 ? 'disabled' : ''}>Précédent</button>
          <span class="al-pageno">Page ${esc(state.page)} sur ${esc(pages)}</span>
          <button type="button" class="btn btn-ghost" data-page="next" ${state.page >= pages ? 'disabled' : ''}>Suivant</button>
        </span>
      </div>`;
    updateBar();
  }

  async function load() {
    syncUrl();
    syncSortSelect();
    box.innerHTML = '<p class="muted al-empty">Chargement…</p>';
    try {
      const d = await adminTools.listProspects(listParams(state.page, 20));
      rows = d.data || [];
      total = d.total || 0;
      pages = d.pages || 1;
      if (state.page > pages && pages > 0) { state.page = pages; return load(); }
      draw();
    } catch (e) {
      rows = [];
      box.innerHTML = '<p class="muted al-empty">Impossible de charger la liste.</p>';
      toast(e.message, 'error');
      updateBar();
    }
  }

  async function runBulk(action, value, reason) {
    try {
      const r = await adminTools.bulk({ ids: Array.from(sel), action, value, reason });
      toast((r.done || 0) + ' fiche(s) traitée(s)' + (r.skipped ? ', ' + r.skipped + ' ignorée(s)' : ''));
      sel.clear();
      document.dispatchEvent(new CustomEvent('pending:refresh', { bubbles: true }));
      await load();
    } catch (e) { toast(e.message, 'error'); }
  }

  async function fetchAll() {
    const out = [];
    let page = 1;
    let n = 1;
    do {
      const d = await adminTools.listProspects(listParams(page, 100));
      (d.data || []).forEach((r) => out.push(r));
      n = d.pages || 1;
      page += 1;
    } while (page <= n && page <= 20);
    return out;
  }

  function printRows(list) {
    const head = ['Entreprise', 'Secteur', 'Pays', 'Ville', 'Qualification', 'Site web', 'Responsable', 'Créée le'];
    const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Prospects</title>
      <style>body{font-family:Arial,sans-serif;font-size:11px;color:#0A1008}h1{font-size:16px;margin:0 0 4px}p{margin:0 0 12px;color:#555}
      table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:5px 6px;text-align:left}th{background:#e9f7e4}</style></head><body>
      <h1>2A SIDOF SERVICES — Prospects</h1>
      <p>Export du ${esc(new Date().toLocaleDateString('fr-FR'))} — ${esc(list.length)} fiche(s)</p>
      <table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>
      ${list.map((p) => `<tr><td>${esc(p.company_name)}</td><td>${esc(p.sector || '')}</td><td>${esc(p.country || '')}</td><td>${esc(p.city || '')}</td><td>${esc(QUAL_LABELS[p.qualification_status] || '')}</td><td>${esc(WEB_LABELS[p.website_status] || '')}</td><td>${esc(p.owner_name || '')}</td><td>${esc(fmtDay(p.created_at))}</td></tr>`).join('')}
      </tbody></table></body></html>`;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    d.open();
    d.write(html);
    d.close();
    setTimeout(() => {
      f.contentWindow.focus();
      f.contentWindow.print();
      setTimeout(() => f.remove(), 1000);
    }, 300);
  }

  // Filtres
  const refilter = () => { state.page = 1; sel.clear(); load(); };
  $('alQ').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); refilter(); }, 300));
  [['alStatus', 'status'], ['alWebsite', 'website'], ['alOwner', 'owner'], ['alSector', 'sector'], ['alCountry', 'country'], ['alCity', 'city'], ['alFrom', 'from'], ['alTo', 'to'], ['alArch', 'archived']].forEach(([id, key]) => {
    $(id).addEventListener('change', (e) => { state[key] = e.target.value; refilter(); });
  });
  $('alReset').addEventListener('click', () => {
    KEYS.forEach((k) => { state[k] = ''; });
    state.sort = 'created_at';
    state.order = 'desc';
    ['alQ', 'alStatus', 'alWebsite', 'alOwner', 'alSector', 'alCountry', 'alCity', 'alFrom', 'alTo', 'alArch'].forEach((id) => { $(id).value = ''; });
    refilter();
  });

  $('alSort').addEventListener('change', (e) => {
    const p = e.target.value.split(':');
    if (!p[0]) return;
    state.sort = p[0]; state.order = p[1] === 'asc' ? 'asc' : 'desc'; state.page = 1; load();
  });

  // Tableau : tri, pagination, sélection
  box.addEventListener('click', (e) => {
    const pg = e.target.closest('[data-page]');
    if (pg && !pg.disabled) { state.page += pg.dataset.page === 'next' ? 1 : -1; load(); return; }
    const th = e.target.closest('[data-sort]');
    if (th) {
      const k = th.dataset.sort;
      if (state.sort === k) state.order = state.order === 'asc' ? 'desc' : 'asc';
      else { state.sort = k; state.order = 'asc'; }
      state.page = 1;
      load();
    }
  });
  box.addEventListener('change', (e) => {
    if (e.target.matches('[data-all]')) {
      rows.forEach((r) => { if (e.target.checked) sel.add(r.id); else sel.delete(r.id); });
      box.querySelectorAll('[data-id]').forEach((c) => { c.checked = e.target.checked; });
      updateBar();
    } else if (e.target.matches('[data-id]')) {
      const id = Number(e.target.dataset.id);
      if (e.target.checked) sel.add(id); else sel.delete(id);
      updateBar();
    }
  });

  // Actions groupées
  $('alBulk').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-bulk]');
    if (!b || !sel.size) return;
    const a = b.dataset.bulk;
    const n = sel.size;
    if (a === 'clear') { sel.clear(); draw(); return; }
    if (a === 'VALIDE') {
      if (await confirmDialog('Valider ' + n + ' fiche(s) ?', 'Valider')) runBulk('status', 'VALIDE');
    } else if (a === 'A_VERIFIER') {
      runBulk('status', 'A_VERIFIER');
    } else if (a === 'REJETE') {
      const reason = await rejectDialog(n + ' fiche(s)');
      if (reason) runBulk('status', 'REJETE', reason);
    } else if (a === 'archive') {
      runBulk(state.archived === '1' ? 'restore' : 'archive');
    } else if (a === 'delete') {
      if (await confirmDialog('Supprimer définitivement ' + n + ' fiche(s) ? Cette action est irréversible.', 'Supprimer')) runBulk('delete');
    } else if (a === 'export') {
      try { await adminTools.exportCsv(Object.assign(filterParams(), { ids: Array.from(sel).join(',') })); } catch (err) { toast(err.message, 'error'); }
    }
  });
  $('alAssign').addEventListener('change', async (e) => {
    const v = e.target.value;
    e.target.value = '';
    if (!v || !sel.size) return;
    const u = users.find((x) => String(x.id) === v);
    if (await confirmDialog('Réassigner ' + sel.size + ' fiche(s) à ' + (u ? u.name : '') + ' ?', 'Réassigner')) runBulk('assign', Number(v));
  });

  // Exports
  $('alCsv').addEventListener('click', async () => {
    try { await adminTools.exportCsv(filterParams()); } catch (err) { toast(err.message, 'error'); }
  });
  $('alPdf').addEventListener('click', async () => {
    try {
      let list = await fetchAll();
      if (sel.size) list = list.filter((r) => sel.has(r.id));
      if (!list.length) { toast('Aucune fiche à exporter', 'error'); return; }
      printRows(list);
    } catch (err) { toast(err.message, 'error'); }
  });

  load();
}
