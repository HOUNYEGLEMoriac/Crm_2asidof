import { session } from '../api.js';
import { esc, toast, confirmDialog } from '../utils.js';
import { adminApi, initials, fmtDateTime, genPassword } from '../admin-api.js';

const ROLES = { admin: 'Administrateur', bm: 'Business Manager', assistante: 'Assistante de direction' };
const SVG = {
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/></svg>',
  list: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
};

const TRASH = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/></svg>';
// Fenêtre qui affiche un mot de passe temporaire (une seule fois)
function passwordDialog(title, intro, password) {
  return new Promise((resolve) => {
    const d = document.createElement('dialog');
    d.className = 'dialog';
    d.innerHTML = `
      <h3>${esc(title)}</h3>
      <p>${esc(intro)}</p>
      <div class="adm-pwd-show"><code>${esc(password)}</code></div>
      <p class="muted small">Notez-le maintenant : il ne sera plus affiché.</p>
      <div class="dialog-actions">
        <button type="button" class="btn adm-btn-line" data-copy>Copier</button>
        <button type="button" class="btn btn-primary" data-ok>Fermer</button>
      </div>`;
    document.body.appendChild(d);
    d.addEventListener('click', async (e) => {
      if (e.target.closest('[data-ok]')) d.close();
      if (e.target.closest('[data-copy]')) {
        try { await navigator.clipboard.writeText(password); toast('Mot de passe copié'); }
        catch (err) { toast('Copie impossible : sélectionnez le texte à la main', 'error'); }
      }
    });
    d.addEventListener('close', () => { d.remove(); resolve(); });
    d.showModal();
  });
}

export async function renderUsers(root) {
  const me = session.user || {};
  let users = await adminApi.users();
  let query = '';
  let editing = null;

  root.innerHTML = `
    <div class="adm-wrap">
      <div class="adm-toolbar">
        <label class="adm-search">${SVG.search}
          <input id="uQ" type="search" placeholder="Rechercher par nom ou e-mail…" autocomplete="off">
        </label>
        <button class="btn btn-primary adm-new" id="uNew" type="button">${SVG.plus}<span>Nouvel utilisateur</span></button>
      </div>
      <div class="adm-card"><div id="uTable"></div></div>
    </div>
    <div class="adm-scrim" id="uScrim" hidden></div>
    <aside class="adm-panel" id="uPanel" aria-hidden="true"></aside>`;

  const tableBox = root.querySelector('#uTable');
  const panel = root.querySelector('#uPanel');
  const scrim = root.querySelector('#uScrim');

  function drawTable() {
    const q = query.trim().toLowerCase();
    const rows = users.filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
    if (!rows.length) {
      tableBox.innerHTML = '<p class="adm-empty">Aucun utilisateur ne correspond à la recherche.</p>';
      return;
    }
    tableBox.innerHTML = `
      <table class="adm-table">
        <thead><tr>
          <th>Utilisateur</th><th class="adm-hide-m">E-mail</th><th>Rôle</th><th>Statut</th>
          <th class="adm-num">Prospects</th><th class="adm-hide-m">Dernière connexion</th><th class="adm-actions-h">Actions</th>
        </tr></thead>
        <tbody>${rows.map((u) => {
          const self = u.id === me.id;
          return `<tr class="${u.active ? '' : 'is-off'}" data-id="${u.id}">
            <td><div class="adm-who"><span class="adm-av">${esc(initials(u.name))}</span>
              <div><strong>${esc(u.name)}</strong>${self ? ' <span class="adm-you">vous</span>' : ''}</div></div></td>
            <td class="adm-hide-m">${esc(u.email)}</td>
            <td><span class="adm-role adm-role-${esc(u.role)}">${esc(ROLES[u.role] || u.role)}</span></td>
            <td><div class="adm-status">
              <label class="adm-switch" title="${self ? 'Vous ne pouvez pas désactiver votre propre compte' : (u.active ? 'Désactiver le compte' : 'Réactiver le compte')}">
                <input type="checkbox" data-act="toggle" ${u.active ? 'checked' : ''} ${self ? 'disabled' : ''} aria-label="Compte actif"><span></span>
              </label><span class="adm-state">${u.active ? 'Actif' : 'Désactivé'}</span></div></td>
            <td class="adm-num">${u.prospects_count}</td>
            <td class="adm-hide-m">${esc(fmtDateTime(u.last_login) || 'Jamais')}</td>
            <td class="adm-actions">
              <button type="button" class="adm-ico" data-act="edit" title="Modifier" aria-label="Modifier">${SVG.edit}</button>
              <button type="button" class="adm-ico adm-del" data-act="delete" title="Supprimer le compte" aria-label="Supprimer le compte" ${self ? 'disabled' : ''}>${TRASH}</button>
              <a class="adm-ico" href="#/prospects?owner=${u.id}" title="Voir ses prospects" aria-label="Voir ses prospects">${SVG.list}</a>
            </td></tr>`;
        }).join('')}</tbody>
      </table>`;
  }

  async function reload() {
    users = await adminApi.users();
    drawTable();
  }

  function closePanel() {
    panel.classList.remove('open');
    panel.setAttribute('aria-hidden', 'true');
    scrim.hidden = true;
    editing = null;
  }

  function openPanel(u) {
    editing = u || null;
    const isEdit = !!u;
    const self = isEdit && u.id === me.id;
    const role = isEdit ? u.role : 'bm';
    panel.innerHTML = `
      <form id="uForm" novalidate>
        <header class="adm-panel-head">
          <h2>${isEdit ? 'Modifier l’utilisateur' : 'Nouvel utilisateur'}</h2>
          <button type="button" class="adm-x" data-close aria-label="Fermer">×</button>
        </header>
        <div class="adm-panel-body">
          <div id="uErr"></div>
          <div class="field"><label for="uName">Nom complet *</label>
            <input id="uName" name="name" maxlength="100" required value="${isEdit ? esc(u.name) : ''}"></div>
          <div class="field"><label for="uEmail">Adresse e-mail *</label>
            <input id="uEmail" name="email" type="email" maxlength="150" required value="${isEdit ? esc(u.email) : ''}"></div>
          <fieldset class="adm-roles"><legend>Rôle *</legend>
            <label class="adm-role-card"><input type="radio" name="role" value="bm" ${role === 'bm' ? 'checked' : ''} ${self ? 'disabled' : ''}>
              <span><strong>Business Manager</strong><small>Saisit et suit ses propres prospects sur le terrain</small></span></label>
            <label class="adm-role-card"><input type="radio" name="role" value="admin" ${role === 'admin' ? 'checked' : ''} ${self ? 'disabled' : ''}>
              <span><strong>Administrateur</strong><small>Supervise l’équipe, valide les fiches et gère les comptes</small></span></label>
            <label class="adm-role-card"><input type="radio" name="role" value="assistante" ${role === 'assistante' ? 'checked' : ''} ${self ? 'disabled' : ''}>
              <span><strong>Assistante de direction</strong><small>Gère le calendrier des rendez-vous de toute l’équipe</small></span></label>
            ${self ? '<small class="muted">Vous ne pouvez pas modifier votre propre rôle.</small>' : ''}
          </fieldset>
          ${isEdit ? '' : `
          <div class="field"><label for="uPwd">Mot de passe temporaire *</label>
            <div class="adm-pwd">
              <input id="uPwd" name="password" value="${genPassword()}" autocomplete="off" spellcheck="false">
              <button type="button" class="btn adm-btn-line" id="uGen">Générer</button>
            </div>
            <small class="muted">À communiquer à l’utilisateur, qui le changera dans « Mon profil ».</small>
          </div>`}
          ${isEdit ? `<div class="adm-reset">
            <strong>Mot de passe</strong>
            <small class="muted">Génère un mot de passe temporaire, affiché une seule fois. L’ancien ne fonctionnera plus.</small>
            <button type="button" class="btn adm-btn-line" data-reset-panel>Réinitialiser le mot de passe</button>
          </div>` : ''}
        </div>
        <footer class="adm-panel-foot">
          <button type="button" class="btn adm-btn-line" data-close>Annuler</button>
          <button type="submit" class="btn btn-primary">${isEdit ? 'Enregistrer' : 'Créer le compte'}</button>
        </footer>
      </form>`;
    panel.classList.add('open');
    panel.setAttribute('aria-hidden', 'false');
    scrim.hidden = false;
    const first = panel.querySelector('#uName');
    if (first) first.focus();
  }

  // ----- événements -----
  root.querySelector('#uQ').addEventListener('input', (e) => { query = e.target.value; drawTable(); });
  root.querySelector('#uNew').addEventListener('click', () => openPanel(null));
  scrim.addEventListener('click', closePanel);
  panel.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-reset-panel]') || !editing) return;
    const target = editing;
    const okReset = await confirmDialog('Réinitialiser le mot de passe de ' + target.name + ' ? Un mot de passe temporaire sera généré et l’ancien ne fonctionnera plus.', 'Réinitialiser');
    if (!okReset) return;
    try {
      const r = await adminApi.resetPassword(target.id);
      await passwordDialog('Mot de passe réinitialisé', 'Mot de passe temporaire de ' + target.name + ' :', r.password);
    } catch (err) { toast(err.message, 'error'); }
  });
  const onKey = (e) => { if (e.key === 'Escape' && panel.classList.contains('open')) closePanel(); };
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', () => document.removeEventListener('keydown', onKey), { once: true });

  tableBox.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = Number(btn.closest('tr').dataset.id);
    const u = users.find((x) => x.id === id);
    if (!u) return;
    if (btn.dataset.act === 'edit') openPanel(u);
    if (btn.dataset.act === 'delete') {
      const okDel = await confirmDialog('Supprimer définitivement le compte de ' + u.name + ' ? Cette action est irréversible. Si ce compte a des fiches ou un historique, la suppression sera refusée : désactivez-le plutôt.', 'Supprimer');
      if (!okDel) return;
      try {
        await adminApi.deleteUser(id);
        toast('Compte supprimé');
        await reload();
      } catch (err) { toast(err.message, 'error'); }
    }
    if (btn.dataset.act === 'reset') {
      const ok = await confirmDialog('Réinitialiser le mot de passe de ' + u.name + ' ? Un mot de passe temporaire sera généré et l’ancien ne fonctionnera plus.', 'Réinitialiser');
      if (!ok) return;
      try {
        const r = await adminApi.resetPassword(id);
        await passwordDialog('Mot de passe réinitialisé', 'Mot de passe temporaire de ' + u.name + ' :', r.password);
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  tableBox.addEventListener('change', async (e) => {
    const cb = e.target.closest('input[data-act="toggle"]');
    if (!cb) return;
    const id = Number(cb.closest('tr').dataset.id);
    const u = users.find((x) => x.id === id);
    const want = cb.checked;
    if (!want) {
      const ok = await confirmDialog('Désactiver le compte de ' + u.name + ' ? Cette personne ne pourra plus se connecter. Ses fiches et son historique sont conservés.', 'Désactiver');
      if (!ok) { cb.checked = true; return; }
    }
    try {
      await adminApi.setActive(id, want);
      await reload();
      toast(want ? 'Compte réactivé' : 'Compte désactivé');
    } catch (err) {
      cb.checked = !want;
      toast(err.message, 'error');
    }
  });

  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) closePanel();
    if (e.target.closest('#uGen')) panel.querySelector('#uPwd').value = genPassword();
  });

  panel.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const err = panel.querySelector('#uErr');
    err.innerHTML = '';
    const fd = Object.fromEntries(new FormData(form));
    const name = (fd.name || '').trim();
    const email = (fd.email || '').trim();
    const fail = (m) => { err.innerHTML = '<div class="alert alert-error">' + esc(m) + '</div>'; };
    if (!name) return fail('Le nom complet est obligatoire.');
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail('Saisissez une adresse e-mail valide.');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      if (editing) {
        const body = { name, email };
        if (fd.role) body.role = fd.role;
        await adminApi.updateUser(editing.id, body);
        closePanel();
        await reload();
        toast('Utilisateur modifié');
      } else {
        const password = (fd.password || '').trim();
        if (password.length < 8) { submit.disabled = false; return fail('Le mot de passe temporaire doit contenir au moins 8 caractères.'); }
        await adminApi.createUser({ name, email, password, role: fd.role || 'bm' });
        closePanel();
        await reload();
        await passwordDialog('Compte créé', 'Communiquez ce mot de passe temporaire à ' + name + ' :', password);
      }
    } catch (ex) {
      fail(ex.message);
    } finally {
      submit.disabled = false;
    }
  });

  drawTable();
}
