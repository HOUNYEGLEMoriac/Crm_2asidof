import { api, session } from '../api.js';
import { esc, toast } from '../utils.js';

const initialsOf = (name) =>
  String(name || '').trim().split(' ').filter(Boolean).slice(0, 2)
    .map((s) => s[0].toUpperCase()).join('') || '?';

export async function renderProfile(root) {
  const me = await api.account.get();
  const roleLabel = me.role === 'admin' ? 'Administrateur' : 'Business Manager';
  root.innerHTML =
    '<div class="pr-wrap">' +
    '<section class="card pr-card">' +
      '<div class="pr-id"><span class="pr-av">' + esc(initialsOf(me.name)) + '</span>' +
      '<div><h2>' + esc(me.name) + '</h2><span class="pd-pill pd-w">' + roleLabel + '</span></div></div>' +
      '<h3>Informations personnelles</h3>' +
      '<form id="profileForm" novalidate>' +
        '<div class="field"><label for="prName">Nom complet</label><input id="prName" type="text" maxlength="100" value="' + esc(me.name) + '" autocomplete="name"><p class="pd-err" hidden></p></div>' +
        '<div class="field"><label for="prEmail">Adresse e-mail</label><input id="prEmail" type="email" maxlength="150" value="' + esc(me.email) + '" autocomplete="email"><p class="pd-err" hidden></p></div>' +
        '<div class="pr-actions"><button class="btn btn-primary" type="submit">Enregistrer</button></div>' +
      '</form>' +
    '</section>' +
    '<section class="card pr-card"><h3>Mot de passe</h3>' +
      '<form id="pwdForm" novalidate>' +
        '<div class="field"><label for="prCur">Mot de passe actuel</label><input id="prCur" type="password" autocomplete="current-password"><p class="pd-err" hidden></p></div>' +
        '<div class="field"><label for="prNew">Nouveau mot de passe</label><input id="prNew" type="password" autocomplete="new-password"><p class="pd-err" hidden></p></div>' +
        '<div class="field"><label for="prCon">Confirmer le nouveau mot de passe</label><input id="prCon" type="password" autocomplete="new-password"><p class="pd-err" hidden></p></div>' +
        '<p class="pd-note">8 caractères minimum.</p>' +
        '<div class="pr-actions"><button class="btn btn-primary" type="submit">Changer le mot de passe</button></div>' +
      '</form>' +
    '</section></div>';

  const setErr = (input, msg) => {
    const e = input.parentElement.querySelector('.pd-err');
    e.textContent = msg || '';
    e.hidden = !msg;
    return Boolean(msg);
  };

  root.querySelector('#profileForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = root.querySelector('#prName');
    const m = root.querySelector('#prEmail');
    let bad = false;
    bad = setErr(n, n.value.trim().length < 2 ? 'Ce champ est obligatoire (2 caractères minimum)' : '') || bad;
    bad = setErr(m, /^\S+@\S+\.\S+$/.test(m.value.trim()) ? '' : 'Adresse e-mail invalide') || bad;
    if (bad) return;
    try {
      const r = await api.account.update({ name: n.value.trim(), email: m.value.trim() });
      session.save(session.token, { ...session.user, name: r.name, email: r.email });
      document.querySelectorAll('.ap-user strong').forEach((el) => { el.textContent = r.name; });
      document.querySelectorAll('.ap-avatar').forEach((el) => { el.textContent = initialsOf(r.name); });
      root.querySelector('.pr-id h2').textContent = r.name;
      root.querySelector('.pr-av').textContent = initialsOf(r.name);
      toast('Profil mis à jour');
    } catch (err) {
      setErr(m, err.message);
    }
  });

  root.querySelector('#pwdForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const c = root.querySelector('#prCur');
    const nw = root.querySelector('#prNew');
    const cf = root.querySelector('#prCon');
    let bad = false;
    bad = setErr(c, c.value ? '' : 'Ce champ est obligatoire') || bad;
    bad = setErr(nw, nw.value.length >= 8 ? '' : '8 caractères minimum') || bad;
    bad = setErr(cf, cf.value === nw.value ? '' : 'Les deux mots de passe ne correspondent pas') || bad;
    if (bad) return;
    try {
      await api.account.password(c.value, nw.value);
      c.value = ''; nw.value = ''; cf.value = '';
      toast('Mot de passe modifié');
    } catch (err) {
      setErr(c, err.message);
    }
  });
}
