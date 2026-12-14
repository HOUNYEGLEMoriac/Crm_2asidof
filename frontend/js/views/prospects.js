import { api, session } from '../api.js';
import { esc, badge, icon, QUAL_LABELS, WEB_LABELS, formatDate, debounce, safeUrl, confirmDialog, toast } from '../utils.js';

const DEFAULT_SORT = 'created_at:desc';
const PAGE_SIZE = 10;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SORTS = [
  ['created_at:desc', 'Plus récents'],
  ['created_at:asc', 'Plus anciens'],
  ['updated_at:desc', 'Dernière modification'],
  ['company_name:asc', 'Entreprise A → Z'],
  ['company_name:desc', 'Entreprise Z → A'],
  ['city:asc', 'Ville A → Z'],
  ['qualification_status:asc', 'Statut A → Z'],
  ['qualification_status:desc', 'Statut Z → A'],
];
const FIRST_DIR = { company_name: 'asc', created_at: 'desc', qualification_status: 'asc' };
const EYE = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';

const sel = (v, cur) => (String(v) === String(cur) ? ' selected' : '');
const cut = (s, n = 38) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
const fmtDay = (s) => s.split('-').reverse().join('/');
const labelOpts = (labels, cur, allLabel) =>
  `<option value="">${allLabel}</option>` +
  Object.entries(labels).map(([k, l]) => `<option value="${k}"${sel(k, cur)}>${esc(l)}</option>`).join('');
const valueOpts = (list, cur, allLabel) => {
  const items = cur && !list.includes(cur) ? [...list, cur] : list;
  return `<option value="">${allLabel}</option>` +
    items.map((v) => `<option value="${esc(v)}"${sel(v, cur)}>${esc(cut(v))}</option>`).join('');
};
function initials(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  const big = words.filter((w) => w.length > 2);
  const use = (big.length >= 2 ? big : words).slice(0, 2);
  return use.map((w) => w[0].toUpperCase()).join('') || '?';
}
const avatar = (name) => {
  let h = 0;
  for (const ch of String(name || '')) h += ch.charCodeAt(0);
  return `<span class="pl-av pl-av-${h % 4}" aria-hidden="true">${esc(initials(name))}</span>`;
};
function hostOf(u) {
  const s = u ? safeUrl(u) : null;
  if (!s) return '';
  try { return new URL(s).hostname.replace(/^www\./, ''); } catch { return ''; }
}
function pageNums(cur, last) {
  const arr = [...new Set([1, last, cur - 1, cur, cur + 1])].filter((n) => n >= 1 && n <= last).sort((a, b) => a - b);
  const out = [];
  arr.forEach((n, i) => {
    if (i && n - arr[i - 1] > 1) out.push('…');
    out.push(n);
  });
  return out;
}

export async function renderProspects(root, _params, query = new URLSearchParams()) {
  const me = session.user || {};
  const admin = me.role === 'admin';
  const [users, facets] = await Promise.all([
    admin ? api.users() : Promise.resolve([]),
    api.prospects.facets().catch(() => ({ sectors: [], cities: [] })),
  ]);
  const f = {
    q: query.get('q') || '',
    status: query.get('status') || '',
    website: query.get('website') || '',
    owner: admin ? query.get('owner') || '' : '',
    sector: query.get('sector') || '',
    city: query.get('city') || '',
    country: query.get('country') || '',
    from: DATE_RE.test(query.get('from') || '') ? query.get('from') : '',
    to: DATE_RE.test(query.get('to') || '') ? query.get('to') : '',
    archived: query.get('archived') === '1' ? '1' : '',
    sort: SORTS.some(([v]) => v === query.get('sort')) ? query.get('sort') : DEFAULT_SORT,
    page: Math.max(1, parseInt(query.get('page'), 10) || 1),
  };
  const ownerOpts =
    `<option value="">Tous</option><option value="${me.id}"${sel(me.id, f.owner)}>Mes prospects</option>` +
    users.filter((u) => u.id !== me.id)
      .map((u) => `<option value="${u.id}"${sel(u.id, f.owner)}>${esc(u.name)}</option>`).join('');
  const ownerField = admin
    ? `<label class="pl-f"><span>Responsable</span><select id="fOwner">${ownerOpts}</select></label>`
    : '';
  const canDel = () => admin;

  root.innerHTML = `
    <div class="pl-head">
      <div class="pl-title"><h1 id="plTitle">${admin ? 'Prospects' : 'Mes prospects'}</h1><span class="pl-count" id="plCount">…</span></div>
      <a class="pl-btn-new" href="#/prospects/new">${icon('plus')}<span>Nouveau prospect</span></a>
    </div>
    <section class="pl-filters" id="plFilters">
      <div class="pl-search">${icon('search')}
        <input type="search" id="q" placeholder="Rechercher : entreprise, contact, téléphone, ville, secteur…" value="${esc(f.q)}" aria-label="Rechercher">
      </div>
      <div class="pl-grid">
        <label class="pl-f"><span>Statut</span><select id="fStatus">${labelOpts(QUAL_LABELS, f.status, 'Tous les statuts')}</select></label>
        <label class="pl-f"><span>Situation du site</span><select id="fWebsite">${labelOpts(WEB_LABELS, f.website, 'Toutes')}</select></label>
        <label class="pl-f"><span>Secteur</span><select id="fSector">${valueOpts(facets.sectors || [], f.sector, 'Tous les secteurs')}</select></label>
        <label class="pl-f"><span>Pays</span><select id="fCountry">${valueOpts(facets.countries || [], f.country, 'Tous les pays')}</select></label>
        <label class="pl-f"><span>Ville</span><select id="fCity">${valueOpts(facets.cities || [], f.city, 'Toutes les villes')}</select></label>
        ${ownerField}
        <label class="pl-f"><span>Ajouté depuis le</span><input type="date" id="fFrom" value="${esc(f.from)}"></label>
        <label class="pl-f"><span>Ajouté jusqu'au</span><input type="date" id="fTo" value="${esc(f.to)}"></label>
        <label class="pl-f"><span>Affichage</span><select id="fArch"><option value="">Prospects actifs</option><option value="1"${sel('1', f.archived)}>Prospects archivés</option></select></label>
        <label class="pl-f"><span>Trier par</span><select id="fSort">${SORTS.map(([v, l]) => `<option value="${v}"${sel(v, f.sort)}>${l}</option>`).join('')}</select></label>
      </div>
      <div class="pl-foot">
        <div class="pl-chips" id="chips"></div>
        <button type="button" class="pl-reset" id="reset" hidden>Réinitialiser</button>
      </div>
    </section>
    <div id="results" class="pl-results"></div>`;

  const $ = (s) => root.querySelector(s);
  const results = $('#results');
  const MAP = {
    q: '#q', status: '#fStatus', website: '#fWebsite', sector: '#fSector', country: '#fCountry', city: '#fCity',
    ...(admin ? { owner: '#fOwner' } : {}),
    from: '#fFrom', to: '#fTo', archived: '#fArch',
  };
  let reqId = 0;
  const hasFilters = () => Boolean(f.q || f.status || f.website || f.owner || f.sector || f.country || f.city || f.from || f.to || f.archived);
  const isMine = () => String(f.owner) === String(me.id);

  function pushToControls() {
    for (const [k, s] of Object.entries(MAP)) $(s).value = f[k];
    $('#fSort').value = f.sort;
  }
  function renderHead() {
    $('#plTitle').textContent = !admin || isMine() ? 'Mes prospects' : 'Prospects';
    const list = [];
    if (f.q) list.push(['q', `Recherche : ${f.q}`]);
    if (f.status) list.push(['status', `Statut : ${QUAL_LABELS[f.status] || f.status}`]);
    if (f.website) list.push(['website', `Site : ${WEB_LABELS[f.website] || f.website}`]);
    if (f.sector) list.push(['sector', `Secteur : ${cut(f.sector, 24)}`]);
    if (f.country) list.push(['country', `Pays : ${f.country}`]);
    if (f.city) list.push(['city', `Ville : ${f.city}`]);
    if (admin && f.owner) {
      const o = users.find((u) => String(u.id) === String(f.owner));
      list.push(['owner', isMine() ? 'Mes prospects' : `Responsable : ${o ? o.name : f.owner}`]);
    }
    if (f.from) list.push(['from', `Depuis le ${fmtDay(f.from)}`]);
    if (f.to) list.push(['to', `Jusqu'au ${fmtDay(f.to)}`]);
    if (f.archived) list.push(['archived', 'Prospects archivés']);
    $('#chips').innerHTML = list.map(([k, l]) =>
      `<span class="pl-chip">${esc(l)}<button type="button" data-chip="${k}" aria-label="Retirer ce filtre">×</button></span>`).join('');
    $('#reset').hidden = !list.length;
  }
  function syncUrl() {
    if (location.hash.split('?')[0] !== '#/prospects') return; // l'utilisateur a déjà changé de page
    const qs = new URLSearchParams();
    for (const k of Object.keys(MAP)) if (f[k]) qs.set(k, f[k]);
    if (f.sort !== DEFAULT_SORT) qs.set('sort', f.sort);
    if (f.page > 1) qs.set('page', f.page);
    const s = qs.toString();
    history.replaceState(null, '', `#/prospects${s ? `?${s}` : ''}`);
  }

  const th = (col, label) => {
    const [c, d] = f.sort.split(':');
    const on = c === col;
    return `<th><button type="button" class="pl-sort${on ? ' is-on' : ''}" data-sort="${col}">${label}<span aria-hidden="true">${on ? (d === 'asc' ? ' ↑' : ' ↓') : ''}</span></button></th>`;
  };
  function table(rows) {
    return `<div class="pl-desktop"><table class="pl-table"><colgroup><col class="c-co"><col class="c-se"><col class="c-ct"><col class="c-web"><col class="c-st"><col class="c-da"><col class="c-ac"></colgroup>
      <thead><tr>${th('company_name', 'Entreprise')}<th>Secteur</th><th>Contact</th><th>Site web</th>${th('qualification_status', 'Statut')}${th('created_at', "Date d'ajout")}<th class="pl-th-actions">Actions</th></tr></thead>
      <tbody>${rows.map((p) => {
        const n = Number(p.comments_count) || 0;
        const host = hostOf(p.website_url);
        return `<tr>
        <td><a class="pl-company" href="#/prospects/${Number(p.id)}">${avatar(p.company_name)}<span class="pl-cname"><strong>${esc(p.company_name)}</strong><small>${esc(p.city || '—')}</small></span></a></td>
        <td class="pl-sector" title="${esc(p.sector || '')}">${esc(p.sector || '—')}</td>
        <td><span class="pl-line">${esc(p.contact_name || '—')}</span><small class="pl-sub">${esc(p.contact_phone || '')}</small></td>
        <td>${badge('w', p.website_status, WEB_LABELS)}${host ? `<small class="pl-sub">${esc(host)}</small>` : ''}</td>
        <td>${badge('q', p.qualification_status, QUAL_LABELS)}</td>
        <td class="pl-date">${esc(formatDate(p.created_at))}${admin ? `<small class="pl-sub">${esc(p.owner_name || '—')}</small>` : ''}</td>
        <td><div class="pl-actions">
          <a class="pl-act" href="#/prospects/${Number(p.id)}" aria-label="Voir ${esc(p.company_name)}" title="Voir la fiche">${EYE}</a>
          <a class="pl-act" href="#/prospects/${Number(p.id)}/edit" aria-label="Modifier ${esc(p.company_name)}" title="Modifier">${icon('edit')}</a>
          <a class="pl-act" href="#/prospects/${Number(p.id)}" aria-label="Observations de ${esc(p.company_name)}" title="Observations">${icon('message')}${n ? `<i class="pl-n">${n}</i>` : ''}</a>
          ${canDel(p) ? `<button type="button" class="pl-act pl-act-del" data-del="${Number(p.id)}" data-name="${esc(p.company_name)}" aria-label="Supprimer ${esc(p.company_name)}" title="Supprimer">${icon('trash')}</button>` : ''}
        </div></td>
      </tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function cards(rows) {
    return `<div class="pl-mobile">${rows.map((p) => `
      <a class="pl-card" href="#/prospects/${Number(p.id)}">
        <div class="pl-card-top">${avatar(p.company_name)}
          <span class="pl-cname"><strong>${esc(p.company_name)}</strong><small>${esc([p.sector, p.city].filter(Boolean).join(' · ') || '—')}</small></span>
          ${badge('q', p.qualification_status, QUAL_LABELS)}
        </div>
        <div class="pl-card-mid">${esc([p.contact_name, p.contact_phone].filter(Boolean).join(' · ') || '—')}</div>
        <div class="pl-card-bot">${badge('w', p.website_status, WEB_LABELS)}<small>${esc(formatDate(p.created_at))}</small></div>
      </a>`).join('')}</div>`;
  }
  function pager(res) {
    const from = (res.page - 1) * PAGE_SIZE + 1;
    const to = Math.min(res.total, res.page * PAGE_SIZE);
    const nav = res.pages > 1
      ? `<nav class="pl-pages" aria-label="Pagination">
          <button type="button" data-page="${res.page - 1}" ${res.page <= 1 ? 'disabled' : ''} aria-label="Page précédente">‹</button>
          ${pageNums(res.page, res.pages).map((n) => (n === '…'
            ? '<span class="pl-dots">…</span>'
            : `<button type="button" data-page="${n}" class="${n === res.page ? 'is-on' : ''}"${n === res.page ? ' aria-current="page"' : ''}>${n}</button>`)).join('')}
          <button type="button" data-page="${res.page + 1}" ${res.page >= res.pages ? 'disabled' : ''} aria-label="Page suivante">›</button>
        </nav>`
      : '';
    return `<div class="pl-pager"><span class="pl-range">${from}-${to} sur ${res.total}</span>${nav}</div>`;
  }
  function renderResults(res) {
    $('#plCount').textContent = `${res.total} entreprise${res.total > 1 ? 's' : ''}`;
    $('#plFilters').hidden = !res.total && !hasFilters();
    if (!res.total) {
      results.innerHTML = hasFilters()
        ? `<div class="pl-empty">${icon('search')}<h2>Aucun résultat</h2><p>Aucun prospect ne correspond à ces critères.</p>
           <button type="button" class="pl-btn-new" data-reset>Réinitialiser les filtres</button></div>`
        : `<div class="pl-empty">${icon('briefcase')}<h2>Aucun prospect trouvé</h2><p>Commencez par créer votre première fiche.</p>
           <a class="pl-btn-new" href="#/prospects/new">${icon('plus')}<span>Ajouter le premier prospect</span></a></div>`;
      return;
    }
    results.innerHTML = `<div class="pl-table-card">${table(res.data)}${cards(res.data)}${pager(res)}</div>`;
  }
  async function load() {
    const my = ++reqId;
    renderHead();
    results.classList.add('is-loading');
    try {
      const [sort, order] = f.sort.split(':');
      const res = await api.prospects.list({
        q: f.q, status: f.status, website: f.website, owner: f.owner, sector: f.sector, city: f.city, country: f.country,
        from: f.from, to: f.to, archived: f.archived, sort, order, page: f.page, limit: PAGE_SIZE,
      });
      if (my !== reqId) return;
      if (res.pages > 0 && f.page > res.pages) {
        f.page = res.pages;
        return await load();
      }
      renderResults(res);
      syncUrl();
    } catch (err) {
      if (my === reqId) results.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    } finally {
      if (my === reqId) results.classList.remove('is-loading');
    }
  }
  function reset() {
    Object.assign(f, { q: '', status: '', website: '', owner: '', sector: '', city: '', country: '', from: '', to: '', archived: '', sort: DEFAULT_SORT, page: 1 });
    pushToControls();
    load();
  }
  async function removeProspect(id, name) {
    if (!(await confirmDialog(`Supprimer définitivement « ${name} » ? Cette action est irréversible.`, 'Supprimer'))) return;
    try {
      await api.prospects.remove(id);
      toast('Prospect supprimé');
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }
  const onFilter = (e) => {
    f.status = $('#fStatus').value;
    f.website = $('#fWebsite').value;
    f.sector = $('#fSector').value;
    f.city = $('#fCity').value;
    f.country = $('#fCountry').value;
    if (admin) f.owner = $('#fOwner').value;
    f.from = $('#fFrom').value;
    f.to = $('#fTo').value;
    f.archived = $('#fArch').value;
    f.sort = $('#fSort').value;
    if (f.from && f.to && f.from > f.to) {
      if (e && e.target.id === 'fFrom') f.to = f.from;
      else f.from = f.to;
      pushToControls();
    }
    f.page = 1;
    load();
  };
  Object.values(MAP).filter((s) => s !== '#q').concat('#fSort').forEach((s) => $(s).addEventListener('change', onFilter));
  $('#q').addEventListener('input', debounce(() => {
    f.q = $('#q').value.trim();
    f.page = 1;
    load();
  }));
  $('#reset').addEventListener('click', reset);
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-chip]');
    if (!b) return;
    f[b.dataset.chip] = '';
    f.page = 1;
    pushToControls();
    load();
  });
  results.addEventListener('click', (e) => {
    const pageBtn = e.target.closest('[data-page]');
    if (pageBtn) {
      f.page = Number(pageBtn.dataset.page);
      load();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const sortBtn = e.target.closest('[data-sort]');
    if (sortBtn) {
      const col = sortBtn.dataset.sort;
      const [c, d] = f.sort.split(':');
      f.sort = c === col ? `${col}:${d === 'asc' ? 'desc' : 'asc'}` : `${col}:${FIRST_DIR[col]}`;
      f.page = 1;
      $('#fSort').value = f.sort;
      load();
      return;
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      removeProspect(del.dataset.del, del.dataset.name);
      return;
    }
    if (e.target.closest('[data-reset]')) reset();
  });
  pushToControls();
  await load();
}
