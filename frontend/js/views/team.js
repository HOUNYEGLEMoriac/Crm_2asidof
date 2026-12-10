import { api, session } from '../api.js';
import { esc, toast, formatDate } from '../utils.js';

const ROLES = { admin: 'Administrateur', bm: 'Business Manager' };
const asList = (r) => (Array.isArray(r) ? r : r.users || []);

export async function renderTeam(root) {
  const me = session.user || {};
  let users = asList(await api.users());

  const tableHtml = () => `
    <div class="table-wrap">
      <table class="table">
        <thead><tr><th>Nom</th><th>Email</th><th>Rôle</th><th>Créé le</th></tr></thead>
        <tbody>
          ${users.map((u) => `<tr>
            <td><strong>${esc(u.name)}</strong>${u.id === me.id ? ' <span class="muted small">(vous)</span>' : ''}</td>
            <td>${esc(u.email)}</td>
            <td><span class="role-pill role-${esc(u.role)}">${esc(ROLES[u.role] || u.role)}</span></td>
            <td>${esc(formatDate(u.created_at))}</td>
          </tr>`).join('')}
        </tbody>
      </table>
    </div>`;

  root.innerHTML = `
    <div class="team-grid">
      <section class="card panel">
        <h3>Comptes (<span id="teamCount">${users.length}</span>)</h3>
        <div id="teamTable">${tableHtml()}</div>
      </section>
      <section class="card panel">
        <h3>Créer un compte</h3>
        <form id="teamForm" novalidate>
          <div id="teamError"></div>
          <div class="field"><label for="tName">Nom complet</label><input id="tName" name="name" required maxlength="100"></div>
          <div class="field" style="margin-top:12px"><label for="tEmail">Email</label><input id="tEmail" name="email" type="email" required maxlength="150"></div>
          <div class="field" style="margin-top:12px"><label for="tPwd">Mot de passe</label><input id="tPwd" name="password" type="password" minlength="8" autocomplete="new-password" required>
            <small class="muted">8 caractères minimum.</small></div>
          <div class="field" style="margin-top:12px"><label for="tRole">Rôle</label>
            <select id="tRole" name="role">
              <option value="bm">Business Manager</option>
              <option value="admin">Administrateur</option>
            </select></div>
          <div class="form-actions"><button class="btn btn-primary" type="submit">Créer le compte</button></div>
        </form>
      </section>
    </div>`;

  const form = root.querySelector('#teamForm');
  const errBox = root.querySelector('#teamError');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.innerHTML = '';
    const body = Object.fromEntries(new FormData(form));
    body.name = body.name.trim();
    body.email = body.email.trim();
    if (!body.name || !body.email || !body.password) {
      errBox.innerHTML = '<div class="alert alert-error">Nom, email et mot de passe sont obligatoires.</div>';
      return;
    }
    if (body.password.length < 8) {
      errBox.innerHTML = '<div class="alert alert-error">Le mot de passe doit contenir au moins 8 caractères.</div>';
      return;
    }
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await api.createUser(body);
      users = asList(await api.users());
      root.querySelector('#teamTable').innerHTML = tableHtml();
      root.querySelector('#teamCount').textContent = users.length;
      form.reset();
      toast('Compte créé');
    } catch (err) {
      errBox.innerHTML = `<div class="alert alert-error">${esc(err.message)}</div>`;
    } finally {
      btn.disabled = false;
    }
  });
}
