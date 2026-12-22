import { session } from './api.js';
import { esc, icon, APP_NAME, LOGO } from './utils.js';
import { renderLogin } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import * as listModule from './views/prospects.js';
import * as formModule from './views/prospect-form.js';
import { renderProspectDetail } from './views/prospect-detail.js';
import { renderUsers } from './views/users.js';
import { renderCompany } from './views/company.js';
import { renderValidation } from './views/validation.js';
import { renderActivity } from './views/activity.js';
import { renderDeletions } from './views/cleanup.js';
import { renderAdminList } from './views/admin-list.js';
import { renderProfile } from './views/profile.js';
import { initNotifications } from './notifications.js';
import { adminApi } from './admin-api.js';
import { renderCalendar } from './views/calendar.js';
import { renderClientList, renderClientDetail, renderClientForm } from './views/clients.js';
import { renderQuoteList, renderQuoteDetail, renderQuoteForm } from './views/quotes.js';
import { renderContractList, renderContractDetail, renderContractForm } from './views/contracts.js';
import { renderInvoiceList, renderPaymentList, renderInvoiceDetail, renderInvoiceForm } from './views/invoices.js';
const pick = (mod) => Object.values(mod).find((v) => typeof v === 'function');
const renderList = pick(listModule);
const renderForm = pick(formModule);
const app = document.getElementById('app');
let navId = 0;
let pendingTimer = null;
const firstName = (u) => ((u && u.name) || '').trim().split(/\s+/)[0] || '';
const initials = (u) =>
  ((u && u.name) || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join('') || '?';
const USERS_SUB = 'Gérez les accès, rôles et statuts des collaborateurs de la plateforme';
const routes = [
  { re: /^\/validation$/, nav: '/validation', title: 'À valider', sub: 'Examinez les fiches soumises par les Business Managers avant validation définitive', render: renderValidation },
  { re: /^\/dashboard$/, nav: '/dashboard', title: 'Tableau de bord',
    heading: (u) => (u && u.role === 'admin' ? 'Tableau de bord global' : firstName(u) ? `Bonjour, ${firstName(u)}` : 'Bonjour'),
    sub: (u) => (u && u.role === 'admin' ? 'Vue d’ensemble de l’activité commerciale' : 'Voici le suivi de vos prospects'), render: renderDashboard },
  { re: /^\/prospects$/, nav: '/prospects', title: 'Prospects', heading: (u) => (u && ['admin', 'assistante'].includes(u.role) ? 'Tous les prospects' : 'Prospects'), render: (root, ...a) => (['admin', 'assistante'].includes((session.user || {}).role) ? renderAdminList : renderList)(root, ...a) },
  { re: /^\/prospects\/new$/, nav: '/prospects/new', title: 'Nouveau prospect', render: renderForm },
  { re: /^\/prospects\/(\d+)$/, nav: '/prospects', title: 'Fiche prospect', render: renderProspectDetail },
  { re: /^\/prospects\/(\d+)\/edit$/, nav: '/prospects', title: 'Modifier le prospect', render: renderForm },
  { re: /^\/calendar$/, nav: '/calendar', title: 'Calendrier',
    sub: (u) => (u && u.role === 'bm' ? 'Vos rendez-vous, visibles par l’administration et l’assistante' : 'Rendez-vous de toute l’équipe, mis à jour pour tous'),
    render: renderCalendar },
  { re: /^\/clients$/, nav: '/clients', title: 'Clients', sub: 'Fiches clients communes à l’administration et à l’assistante', render: renderClientList },
  { re: /^\/clients\/new$/, nav: '/clients', title: 'Nouveau client', render: renderClientForm },
  { re: /^\/clients\/(\d+)$/, nav: '/clients', title: 'Fiche client', render: renderClientDetail },
  { re: /^\/clients\/(\d+)\/edit$/, nav: '/clients', title: 'Modifier le client', render: renderClientForm },
  { re: /^\/quotes$/, nav: '/quotes', title: 'Devis', sub: 'Devis communs à l’administration et à l’assistante', render: renderQuoteList },
  { re: /^\/quotes\/new$/, nav: '/quotes', title: 'Nouveau devis', render: renderQuoteForm },
  { re: /^\/quotes\/(\d+)$/, nav: '/quotes', title: 'Fiche devis', render: renderQuoteDetail },
  { re: /^\/quotes\/(\d+)\/edit$/, nav: '/quotes', title: 'Modifier le devis', render: renderQuoteForm },
  { re: /^\/contracts$/, nav: '/contracts', title: 'Contrats', sub: 'Contrats communs à l’administration et à l’assistante', render: renderContractList },
  { re: /^\/contracts\/new$/, nav: '/contracts', title: 'Nouveau contrat', render: renderContractForm },
  { re: /^\/contracts\/(\d+)$/, nav: '/contracts', title: 'Fiche contrat', render: renderContractDetail },
  { re: /^\/contracts\/(\d+)\/edit$/, nav: '/contracts', title: 'Modifier le contrat', render: renderContractForm },
  { re: /^\/invoices$/, nav: '/invoices', title: 'Factures', sub: 'Factures et paiements communs à l’administration et à l’assistante', render: renderInvoiceList },
  { re: /^\/invoices\/payments$/, nav: '/invoices', title: 'Paiements reçus', sub: 'Tous les paiements enregistrés sur les factures', render: renderPaymentList },
  { re: /^\/invoices\/new$/, nav: '/invoices', title: 'Nouvelle facture', render: renderInvoiceForm },
  { re: /^\/invoices\/(\d+)$/, nav: '/invoices', title: 'Fiche facture', render: renderInvoiceDetail },
  { re: /^\/invoices\/(\d+)\/edit$/, nav: '/invoices', title: 'Modifier la facture', render: renderInvoiceForm },
  { re: /^\/profile$/, nav: '/profile', title: 'Mon profil', render: renderProfile },
  { re: /^\/company$/, nav: '/company', title: 'Société', sub: 'Informations de la société affichées sur les devis, contrats et factures', render: renderCompany, admin: true },
  { re: /^\/users$/, nav: '/users', title: 'Utilisateurs', sub: USERS_SUB, render: renderUsers, admin: true },
  { re: /^\/team$/, nav: '/users', title: 'Utilisateurs', sub: USERS_SUB, render: renderUsers, admin: true },
  { re: /^\/activity$/, nav: '/activity', title: 'Journal d’activité', sub: 'Historique des actions effectuées sur la plateforme', render: renderActivity, admin: true },
  { re: /^\/deletions$/, nav: '/prospects', title: 'Demandes de suppression', sub: 'Demandes envoyées par les Business Managers', render: renderDeletions },
];
function currentRoute() {
  const raw = location.hash.replace(/^#/, '') || '/dashboard';
  const i = raw.indexOf('?');
  return {
    path: i === -1 ? raw : raw.slice(0, i),
    query: new URLSearchParams(i === -1 ? '' : raw.slice(i + 1)),
  };
}
function setMenu(open) {
  const shell = app.querySelector('.ap');
  if (!shell) { document.body.style.overflow = ''; return; }
  shell.classList.toggle('menu-open', open);
  const b = document.getElementById('apBurger');
  if (b) {
    b.setAttribute('aria-expanded', String(open));
    b.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
  }
  document.body.style.overflow = open ? 'hidden' : '';
}
function setSearch(open) {
  const shell = app.querySelector('.ap');
  if (!shell) return;
  shell.classList.toggle('search-open', open);
  if (open) {
    const i = document.getElementById('searchInput');
    if (i) i.focus();
  }
}
// Compteur « À valider » (administrateur seulement)
async function refreshPending() {
  if (!['admin', 'assistante'].includes((session.user || {}).role)) return;
  try {
    const r = await adminApi.pending();
    document.querySelectorAll('[data-pending]').forEach((el) => {
      el.textContent = r.count > 99 ? '99+' : String(r.count);
      el.hidden = !r.count;
    });
  } catch (e) { /* compteur facultatif */ }
}
window.addEventListener('pending:refresh', refreshPending);
function mountShell() {
  const u = session.user || {};
  const isAdmin = u.role === 'admin';
  const isAssist = u.role === 'assistante';
  const roleLabel = isAdmin ? 'Administrateur' : isAssist ? 'Assistante de direction' : 'Business Manager';
  const checkIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="22" height="22"><circle cx="12" cy="12" r="9"/><path d="m8.5 12.5 2.5 2.5 4.5-5"/></svg>';
  const journalIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="22" height="22"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>';
  const side = isAdmin
    ? [
        ['/dashboard', '#/dashboard', 'Tableau de bord', 'grid'],
        ['/prospects', '#/prospects', 'Tous les prospects', 'briefcase'],
        ['/validation', '#/validation', 'À valider', checkIcon, true],
        ['/users', '#/users', 'Utilisateurs', 'users'],
        ['/activity', '#/activity', 'Journal d’activité', journalIcon],
      ]
    : [
        ['/dashboard', '#/dashboard', 'Tableau de bord', 'grid'],
        ['/prospects', '#/prospects', 'Mes prospects', 'briefcase'],
        ['/prospects/new', '#/prospects/new', 'Nouveau prospect', 'plus'],
      ];
  const calIcon = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>';
  const calItem = ['/calendar', '#/calendar', 'Calendrier', calIcon];
  const cliItem = ['/clients', '#/clients', 'Clients', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>'];
  const devItem = ['/quotes', '#/quotes', 'Devis', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>'];
  const ctrItem = ['/contracts', '#/contracts', 'Contrats', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><polyline points="9 14 11 16 15 12"/></svg>'];
  const facItem = ['/invoices', '#/invoices', 'Factures', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="14" y2="17"/></svg>'];
  const compItem = ['/company', '#/company', 'Société', '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-6h6v6"/></svg>'];
  const prsItem = ['/prospects', '#/prospects', 'Prospects', 'briefcase'];
  const valItem = ['/validation', '#/validation', 'À valider', checkIcon, true];
  if (isAssist) side.splice(0, side.length, prsItem, valItem, calItem, cliItem, devItem, ctrItem, facItem);
  else if (isAdmin) side.splice(3, 0, calItem, cliItem, devItem, ctrItem, facItem, compItem);
  else side.push(calItem);
  const drawerSide = isAdmin ? side.concat([['/prospects/new', '#/prospects/new', 'Nouveau prospect', 'plus']]) : side;
  const link = ([nav, href, label, ic, badge]) =>
    `<a href="${href}" data-nav="${nav}">${ic.charAt(0) === '<' ? ic : icon(ic)}<span>${label}</span>${badge ? '<em class="adm-badge" data-pending hidden>0</em>' : ''}</a>`;
  const second = link(['/prospects', '#/prospects', isAdmin ? 'Prospects' : 'Mes fiches', 'briefcase']);
  const fourth = `<a href="#/prospects?status=A_VERIFIER" data-nav="/verify">${checkIcon}<span>À vérifier</span></a>`;
  const bottomHtml = isAssist
    ? `<a href="#/calendar" data-nav="/calendar">${calIcon}<span>Calendrier</span></a>
        <button type="button" class="ap-more" data-menu-open aria-label="Menu">${icon('menu')}<span>Menu</span></button>`
    : isAdmin
    ? `<a href="#/dashboard" data-nav="/dashboard">${icon('grid')}<span>Accueil</span></a>
        ${second}
        <a href="#/validation" data-nav="/validation">${checkIcon}<span>Validation</span><em class="adm-badge" data-pending hidden>0</em></a>
        <a href="#/users" data-nav="/users">${icon('users')}<span>Utilisateurs</span></a>
        <button type="button" class="ap-more" data-menu-open aria-label="Plus de pages">${icon('menu')}<span>Plus</span></button>`
    : `<a href="#/dashboard" data-nav="/dashboard">${icon('grid')}<span>Accueil</span></a>
        ${second}
        <a class="ap-fab" href="#/prospects/new" data-nav="/prospects/new" aria-label="Nouveau prospect"><span>${icon('plus')}</span></a>
        ${fourth}
        <button type="button" class="ap-more" data-search-open aria-label="Rechercher">${icon('search')}<span>Recherche</span></button>`;
  const brandHtml = `<a class="ap-brand" href="#/dashboard" aria-label="Accueil ${esc(APP_NAME)}"><span class="ap-logo"><img src="${LOGO}" alt="${esc(APP_NAME)}"></span></a>`;
  app.innerHTML = `
    <div class="ap${isAdmin ? ' is-admin' : ''}${isAssist ? ' is-assist' : ''}">
      <aside class="ap-side">
        ${isAdmin ? `<div class="adm-brandrow">${brandHtml}</div>` : brandHtml}
        <nav class="ap-nav" aria-label="Navigation principale">${side.map(link).join('')}</nav>
        <div class="ap-side-foot">
          <div class="ap-user"><span class="ap-avatar">${esc(initials(u))}</span>
            <div><strong>${esc(u.name)}</strong><small>${roleLabel}</small></div></div>
          <button class="ap-logout" type="button" data-logout>${icon('logout')}<span>Déconnexion</span></button>
        </div>
      </aside>
      <div class="ap-main">
        <header class="ap-top">
          <div class="ap-top-title">
            <span class="ap-avatar ap-avatar-m">${esc(initials(u))}</span>
            <div><h1 id="pageTitle"></h1><p class="ap-sub" id="pageSub"></p></div>
          </div>
          <div class="ap-top-tools">
            <div class="nt-wrap">
              <button class="icon-btn nt-bell" type="button" id="apBell" aria-label="Notifications" aria-expanded="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="20" height="20"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>
                <span class="nt-count" id="apBellCount" hidden>0</span>
              </button>
              <div class="nt-panel" id="apNotif" hidden></div>
            </div>
            <button class="icon-btn ap-burger" type="button" id="apBurger" aria-label="Ouvrir le menu" aria-expanded="false" aria-controls="apDrawer">${icon('menu')}</button>
            <a class="ap-cta" href="#/prospects/new">${icon('plus')}<span>Nouveau prospect</span></a>
          </div>
          <form class="ap-search" id="searchForm" role="search">
            ${icon('search')}
            <input id="searchInput" type="search" placeholder="Rechercher une entreprise..." aria-label="Rechercher une entreprise" autocomplete="off">
          </form>
        </header>
        <main class="ap-content"><div id="view"></div></main>
      </div>
      <nav class="ap-bottom" aria-label="Navigation mobile">
        ${bottomHtml}
      </nav>
      <div class="ap-scrim" data-menu-close></div>
      <aside class="ap-drawer" id="apDrawer" aria-label="Menu">
        <div class="ap-drawer-head">
          <div class="ap-user"><span class="ap-avatar">${esc(initials(u))}</span>
            <div><strong>${esc(u.name)}</strong><small>${roleLabel}</small></div></div>
          <button class="icon-btn" type="button" data-menu-close aria-label="Fermer le menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true" width="20" height="20"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        </div>
        <nav class="ap-drawer-nav" aria-label="Menu mobile">${drawerSide.map(link).join('')}</nav>
        <button class="ap-logout" type="button" data-logout>${icon('logout')}<span>Déconnexion</span></button>
      </aside>
    </div>`;
  // Logo introuvable : on affiche le nom à la place
  app.querySelectorAll('.ap-logo img').forEach((img) => {
    const fb = () => { img.parentElement.classList.add('is-text'); img.replaceWith(document.createTextNode(APP_NAME)); };
    img.addEventListener('error', fb, { once: true });
    if (img.complete && img.naturalWidth === 0) fb();
  });
  app.querySelectorAll('[data-logout]').forEach((b) =>
    b.addEventListener('click', () => {
      session.clear();
      history.replaceState(null, '', location.pathname);
      navigate();
    })
  );
  initNotifications();
  document.getElementById('apBurger').addEventListener('click', () =>
    setMenu(!app.querySelector('.ap').classList.contains('menu-open'))
  );
  app.querySelectorAll('[data-menu-open]').forEach((el) => el.addEventListener('click', () => setMenu(true)));
  app.querySelectorAll('[data-search-open]').forEach((el) =>
    el.addEventListener('click', () => setSearch(!app.querySelector('.ap').classList.contains('search-open')))
  );
  app.querySelectorAll('[data-menu-close]').forEach((el) => el.addEventListener('click', () => setMenu(false)));
  app.querySelectorAll('.ap-drawer-nav a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
  document.getElementById('searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = document.getElementById('searchInput').value.trim();
    setSearch(false);
    location.hash = v ? `#/prospects?q=${encodeURIComponent(v)}` : '#/prospects';
  });
  clearInterval(pendingTimer);
  if (isAdmin) {
    refreshPending();
    pendingTimer = setInterval(refreshPending, 60000);
  }
}
async function navigate() {
  if (!session.token) {
    document.body.style.overflow = '';
    clearInterval(pendingTimer);
    renderLogin(app, navigate);
    return;
  }
  if (!document.getElementById('view')) mountShell();
  const { path, query } = currentRoute();
  const u = session.user || {};
  let route = null;
  let params = [];
  for (const r of routes) {
    const m = path.match(r.re);
    if (m) { route = r; params = m.slice(1); break; }
  }
  if (!route) { location.replace('#/dashboard'); return; }
  if (u.role === 'assistante' && route.nav === '/prospects/new') { location.replace('#/prospects'); return; }
  if (u.role === 'assistante' && !['/calendar', '/clients', '/quotes', '/contracts', '/invoices', '/profile', '/prospects', '/validation'].includes(route.nav)) { location.replace('#/calendar'); return; }
  if ((route.nav === '/clients' || route.nav === '/quotes' || route.nav === '/contracts' || route.nav === '/invoices') && u.role === 'bm') { location.replace('#/dashboard'); return; }
  if (route.admin && u.role !== 'admin') { location.replace('#/dashboard'); return; }
  const id = ++navId;
  const navKey = route.nav;
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === navKey));
  document.getElementById('pageTitle').textContent = route.heading ? route.heading(u) : route.title;
  const sub = document.getElementById('pageSub');
  const subText = typeof route.sub === 'function' ? route.sub(u) : route.sub;
  sub.textContent = subText || '';
  sub.hidden = !subText;
  document.title = `${route.title} · ${APP_NAME}`;
  const view = document.getElementById('view');
  view.innerHTML = '<div class="loader">Chargement…</div>';
  const container = document.createElement('div');
  try {
    await route.render(container, params, query);
  } catch (err) {
    container.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
  }
  if (id === navId) {
    view.replaceChildren(container);
    window.scrollTo(0, 0);
    refreshPending();
  }
}
window.addEventListener('hashchange', navigate);
window.addEventListener('hashchange', () => setMenu(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
window.matchMedia('(min-width: 901px)').addEventListener('change', () => setMenu(false));
window.addEventListener('auth:expired', navigate);
navigate();
window.addEventListener('hashchange', () => setSearch(false));
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setSearch(false); });
window.matchMedia('(min-width: 901px)').addEventListener('change', () => setSearch(false));
// home-refresh : « Tableau de bord » / « Accueil » (menu latéral, barre du bas, panneau, logo)
// recharge le tableau de bord et vide la recherche
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href="#/dashboard"]');
  if (!a || !app.contains(a)) return;
  const input = document.getElementById('searchInput');
  if (input) input.value = '';
  if (typeof setSearch === 'function') setSearch(false);
  const here = location.hash.replace(/^#/, '').split('?')[0];
  if (here === '/dashboard' || here === '') {
    e.preventDefault();
    navigate();
  }
});
// Un clic sur le nom de l'utilisateur ouvre « Mon profil »
document.addEventListener('click', (e) => {
  const u = e.target.closest('.ap-user');
  if (!u || !app.contains(u)) return;
  location.hash = '#/profile';
});
