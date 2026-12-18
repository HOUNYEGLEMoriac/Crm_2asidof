import { esc, toast, debounce, confirmDialog } from '../utils.js';
import { adminApi, fmtDateTime } from '../admin-api.js';

const LABELS = {
  login: 'Connexion',
  journal_clear: 'Journal vidé',
  appointment_create: 'Rendez-vous créé',
  client_create: 'Client créé',
  client_update: 'Client modifié',
  client_archive: 'Client archivé',
  client_unarchive: 'Client désarchivé',
  client_convert: 'Prospect converti en client',
  quote_create: 'Devis créé',
  quote_update: 'Devis modifié',
  quote_send: 'Devis envoyé',
  quote_accept: 'Devis accepté',
  quote_refuse: 'Devis refusé',
  quote_cancel: 'Devis annulé',
  quote_delete: 'Devis supprimé',
  contract_create: 'Contrat créé',
  contract_update: 'Contrat modifié',
  contract_activate: 'Contrat activé',
  contract_end: 'Contrat terminé',
  contract_terminate: 'Contrat résilié',
  contract_cancel: 'Contrat annulé',
  contract_delete: 'Contrat supprimé',
  invoice_create: 'Facture créée',
  invoice_update: 'Facture modifiée',
  invoice_issue: 'Facture émise',
  invoice_cancel: 'Facture annulée',
  invoice_delete: 'Facture supprimée',
  payment_add: 'Paiement enregistré',
  payment_delete: 'Paiement supprimé',
  appointment_update: 'Rendez-vous modifié',
  appointment_cancel: 'Rendez-vous annulé',
  appointment_done: 'Rendez-vous terminé',
  appointment_restore: 'Rendez-vous rétabli',
  appointment_delete: 'Rendez-vous supprimé',
  prospect_create: 'Création de fiche',
  comment_add: 'Commentaire',
  export: 'Export',
  merge: 'Fusion de fiches',
  settings_update: 'Paramètres modifiés',
  settings_company_update: 'Société modifiée',
  user_create: 'Création de compte',
  delete_request_refuse: 'Suppression refusée',
  bulk_status: 'Statut modifié (groupé)',
  bulk_assign: 'Réassignation (groupée)',
  bulk_archive: 'Archivage (groupé)',
  bulk_restore: 'Restauration (groupée)',
  bulk_delete: 'Suppression (groupée)',
};
const label = (a) => LABELS[a] || String(a || '').split('_').join(' ');
const asList = (r) => (Array.isArray(r) ? r : (r && (r.users || r.items || r.data)) || []);
const actionName = (x) => (typeof x === 'string' ? x : (x && (x.action || x.value)) || '');

export async function renderActivity(root) {
  const state = { user: '', action: '', from: '', to: '', q: '', page: 1 };
  let users = [];
  try { users = asList(await adminApi.users()); } catch (e) { users = []; }

  root.innerHTML = `
    <section class="ja-wrap">
      <div class="card ja-filters">
        <input type="search" id="jaQ" class="ja-q" placeholder="Rechercher dans le journal…">
        <select id="jaUser">
          <option value="">Tous les utilisateurs</option>
          ${users.map((u) => `<option value="${esc(u.id)}">${esc(u.name)}</option>`).join('')}
        </select>
        <select id="jaAction"><option value="">Toutes les actions</option></select>
        <label class="ja-date">Du <input type="date" id="jaFrom"></label>
        <label class="ja-date">Au <input type="date" id="jaTo"></label>
        <button type="button" class="btn btn-ghost" id="jaReset">Réinitialiser</button>
        <button type="button" class="btn btn-ghost ja-clear" id="jaClear">Vider le journal</button>
      </div>
      <div class="card ja-card" id="jaBody"></div>
    </section>`;

  const body = root.querySelector('#jaBody');
  const selAction = root.querySelector('#jaAction');
  let actionsFilled = false;

  function fillActions(list) {
    if (actionsFilled || !Array.isArray(list) || !list.length) return;
    actionsFilled = true;
    list.map(actionName).filter(Boolean).forEach((a) => {
      const o = document.createElement('option');
      o.value = a;
      o.textContent = label(a);
      selAction.appendChild(o);
    });
    selAction.value = state.action;
  }

  async function load() {
    body.innerHTML = '<p class="muted ja-empty">Chargement…</p>';
    try {
      const d = await adminApi.activity({
        user: state.user, action: state.action, from: state.from, to: state.to,
        q: state.q, page: state.page, limit: 25,
      });
      fillActions(d.actions);
      const items = d.items || [];
      if (!items.length) {
        body.innerHTML = '<p class="muted ja-empty">Aucune activité pour ces critères.</p>';
        return;
      }
      const pages = d.pages || 1;
      body.innerHTML = `
        <table class="ja-table">
          <thead><tr><th>Date</th><th>Utilisateur</th><th>Action</th><th>Élément</th><th>Détail</th></tr></thead>
          <tbody>
            ${items.map((it) => `
              <tr>
                <td data-label="Date">${esc(fmtDateTime(it.created_at))}</td>
                <td data-label="Utilisateur">${esc(it.user_name || '—')}</td>
                <td data-label="Action"><span class="ja-tag">${esc(label(it.action))}</span></td>
                <td data-label="Élément" title="${esc(it.label || '')}">${esc(it.label || '—')}</td>
                <td data-label="Détail" title="${esc(it.detail || '')}">${esc(it.detail || '—')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
        <div class="ja-pager">
          <span class="muted">${esc(d.total)} entrée(s)</span>
          <span>
            <button type="button" class="btn btn-ghost" data-page="prev" ${state.page <= 1 ? 'disabled' : ''}>Précédent</button>
            <span class="ja-pageno">Page ${esc(state.page)} sur ${esc(pages)}</span>
            <button type="button" class="btn btn-ghost" data-page="next" ${state.page >= pages ? 'disabled' : ''}>Suivant</button>
          </span>
        </div>`;
    } catch (e) {
      body.innerHTML = '<p class="muted ja-empty">Impossible de charger le journal.</p>';
      toast(e.message, 'error');
    }
  }

  const go = () => { state.page = 1; load(); };
  root.querySelector('#jaQ').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); go(); }, 300));
  root.querySelector('#jaUser').addEventListener('change', (e) => { state.user = e.target.value; go(); });
  selAction.addEventListener('change', (e) => { state.action = e.target.value; go(); });
  root.querySelector('#jaFrom').addEventListener('change', (e) => { state.from = e.target.value; go(); });
  root.querySelector('#jaTo').addEventListener('change', (e) => { state.to = e.target.value; go(); });
  root.querySelector('#jaReset').addEventListener('click', () => {
    Object.assign(state, { user: '', action: '', from: '', to: '', q: '', page: 1 });
    ['jaQ', 'jaUser', 'jaAction', 'jaFrom', 'jaTo'].forEach((id) => { root.querySelector('#' + id).value = ''; });
    load();
  });
  root.querySelector('#jaClear').addEventListener('click', async () => {
    const btn = root.querySelector('#jaClear');
    btn.disabled = true;
    try {
      const info = await adminApi.activity({ page: 1, limit: 1 });
      const n = Number(info.total) || 0;
      if (!n) { toast('Le journal est déjà vide.'); return; }
      const ok = await confirmDialog('Vider tout le journal d’activité (' + n + ' entrée' + (n > 1 ? 's' : '') + ') ? Cette action est irréversible. Une seule ligne « Journal vidé » sera conservée pour la traçabilité.', 'Vider le journal');
      if (!ok) return;
      const r = await adminApi.clearActivity();
      toast((r.deleted || 0) + ' entrée(s) supprimée(s).');
      root.querySelector('#jaReset').click();
    } catch (e) {
      toast(e.message || 'Impossible de vider le journal.');
    } finally {
      btn.disabled = false;
    }
  });
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-page]');
    if (!b || b.disabled) return;
    state.page += b.dataset.page === 'next' ? 1 : -1;
    load();
  });
  load();
}
